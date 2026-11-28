import type { MeshPreview } from '@tourney/protocol';
import type { PackageFile, PackageObject } from './package-file.js';
import {
  array,
  meshPartsOk,
  meshPreview,
  MissingAsset,
  parseLodMesh,
  pickIdle,
  pickRun,
  vec,
  type Sequence,
} from './look-preview.js';
import type { Reader } from './unreal-package.js';

/**
 * Skeletal meshes (UT's SkeletalChars, decision 352): a mesh with a skeleton and bone weights,
 * its animations in a separate Animation object. The bridge poses the skeleton for the frames of
 * the idle or running animation and skins the vertices, so the website gets the same vertex
 * frames as for the other models. The formats as SurrealEngine reads them (`USkeletalMesh`,
 * `UAnimation`); the bones' rotations are stored conjugated except the root's (as ActorX wrote
 * them), which the reference pose confirms (skinned it gives the mesh's points). The points are
 * right-handed (as the modelling tool wrote them): mirrored along Y (and the faces' winding
 * turned) they face forward like UT's other models after the mesh's own rotation.
 */

/** At most this many frames of an animation are sent. */
const MAX_FRAMES = 48;

type Vec = [number, number, number];
type Quat = [number, number, number, number];
/** Row-major 3x4 matrix. */
type Mat = number[];

interface Bone {
  name: string;
  q: Quat;
  p: Vec;
  parent: number;
}

interface Track {
  q: Quat[];
  p: Vec[];
  t: number[];
}

/** A skeletal mesh: the LodMesh part and what skins it. */
export interface SkeletalData {
  lod: ReturnType<typeof parseLodMesh>;
  points: Vec[];
  bones: Bone[];
  /** Per bone: first weight and how many. */
  bwi: [number, number][];
  /** Point and weight (0-65535). */
  weights: [number, number][];
  /** Per weight: the point in the bone's space. */
  local: Vec[];
  /** The Animation object (reference). */
  anim: number;
  weaponBone: number;
}

export interface AnimationData {
  bones: { name: string; parent: number }[];
  moves: { time: number; tracks: Track[] }[];
  seqs: Sequence[];
}

const quat = (r: Reader): Quat => [r.f32(), r.f32(), r.f32(), r.f32()];

/** Reads a SkeletalMesh object. */
export function readSkeletal(pkg: PackageFile, o: PackageObject): SkeletalData {
  const lod = parseLodMesh(pkg, o);
  const r = lod.r;
  r.skip(24); // MeshScaleMax, LOD hysteresis, strength, min verts, morph, z displace
  array(r, (x) => x.u16()); // ReMapAnimVerts
  r.i32(); // OldFrameVerts
  array(r, (x) => x.skip(12)); // ExtWedges
  const points = array(r, vec, 100_000);
  const bones = array(
    r,
    (x) => {
      const name = pkg.name(x.index());
      x.u32(); // flags
      const q = quat(x);
      const p = vec(x);
      x.skip(16); // length, size
      x.u32(); // children
      return { name, q, p, parent: x.u32() };
    },
    1000,
  );
  const bwi = array(r, (x) => {
    const a = x.u16();
    const n = x.u16();
    x.skip(4);
    return [a, n] as [number, number];
  });
  const weights = array(r, (x) => [x.u16(), x.u16()] as [number, number], 1_000_000);
  const local = array(r, vec, 1_000_000);
  r.u32(); // skeletal depth
  const anim = r.index();
  const weaponBone = r.u32();
  return { lod, points, bones, bwi, weights, local, anim, weaponBone };
}

/** Reads an Animation object (bones, a move per sequence, the sequences). */
export function readAnimation(pkg: PackageFile, o: PackageObject): AnimationData {
  const { r } = pkg.readObject(o);
  const bones = array(
    r,
    (x) => {
      const name = pkg.name(x.index());
      x.u32();
      return { name, parent: x.u32() };
    },
    1000,
  );
  const track = (x: Reader): Track => {
    x.u32();
    return {
      q: array(x, quat, 100_000),
      p: array(x, vec, 100_000),
      t: array(x, (y) => y.f32(), 100_000),
    };
  };
  const moves = array(
    r,
    (x) => {
      x.skip(12); // root speed
      const time = x.f32();
      x.skip(8); // start bone, flags
      array(x, (y) => y.u32()); // bone indices
      const tracks = array(x, track, 1000);
      track(x); // root track
      return { time, tracks };
    },
    1000,
  );
  const seqs = array<Sequence>(r, (x) => {
    const name = pkg.name(x.index());
    const group = pkg.name(x.index());
    const start = x.i32();
    const frames = x.i32();
    array(x, (y) => {
      y.f32();
      y.index();
    });
    return { name, group, start, frames, rate: x.f32() };
  });
  return { bones, moves, seqs };
}

const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

function matOf(q: Quat, p: Vec): Mat {
  const [x, y, z, w] = q;
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - z * w),
    2 * (x * z + y * w),
    p[0],
    2 * (x * y + z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z - x * w),
    p[1],
    2 * (x * z - y * w),
    2 * (y * z + x * w),
    1 - 2 * (x * x + y * y),
    p[2],
  ];
}

function mul(a: Mat, b: Mat): Mat {
  const o: Mat = new Array<number>(12);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      let s = j === 3 ? a[i * 4 + 3]! : 0;
      for (let k = 0; k < 3; k++) s += a[i * 4 + k]! * b[k * 4 + j]!;
      o[i * 4 + j] = s;
    }
  return o;
}

function slerp(a: Quat, b: Quat, t: number): Quat {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const bb: Quat = d < 0 ? [-b[0], -b[1], -b[2], -b[3]] : b;
  d = Math.abs(d);
  let k0 = 1 - t;
  let k1 = t;
  if (d < 0.9995) {
    const th = Math.acos(d);
    const s = Math.sin(th);
    k0 = Math.sin((1 - t) * th) / s;
    k1 = Math.sin(t * th) / s;
  }
  const q: Quat = [
    a[0] * k0 + bb[0] * k1,
    a[1] * k0 + bb[1] * k1,
    a[2] * k0 + bb[2] * k1,
    a[3] * k0 + bb[3] * k1,
  ];
  const n = Math.hypot(...q) || 1;
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n];
}

/** A track's rotation and position at time `t` (keys in seconds; one key: constant). */
function sample(tr: Track, t: number): { q?: Quat; p?: Vec } {
  const at = <T>(keys: T[], lerp: (a: T, b: T, k: number) => T): T | undefined => {
    if (!keys.length) return undefined;
    if (keys.length === 1 || tr.t.length !== keys.length) return keys[0];
    let i = 0;
    while (i + 1 < tr.t.length && tr.t[i + 1]! <= t) i++;
    if (i + 1 >= keys.length) return keys[i];
    const span = tr.t[i + 1]! - tr.t[i]!;
    return lerp(keys[i]!, keys[i + 1]!, span > 0 ? Math.min(1, (t - tr.t[i]!) / span) : 0);
  };
  return {
    q: at(tr.q, slerp),
    p: at(tr.p, (a, b, k) => [
      a[0] + (b[0] - a[0]) * k,
      a[1] + (b[1] - a[1]) * k,
      a[2] + (b[2] - a[2]) * k,
    ]),
  };
}

/**
 * The bones in the world of the mesh: the reference pose, or the move's pose at `time`
 * (bones without a track keep the reference pose).
 */
export function posedBones(m: SkeletalData, anim?: AnimationData, move?: number, time = 0): Mat[] {
  const tracks = new Map<string, { tr: Track; root: boolean }>();
  const mv = anim && move !== undefined ? anim.moves[move] : undefined;
  if (anim && mv)
    anim.bones.forEach((b, i) => {
      const tr = mv.tracks[i];
      if (tr) tracks.set(b.name.toLowerCase(), { tr, root: i === 0 });
    });
  const world: Mat[] = [];
  m.bones.forEach((b, i) => {
    let q = b.q;
    let p = b.p;
    const t = tracks.get(b.name.toLowerCase());
    if (t) {
      const s = sample(t.tr, time);
      if (s.q) q = s.q;
      if (s.p) p = s.p;
    }
    const local = matOf(i === 0 ? q : conj(q), p);
    world[i] = i === 0 || b.parent >= i ? local : mul(world[b.parent]!, local);
  });
  return world;
}

/** The mesh's points skinned to the bones. */
export function skin(m: SkeletalData, world: Mat[]): Vec[] {
  const out: Vec[] = m.points.map(() => [0, 0, 0]);
  m.bwi.forEach(([start, n], bi) => {
    const w = world[bi];
    if (!w) return;
    for (let j = start; j < start + n; j++) {
      const wt = m.weights[j];
      const l = m.local[j];
      const o = wt ? out[wt[0]] : undefined;
      if (!wt || !l || !o) continue;
      const k = wt[1] / 65535;
      for (let a = 0; a < 3; a++)
        o[a]! +=
          (w[a * 4]! * l[0] + w[a * 4 + 1]! * l[1] + w[a * 4 + 2]! * l[2] + w[a * 4 + 3]!) * k;
    }
  });
  return out;
}

/**
 * The preview of a skeletal mesh (idle or running), its frames packed like a LodMesh's: the
 * coordinates are scaled up as far as UE1's 11/11/10 bits allow (scale and origin say how).
 */
export function readSkeletalMesh(
  pkg: PackageFile,
  o: PackageObject,
  ownPackage: string,
  anim: 'idle' | 'run',
  animation: (ref: number) => AnimationData | undefined,
): MeshPreview {
  const m = readSkeletal(pkg, o);
  const { lod } = m;
  if (
    m.points.length !== lod.modelVerts ||
    !meshPartsOk(lod) ||
    m.bwi.length !== m.bones.length ||
    m.local.length !== m.weights.length
  )
    throw new MissingAsset(`mesh ${o.name} is not a model mesh`);
  const a = m.anim ? animation(m.anim) : undefined;
  // the sequences' frames are the moves' (one move per sequence, start 0)
  const seqs = a?.seqs ?? [];
  const frameCount = (s: Sequence) => (s.frames > 0 ? s.frames : 0);
  const idx = (s: Sequence | undefined) => (s ? seqs.indexOf(s) : -1);
  const all = Math.max(1, ...seqs.map(frameCount));
  const byName = seqs.map((s) => ({ ...s, start: 0 }));
  let seq = (anim === 'run' ? pickRun(byName, all) : undefined) ?? pickIdle(byName, all);
  let move = idx(seqs.find((s) => s.name === seq.name));
  if (move < 0 || !a?.moves[move]) {
    seq = { name: 'None', group: 'None', start: 0, frames: 1, rate: 1 };
    move = -1;
  }
  const frames = Math.min(Math.max(1, seq.frames), MAX_FRAMES);
  const time = move >= 0 ? a!.moves[move]!.time : 0;
  const poses: Vec[][] = [];
  for (let f = 0; f < frames; f++) {
    const t = seq.frames > 0 ? (f * time) / seq.frames : 0;
    poses.push(skin(m, posedBones(m, a, move >= 0 ? move : undefined, t)));
  }
  // as many steps as the bits allow (X, Y 11 bits, Z 10 bits, signed)
  let mx = 1;
  let mz = 1;
  for (const pose of poses)
    for (const p of pose) {
      mx = Math.max(mx, Math.abs(p[0]), Math.abs(p[1]));
      mz = Math.max(mz, Math.abs(p[2]));
    }
  const k = Math.min(1000 / mx, 500 / mz);
  if (!Number.isFinite(k) || k <= 0) throw new MissingAsset(`mesh ${o.name} is not a model mesh`);
  const packed = Buffer.alloc(frames * lod.modelVerts * 4);
  poses.forEach((pose, f) =>
    pose.forEach((p, i) => {
      const x = Math.round(p[0] * k) & 0x7ff;
      const y = Math.round(-p[1] * k) & 0x7ff;
      const z = Math.round(p[2] * k) & 0x3ff;
      packed.writeUInt32LE((x | (y << 11) | (z << 22)) >>> 0, (f * lod.modelVerts + i) * 4);
    }),
  );
  return meshPreview(
    pkg,
    o,
    ownPackage,
    {
      ...lod,
      // mirrored: the winding turns
      faces: lod.faces.map(([a, b, c, mi]) => [a, c, b, mi] as const),
      scale: [lod.scale[0] / k, lod.scale[1] / k, lod.scale[2] / k],
      origin: [lod.origin[0] * k, lod.origin[1] * k, lod.origin[2] * k],
    },
    seq,
    frames,
    packed,
  );
}
