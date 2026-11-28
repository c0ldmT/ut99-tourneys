import type { LevelPreview } from '@tourney/protocol';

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
}

function bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

/** Unreal → three. */
export const toThree = (x: number, y: number, z: number): [number, number, number] => [x, z, y];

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
    { tex: number; kind: BatchKind; p: number[]; n: number[]; uv: number[] }
  >();
  for (let k = 0; k + 1 < raw.length;) {
    const s = level.surfs[raw[k]!];
    const n = raw[k + 1]!;
    const start = k + 2;
    k = start + n;
    if (!s || n < 3) continue;
    const kind = kindOf(s.f);
    if (!kind) continue;
    const tex = kind === 'sky' ? -1 : s.t;
    const key = `${kind}:${tex}`;
    let b = acc.get(key);
    if (!b) acc.set(key, (b = { tex, kind, p: [], n: [], uv: [] }));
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
      }
    }
  }
  return [...acc.values()].map((b) => ({
    tex: b.tex,
    kind: b.kind,
    positions: new Float32Array(b.p),
    normals: new Float32Array(b.n),
    uvs: new Float32Array(b.uv),
  }));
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
