import type { LevelPreview } from '@tourney/protocol';
import {
  AdditiveBlending,
  AmbientLight,
  DoubleSide,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  FrontSide,
  Group,
  Matrix4,
  LinearMipmapLinearFilter,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PerspectiveCamera,
  Raycaster,
  RingGeometry,
  GreaterDepth,
  type Object3D,
  RepeatWrapping,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TextureLoader,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { levelBatches, overview, poseMatrix, toThree, type MoverPose } from './live-3d-geometry';
import { Model, unpackFrames } from './look-render';
import type { MeshPreview } from './types';
import type { Dot, Shot } from './live-map';
import type { Beam } from './live-beams';
import { Effects3D } from './live-effects';
import { Gore3D, type GibParts } from './live-gore';
import type { ItemStates, MapItem } from './live-pickups';
import { Pickups3D, type PickupParts } from './live-pickups-3d';
import type { LoadStats } from './live-clock';

/**
 * Live map in 3D (experimental, decision 342): the level's BSP with its textures, everybody as a
 * figure in team colours (view, firing), monsters as balls. Cameras: auto (whom the director
 * picks), follow one, through one's eyes, overview, free (orbit). Since 343 the map's own light,
 * since 344 the UT models, since 347 shots (since 355 with the look of each weapon), since 349
 * lifts and doors (movers). Since 414 the names are drawn over the canvas (`project`), a ring on
 * the ground marks the side; since 416 outlines through walls, a chase camera that keeps out of
 * walls, picking a figure; since 420 powerups glow.
 * Loaded on demand (three.js is a separate chunk).
 */

/**
 * Cameras: auto (follows whom the director picks, decision 416), follow, through one's eyes,
 * overview (from above onto the action, decision 416), free (orbit).
 */
export type CamMode = 'auto' | 'follow' | 'ego' | 'over' | 'free';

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
  /** Decision 382: hit numbers (big hits in their own colour) and their font. */
  hit: string;
  hitBig: string;
  display: string;
  /** Decision 388: items, power items. */
  item: string;
  power: string;
}

/** Unreal units: a player's collision cylinder and eye height. */
const RADIUS = 17;
const HALF_HEIGHT = 39;
const EYE = 27;
/** Chase camera: behind and above the target. */
const CHASE_BACK = 300;
const CHASE_UP = 130;
/** Overview camera: above and behind the middle of the action (Unreal units). */
const OVER_UP = 1700;
const OVER_BACK = 1250;
/** The chase camera keeps this far from a wall it would be behind (Unreal units). */
const WALL_GAP = 24;
/** How often the chase camera looks for walls between it and the one it follows (ms). */
const WALL_CHECK_MS = 80;
/** Powerup bits (as the live state's): damage amplifier, shield belt, invisibility. */
const PU_AMP = 1;
const PU_BELT = 2;
const PU_INVIS = 4;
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
  /** Decision 414: a ring on the ground in the side's (Brawl: the bot's) colour. */
  ring: Mesh;
  /** Decision 416: the body seen through walls as an outline in its colour. */
  sil: Mesh;
  /** Decision 420: the glow of a powerup (amp violet, shield belt gold, invisible pale). */
  aura: Mesh;
  colour: string;
  name: string;
  /** Its own materials (freed with it). */
  mats: Material[];
  /** When it was last in the data. */
  seen: number;
  /** Where it was the frame before and its speed from that (monsters send none). */
  last?: { x: number; y: number; at: number };
  speed: number;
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

/**
 * A first person weapon (decision 363): its resting and firing animation, textures per slot,
 * `PlayerViewScale` and the offset from the eye (forward, right, up; Unreal units).
 */
export interface ViewParts {
  still: MeshPreview;
  fire?: MeshPreview;
  slots: (string | null)[];
  scale: number;
  offset: [number, number, number];
}

interface ViewModel {
  still: Model;
  fire?: Model;
  materials: Material[];
  scale: number;
  offset: [number, number, number];
}

/**
 * UT's walk bob (`PlayerPawn.CheckBob`, `Bob` 0.016) and the share of it the weapon sways here:
 * in UT the view bobs too and the weapon only lags behind it; this camera does not bob. Halved
 * after the owner's test (decision 366) and cut by two thirds again (decision 369): the weapon
 * should only hint at the steps.
 */
const BOB = 0.016;
const BOB_SWAY = 0.025;

/** A weapon's third person model (decision 353): mesh, textures per slot, its scale. */
export interface WeaponParts {
  mesh: MeshPreview;
  slots: (string | null)[];
  scale: number;
}

/** A monster class's model (decision 354) with its draw scale. */
export type MonsterParts = ModelParts & { scale: number };

interface Kit {
  holder: Group;
  idle: Model;
  run?: Model;
  idleMesh: Mesh;
  runMesh?: Mesh;
  materials: Material[];
  t: number;
  /** The weapon triangle per frame of the idle and the running animation (decision 353). */
  weaponIdle?: Float32Array[];
  weaponRun?: Float32Array[];
  weapon?: { code: string; mesh: Mesh };
  /** Decision 416: the model seen through walls (the same geometry, an outline material). */
  sils: Mesh[];
  silMat: MeshBasicMaterial;
}

interface WeaponModel {
  model: Model;
  materials: Material[];
  scale: number;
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
  private readonly ringGeo = new RingGeometry(RADIUS + 6, RADIUS + 13, 32).rotateX(-Math.PI / 2);
  /** Static level meshes the chase camera must not go through (decision 416). */
  private readonly walls: Mesh[] = [];
  private readonly ray = new Raycaster();
  private wallAt = 0;
  private wallDist = Infinity;
  /** Outlines of the figures behind walls (decision 416), switched in the view's settings. */
  private silhouettes = true;
  /** Powerups of each player now (decision 420), by `Dot.key`. */
  private powerups: ReadonlyMap<string, number> = new Map();
  /** Decision 416: the one to look at instead of the target for a moment (the killer). */
  focus = '';
  /** Shots with the look of UT's weapons, explosions (decision 355). */
  private readonly effects: Effects3D;
  /** Movers (decision 349): their brush in a group moved from where the game starts it. */
  private readonly movers: { name: string; group: Group; baseInv: Matrix4 }[] = [];
  private readonly moverMatrix = new Matrix4();
  private mode: CamMode = 'auto';
  private target = '';
  private readonly camGoal = new Vector3();
  private readonly lookGoal = new Vector3();
  private readonly look = new Vector3();
  private first = true;
  private disposed = false;
  /** Entrant id of side a (red); the other side is blue. */
  sideA = '';
  /** Neuro Brawl (decision 399): a colour per side (entrant) of a free for all. */
  palette: ReadonlyMap<string, string> | null = null;
  /** Players' UT models (decision 344); without it they stay figures. */
  modelSource?: ModelSource;
  /** A team game: the models wear their team's colours. */
  teamGame = false;
  /** Weapons in the hand (decision 353); without it none are drawn. */
  weaponSource?: (code: string) => Promise<WeaponParts | null>;
  /** Monsters' models (decision 354); without it they stay balls. */
  /** A monster's model by its look (`Dot.look`, else its class). */
  monsterSource?: (look: string) => Promise<MonsterParts | null>;
  /** UT's gib meshes (decision 382); without it a death bursts into chunks. */
  gibSource?: (name: string) => Promise<GibParts | null>;
  /** Deaths and hits (decision 382). */
  private readonly gore: Gore3D;
  /** The map's items (decision 389) and their states for the next frame (null: all there). */
  private pickups?: Pickups3D;
  private itemStates: ItemStates | null = null;
  private itemT = 0;
  /** First person weapons (decision 363): the source, per letter once loaded, the one shown. */
  viewSource?: (code: string) => Promise<ViewParts | null>;
  private readonly views = new Map<string, Promise<ViewModel | null>>();
  private readonly loadedViews = new Map<string, ViewModel | null>();
  private readonly viewScene = new Scene();
  private readonly viewCam = new PerspectiveCamera(90, 1, 0.5, 2000);
  private view?: { code: string; mesh: Mesh };
  private bobTime = 0;
  private kick = 0;
  private fireT = 0;
  private readonly weapons = new Map<string, Promise<WeaponModel | null>>();
  private readonly loadedWeapons = new Map<string, WeaponModel | null>();
  /** A matrix for the weapon in the hand (reused). */
  private readonly weaponMatrix = new Matrix4();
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
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.scene.background = new Color(colors.sky);
    this.scene.add(new AmbientLight(0xffffff, 1.6));
    // the first person weapon's own light (decision 363)
    this.viewScene.add(new AmbientLight(0xffffff, 1.5));
    const key = new DirectionalLight(0xffffff, 1.1);
    key.position.set(-1, 2, 1);
    this.viewScene.add(key);
    const sun = new DirectionalLight(0xffffff, 1.4);
    sun.position.set(0.35, 1, 0.2);
    this.scene.add(sun);
    this.effects = new Effects3D(this.scene);
    this.gore = new Gore3D(
      this.scene,
      { hit: colors.hit, hitBig: colors.hitBig, ink: colors.ink, font: colors.display },
      (name) => this.gibSource?.(name) ?? Promise.resolve(null),
      (flags, url) => this.skinMaterial(flags, url),
    );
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

  /**
   * The map's items (decision 389), with UT's pickup meshes from `source` (none: shapes in the
   * item colours).
   */
  setItems(
    items: readonly MapItem[],
    source?: (name: string) => Promise<PickupParts | null>,
  ): void {
    this.pickups?.dispose();
    this.pickups = new Pickups3D(
      this.scene,
      items,
      {
        item: this.colors.item,
        power: this.colors.power,
        ink: this.colors.ink,
        font: this.colors.display,
      },
      source,
      (flags, url) => this.skinMaterial(flags, url),
    );
  }

  /** The items' states for the frames from now (`t` ms of their timeline; null: all there). */
  setItemStates(states: ItemStates | null, t: number): void {
    this.itemStates = states;
    this.itemT = t;
  }

  /** A player (monster) died there (decision 382): gibs and blood. */
  death(x: number, y: number, z: number, monster: boolean, boss: boolean): void {
    this.gore.death(x, y, z, monster, boss);
  }

  /** A hit (decision 382): its number over the head. */
  hit(x: number, y: number, z: number, amount: number, lean: number, now: number): void {
    this.gore.hit(x, y, z, amount, lean, now);
  }

  /** Camera mode and (auto, follow, ego) the player to look at (`Dot.key`). */
  setCamera(mode: CamMode, target = ''): void {
    if (mode === 'free' && this.mode !== 'free') {
      // decision 416: the free camera starts from above the spot it looked at, not at the floor
      this.camera.position.set(this.look.x, this.look.y + OVER_UP, this.look.z + OVER_BACK);
      this.controls.target.copy(this.look);
      this.controls.update();
    }
    this.mode = mode;
    this.controls.enabled = mode === 'free';
    if (target) this.target = target;
  }

  /** Outlines of the figures behind walls on or off (decision 416). */
  setSilhouettes(on: boolean): void {
    this.silhouettes = on;
  }

  /** Each player's powerups now (decision 420): bits as the live state's, by `Dot.key`. */
  setPowerups(p: ReadonlyMap<string, number>): void {
    this.powerups = p;
  }

  /**
   * Where a point (Unreal units) is on the canvas now (CSS pixels), null behind the camera
   * (decision 414: the names and bars are drawn over the canvas in a fixed size).
   */
  project(x: number, y: number, z: number): { x: number; y: number; dist: number } | null {
    const v = this.pv.set(...toThree(x, y, z));
    const dist = v.distanceTo(this.camera.position);
    v.project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    const c = this.renderer.domElement;
    return { x: ((v.x + 1) / 2) * c.clientWidth, y: ((1 - v.y) / 2) * c.clientHeight, dist };
  }

  /** Whether a wall of the level is between the camera and a point (Unreal units). */
  hidden(x: number, y: number, z: number): boolean {
    this.pv.set(...toThree(x, y, z));
    const d = this.pv.distanceTo(this.camera.position);
    this.ray.set(this.camera.position, this.pv.sub(this.camera.position).normalize());
    this.ray.far = d - 20;
    return this.ray.intersectObjects(this.walls, false).length > 0;
  }

  /** The player or monster under a point of the canvas (-1..1 each way), '' none (decision 416). */
  pick(nx: number, ny: number): string {
    this.ray.setFromCamera(new Vector2(nx, ny), this.camera);
    this.ray.far = Infinity;
    const groups = [...this.figures.values()].filter((f) => f.group.visible).map((f) => f.group);
    for (const hit of this.ray.intersectObjects(groups, true)) {
      let o: Object3D | null = hit.object;
      while (o && !o.userData['key']) o = o.parent;
      if (o) return o.userData['key'] as string;
    }
    return '';
  }

  /** Where the camera is and where it looks on the map (Unreal units, decision 420: minimap). */
  get camView(): { x: number; y: number; angle: number } {
    const p = this.camera.position;
    this.camera.getWorldDirection(this.pv);
    // three (x, y, z) → Unreal (x, z, y)
    return { x: p.x, y: p.z, angle: Math.atan2(this.pv.z, this.pv.x) };
  }

  /** The player the camera follows now ('' none). */
  get following(): string {
    return this.target;
  }

  private readonly pv = new Vector3();

  resize(w: number, h: number): void {
    if (!w || !h) return;
    const c = this.renderer.domElement;
    if (c.clientWidth === w && c.clientHeight === h && this.camera.aspect === w / h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Moves the figures to `dots` and draws a frame. */
  render(
    dots: readonly Dot[],
    now: number,
    dt: number,
    shots: readonly Shot[] = [],
    booms: readonly { k: string; x: number; y: number; z: number; age: number }[] = [],
    beams: readonly { beam: Beam; age: number }[] = [],
  ): void {
    for (const d of dots) {
      const f = this.figure(d);
      f.seen = now;
      f.group.visible = true;
      this.place(f, d, dt);
    }
    this.effects.frame(dots, shots, booms, now, dt, beams);
    this.gore.frame(now, dt);
    this.pickups?.frame(this.itemStates, this.itemT, dt);
    for (const [k, f] of this.figures) {
      if (f.seen === now) continue;
      // dead or gone: hidden, and dropped only after a while (a respawn takes it again)
      f.group.visible = false;
      if (now - f.seen > FIGURE_KEEP_MS) this.dropFigure(k, f);
    }
    this.stats.figures = this.figures.size;
    this.aim(dots, now, dt);
    this.renderer.render(this.scene, this.camera);
    this.drawView(dots, dt);
  }

  /**
   * The weapon in front of the eyes (decision 363), as UT draws it: in its own pass over the
   * world (never inside a wall), at UT's horizontal view of 90°, `PlayerViewOffset` from the
   * eye, `PlayerViewScale`; bobbing with the speed like `PlayerPawn.CheckBob`, the firing
   * animation while firing (else a small kick back).
   */
  private drawView(dots: readonly Dot[], dt: number): void {
    const d =
      this.mode === 'ego' ? dots.find((x) => x.key === this.target && !x.monster) : undefined;
    const code = d?.weapon ?? '';
    const vm = d && code && this.viewSource ? this.viewModel(code) : undefined;
    if (!d || !vm) {
      if (this.view) this.view.mesh.visible = false;
      return;
    }
    if (this.view?.code !== code) {
      if (this.view) this.viewScene.remove(this.view.mesh);
      const mesh = new Mesh(vm.still.geometry, vm.materials);
      mesh.scale.setScalar(vm.scale);
      // its geometry changes with the animation: not culled by an old bounding sphere
      mesh.frustumCulled = false;
      this.viewScene.add(mesh);
      this.view = { code, mesh };
    }
    const mesh = this.view.mesh;
    mesh.visible = true;
    const speed = d.speed ?? 0;
    this.bobTime += speed < 10 ? 0.2 * dt : dt * (0.3 + 0.7 * Math.min(1, speed / 400));
    const bob = BOB * BOB_SWAY * Math.max(speed, 30);
    const by = 0.65 * bob * Math.sin(6 * this.bobTime);
    const bz = bob * Math.sin(12 * this.bobTime);
    const fire = d.firing && vm.fire ? vm.fire : undefined;
    const model = fire ?? vm.still;
    if (mesh.geometry !== model.geometry) mesh.geometry = model.geometry;
    if (fire) {
      this.fireT += dt;
      fire.pose(this.fireT);
    } else this.fireT = 0;
    this.kick =
      d.firing && !fire ? Math.min(1, this.kick + dt * 10) : Math.max(0, this.kick - dt * 4);
    // UE (forward, right, up) → the camera's space (x right, y up, -z forward); right-handed
    const [fwd, right, up] = vm.offset;
    mesh.position.set(-right + by, up + bz + this.kick * 0.3, -(fwd - this.kick * 1.2));
    const c = this.renderer.domElement;
    const aspect = c.clientWidth / Math.max(1, c.clientHeight) || 1;
    const fov = (2 * Math.atan(1 / aspect) * 180) / Math.PI;
    if (this.viewCam.aspect !== aspect || this.viewCam.fov !== fov) {
      this.viewCam.aspect = aspect;
      this.viewCam.fov = fov;
      this.viewCam.updateProjectionMatrix();
    }
    this.renderer.autoClear = false;
    this.renderer.clearDepth();
    this.renderer.render(this.viewScene, this.viewCam);
    this.renderer.autoClear = true;
  }

  /** A first person weapon once it is loaded (undefined while it loads or without one). */
  private viewModel(code: string): ViewModel | undefined {
    let p = this.views.get(code);
    if (!p) {
      p = (this.viewSource?.(code) ?? Promise.resolve(null))
        .then((parts) => {
          if (!parts || this.disposed) return null;
          const still = new Model(parts.still);
          still.pose(0);
          const fire =
            parts.fire && parts.fire.materials.length === parts.still.materials.length
              ? new Model(parts.fire)
              : undefined;
          const materials = parts.still.materials.map((m) =>
            this.skinMaterial(m.flags, parts.slots[m.slot] ?? null),
          );
          return { still, fire, materials, scale: parts.scale, offset: parts.offset };
        })
        .catch(() => null);
      this.views.set(code, p);
      void p.then((v) => this.loadedViews.set(code, v));
    }
    return this.loadedViews.get(code) ?? undefined;
  }

  dispose(): void {
    this.disposed = true;
    for (const k of this.kits.values())
      if (typeof k === 'object') {
        k.idle.geometry.dispose();
        k.run?.geometry.dispose();
        for (const m of k.materials) m.dispose();
        k.silMat.dispose();
      }
    for (const w of this.loadedWeapons.values())
      if (w) {
        w.model.geometry.dispose();
        for (const m of w.materials) m.dispose();
      }
    for (const v of this.loadedViews.values())
      if (v) {
        v.still.geometry.dispose();
        v.fire?.geometry.dispose();
        for (const m of v.materials) m.dispose();
      }
    for (const t of this.skinTextures.values()) void t.then((x) => x?.dispose());
    this.controls.dispose();
    for (const [k, f] of [...this.figures]) this.dropFigure(k, f);
    for (const d of this.disposables) d.dispose();
    for (const g of [this.bodyGeo, this.visorGeo, this.flashGeo, this.ballGeo, this.ringGeo])
      g.dispose();
    this.effects.dispose();
    this.gore.dispose();
    this.pickups?.dispose();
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
      // the map's own light (decision 343); an even light is no longer offered (decision 414)
      geo.setAttribute('color', new BufferAttribute(b.light.map, 3));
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
      if (b.mover < 0 && (b.kind === 'solid' || b.kind === 'masked')) this.walls.push(mesh);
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

  // --- figures ----------------------------------------------------------------------------

  private colourOf(d: Dot): string {
    if (d.monster) return d.boss ? this.colors.boss : this.colors.monster;
    if (d.side === null) return this.colors.none;
    const own = this.palette?.get(d.side);
    if (own) return own;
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
    group.userData['key'] = d.key;
    let body: Mesh;
    if (d.monster) {
      body = new Mesh(this.ballGeo, mat);
      body.scale.setScalar(d.boss ? 60 : 30);
    } else body = new Mesh(this.bodyGeo, mat);
    group.add(body);
    // decision 416: drawn where something stands in front of it (the outline through walls)
    const silMat = new MeshBasicMaterial({
      color: colour,
      transparent: true,
      opacity: 0.42,
      depthFunc: GreaterDepth,
      depthWrite: false,
    });
    const sil = new Mesh(body.geometry, silMat);
    sil.scale.copy(body.scale);
    sil.renderOrder = 3;
    group.add(sil);
    // decision 414: a ring on the ground in its colour (models wear skins, not team colours)
    const ringMat = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.85 });
    const ring = new Mesh(this.ringGeo, ringMat);
    ring.position.y = -HALF_HEIGHT + 2;
    if (d.monster) ring.scale.setScalar(d.boss ? 2.4 : 1.4);
    group.add(ring);
    // decision 420: the glow of a powerup around the body
    const auraMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.3,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    const aura = new Mesh(this.bodyGeo, auraMat);
    aura.scale.setScalar(1.35);
    aura.visible = false;
    group.add(aura);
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
    const fig: Figure = {
      group,
      body,
      visor,
      flash,
      ring,
      sil,
      aura,
      colour,
      name: d.name,
      mats: [mat, flashMat, silMat, ringMat, auraMat],
      seen: 0,
      speed: 0,
    };
    this.scene.add(group);
    this.figures.set(d.key, fig);
    return fig;
  }

  /** Takes a figure out of the scene and frees what is its own (a model stays with its kit). */
  private dropFigure(key: string, f: Figure): void {
    this.scene.remove(f.group);
    for (const k of this.kits.values())
      if (typeof k === 'object' && k.holder.parent === f.group) {
        f.group.remove(k.holder);
        // a kit can be on one figure only: a monster class's model goes to the next one
        if (k.weapon) {
          k.holder.remove(k.weapon.mesh);
          k.weapon = undefined;
        }
      }
    for (const m of f.mats) m.dispose();
    this.figures.delete(key);
  }

  private place(f: Figure, d: Dot, dt: number): void {
    const [x, y, z] = toThree(d.x, d.y, d.z);
    f.group.position.set(x, y, z);
    // speed from the way since the frame before (monsters send no velocity), smoothed
    const at = performance.now();
    if (f.last && at > f.last.at) {
      const v = Math.hypot(d.x - f.last.x, d.y - f.last.y) / ((at - f.last.at) / 1000);
      f.speed += (Math.min(v, 2000) - f.speed) * Math.min(1, (at - f.last.at) / 250);
    }
    f.last = { x: d.x, y: d.y, at };
    this.animate(f, d, dt);
    // yaw: Unreal turns from +x towards +y (three: +z); the group's +x is its front
    f.group.rotation.y = -d.angle;
    f.visor.rotation.set(0, 0, -Math.PI / 2 + pitchOf(d));
    f.flash.visible = d.firing;
    f.sil.visible = this.silhouettes && f.body.visible;
    const pu = this.powerups.get(d.key) ?? 0;
    f.aura.visible = pu !== 0;
    if (pu) {
      const m = f.aura.material as MeshBasicMaterial;
      m.color.setHex(pu & PU_AMP ? 0x9b6bff : pu & PU_BELT ? 0xf5c75e : 0xdfe6f2);
      m.opacity = pu & PU_INVIS && !(pu & (PU_AMP | PU_BELT)) ? 0.16 : 0.3;
    }
    // through one's eyes: one's own figure would block the view
    if (this.mode === 'ego' && d.key === this.target) f.group.visible = false;
  }

  // --- models (decision 344) -------------------------------------------------------------

  private kitKey(d: Dot): string {
    // monsters: one model per class and figure (a kit can be on one figure only)
    if (d.monster) return `m|${d.look ?? d.name.toLowerCase()}|${d.key}`;
    const team = this.teamGame ? (d.side === this.sideA ? 0 : 1) : null;
    return `${d.name.toLowerCase()}|${team ?? ''}`;
  }

  /** The player's (monster's) model on the figure (loaded once), running or standing. */
  private animate(f: Figure, d: Dot, dt: number): void {
    if (d.monster ? !this.monsterSource : !this.modelSource) return;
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
    const running = !!kit.run && (d.speed ?? f.speed) > RUN_SPEED;
    kit.idleMesh.visible = !running;
    if (kit.runMesh) kit.runMesh.visible = running;
    kit.sils[0]!.visible = this.silhouettes && !running;
    if (kit.sils[1]) kit.sils[1].visible = this.silhouettes && running;
    if (kit.silMat.color.getStyle() !== f.colour) kit.silMat.color.set(f.colour);
    const model = running ? kit.run! : kit.idle;
    model.pose(kit.t);
    if (!d.monster) this.holdWeapon(kit, d, model, running ? kit.weaponRun : kit.weaponIdle);
  }

  /**
   * The weapon in the hand (decision 353), placed as UT places it: on the model's weapon
   * triangle (v0, v1, v2 of this frame, blended like the model): X along v0→v1, Y across the
   * triangle, Z = X × Y, the middle of v0 and v2 the origin; the weapon's own mesh in that frame
   * at its third person scale. Done in UE's axes and turned into three's.
   */
  private holdWeapon(kit: Kit, d: Dot, model: Model, tri?: Float32Array[]): void {
    const code = d.weapon ?? '';
    if (kit.weapon && kit.weapon.code !== code) {
      kit.holder.remove(kit.weapon.mesh);
      kit.weapon = undefined;
    }
    if (!tri?.length || !code || !this.weaponSource) return;
    if (!kit.weapon) {
      const w = this.weaponModel(code);
      if (!w) return;
      const mesh = new Mesh(w.model.geometry, w.materials);
      mesh.matrixAutoUpdate = false;
      mesh.scale.setScalar(w.scale);
      kit.weapon = { code, mesh };
      kit.holder.add(mesh);
    }
    const count = tri.length;
    const at = count > 1 ? (kit.t * model.rate) % count : 0;
    const f0 = Math.floor(at);
    const k = at - f0;
    const A = tri[f0]!;
    const B = tri[(f0 + 1) % count]!;
    // three (x, y, z) → UE (-z, x, y)
    const ue = (i: number): [number, number, number] => {
      const v = (j: number) => A[i * 3 + j]! + (B[i * 3 + j]! - A[i * 3 + j]!) * k;
      return [-v(2), v(0), v(1)];
    };
    const v0 = ue(0);
    const v1 = ue(1);
    const v2 = ue(2);
    const X = norm(sub(v1, v0));
    const Y = norm(cross(X, sub(v2, v0)));
    const Z = norm(cross(X, Y));
    const o: [number, number, number] = [
      (v0[0] + v2[0]) / 2,
      (v0[1] + v2[1]) / 2,
      (v0[2] + v2[2]) / 2,
    ];
    const s = kit.weapon.mesh.scale.x;
    // M (UE) maps the weapon's UE point w to o + s(X w.x + Y w.y + Z w.z); in three's axes
    // (S: UE → three) the matrix is S M Sᵀ, the origin S o
    const col = (a: [number, number, number]) => [a[1] * s, a[2] * s, -a[0] * s];
    const cx = col(X);
    const cy = col(Y);
    const cz = col(Z);
    // columns of S M Sᵀ: three's x is UE's Y, y is UE's Z, z is -UE's X
    this.weaponMatrix.set(
      cy[0]!,
      cz[0]!,
      -cx[0]!,
      o[1],
      cy[1]!,
      cz[1]!,
      -cx[1]!,
      o[2],
      cy[2]!,
      cz[2]!,
      -cx[2]!,
      -o[0],
      0,
      0,
      0,
      1,
    );
    kit.weapon.mesh.matrix.copy(this.weaponMatrix);
    kit.weapon.mesh.matrixWorldNeedsUpdate = true;
  }

  /** A weapon's model once it is loaded (undefined while it loads or when there is none). */
  private weaponModel(code: string): WeaponModel | undefined {
    let p = this.weapons.get(code);
    if (!p) {
      p = (this.weaponSource?.(code) ?? Promise.resolve(null))
        .then((parts) => {
          if (!parts || this.disposed) return null;
          const model = new Model(parts.mesh);
          model.pose(0);
          const materials = parts.mesh.materials.map((m) =>
            this.skinMaterial(m.flags, parts.slots[m.slot] ?? null),
          );
          return { model, materials, scale: parts.scale };
        })
        .catch(() => null);
      this.weapons.set(code, p);
      void p.then((w) => {
        this.loadedWeapons.set(code, w);
      });
    }
    return this.loadedWeapons.get(code) ?? undefined;
  }

  private async loadKit(key: string, d: Dot): Promise<void> {
    const team = this.teamGame ? (d.side === this.sideA ? 0 : 1) : null;
    const began = performance.now();
    let parts: (ModelParts & { scale?: number }) | null = null;
    try {
      parts =
        (d.monster
          ? await this.monsterSource?.(d.look ?? d.name)
          : await this.modelSource?.(d.name, team)) ?? null;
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
    // decision 416: the model through walls, drawn where something stands in front of it
    const silMat = new MeshBasicMaterial({
      transparent: true,
      opacity: 0.42,
      depthFunc: GreaterDepth,
      depthWrite: false,
    });
    const sils = [idle, ...(run ? [run] : [])].map((m) => {
      const o = new Mesh(m.geometry, silMat);
      o.renderOrder = 3;
      o.visible = false;
      holder.add(o);
      return o;
    });
    // monsters at their draw scale (decision 354)
    if (parts.scale && parts.scale !== 1) holder.scale.setScalar(parts.scale);
    const kit: Kit = {
      holder,
      idle,
      run,
      idleMesh,
      runMesh,
      materials,
      t: Math.random() * 2,
      sils,
      silMat,
    };
    // the weapon triangle of player meshes (decision 353)
    const tri = (m: MeshPreview | undefined) =>
      m?.weapon ? unpackFrames(m, m.weapon, 3) : undefined;
    kit.weaponIdle = tri(parts.idle);
    if (run) kit.weaponRun = tri(parts.run);
    this.kits.set(key, kit);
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
    if (this.mode === 'over') {
      // decision 416: from above and behind onto the middle of the action
      const act = dots.filter((d) => (!d.monster || d.boss) && (d.firing || !d.monster));
      const list = act.length ? act : dots;
      if (!list.length) return;
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const d of list) {
        sx += d.x;
        sy += d.y;
        sz += d.z;
      }
      const [x, y, z] = toThree(sx / list.length, sy / list.length, sz / list.length);
      this.camGoal.set(x, y + OVER_UP, z + OVER_BACK);
      this.lookGoal.set(x, y, z);
      const k = this.first ? 1 : 1 - Math.exp(-dt * 1.5);
      this.first = false;
      this.camera.position.lerp(this.camGoal, k);
      this.look.lerp(this.lookGoal, k);
      this.camera.lookAt(this.look);
      return;
    }
    const key = this.focus || this.target;
    const t = dots.find((d) => d.key === key && !d.monster) ?? dots.find((d) => d.key === key);
    if (!t) return;
    const [x, y, z] = toThree(t.x, t.y, t.z);
    const fx = Math.cos(t.angle);
    const fz = Math.sin(t.angle);
    if (this.mode === 'ego' && !this.focus) {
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
    // decision 416: the chase camera stays in front of walls between it and the one it follows
    const head = this.pv.set(x, y + 20, z);
    this.camGoal.set(x - fx * CHASE_BACK, y + CHASE_UP, z - fz * CHASE_BACK);
    if (now - this.wallAt > WALL_CHECK_MS) {
      this.wallAt = now;
      const dir = this.camGoal.clone().sub(head);
      const len = dir.length();
      this.ray.set(head, dir.normalize());
      this.ray.far = len;
      const hit = this.ray.intersectObjects(this.walls, false)[0];
      this.wallDist = hit ? Math.max(40, hit.distance - WALL_GAP) / len : 1;
    }
    if (this.wallDist < 1) this.camGoal.sub(head).multiplyScalar(this.wallDist).add(head);
    this.lookGoal.set(x, y + 20, z);
    const k = this.first ? 1 : 1 - Math.exp(-dt * 4);
    this.first = false;
    this.camera.position.lerp(this.camGoal, k);
    this.look.lerp(this.lookGoal, k);
    this.camera.lookAt(this.look);
  }
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const norm = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Pitch of a dot in radians (0-255 a turn, up positive; the upper half is looking down). */
function pitchOf(d: Dot): number {
  const p = d.pitch ?? 0;
  return ((p > 128 ? p - 256 : p) / 256) * Math.PI * 2;
}
