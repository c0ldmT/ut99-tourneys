import type { LevelPreview } from '@tourney/protocol';
import type { MoverPose } from './live-map';

export type { MoverPose } from './live-map';

/**
 * Live map in 3D (experimental, decision 342): the level's BSP polygons as triangle lists for
 * three.js, one batch per texture and kind, without three itself (testable). Unreal is
 * left-handed with Z up; three is right-handed with Y up: (x, y, z) → (x, z, y). Triangles are
 * wound so that their front faces where the surface's normal points (three culls back faces:
 * from outside a room one looks through its walls and ceiling into it).
 *
 * Texture coordinates stay in texels (u = (p - base) · tu + panU); the texture scales them by
 * its size once it is loaded (`repeat = 1 / size`), so the batches need no texture sizes.
 */

const PF_INVISIBLE = 0x1;
const PF_MASKED = 0x2;
const PF_TRANSLUCENT = 0x4;
const PF_MODULATED = 0x40;
const PF_FAKE_BACKDROP = 0x80;
const PF_PORTAL = 0x4000000;

export type BatchKind = 'solid' | 'masked' | 'translucent' | 'sky';

export interface Batch {
  /** Index into `level.textures`, -1 = none. */
  tex: number;
  kind: BatchKind;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  /**
   * Decision 343, light per vertex (rgb, multiplies the texture): `map` from the map's lights and
   * zone ambient (exposed so the typical floor is well lit), `even` a plain light from above.
   */
  light: { map: Float32Array; even: Float32Array };
  /** Decision 349: index into `level.movers` (its brush, at the mover's start), -1 = the level. */
  mover: number;
}

/** Index into `level.movers` per polygon of `level.polys` (-1: the level itself). */
export function moverOfPoly(level: LevelPreview, polyCount: number): Int16Array {
  const out = new Int16Array(polyCount).fill(-1);
  (level.movers ?? []).forEach((m, i) => {
    for (let k = m.first; k < m.first + m.count && k < polyCount; k++) out[k] = i;
  });
  return out;
}

type Light = NonNullable<LevelPreview['lights']>[number];

/** How bright the middle vertex of a map is after the exposure. */
const TARGET = 0.8;
/** No vertex darker than this (a map without lights stays visible). */
const FLOOR = 0.08;
/**
 * Above KNEE the light rolls off softly towards PEAK (decision 345): next to strong lights a map
 * like Grinder burnt out to white; UT's light maps also brighten a texture at most about twice.
 */
const KNEE = 0.9;
const PEAK = 1.3;

/** The soft roll-off above KNEE for the brightest channel, the colour kept. */
export function rollOff(rgb: [number, number, number]): [number, number, number] {
  const m = Math.max(rgb[0], rgb[1], rgb[2]);
  if (m <= KNEE) return rgb;
  const span = PEAK - KNEE;
  const k = (KNEE + span * (1 - Math.exp(-(m - KNEE) / span))) / m;
  return [rgb[0] * k, rgb[1] * k, rgb[2] * k];
}

/**
 * Light at a point with normal n (Unreal coordinates) like the engine without shadows: the
 * zone's ambient light plus every light within its radius, falling off with the square of the
 * distance, Lambert with a little wrap (no shadows: light passes walls here, in UT it does not).
 */
export function lightAt(
  lights: readonly Light[],
  ambient: readonly number[],
  p: readonly number[],
  n: readonly number[],
): [number, number, number] {
  let r = ambient[0] ?? 0;
  let g = ambient[1] ?? 0;
  let b = ambient[2] ?? 0;
  for (const l of lights) {
    const dx = l.x - p[0]!;
    const dy = l.y - p[1]!;
    const dz = l.z - p[2]!;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 >= l.r * l.r) continue;
    const d = Math.sqrt(d2) || 1;
    const lam = Math.max(0, ((dx * n[0]! + dy * n[1]! + dz * n[2]!) / d + 0.2) / 1.2);
    if (!lam) continue;
    let k = (1 - d2 / (l.r * l.r)) * lam * l.b * 2;
    if (l.dir && l.cone !== undefined) {
      const sp = -(dx * l.dir[0] + dy * l.dir[1] + dz * l.dir[2]) / d;
      if (sp < l.cone) continue;
      k *= Math.min(1, (sp - l.cone) / Math.max(0.05, 1 - l.cone) + 0.3);
    }
    r += l.c[0] * k;
    g += l.c[1] * k;
    b += l.c[2] * k;
  }
  return [r, g, b];
}

function bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

/** Unreal → three. */
export const toThree = (x: number, y: number, z: number): [number, number, number] => [x, z, y];

/**
 * A mover's pose as a three.js matrix (column-major, `Matrix4.fromArray`): Unreal's rotation
 * (yaw turns X towards Y, as the bridge's `rotationOf`) and location, in three's axes.
 */
export function poseMatrix(m: MoverPose): number[] {
  const a = (v: number) => (v / 65536) * 2 * Math.PI;
  const [sp, cp] = [Math.sin(a(m.p)), Math.cos(a(m.p))];
  const [sy, cy] = [Math.sin(a(m.yw)), Math.cos(a(m.yw))];
  const [sr, cr] = [Math.sin(a(m.r)), Math.cos(a(m.r))];
  // where the actor's X, Y and Z point in the world (Unreal)
  const X = [cp * cy, cp * sy, sp];
  const Y = [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp];
  const Z = [-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp];
  const t = (v: number[]) => [v[0]!, v[2]!, v[1]!];
  // three's x, y, z are Unreal's X, Z, Y
  const [c0, c1, c2] = [t(X), t(Z), t(Y)];
  return [...c0, 0, ...c1, 0, ...c2, 0, ...toThree(m.x, m.y, m.z), 1];
}

function kindOf(flags: number): BatchKind | null {
  if (flags & (PF_INVISIBLE | PF_PORTAL)) return null;
  if (flags & PF_FAKE_BACKDROP) return 'sky';
  if (flags & (PF_TRANSLUCENT | PF_MODULATED)) return 'translucent';
  if (flags & PF_MASKED) return 'masked';
  return 'solid';
}

export function levelBatches(level: LevelPreview): Batch[] {
  const pts = new Float32Array(bytes(level.points).buffer);
  const raw = new Uint32Array(bytes(level.polys).buffer);
  const acc = new Map<
    string,
    {
      tex: number;
      kind: BatchKind;
      mover: number;
      p: number[];
      n: number[];
      uv: number[];
      l: number[];
    }
  >();
  let polyCount = 0;
  for (let k = 0; k + 1 < raw.length; k += 2 + raw[k + 1]!) polyCount++;
  const moverOf = moverOfPoly(level, polyCount);
  const lights = level.lights ?? [];
  const zones = level.zones ?? [];
  const polyZones = level.polyZones ? bytes(level.polyZones) : undefined;
  const lit = lights.length > 0 || zones.some((z) => z[0] + z[1] + z[2] > 0);
  let poly = -1;
  for (let k = 0; k + 1 < raw.length;) {
    const s = level.surfs[raw[k]!];
    const n = raw[k + 1]!;
    const start = k + 2;
    k = start + n;
    poly++;
    if (!s || n < 3) continue;
    const kind = kindOf(s.f);
    const ambient = zones[polyZones?.[poly] ?? 0] ?? [0, 0, 0];
    if (!kind) continue;
    const tex = kind === 'sky' ? -1 : s.t;
    const mover = moverOf[poly] ?? -1;
    const key = `${kind}:${tex}:${mover}`;
    let b = acc.get(key);
    if (!b) acc.set(key, (b = { tex, kind, mover, p: [], n: [], uv: [], l: [] }));
    const nn = toThree(s.n[0], s.n[1], s.n[2]);
    const corner = (j: number) => {
      const p = raw[start + j]! * 3;
      return [pts[p]!, pts[p + 1]!, pts[p + 2]!] as const;
    };
    const uvOf = (q: readonly [number, number, number]) => {
      const d = [q[0] - s.b[0], q[1] - s.b[1], q[2] - s.b[2]];
      return [
        d[0]! * s.u[0] + d[1]! * s.u[1] + d[2]! * s.u[2] + s.pu,
        d[0]! * s.v[0] + d[1]! * s.v[1] + d[2]! * s.v[2] + s.pv,
      ];
    };
    const c0 = corner(0);
    for (let j = 1; j + 1 < n; j++) {
      let a = corner(j);
      let c = corner(j + 1);
      const A = toThree(...c0);
      let B = toThree(...a);
      let C = toThree(...c);
      // face normal of A, B, C (counter-clockwise = front in three)
      const ux = B[0] - A[0];
      const uy = B[1] - A[1];
      const uz = B[2] - A[2];
      const vx = C[0] - A[0];
      const vy = C[1] - A[1];
      const vz = C[2] - A[2];
      const fx = uy * vz - uz * vy;
      const fy = uz * vx - ux * vz;
      const fz = ux * vy - uy * vx;
      if (fx * nn[0] + fy * nn[1] + fz * nn[2] < 0) {
        [a, c] = [c, a];
        [B, C] = [C, B];
      }
      for (const [q, Q] of [
        [c0, A],
        [a, B],
        [c, C],
      ] as const) {
        b.p.push(Q[0], Q[1], Q[2]);
        b.n.push(nn[0], nn[1], nn[2]);
        const uv = uvOf(q);
        b.uv.push(uv[0]!, uv[1]!);
        if (lit) b.l.push(...lightAt(lights, ambient, q, s.n));
      }
    }
  }
  // exposure: the middle of the lit vertices (sky left out) becomes TARGET
  let scale = 1;
  if (lit) {
    const lum: number[] = [];
    for (const b of acc.values())
      if (b.kind !== 'sky')
        for (let i = 0; i < b.l.length; i += 3 * 7)
          lum.push((b.l[i]! + b.l[i + 1]! + b.l[i + 2]!) / 3);
    lum.sort((x, y) => x - y);
    const mid = lum[Math.floor(lum.length / 2)] ?? 0;
    scale = mid > 0.001 ? Math.min(10, Math.max(0.6, TARGET / mid)) : 1;
  }
  return [...acc.values()].map((b) => {
    const count = b.p.length / 3;
    const even = new Float32Array(count * 3);
    const map = new Float32Array(count * 3);
    for (let v = 0; v < count; v++) {
      // even: a soft light from above (normals in three: y up)
      const e = 0.72 + 0.28 * b.n[v * 3 + 1]!;
      const rgb = lit
        ? rollOff([b.l[v * 3]! * scale, b.l[v * 3 + 1]! * scale, b.l[v * 3 + 2]! * scale])
        : ([e, e, e] as [number, number, number]);
      for (let c = 0; c < 3; c++) {
        even[v * 3 + c] = e;
        map[v * 3 + c] = lit ? Math.max(FLOOR, rgb[c]!) : e;
      }
    }
    return {
      tex: b.tex,
      kind: b.kind,
      mover: b.mover,
      positions: new Float32Array(b.p),
      normals: new Float32Array(b.n),
      uvs: new Float32Array(b.uv),
      light: { map, even },
    };
  });
}

/** Where to look from at first: above a corner of the play area, at its middle. */
export function overview(level: LevelPreview): {
  eye: [number, number, number];
  target: [number, number, number];
} {
  const [x0, y0, z0] = level.play.min;
  const [x1, y1, z1] = level.play.max;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const cz = (z0 + z1) / 2;
  const span = Math.max(x1 - x0, y1 - y0, 1000);
  return {
    target: toThree(cx, cy, cz),
    eye: toThree(cx - span * 0.45, cy + span * 0.65, z1 + span * 0.55),
  };
}
