import {
  type BufferGeometry,
  CanvasTexture,
  DodecahedronGeometry,
  DoubleSide,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  type Scene,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
} from 'three';
import { toThree } from './live-3d-geometry';
import { fade, HIT_MS } from './live-fx';
import { Model } from './look-render';
import type { MeshPreview } from './types';

/**
 * Deaths and hits in 3D (decision 382): a dying player bursts like a gibbed carcass in UT - its
 * body parts (UT's gib meshes when the server has them, else dark chunks) fly off, bounce and
 * lie a few seconds, blood sprays and a pool stays on the floor; hits rise as numbers over the
 * head and fade. Blood is UT's red, not a website colour (like the weapon effects).
 */

/** UT's gib meshes of a player (`UTHumanCarcass` chunks), by package name. */
export const GIB_MESHES = [
  'Botpack.malearmm',
  'Botpack.malearmm',
  'Botpack.ThighUTM',
  'Botpack.ThighUTM',
  'UnrealShare.PHeartM',
  'UnrealShare.LiverM',
  'UnrealShare.stomachM',
];

/** A gib mesh with its textures per slot. */
export interface GibParts {
  mesh: MeshPreview;
  slots: (string | null)[];
}

const BLOOD = 0x8a0a0a;
const BLOOD_DARK = 0x4e0505;
/** Unreal units a second² (UT's default zone gravity). */
const GRAVITY = 950;
/** The pawn's half height: dots are its middle, the floor is this far below. */
const HALF_HEIGHT = 39;
const GIB_LIFE = 6;
const POOL_LIFE = 9;
const SPRAY_LIFE = 0.9;

interface Piece {
  obj: Mesh | Sprite;
  vx: number;
  vy: number;
  vz: number;
  /** Unreal coordinates (z up). */
  x: number;
  y: number;
  z: number;
  floor: number;
  spin: [number, number, number];
  age: number;
  life: number;
  kind: 'gib' | 'drop';
  size: number;
}

interface Pool {
  mesh: Mesh;
  age: number;
  size: number;
}

interface Number3 {
  sprite: Sprite;
  born: number;
  y0: number;
}

export class Gore3D {
  private readonly chunkGeo = new DodecahedronGeometry(1, 0);
  private readonly planeGeo = new PlaneGeometry(1, 1);
  private readonly dropTex = blotTexture(false);
  private readonly poolTex = blotTexture(true);
  private readonly chunkMat = new MeshLambertMaterial({ color: BLOOD_DARK });
  private pieces: Piece[] = [];
  private pools: Pool[] = [];
  private numbers: Number3[] = [];
  private readonly numberTex = new Map<string, CanvasTexture>();
  private gibs?: Promise<{ geo: BufferGeometry; mats: Material[] }[]>;
  private loadedGibs: { geo: BufferGeometry; mats: Material[] }[] = [];

  constructor(
    private readonly scene: Scene,
    private readonly colours: { hit: string; hitBig: string; ink: string; font: string },
    /** UT's gib meshes (none: chunks), and the material of a mesh skin. */
    private readonly source?: (name: string) => Promise<GibParts | null>,
    private readonly material?: (flags: number, url: string | null) => Material,
  ) {}

  /** A player (monster) died at x, y, z (Unreal units, its middle). */
  death(x: number, y: number, z: number, monster: boolean, boss: boolean): void {
    this.loadGibs();
    const floor = z - HALF_HEIGHT * (boss ? 2 : 1);
    const scale = monster ? (boss ? 1.8 : 1.2) : 1;
    const gibs = monster ? [] : this.loadedGibs;
    const count = gibs.length ? gibs.length + 3 : 9;
    for (let i = 0; i < count; i++) {
      const g = gibs[i];
      const obj = g ? new Mesh(g.geo, g.mats) : new Mesh(this.chunkGeo, this.chunkMat);
      const size = g ? 1 : (5 + Math.random() * 6) * scale;
      obj.scale.setScalar(size);
      this.add(obj, x, y, z + 10, floor, 'gib', GIB_LIFE + Math.random() * 1.5, size, 260, 380);
    }
    // the spray: drops flung up and out
    for (let i = 0; i < 26; i++) {
      const s = new Sprite(
        new SpriteMaterial({
          map: this.dropTex,
          color: i % 3 ? BLOOD : BLOOD_DARK,
          transparent: true,
          depthWrite: false,
        }),
      );
      const size = (6 + Math.random() * 10) * scale;
      s.scale.set(size, size, 1);
      this.add(
        s,
        x,
        y,
        z + 8,
        floor,
        'drop',
        SPRAY_LIFE * (0.6 + Math.random() * 0.6),
        size,
        200,
        300,
      );
    }
    this.pool(x, y, floor, (70 + Math.random() * 40) * scale);
  }

  /** A hit: its number rises over the head (x, y, z the pawn's middle). */
  hit(x: number, y: number, z: number, amount: number, lean: number, now: number): void {
    const big = amount >= 50;
    const text = String(amount);
    const key = `${text}|${big ? 1 : 0}`;
    let tex = this.numberTex.get(key);
    if (!tex) {
      tex = numberTexture(text, big ? this.colours.hitBig : this.colours.hit, this.colours);
      if (this.numberTex.size > 300) this.clearNumbers();
      this.numberTex.set(key, tex);
    }
    const s = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    const w = big ? 64 : 48;
    s.scale.set(w, w / 2, 1);
    s.renderOrder = 3;
    // over the name label (which hangs HALF_HEIGHT + 34 over the middle)
    const [tx, ty, tz] = toThree(x + lean * 14, y, z + HALF_HEIGHT + 60);
    s.position.set(tx, ty, tz);
    this.scene.add(s);
    this.numbers.push({ sprite: s, born: now, y0: ty });
  }

  frame(now: number, dt: number): void {
    const step = Math.min(dt, 0.05);
    this.pieces = this.pieces.filter((p) => {
      p.age += step;
      if (p.age >= p.life) {
        this.drop(p.obj);
        return false;
      }
      if (p.z > p.floor || p.vz > 0) {
        p.vz -= GRAVITY * step;
        p.x += p.vx * step;
        p.y += p.vy * step;
        p.z += p.vz * step;
        p.obj.rotation.x += p.spin[0] * step;
        p.obj.rotation.y += p.spin[1] * step;
        p.obj.rotation.z += p.spin[2] * step;
        if (p.z <= p.floor) {
          p.z = p.floor;
          if (p.kind === 'drop') p.life = Math.min(p.life, p.age + 0.15);
          // a bounce, losing most of its speed; slow ones lie still
          p.vz = Math.abs(p.vz) > 120 ? -p.vz * 0.3 : 0;
          p.vx *= 0.45;
          p.vy *= 0.45;
          for (const k of [0, 1, 2] as const) p.spin[k] *= 0.4;
        }
      }
      p.obj.position.set(...toThree(p.x, p.y, p.z + (p.kind === 'gib' ? p.size * 0.6 : 0)));
      // gibs sink into the floor at the end, drops fade
      const left = p.life - p.age;
      if (p.kind === 'gib' && left < 1) p.obj.scale.setScalar(p.size * Math.max(0.05, left));
      if (p.kind === 'drop') (p.obj.material as SpriteMaterial).opacity = Math.min(1, left / 0.3);
      return true;
    });
    this.pools = this.pools.filter((q) => {
      q.age += step;
      const grow = Math.min(1, 0.35 + q.age / 0.6);
      q.mesh.scale.set(q.size * grow, q.size * grow, 1);
      (q.mesh.material as MeshBasicMaterial).opacity = 0.85 * Math.min(1, (POOL_LIFE - q.age) / 2);
      if (q.age < POOL_LIFE) return true;
      this.drop(q.mesh);
      return false;
    });
    this.numbers = this.numbers.filter((n) => {
      const age = now - n.born;
      if (age >= HIT_MS) {
        this.scene.remove(n.sprite);
        n.sprite.material.dispose();
        return false;
      }
      const t = age / HIT_MS;
      // quick rise that slows down, fading in the last half
      n.sprite.position.y = n.y0 + 46 * (1 - (1 - t) * (1 - t));
      n.sprite.material.opacity = fade(age, HIT_MS, 0.5);
      return true;
    });
  }

  dispose(): void {
    for (const p of this.pieces) this.drop(p.obj);
    for (const q of this.pools) this.drop(q.mesh);
    for (const n of this.numbers) {
      this.scene.remove(n.sprite);
      n.sprite.material.dispose();
    }
    this.pieces = [];
    this.pools = [];
    this.numbers = [];
    this.clearNumbers();
    this.chunkGeo.dispose();
    this.planeGeo.dispose();
    this.dropTex.dispose();
    this.poolTex.dispose();
    this.chunkMat.dispose();
    for (const g of this.loadedGibs) {
      g.geo.dispose();
      for (const m of g.mats) m.dispose();
    }
  }

  private clearNumbers(): void {
    for (const t of this.numberTex.values()) t.dispose();
    this.numberTex.clear();
  }

  private add(
    obj: Mesh | Sprite,
    x: number,
    y: number,
    z: number,
    floor: number,
    kind: 'gib' | 'drop',
    life: number,
    size: number,
    out: number,
    up: number,
  ): void {
    const a = Math.random() * Math.PI * 2;
    const v = out * (0.4 + Math.random() * 0.8);
    const spin = (): number => (Math.random() - 0.5) * 14;
    this.pieces.push({
      obj,
      x,
      y,
      z,
      floor,
      vx: Math.cos(a) * v,
      vy: Math.sin(a) * v,
      vz: up * (0.5 + Math.random() * 0.9),
      spin: [spin(), spin(), spin()],
      age: 0,
      life,
      kind,
      size,
    });
    obj.position.set(...toThree(x, y, z));
    this.scene.add(obj);
  }

  /** A pool of blood on the floor, growing a moment, fading at the end. */
  private pool(x: number, y: number, floor: number, size: number): void {
    const mesh = new Mesh(
      this.planeGeo,
      new MeshBasicMaterial({
        map: this.poolTex,
        color: BLOOD,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.rotation.z = Math.random() * Math.PI * 2;
    mesh.position.set(...toThree(x, y, floor + 1));
    mesh.scale.set(size * 0.35, size * 0.35, 1);
    this.scene.add(mesh);
    this.pools.push({ mesh, age: 0, size });
  }

  private drop(obj: Mesh | Sprite): void {
    this.scene.remove(obj);
    // shared geometry and textures stay; own materials go
    if (obj instanceof Sprite) obj.material.dispose();
    else if (obj.geometry === this.planeGeo) (obj.material as Material).dispose();
  }

  /** Loads UT's gib meshes once (the first death shows chunks until they are there). */
  private loadGibs(): void {
    if (this.gibs || !this.source || !this.material) return;
    const material = this.material;
    const source = this.source;
    const cache = new Map<string, Promise<{ geo: BufferGeometry; mats: Material[] } | null>>();
    const one = (name: string) => {
      let p = cache.get(name);
      if (!p) {
        p = source(name)
          .then((parts) => {
            if (!parts) return null;
            const model = new Model(parts.mesh);
            model.pose(0);
            const mats = parts.mesh.materials.map((m) =>
              material(m.flags, parts.slots[m.slot] ?? null),
            );
            return { geo: model.geometry, mats };
          })
          .catch(() => null);
        cache.set(name, p);
      }
      return p;
    };
    this.gibs = Promise.all(GIB_MESHES.map(one)).then((list) =>
      list.filter((x): x is { geo: BufferGeometry; mats: Material[] } => !!x),
    );
    void this.gibs.then((g) => {
      // the same mesh twice (two arms) shares geometry and materials
      this.loadedGibs = g;
    });
  }
}

/** A soft round blot (a drop) or a ragged pool, white: the material tints it. */
function blotTexture(ragged: boolean): CanvasTexture {
  const n = 64;
  const c = document.createElement('canvas');
  c.width = n;
  c.height = n;
  const ctx = c.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'white');
    g.addColorStop(0.7, 'white');
    g.addColorStop(1, 'transparent');
    ctx.globalAlpha = a;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  blob(n / 2, n / 2, ragged ? n * 0.3 : n / 2, 1);
  if (ragged)
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5;
      const d = n * (0.18 + Math.random() * 0.16);
      blob(
        n / 2 + Math.cos(a) * d,
        n / 2 + Math.sin(a) * d,
        n * (0.06 + Math.random() * 0.1),
        0.95,
      );
    }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

/** A hit number as UT's HUD would write it: bold, slanted, with a dark outline. */
function numberTexture(
  text: string,
  colour: string,
  c: { ink: string; font: string },
): CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 64;
  const ctx = cv.getContext('2d')!;
  ctx.font = `italic 800 46px ${c.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 9;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = c.ink;
  ctx.fillStyle = colour;
  ctx.strokeText(text, 64, 34);
  ctx.fillText(text, 64, 34);
  const t = new CanvasTexture(cv);
  t.colorSpace = SRGBColorSpace;
  return t;
}
