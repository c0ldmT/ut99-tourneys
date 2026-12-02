import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NormalBlending,
  Object3D,
  Quaternion,
  type Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { toThree } from './live-3d-geometry';
import type { Dot, Shot } from './live-map';
import { singleShot, type Beam } from './live-beams';

/**
 * Shots of the live map with the look of UT's weapons (decision 355), instead of one beam and
 * one ball for all: the shock rifle's violet beam and ball, the pulse gun's green lightning and
 * plasma, yellow tracers of minigun and enforcer, the sniper's thin trace, rockets and grenades
 * with smoke, glowing flak, spinning ripper blades, green goo, the redeemer's missile; and the
 * explosions where a rocket, grenade, slug, ball or goo ended (a shock ball hit by a beam: the
 * combo). Simulated from what the mod sends (weapon, aim, projectiles with their velocity): no
 * sound, no decals. The colours are UT's effect colours, not the website's (not tokens).
 */

/** Effect colours by weapon/projectile letter (`SHOT_CODES`). */
export const FX_COLOUR: Record<string, number> = {
  s: 0x9b6bff, // shock: violet
  n: 0xf3f0e0, // sniper: pale trace
  m: 0xffd34a, // minigun: yellow tracers
  e: 0xffe08a, // enforcer
  p: 0x56ff6a, // pulse: green
  d: 0xd8dee8, // ripper: silver
  f: 0xff9a2e, // flak: glowing orange
  k: 0xff7a1e, // flak slug
  r: 0xff8a3a, // rocket flame
  g: 0x5b6b3a, // grenade: olive
  b: 0x7cff3a, // bio: toxic green
  x: 0xfff2c0, // redeemer
  h: 0xb8d8ff, // impact hammer
  o: 0xffffff,
};

/** Explosion colour and size (Unreal units) by projectile letter; `c` the shock combo. */
export const FX_BOOM: Record<string, [number, number, number]> = {
  // colour, radius, duration (s)
  r: [0xffa040, 120, 0.6],
  g: [0xffa040, 120, 0.6],
  k: [0xffb050, 140, 0.6],
  s: [0x9b6bff, 70, 0.4],
  c: [0xa070ff, 260, 0.8],
  b: [0x7cff3a, 60, 0.5],
  x: [0xfff0c0, 900, 1.5],
};

/** An explosion on the timeline of the samples (ms) where a projectile ended. */
export interface Boom {
  k: string;
  x: number;
  y: number;
  z: number;
  at: number;
}

/** Hex colour as CSS (`rgb(…)`), for the 2D canvas. */
export function css(c: number, alpha = 1): string {
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  return alpha >= 1 ? `rgb(${r},${g},${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;
}

/**
 * The projectiles of `before` (`dt` seconds earlier) that have no successor in `after` (same
 * letter, near where it would have flown): they hit something. Only those that explode; a
 * shock ball near a shock beam's hit point is the combo (`c`).
 */
export function ended(
  before: readonly Shot[],
  after: readonly Shot[],
  dt: number,
  dots: readonly Dot[],
): { k: string; x: number; y: number; z: number }[] {
  const out: { k: string; x: number; y: number; z: number }[] = [];
  const left = [...after];
  for (const p of before) {
    if (!FX_BOOM[p.k]) continue;
    const t = Math.min(0.6, Math.max(0, dt));
    const x = p.x + p.vx * t;
    const y = p.y + p.vy * t;
    const z = p.z + p.vz * t;
    const reach = 120 + Math.hypot(p.vx, p.vy, p.vz) * t * 0.6;
    const i = left.findIndex((q) => q.k === p.k && Math.hypot(q.x - x, q.y - y, q.z - z) < reach);
    if (i >= 0) {
      left.splice(i, 1);
      continue;
    }
    // where it ended: on its way, at most where it would be now
    let k = p.k;
    if (k === 's') {
      for (const d of dots)
        if (d.firing && d.weapon === 's' && d.hit && Math.hypot(d.hit.x - p.x, d.hit.y - p.y) < 260)
          k = 'c';
    }
    out.push({ k, x: p.x + p.vx * t * 0.5, y: p.y + p.vy * t * 0.5, z: p.z + p.vz * t * 0.5 });
  }
  return out;
}

/** Instant hit beams: how each weapon draws (width in units, tracer segments, jagged). */
export const BEAM_STYLE: Record<
  string,
  { w: number; glow: number; tracers: number; zig: boolean }
> = {
  s: { w: 3, glow: 10, tracers: 0, zig: false },
  n: { w: 0.8, glow: 0, tracers: 0, zig: false },
  m: { w: 1.2, glow: 0, tracers: 3, zig: false },
  e: { w: 0.8, glow: 0, tracers: 1, zig: false },
  p: { w: 1.6, glow: 6, tracers: 0, zig: true },
};

/** The default for an instant hit of another weapon. */
export const BEAM_PLAIN = { w: 1, glow: 0, tracers: 0, zig: false };

/** A soft round glow (white, fading out) for the sprites. */
function glowTexture(ring = false): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  if (ring) {
    g.addColorStop(0, css(0xffffff, 0));
    g.addColorStop(0.6, css(0xffffff, 0));
    g.addColorStop(0.8, css(0xffffff, 1));
    g.addColorStop(1, css(0xffffff, 0));
  } else {
    g.addColorStop(0, css(0xffffff, 1));
    g.addColorStop(0.35, css(0xffffff, 0.6));
    g.addColorStop(1, css(0xffffff, 0));
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}

interface Puff {
  x: number;
  y: number;
  z: number;
  born: number;
  life: number;
  size: number;
  colour: number;
}

/** Objects of one kind reused frame after frame (the unused ones hidden). */
class Pool<T extends Object3D> {
  private items: T[] = [];
  private used = 0;
  constructor(
    private readonly scene: Scene,
    private readonly make: () => T,
    private readonly max: number,
  ) {}
  begin(): void {
    this.used = 0;
  }
  take(): T | undefined {
    if (this.used >= this.max) return undefined;
    let o = this.items[this.used];
    if (!o) {
      o = this.make();
      this.items.push(o);
      this.scene.add(o);
    }
    this.used++;
    o.visible = true;
    return o;
  }
  end(): void {
    for (let i = this.used; i < this.items.length; i++) this.items[i]!.visible = false;
  }
  dispose(): void {
    for (const o of this.items) {
      this.scene.remove(o);
      const m = (o as unknown as { material?: Material | Material[] }).material;
      if (Array.isArray(m)) m.forEach((x) => x.dispose());
      else m?.dispose();
    }
    this.items = [];
  }
}

const UP = new Vector3(0, 1, 0);
const EYE = 21;

/** The effects of the 3D view (decision 355), drawn each frame from the dots and the shots. */
export class Effects3D {
  private readonly glow = glowTexture();
  private readonly ring = glowTexture(true);
  private readonly cyl = new CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);
  private readonly cone = new ConeGeometry(1, 1, 8).translate(0, 0.5, 0);
  private readonly ball = new SphereGeometry(1, 10, 8);
  private readonly disc = new CylinderGeometry(1, 1, 0.15, 12);
  private readonly geos: BufferGeometry[] = [this.cyl, this.cone, this.ball, this.disc];
  private readonly glows: Pool<Sprite>;
  private readonly rings: Pool<Sprite>;
  private readonly smoke: Pool<Sprite>;
  private readonly beams: Pool<Mesh>;
  private readonly solids: Pool<Mesh>;
  private readonly cones: Pool<Mesh>;
  private readonly discs: Pool<Mesh>;
  private puffs: Puff[] = [];
  private lastPuff = 0;
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly q = new Quaternion();
  private readonly colour = new Color();

  constructor(scene: Scene) {
    const sprite = (map: CanvasTexture, additive: boolean) => () =>
      new Sprite(
        new SpriteMaterial({
          map,
          transparent: true,
          depthWrite: false,
          blending: additive ? AdditiveBlending : NormalBlending,
        }),
      );
    this.glows = new Pool(scene, sprite(this.glow, true), 160);
    this.rings = new Pool(scene, sprite(this.ring, true), 24);
    this.smoke = new Pool(scene, sprite(this.glow, false), 220);
    const basic = (geo: BufferGeometry) => () =>
      new Mesh(
        geo,
        new MeshBasicMaterial({
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
        }),
      );
    this.beams = new Pool(scene, basic(this.cyl), 120);
    const lit = (geo: BufferGeometry) => () => new Mesh(geo, new MeshLambertMaterial());
    this.solids = new Pool(scene, lit(this.ball), 48);
    this.cones = new Pool(scene, lit(this.cone), 24);
    this.discs = new Pool(scene, lit(this.disc), 24);
  }

  /**
   * A frame: the steady beams of the firing dots (minigun, enforcer, pulse), single shots
   * (decision 414: shock and sniper rifle, `age` 0..1 of their life), the projectiles, the
   * explosions (`age` s each).
   */
  frame(
    dots: readonly Dot[],
    shots: readonly Shot[],
    booms: readonly { k: string; x: number; y: number; z: number; age: number }[],
    now: number,
    dt: number,
    beams: readonly { beam: Beam; age: number }[] = [],
  ): void {
    const pools = [
      this.glows,
      this.rings,
      this.smoke,
      this.beams,
      this.solids,
      this.cones,
      this.discs,
    ];
    for (const p of pools) p.begin();
    for (const d of dots)
      if (d.firing && d.hit && !d.monster && !singleShot(d.weapon))
        this.beam(d.x, d.y, d.z, d.hit, d.weapon ?? '', now, 1);
    for (const { beam: b, age } of beams)
      this.beam(b.from.x, b.from.y, b.from.z, b.to, b.w, now, 1 - age);
    const puff = now - this.lastPuff > 45;
    if (puff) this.lastPuff = now;
    for (const p of shots) this.projectile(p, now, puff);
    for (const e of booms) this.boom(e);
    this.drawSmoke(now, dt);
    for (const p of pools) p.end();
  }

  private glowAt(x: number, y: number, z: number, size: number, colour: number, opacity = 1) {
    const s = this.glows.take();
    if (!s) return;
    s.position.set(...toThree(x, y, z));
    s.scale.set(size, size, 1);
    const m = s.material;
    m.color.setHex(colour);
    m.opacity = opacity;
  }

  /** A segment from a to b (three's axes) as a thin additive cylinder. */
  private segment(a: Vector3, b: Vector3, width: number, colour: number, opacity: number) {
    const m = this.beams.take();
    if (!m) return;
    const len = a.distanceTo(b);
    if (len < 0.5) return void (m.visible = false);
    m.position.copy(a);
    this.b.copy(b).sub(a).divideScalar(len);
    m.quaternion.setFromUnitVectors(UP, this.b);
    m.scale.set(width, len, width);
    const mat = m.material as MeshBasicMaterial;
    mat.color.setHex(colour);
    mat.opacity = opacity;
  }

  /**
   * A beam from the eyes of one standing at x, y, z to `hit`; `life` 1 new, fading to 0 (single
   * shots, decision 414: no flicker, they fade out).
   */
  private beam(
    x: number,
    y: number,
    z: number,
    hit: { x: number; y: number; z: number },
    w: string,
    now: number,
    life: number,
  ): void {
    const st = BEAM_STYLE[w] ?? BEAM_PLAIN;
    const colour = FX_COLOUR[w] ?? FX_COLOUR['o']!;
    const from = new Vector3(...toThree(x, y, z + EYE));
    const to = new Vector3(...toThree(hit.x, hit.y, hit.z));
    const flicker = singleShot(w) ? life : 0.55 + 0.45 * Math.abs(Math.sin(now / 37));
    if (st.zig) {
      // the pulse gun's beam: a jagged line, new every frame
      const n = 10;
      let prev = from.clone();
      for (let i = 1; i <= n; i++) {
        const p = from.clone().lerp(to, i / n);
        if (i < n)
          p.add(
            new Vector3(
              (Math.random() - 0.5) * 14,
              (Math.random() - 0.5) * 14,
              (Math.random() - 0.5) * 14,
            ),
          );
        this.segment(prev, p, st.w, colour, 0.9);
        this.segment(prev, p, st.glow, colour, 0.18);
        prev = p;
      }
      this.glowAt(hit.x, hit.y, hit.z, 40, colour, 0.9);
      return;
    }
    if (st.tracers) {
      // tracers flying along the way (minigun, enforcer)
      const len = from.distanceTo(to);
      for (let i = 0; i < st.tracers; i++) {
        const t0 = ((now / 220 + i / st.tracers) % 1) * Math.max(0, len - 60);
        const a = from.clone().lerp(to, t0 / Math.max(1, len));
        const b = from.clone().lerp(to, Math.min(1, (t0 + 60) / Math.max(1, len)));
        this.segment(a, b, st.w * 1.5, colour, 0.95);
      }
      this.segment(from, to, st.w * 0.5, colour, 0.15);
      this.glowAt(hit.x, hit.y, hit.z, 14, colour, flicker);
      return;
    }
    this.segment(from, to, st.w, 0xffffff, 0.9 * flicker);
    if (st.glow) this.segment(from, to, st.glow, colour, 0.35 * flicker);
    else this.segment(from, to, st.w * 2.5, colour, 0.3 * flicker);
    this.glowAt(hit.x, hit.y, hit.z, w === 's' ? 60 : 18, colour, flicker);
    if (w === 's') {
      // the shock rifle's ring where the beam hits
      const r = this.rings.take();
      if (r) {
        r.position.copy(to);
        const s = singleShot(w) ? 30 + 50 * (1 - life) : 40 + ((now / 4) % 40);
        r.scale.set(s, s, 1);
        r.material.color.setHex(colour);
        r.material.opacity = 0.8 * flicker;
      }
    }
  }

  private orient(m: Mesh, p: Shot, length: number, width: number) {
    this.a.set(...toThree(p.x, p.y, p.z));
    this.b.set(...toThree(p.vx, p.vy, p.vz));
    const speed = this.b.length();
    if (speed > 1) {
      this.b.divideScalar(speed);
      this.q.setFromUnitVectors(UP, this.b);
      m.quaternion.copy(this.q);
      // the tip in front (the mesh starts at its base)
      this.a.addScaledVector(this.b, -length / 2);
    }
    m.position.copy(this.a);
    m.scale.set(width, length, width);
  }

  private projectile(p: Shot, now: number, puff: boolean): void {
    const colour = FX_COLOUR[p.k] ?? FX_COLOUR['o']!;
    const solid = (pool: Pool<Mesh>, c: number) => {
      const m = pool.take();
      if (m) (m.material as MeshLambertMaterial).color.setHex(c);
      return m;
    };
    switch (p.k) {
      case 'r':
      case 'x': {
        // rocket / redeemer: a body along its flight, the flame behind, smoke
        const big = p.k === 'x';
        const m = solid(this.cones, big ? 0xd8d8d0 : 0x9aa0a8);
        if (m) this.orient(m, p, big ? 70 : 26, big ? 9 : 4);
        const back = this.behind(p, big ? 40 : 16);
        this.glowAt(back[0], back[1], back[2], big ? 70 : 28, colour, 0.95);
        if (puff) this.addPuff(back, big ? 50 : 22, 0x8a8a8a, big ? 1.6 : 0.9);
        return;
      }
      case 'g': {
        const m = solid(this.solids, colour);
        if (m) {
          m.position.set(...toThree(p.x, p.y, p.z));
          m.scale.setScalar(5);
        }
        if (puff) this.addPuff([p.x, p.y, p.z], 14, 0x9a9a9a, 0.7);
        return;
      }
      case 'd': {
        // ripper blade: a spinning disc
        const m = solid(this.discs, colour);
        if (m) {
          m.position.set(...toThree(p.x, p.y, p.z));
          m.scale.set(9, 9, 9);
          m.rotation.set(0, now / 30, 0);
        }
        return;
      }
      case 'b': {
        const m = solid(this.solids, colour);
        if (m) {
          m.position.set(...toThree(p.x, p.y, p.z));
          const wob = 1 + 0.15 * Math.sin(now / 60);
          m.scale.set(6 * wob, 6 / wob, 6 * wob);
        }
        this.glowAt(p.x, p.y, p.z, 20, colour, 0.5);
        return;
      }
      case 'k': {
        const m = solid(this.solids, 0x6a4a30);
        if (m) {
          m.position.set(...toThree(p.x, p.y, p.z));
          m.scale.setScalar(6);
        }
        this.glowAt(p.x, p.y, p.z, 30, colour, 0.9);
        if (puff) this.addPuff([p.x, p.y, p.z], 16, 0x8a8a8a, 0.8);
        return;
      }
      case 'f': {
        // flak chunk: a short glowing streak
        const t = this.behind(p, 14);
        this.glowAt(p.x, p.y, p.z, 12, colour, 1);
        this.glowAt(t[0], t[1], t[2], 8, colour, 0.5);
        return;
      }
      case 's': {
        // shock ball: a violet glow, pulsing, a white core
        const pulse = 1 + 0.15 * Math.sin(now / 50);
        this.glowAt(p.x, p.y, p.z, 46 * pulse, colour, 0.9);
        this.glowAt(p.x, p.y, p.z, 14, 0xffffff, 0.9);
        return;
      }
      case 'p':
        this.glowAt(p.x, p.y, p.z, 22, colour, 0.95);
        this.glowAt(p.x, p.y, p.z, 7, 0xffffff, 0.8);
        return;
      default:
        this.glowAt(p.x, p.y, p.z, 10, colour, 0.8);
    }
  }

  /** A point `back` units behind a projectile (against its flight). */
  private behind(p: Shot, back: number): [number, number, number] {
    const v = Math.hypot(p.vx, p.vy, p.vz) || 1;
    return [p.x - (p.vx / v) * back, p.y - (p.vy / v) * back, p.z - (p.vz / v) * back];
  }

  private addPuff(at: [number, number, number], size: number, colour: number, life: number) {
    if (this.puffs.length > 200) this.puffs.shift();
    this.puffs.push({ x: at[0], y: at[1], z: at[2], born: performance.now(), life, size, colour });
  }

  private drawSmoke(now: number, _dt: number): void {
    const t = performance.now();
    this.puffs = this.puffs.filter((p) => (t - p.born) / 1000 < p.life);
    for (const p of this.puffs) {
      const age = (t - p.born) / 1000 / p.life;
      const s = this.smoke.take();
      if (!s) break;
      s.position.set(...toThree(p.x, p.y, p.z + age * 20));
      const size = p.size * (1 + age * 1.5);
      s.scale.set(size, size, 1);
      s.material.color.setHex(p.colour);
      s.material.opacity = 0.35 * (1 - age);
    }
    void now;
  }

  private boom(e: { k: string; x: number; y: number; z: number; age: number }): void {
    const spec = FX_BOOM[e.k];
    if (!spec) return;
    const [colour, radius, life] = spec;
    const t = e.age / life;
    if (t < 0 || t >= 1) return;
    this.glowAt(e.x, e.y, e.z, radius * (0.6 + t * 1.2), colour, 1 - t);
    this.glowAt(e.x, e.y, e.z, radius * 0.4 * (1 - t), 0xffffff, 1 - t);
    if (e.k === 's' || e.k === 'c' || e.k === 'x') {
      const r = this.rings.take();
      if (r) {
        r.position.set(...toThree(e.x, e.y, e.z));
        const s = radius * (0.5 + t * 2);
        r.scale.set(s, s, 1);
        this.colour.setHex(colour);
        r.material.color.copy(this.colour);
        r.material.opacity = 1 - t;
      }
    }
  }

  dispose(): void {
    for (const p of [
      this.glows,
      this.rings,
      this.smoke,
      this.beams,
      this.solids,
      this.cones,
      this.discs,
    ])
      p.dispose();
    for (const g of this.geos) g.dispose();
    this.glow.dispose();
    this.ring.dispose();
  }
}
