import type { LevelPreview } from '@tourney/protocol';
import {
  AmbientLight,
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
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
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
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { levelBatches, overview, toThree } from './live-3d-geometry';
import type { Dot } from './live-map';

/**
 * Live map in 3D (experimental, decision 342): the level's BSP with its textures, everybody as a
 * figure in team colours (view, firing, name), monsters as balls. Cameras: auto (the liveliest
 * player), follow one, through one's eyes, free (orbit). Simplified: no light of the map (an even
 * light from above), no lifts and doors (they are brushes outside the BSP), no shots or effects.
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

interface Figure {
  group: Group;
  body: Mesh;
  visor: Mesh;
  flash: Mesh;
  label?: Sprite;
  colour: string;
  name: string;
}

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
  render(dots: readonly Dot[], now: number, dt: number): void {
    const seen = new Set<string>();
    for (const d of dots) {
      seen.add(d.key);
      this.place(this.figure(d), d);
    }
    for (const [k, f] of this.figures)
      if (!seen.has(k)) {
        this.scene.remove(f.group);
        f.label?.material.map?.dispose();
        f.label?.material.dispose();
        this.figures.delete(k);
      }
    this.aim(dots, now, dt);
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    this.disposed = true;
    this.controls.dispose();
    for (const f of this.figures.values()) {
      f.label?.material.map?.dispose();
      f.label?.material.dispose();
    }
    for (const d of this.disposables) d.dispose();
    for (const g of [this.bodyGeo, this.visorGeo, this.flashGeo, this.ballGeo]) g.dispose();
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
    const load = (i: number, attempt: number) => {
      const done = () => {
        running--;
        next();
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
          else done();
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
      this.scene.add(mesh);
    }
    next();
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
    if (f) this.scene.remove(f.group);
    const mat = new MeshLambertMaterial({ color: colour });
    const flashMat = new MeshBasicMaterial({
      color: this.colors.text,
      transparent: true,
      opacity: 0.8,
    });
    this.disposables.push(mat, flashMat);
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
    const fig: Figure = { group, body, visor, flash, colour, name: d.name };
    if (!d.monster) {
      fig.label = this.label(d.name);
      fig.label.position.set(0, HALF_HEIGHT + 34, 0);
      group.add(fig.label);
    }
    this.scene.add(group);
    this.figures.set(d.key, fig);
    return fig;
  }

  private label(text: string): Sprite {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.font = `600 30px ${this.colors.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 7;
    ctx.strokeStyle = this.colors.ink;
    ctx.fillStyle = this.colors.text;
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

  private place(f: Figure, d: Dot): void {
    const [x, y, z] = toThree(d.x, d.y, d.z);
    f.group.position.set(x, y, z);
    // yaw: Unreal turns from +x towards +y (three: +z); the group's +x is its front
    f.group.rotation.y = -d.angle;
    f.visor.rotation.set(0, 0, -Math.PI / 2 + pitchOf(d));
    f.flash.visible = d.firing;
    // through one's eyes: one's own figure would block the view
    f.group.visible = !(this.mode === 'ego' && d.key === this.target);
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
