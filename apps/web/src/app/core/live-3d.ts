import type { LevelPreview } from '@tourney/protocol';
import {
  AdditiveBlending,
  AmbientLight,
  DoubleSide,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  FrontSide,
  Group,
  InstancedMesh,
  Matrix4,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { levelBatches, overview, poseMatrix, toThree, type MoverPose } from './live-3d-geometry';
import { Model } from './look-render';
import type { MeshPreview } from './types';
import { SHOT_SIZE, type Dot, type Shot } from './live-map';
import type { LoadStats } from './live-clock';

/**
 * Live map in 3D (experimental, decision 342): the level's BSP with its textures, everybody as a
 * figure in team colours (view, firing, name), monsters as balls. Cameras: auto (the liveliest
 * player), follow one, through one's eyes, free (orbit). Since 343 the map's own light, since 344
 * the UT models, since 347 shots (beams of instant hit weapons, projectiles), since 349 lifts and
 * doors (movers). Simplified: no effects.
 * Loaded on demand (three.js is a separate chunk).
 */

export type CamMode = 'auto' | 'follow' | 'ego' | 'free';
export type Lighting = 'map' | 'even';

/** Textures loaded at once (the server reads them one after the other). */
const TEXTURE_LOADS = 4;

export interface Live3dColors {
  a: string;
  b: string;
  none: string;
  monster: string;
  boss: string;
  text: string;
  ink: string;
  sky: string;
  plain: string;
  font: string;
}

/** Unreal units: a player's collision cylinder and eye height. */
const RADIUS = 17;
const HALF_HEIGHT = 39;
const EYE = 27;
/** Chase camera: behind and above the target. */
const CHASE_BACK = 300;
const CHASE_UP = 130;
/** Auto camera: stays at least this long on one player. */
const AUTO_HOLD_MS = 5000;
/**
 * A figure not in the data (dead, gone) is hidden and kept this long (ms): a respawn takes it
 * again instead of building a new one (decision 350).
 */
const FIGURE_KEEP_MS = 15_000;

interface Figure {
  group: Group;
  body: Mesh;
  visor: Mesh;
  flash: Mesh;
  /** The aim of an instant hit weapon while firing (mod 0.25.0), in the scene, not the group. */
  beam: Mesh;
  label?: Sprite;
  colour: string;
  name: string;
  /** Its own materials (freed with it). */
  mats: Material[];
  /** When it was last in the data. */
  seen: number;
}

/** A player's UT model (decision 344): the idle and the running animation, skins per slot. */
export interface ModelParts {
  idle: MeshPreview;
  run?: MeshPreview;
  /** Texture URL per skin slot (null: none). */
  slots: (string | null)[];
}
/** Loads the model of a player by name; team 0/1 in team games (team skins), else null. */
export type ModelSource = (name: string, team: number | null) => Promise<ModelParts | null>;

interface Kit {
  holder: Group;
  idle: Model;
  run?: Model;
  idleMesh: Mesh;
  runMesh?: Mesh;
  materials: Material[];
  t: number;
}

/** Faster than this (Unreal units a second) a figure runs. */
const RUN_SPEED = 80;

// UT's poly flags of mesh materials (as the look preview draws them)
const PF_MASKED = 0x02;
const PF_TRANSLUCENT = 0x04;
const PF_MODULATED = 0x40;
const PF_TWO_SIDED = 0x100;
const PF_UNLIT = 0x400000;

export class Live3D {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(70, 1, 8, 60_000);
  private readonly controls: OrbitControls;
  private readonly figures = new Map<string, Figure>();
  private readonly disposables: { dispose(): void }[] = [];
  private readonly loader = new TextureLoader();
  private readonly bodyGeo = new CapsuleGeometry(RADIUS, HALF_HEIGHT * 2 - RADIUS * 2, 4, 10);
  private readonly visorGeo = new ConeGeometry(7, 22, 10);
  private readonly flashGeo = new CylinderGeometry(1.5, 1.5, 160, 6);
  private readonly ballGeo = new SphereGeometry(1, 12, 10);
  /** A beam of length 1 along +y from its base (scaled to the hit). */
  private readonly beamGeo = new CylinderGeometry(1.6, 1.6, 1, 6).translate(0, 0.5, 0);
  private readonly shots: InstancedMesh;
  private readonly up = new Vector3(0, 1, 0);
  private readonly from = new Vector3();
  private readonly to = new Vector3();
  private readonly dummy = new Object3D();
  private readonly shotColour = new Color();
  /** Movers (decision 349): their brush in a group moved from where the game starts it. */
  private readonly movers: { name: string; group: Group; baseInv: Matrix4 }[] = [];
  private readonly moverMatrix = new Matrix4();
  private mode: CamMode = 'auto';
  private target = '';
  private autoSince = 0;
  private readonly camGoal = new Vector3();
  private readonly lookGoal = new Vector3();
  private readonly look = new Vector3();
  private first = true;
  private disposed = false;
  private lighting: Lighting = 'map';
  private readonly lightSets: {
    geo: BufferGeometry;
    map: BufferAttribute;
    even: BufferAttribute;
  }[] = [];
  /** Entrant id of side a (red); the other side is blue. */
  sideA = '';
  /** Players' UT models (decision 344); without it they stay figures. */
  modelSource?: ModelSource;
  /** A team game: the models wear their team's colours. */
  teamGame = false;
  private readonly kits = new Map<string, Kit | 'loading' | 'none'>();
  /** What was loaded and how fast (the live map's diagnostics, decision 350). */
  readonly stats: LoadStats = {
    textures: { ok: 0, fail: 0, pending: 0, ms: 0, msMax: 0 },
    models: { ok: 0, fail: 0, msMax: 0 },
    figures: 0,
  };
  private readonly skinTextures = new Map<string, Promise<Texture | null>>();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    level: LevelPreview,
    textureUrl: (name: string) => string,
    private readonly colors: Live3dColors,
    lighting: Lighting = 'map',
  ) {
    this.lighting = lighting;
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene.background = new Color(colors.sky);
    this.scene.add(new AmbientLight(0xffffff, 1.6));
    const sun = new DirectionalLight(0xffffff, 1.4);
    sun.position.set(0.35, 1, 0.2);
    this.scene.add(sun);
    const shotMat = new MeshBasicMaterial({ color: colors.text });
    this.disposables.push(shotMat);
    this.shots = new InstancedMesh(this.ballGeo, shotMat, 32);
    this.shots.frustumCulled = false;
    // colours per ball from the start (the shader is built with them), all hidden
    this.placeShots([]);
    for (let i = 0; i < this.shots.count; i++) this.shots.setColorAt(i, this.shotColour);
    this.scene.add(this.shots);
    this.buildLevel(level, textureUrl);
    const view = overview(level);
    this.camera.position.set(...view.eye);
    this.look.set(...view.target);
    this.camera.lookAt(this.look);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(this.look);
    this.controls.enableDamping = true;
    this.controls.enabled = false;
  }

  /** Camera mode and (follow, ego) the player to look at (`Dot.key`). */
  setCamera(mode: CamMode, target = ''): void {
    if (mode === 'free' && this.mode !== 'free') {
      this.controls.target.copy(this.look);
      this.controls.update();
    }
    this.mode = mode;
    this.controls.enabled = mode === 'free';
    if (target) this.target = target;
  }

  /** The player the camera follows now ('' none). */
  get following(): string {
    return this.target;
  }

  resize(w: number, h: number): void {
    if (!w || !h) return;
    const c = this.renderer.domElement;
    if (c.clientWidth === w && c.clientHeight === h && this.camera.aspect === w / h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Moves the figures to `dots` and draws a frame. */
  render(dots: readonly Dot[], now: number, dt: number, shots: readonly Shot[] = []): void {
    for (const d of dots) {
      const f = this.figure(d);
      f.seen = now;
      f.group.visible = true;
      this.place(f, d, dt);
      this.aimBeam(f, d, now);
    }
    this.placeShots(shots);
    for (const [k, f] of this.figures) {
      if (f.seen === now) continue;
      // dead or gone: hidden, and dropped only after a while (a respawn takes it again)
      f.group.visible = false;
      f.beam.visible = false;
      if (now - f.seen > FIGURE_KEEP_MS) this.dropFigure(k, f);
    }
    this.stats.figures = this.figures.size;
    this.aim(dots, now, dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    for (const k of this.kits.values())
      if (typeof k === 'object') {
        k.idle.geometry.dispose();
        k.run?.geometry.dispose();
        for (const m of k.materials) m.dispose();
      }
    for (const t of this.skinTextures.values()) void t.then((x) => x?.dispose());
    this.controls.dispose();
    for (const [k, f] of [...this.figures]) this.dropFigure(k, f);
    for (const d of this.disposables) d.dispose();
    for (const g of [this.bodyGeo, this.visorGeo, this.flashGeo, this.ballGeo, this.beamGeo])
      g.dispose();
    this.shots.dispose();
    this.renderer.dispose();
  }

  // --- level ------------------------------------------------------------------------------

  private buildLevel(level: LevelPreview, textureUrl: (name: string) => string): void {
    // A texture is put on its materials only once it is there; one that fails is tried once
    // more, then the faces keep a plain colour (a missing texture would draw them black).
    const users = new Map<number, MeshBasicMaterial[]>();
    const queue: number[] = [];
    let running = 0;
    const next = () => {
      while (running < TEXTURE_LOADS && queue.length) {
        const i = queue.shift()!;
        running++;
        load(i, 0);
      }
    };
    const stats = this.stats.textures;
    const pending = () => (stats.pending = queue.length + running);
    const load = (i: number, attempt: number) => {
      const began = performance.now();
      const done = () => {
        running--;
        next();
        pending();
      };
      const t = this.loader.load(
        textureUrl(level.textures[i]!),
        (tex) => {
          if (this.disposed) return tex.dispose();
          const img = tex.image as { width: number; height: number };
          tex.repeat.set(1 / Math.max(1, img.width), 1 / Math.max(1, img.height));
          tex.wrapS = RepeatWrapping;
          tex.wrapT = RepeatWrapping;
          tex.flipY = false;
          tex.colorSpace = SRGBColorSpace;
          tex.minFilter = LinearMipmapLinearFilter;
          tex.needsUpdate = true;
          const ms = performance.now() - began;
          stats.ok++;
          stats.ms += ms;
          stats.msMax = Math.max(stats.msMax, ms);
          for (const m of users.get(i) ?? []) {
            m.map = tex;
            m.color.set(0xffffff);
            m.needsUpdate = true;
          }
          done();
        },
        undefined,
        () => {
          t.dispose();
          if (attempt === 0 && !this.disposed)
            setTimeout(() => {
              if (!this.disposed) load(i, 1);
              else done();
            }, 2000);
          else {
            stats.fail++;
            done();
          }
        },
      );
      this.disposables.push(t);
    };
    for (const b of levelBatches(level)) {
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(b.positions, 3));
      geo.setAttribute('normal', new BufferAttribute(b.normals, 3));
      geo.setAttribute('uv', new BufferAttribute(b.uvs, 2));
      const mapLight = new BufferAttribute(b.light.map, 3);
      const evenLight = new BufferAttribute(b.light.even, 3);
      geo.setAttribute('color', this.lighting === 'map' ? mapLight : evenLight);
      this.lightSets.push({ geo, map: mapLight, even: evenLight });
      this.disposables.push(geo);
      let mat: MeshBasicMaterial;
      if (b.kind === 'sky')
        mat = new MeshBasicMaterial({ color: this.colors.sky, side: FrontSide });
      else {
        mat = new MeshBasicMaterial({
          color: this.colors.plain,
          vertexColors: true,
          side: FrontSide,
          ...(b.kind === 'masked' ? { alphaTest: 0.5 } : {}),
          ...(b.kind === 'translucent'
            ? { transparent: true, opacity: 0.55, depthWrite: false }
            : {}),
        });
        const name = b.tex >= 0 ? level.textures[b.tex] : undefined;
        if (name) {
          let list = users.get(b.tex);
          if (!list) {
            users.set(b.tex, (list = []));
            queue.push(b.tex);
          }
          list.push(mat);
        }
      }
      this.disposables.push(mat);
      const mesh = new Mesh(geo, mat);
      if (b.kind === 'translucent') mesh.renderOrder = 1;
      (b.mover >= 0 ? this.moverGroup(level, b.mover) : this.scene).add(mesh);
    }
    next();
    pending();
  }

  private moverGroup(level: LevelPreview, i: number): Group {
    const mv = level.movers![i]!;
    let entry = this.movers.find((m) => m.name === mv.name);
    if (!entry) {
      const group = new Group();
      group.matrixAutoUpdate = false;
      this.scene.add(group);
      const [x, y, z] = mv.at;
      const baseInv = new Matrix4()
        .fromArray(poseMatrix({ x, y, z, p: mv.rot[0], yw: mv.rot[1], r: mv.rot[2] }))
        .invert();
      entry = { name: mv.name, group, baseInv };
      this.movers.push(entry);
    }
    return entry.group;
  }

  /** Puts the movers where the live data has them (the others where the game starts them). */
  setMovers(poses: ReadonlyMap<string, MoverPose>): void {
    for (const m of this.movers) {
      const pose = poses.get(m.name);
      if (pose)
        m.group.matrix.multiplyMatrices(this.moverMatrix.fromArray(poseMatrix(pose)), m.baseInv);
      else m.group.matrix.identity();
      m.group.matrixWorldNeedsUpdate = true;
    }
  }

  /** The map's own light (decision 343) or an even light from above. */
  setLighting(mode: Lighting): void {
    if (mode === this.lighting) return;
    this.lighting = mode;
    for (const s of this.lightSets) s.geo.setAttribute('color', mode === 'map' ? s.map : s.even);
  }

  // --- figures ----------------------------------------------------------------------------

  private colourOf(d: Dot): string {
    if (d.monster) return d.boss ? this.colors.boss : this.colors.monster;
    if (d.side === null) return this.colors.none;
    return d.side === this.sideA ? this.colors.a : this.colors.b;
  }

  private figure(d: Dot): Figure {
    const f = this.figures.get(d.key);
    const colour = this.colourOf(d);
    if (f && f.colour === colour && f.name === d.name) return f;
    if (f) this.dropFigure(d.key, f);
    const mat = new MeshLambertMaterial({ color: colour });
    const flashMat = new MeshBasicMaterial({
      color: this.colors.text,
      transparent: true,
      opacity: 0.8,
    });
    const group = new Group();
    let body: Mesh;
    if (d.monster) {
      body = new Mesh(this.ballGeo, mat);
      body.scale.setScalar(d.boss ? 60 : 30);
    } else body = new Mesh(this.bodyGeo, mat);
    group.add(body);
    const visor = new Mesh(this.visorGeo, mat);
    visor.rotation.z = -Math.PI / 2; // the cone points along +x of the group
    visor.position.set(RADIUS + 8, EYE - 6, 0);
    visor.visible = !d.monster;
    group.add(visor);
    const flash = new Mesh(this.flashGeo, flashMat);
    flash.rotation.z = -Math.PI / 2;
    flash.position.set(RADIUS + 90, EYE - 12, 0);
    flash.visible = false;
    group.add(flash);
    const beamMat = new MeshBasicMaterial({
      color: colour,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const beam = new Mesh(this.beamGeo, beamMat);
    beam.visible = false;
    this.scene.add(beam);
    const fig: Figure = {
      group,
      body,
      visor,
      flash,
      beam,
      colour,
      name: d.name,
      mats: [mat, flashMat, beamMat],
      seen: 0,
    };
    if (!d.monster) {
      fig.label = this.label(d.name, colour);
      fig.label.position.set(0, HALF_HEIGHT + 34, 0);
      group.add(fig.label);
    }
    this.scene.add(group);
    this.figures.set(d.key, fig);
    return fig;
  }

  /** Takes a figure out of the scene and frees what is its own (a model stays with its kit). */
  private dropFigure(key: string, f: Figure): void {
    this.scene.remove(f.group);
    this.scene.remove(f.beam);
    for (const k of this.kits.values())
      if (typeof k === 'object' && k.holder.parent === f.group) f.group.remove(k.holder);
    f.label?.material.map?.dispose();
    f.label?.material.dispose();
    for (const m of f.mats) m.dispose();
    this.figures.delete(key);
  }

  /** The beam from the eyes to where an instant hit weapon aims (mod 0.25.0). */
  private aimBeam(f: Figure, d: Dot, now: number): void {
    const hit = d.firing && !d.monster ? d.hit : undefined;
    if (!hit) {
      f.beam.visible = false;
      return;
    }
    this.from.set(...toThree(d.x, d.y, d.z + EYE - 6));
    this.to.set(...toThree(hit.x, hit.y, hit.z));
    const len = this.from.distanceTo(this.to);
    if (len < 1) {
      f.beam.visible = false;
      return;
    }
    f.beam.position.copy(this.from);
    f.beam.quaternion.setFromUnitVectors(this.up, this.to.sub(this.from).divideScalar(len));
    const w = d.weapon === 's' ? 2 : 1;
    f.beam.scale.set(w, len, w);
    (f.beam.material as MeshBasicMaterial).opacity = 0.45 + 0.4 * Math.abs(Math.sin(now / 45));
    f.beam.visible = true;
  }

  /** Projectiles in flight as glowing balls in the shooter's colour (mod 0.25.0). */
  private placeShots(shots: readonly Shot[]): void {
    const n = Math.min(shots.length, this.shots.count);
    for (let i = 0; i < n; i++) {
      const p = shots[i]!;
      this.dummy.position.set(...toThree(p.x, p.y, p.z));
      this.dummy.scale.setScalar(7 * (SHOT_SIZE[p.k] ?? 0.8));
      this.dummy.updateMatrix();
      this.shots.setMatrixAt(i, this.dummy.matrix);
      this.shotColour.set(p.owner ? this.colourOf(p.owner) : this.colors.monster);
      this.shots.setColorAt(i, this.shotColour);
    }
    // hide the rest
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = n; i < this.shots.count; i++) this.shots.setMatrixAt(i, this.dummy.matrix);
    this.shots.instanceMatrix.needsUpdate = true;
    if (this.shots.instanceColor) this.shots.instanceColor.needsUpdate = true;
  }

  private label(text: string, colour: string): Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.font = `600 30px ${this.colors.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = this.colors.ink;
    ctx.fillStyle = colour;
    const t = text.length > 14 ? `${text.slice(0, 13)}…` : text;
    ctx.strokeText(t, 128, 32);
    ctx.fillText(t, 128, 32);
    const tex = new CanvasTexture(c);
    tex.colorSpace = SRGBColorSpace;
    const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    s.scale.set(120, 30, 1);
    s.renderOrder = 2;
    return s;
  }

  private place(f: Figure, d: Dot, dt: number): void {
    const [x, y, z] = toThree(d.x, d.y, d.z);
    f.group.position.set(x, y, z);
    if (!d.monster) this.animate(f, d, dt);
    // yaw: Unreal turns from +x towards +y (three: +z); the group's +x is its front
    f.group.rotation.y = -d.angle;
    f.visor.rotation.set(0, 0, -Math.PI / 2 + pitchOf(d));
    f.flash.visible = d.firing;
    // through one's eyes: one's own figure would block the view
    if (this.mode === 'ego' && d.key === this.target) f.group.visible = false;
  }

  // --- models (decision 344) -------------------------------------------------------------

  private kitKey(d: Dot): string {
    const team = this.teamGame ? (d.side === this.sideA ? 0 : 1) : null;
    return `${d.name.toLowerCase()}|${team ?? ''}`;
  }

  /** The player's model on the figure (loaded once per player), running or standing. */
  private animate(f: Figure, d: Dot, dt: number): void {
    if (!this.modelSource) return;
    const key = this.kitKey(d);
    const kit = this.kits.get(key);
    if (!kit) {
      this.kits.set(key, 'loading');
      void this.loadKit(key, d);
      return;
    }
    if (typeof kit !== 'object') return;
    if (kit.holder.parent !== f.group) f.group.add(kit.holder);
    f.body.visible = false;
    f.visor.visible = false;
    kit.t += dt;
    const running = !!kit.run && (d.speed ?? 0) > RUN_SPEED;
    kit.idleMesh.visible = !running;
    if (kit.runMesh) kit.runMesh.visible = running;
    (running ? kit.run! : kit.idle).pose(kit.t);
  }

  private async loadKit(key: string, d: Dot): Promise<void> {
    const team = this.teamGame ? (d.side === this.sideA ? 0 : 1) : null;
    const began = performance.now();
    let parts: ModelParts | null = null;
    try {
      parts = (await this.modelSource?.(d.name, team)) ?? null;
    } catch {
      parts = null;
    }
    if (this.disposed) return;
    if (!parts) {
      this.stats.models.fail++;
      this.kits.set(key, 'none');
      return;
    }
    this.stats.models.ok++;
    this.stats.models.msMax = Math.max(this.stats.models.msMax, performance.now() - began);
    const materials = parts.idle.materials.map((m) =>
      this.skinMaterial(m.flags, parts.slots[m.slot] ?? null),
    );
    const idle = new Model(parts.idle);
    const run =
      parts.run && parts.run.materials.length === parts.idle.materials.length
        ? new Model(parts.run)
        : undefined;
    const holder = new Group();
    // the model's axes (look preview: forward -z) → the figure's (forward +x)
    holder.rotation.y = -Math.PI / 2;
    const idleMesh = new Mesh(idle.geometry, materials);
    holder.add(idleMesh);
    let runMesh: Mesh | undefined;
    if (run) {
      runMesh = new Mesh(run.geometry, materials);
      runMesh.visible = false;
      holder.add(runMesh);
    }
    this.kits.set(key, { holder, idle, run, idleMesh, runMesh, materials, t: Math.random() * 2 });
  }

  private skinMaterial(flags: number, url: string | null): Material {
    const opts = {
      color: this.colors.plain,
      side: flags & PF_TWO_SIDED ? DoubleSide : FrontSide,
      alphaTest: flags & PF_MASKED ? 0.5 : 0,
      transparent: !!(flags & (PF_TRANSLUCENT | PF_MODULATED)),
      depthWrite: !(flags & (PF_TRANSLUCENT | PF_MODULATED)),
      ...(flags & PF_TRANSLUCENT ? { blending: AdditiveBlending } : {}),
    };
    const mat = flags & PF_UNLIT ? new MeshBasicMaterial(opts) : new MeshLambertMaterial(opts);
    if (url) {
      let tex = this.skinTextures.get(url);
      if (!tex) {
        tex = this.loader.loadAsync(url).then(
          (t) => {
            t.flipY = false;
            t.colorSpace = SRGBColorSpace;
            t.minFilter = LinearMipmapLinearFilter;
            return t;
          },
          () => null,
        );
        this.skinTextures.set(url, tex);
      }
      void tex.then((t) => {
        if (!t || this.disposed) return;
        mat.map = t;
        mat.color.set(0xffffff);
        mat.needsUpdate = true;
      });
    }
    return mat;
  }

  // --- camera -----------------------------------------------------------------------------

  private aim(dots: readonly Dot[], now: number, dt: number): void {
    if (this.mode === 'free') {
      this.controls.update();
      this.look.copy(this.controls.target);
      return;
    }
    const players = dots.filter((d) => !d.monster);
    let t = players.find((d) => d.key === this.target);
    if (this.mode === 'auto' && (!t || now - this.autoSince > AUTO_HOLD_MS)) {
      const next = liveliest(players, this.target);
      if (next && next.key !== this.target) {
        this.target = next.key;
        this.autoSince = now;
      }
      t = players.find((d) => d.key === this.target);
    }
    if (!t) return;
    const [x, y, z] = toThree(t.x, t.y, t.z);
    const fx = Math.cos(t.angle);
    const fz = Math.sin(t.angle);
    if (this.mode === 'ego') {
      const p = pitchOf(t);
      this.camera.position.set(x, y + EYE, z);
      this.look.set(
        x + fx * Math.cos(p) * 100,
        y + EYE + Math.sin(p) * 100,
        z + fz * Math.cos(p) * 100,
      );
      this.camera.lookAt(this.look);
      this.first = false;
      return;
    }
    this.camGoal.set(x - fx * CHASE_BACK, y + CHASE_UP, z - fz * CHASE_BACK);
    this.lookGoal.set(x, y + 20, z);
    const k = this.first ? 1 : 1 - Math.exp(-dt * 4);
    this.first = false;
    this.camera.position.lerp(this.camGoal, k);
    this.look.lerp(this.lookGoal, k);
    this.camera.lookAt(this.look);
  }
}

/** Pitch of a dot in radians (0-255 a turn, up positive; the upper half is looking down). */
function pitchOf(d: Dot): number {
  const p = d.pitch ?? 0;
  return ((p > 128 ? p - 256 : p) / 256) * Math.PI * 2;
}

/**
 * The player the auto camera picks: one who fires, then the one closest to an enemy (a fight),
 * the current one when it is as good.
 */
export function liveliest(players: readonly Dot[], current: string): Dot | undefined {
  let best: Dot | undefined;
  let bestScore = -Infinity;
  for (const d of players) {
    let near = Infinity;
    for (const e of players)
      if (e.side !== d.side) near = Math.min(near, Math.hypot(e.x - d.x, e.y - d.y, e.z - d.z));
    const score = (d.firing ? 2 : 0) + 3000 / Math.max(300, near) + (d.key === current ? 0.5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = d;
    }
  }
  return best;
}
