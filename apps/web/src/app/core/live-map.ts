import type { LevelPreview, PosSample } from '@tourney/protocol';
import type { Beam } from './live-beams';

/**
 * Live map (experimental, decision 341): what the map draws, without the canvas. The level comes
 * as the bridge read it (BSP polygons in Unreal units), positions a few times a second (live) or
 * twice a second (a stored track). Unreal's top view: X to the right, Y down, yaw 0 = +X turning
 * towards +Y, 256 steps a turn.
 */

/** Poly flags (Engine) the map needs. */
const PF_FAKE_BACKDROP = 0x80;
const PF_PORTAL = 0x4000000;
const PF_TRANSLUCENT = 0x4;

/** A floor of the top view: its outline and mean height. */
export interface Floor {
  pts: number[]; // x0, y0, x1, y1, …
  z: number;
}

export interface MapGeometry {
  floors: Floor[];
  /** Walls (faces standing upright) as outlines seen from above, with their mean height. */
  walls: Floor[];
  minZ: number;
  maxZ: number;
  /** The box drawn: the area players reach. */
  box: { x0: number; y0: number; x1: number; y1: number };
  actors: LevelPreview['actors'];
  title: string;
  /** Lifts and doors (decision 351): what they show from above, where the game starts them. */
  movers: MoverShape[];
}

/**
 * A mover from above (decision 351): its upward faces (a lift's platform, a door's top) at its
 * first key, or the outline of its whole brush when it has none.
 */
export interface MoverShape {
  name: string;
  at: [number, number, number];
  /** Yaw at the first key (65536 a turn). */
  yaw: number;
  shapes: Floor[];
}

/** How a monster class looks (mod 0.27.0, decision 354). */
export type MonsterLook = NonNullable<PosSample['monsterLooks']>[number];

/** Key of a monster look: its class, and since mod 0.28.1 a single monster's own (decision 367). */
export const lookKey = (cls: string, look?: number): string => `${cls.toLowerCase()}~${look ?? 0}`;

/** The weapons by their letter (mod 0.25.0/0.27.0): third person mesh and its scale (UT's). */
export const WEAPON_MESHES: Record<string, [string, number]> = {
  s: ['Botpack.ASMD2hand', 1],
  n: ['Botpack.RifleHand', 1],
  m: ['Botpack.MiniHand', 1],
  e: ['Botpack.AutoHand', 1],
  p: ['Botpack.PulseGun3rd', 0.4],
  d: ['Botpack.Razor3rd2', 1],
  f: ['Botpack.FlakHand', 1],
  r: ['Botpack.EightHand', 1],
  b: ['Botpack.BRifle23', 1],
  x: ['Botpack.WHHand', 1],
  h: ['Botpack.ImpactHandm', 1],
  c: ['Botpack.CSHand', 1],
  t: ['Botpack.Trans3loc', 1],
};

/**
 * UT's first person weapons (decision 363) by letter: `PlayerViewMesh`, `PlayerViewScale` and the
 * default `PlayerViewOffset` (forward, right, up; Unreal units at UT's 90° view, right-handed:
 * the engine turns Y over for the default hand) from the weapons' default properties.
 */
export const VIEW_MESHES: Record<string, [string, number, [number, number, number]]> = {
  s: ['Botpack.ASMD2M', 2, [4.4, -1.7, -1.6]],
  n: ['Botpack.Rifle2m', 2, [5, -1.6, -1.7]],
  m: ['Botpack.Minigun2m', 1, [2.1, -0.35, -1.7]],
  e: ['Botpack.AutoML', 1, [3.3, -2, -3]],
  p: ['Botpack.PulseGunR', 1, [1.5, 0, -2]],
  d: ['Botpack.Razor2', 1.4, [3, -1.6, -2.4]],
  f: ['Botpack.flakm', 1.2, [1.5, -1, -1.65]],
  r: ['Botpack.Eightm', 2, [2.4, -1, -2.2]],
  b: ['Botpack.BRifle2', 1, [1.7, -0.85, -0.95]],
  x: ['Botpack.WarHead', 1, [1.8, 1, -1.89]],
  h: ['Botpack.ImpactHammer', 1, [3.8, -1.6, -1.8]],
  c: ['Botpack.chainsawM', 1, [2, -1.1, -0.9]],
  t: ['Botpack.Transloc', 1, [5, -4.2, -7]],
};

/** Weapon letters with a name (the rest: "other"). */
export const WEAPON_CODES = 'snmepdfrbxhct';

/**
 * The texture per skin slot of a monster (as UT's mesh drawing picks it): its multi skin, else
 * the mesh's own texture (slots after the first), else its skin.
 */
export function monsterSlots(look: MonsterLook, own: readonly string[]): string[] {
  const n = Math.max(own.length, look.multi.length, 1);
  return Array.from({ length: n }, (_, i) => {
    const m = look.multi[i] ?? '';
    if (m) return m;
    const o = own[i] ?? '';
    if (i !== 0 && o) return o;
    return look.skin || o;
  });
}

/** A player, bot or monster at one moment. */
export interface Dot {
  key: string;
  name: string;
  side: string | null;
  bot: boolean;
  monster: boolean;
  boss: boolean;
  x: number;
  y: number;
  z: number;
  /** Radians, 0 = +X, towards +Y. */
  angle: number;
  /** View pitch 0-255 a turn (the upper half looks down); 3D only. */
  pitch?: number;
  /** Speed over the ground in Unreal units a second (3D: running or standing). */
  speed?: number;
  firing: boolean;
  /** Mod 0.25.0, while firing: the weapon's letter, where an instant hit aims. */
  weapon?: string;
  hit?: { x: number; y: number; z: number };
  /** Monsters: the key of their look (`lookKey`, decision 367). */
  look?: string;
  /** Mod 0.29.0, live: health and armour lost since the sample before (decision 381). */
  dmg?: number;
  /** Mod 0.32.0: shots fired since the sample before (decision 418; missing: an older mod). */
  fired?: number;
  /** Monsters: their health now (live; a replay with track v2), for a boss's bar. */
  health?: number;
}

/** Where a mover is: location (Unreal units) and rotation (pitch, yaw, roll; 65536 a turn). */
export interface MoverPose {
  x: number;
  y: number;
  z: number;
  p: number;
  yw: number;
  r: number;
}

/** Movers (decision 349) by actor name: the poses received live with their time, oldest first. */
export type MoverTrack = Map<string, { at: number; pose: MoverPose }[]>;

/**
 * Adds the movers of a live sample that came at `at` (the one before came at `prevAt`). The mod
 * sends a mover only when it moved: one that was not in the sample before rested until then -
 * where it was last, or where the game starts it (`start`) - so it glides from there.
 */
export function addMovers(
  track: MoverTrack,
  movers: PosSample['movers'],
  at: number,
  prevAt: number,
  start: (name: string) => MoverPose | undefined,
): void {
  for (const m of movers ?? []) {
    const list = track.get(m.id) ?? [];
    const last = list.at(-1);
    if ((!last || last.at < prevAt) && prevAt > 0) {
      const rest = last?.pose ?? start(m.id);
      if (rest) list.push({ at: prevAt, pose: rest });
    }
    list.push({ at, pose: { x: m.x, y: m.y, z: m.z, p: m.p, yw: m.yw, r: m.r } });
    if (list.length > 6) list.splice(0, list.length - 6);
    track.set(m.id, list);
  }
}

/** The movers' poses at `at`, between the two poses around it (before the first: none). */
export function moversAt(track: MoverTrack, at: number): Map<string, MoverPose> {
  const out = new Map<string, MoverPose>();
  const turn = (a: number, b: number, t: number) => {
    let d = (b - a) % 65536;
    if (d > 32768) d -= 65536;
    if (d < -32768) d += 65536;
    return a + d * t;
  };
  for (const [name, list] of track) {
    if (!list.length || list[0]!.at > at) continue;
    let i = list.length - 1;
    while (i > 0 && list[i]!.at > at) i--;
    const a = list[i]!;
    const b = list[i + 1];
    if (!b) {
      out.set(name, a.pose);
      continue;
    }
    const t = Math.min(1, Math.max(0, (at - a.at) / Math.max(1, b.at - a.at)));
    const p = a.pose;
    const q = b.pose;
    out.set(name, {
      x: p.x + (q.x - p.x) * t,
      y: p.y + (q.y - p.y) * t,
      z: p.z + (q.z - p.z) * t,
      p: turn(p.p, q.p, t),
      yw: turn(p.yw, q.yw, t),
      r: turn(p.r, q.r, t),
    });
  }
  return out;
}

/** A projectile in flight (mod 0.25.0); `owner` is the shooter's dot if it is known. */
export interface Shot {
  k: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  owner?: Dot;
}

/** Projectiles shown bigger (redeemer, rockets, shock balls, grenades, plasma, flak slugs). */
export const SHOT_SIZE: Record<string, number> = { x: 2.2, r: 1.3, s: 1.4, g: 1.1, p: 1, k: 1.1 };

/**
 * The projectiles of a sample `dt` seconds after it (straight on with their velocity, at most
 * half a second: a sample comes before that), with the shooters among `dots`.
 */
export function shotsAt(s: PosSample['shots'], dots: readonly Dot[], dt: number): Shot[] {
  if (!s?.length) return [];
  const t = Math.min(0.5, Math.max(0, dt));
  const byKey = new Map(dots.map((d) => [d.key, d]));
  return s.map((p) => ({
    k: p.k,
    x: p.x + p.vx * t,
    y: p.y + p.vy * t,
    z: p.z + p.vz * t,
    vx: p.vx,
    vy: p.vy,
    vz: p.vz,
    ...(p.i >= 0 && byKey.has(`p${p.i}`) ? { owner: byKey.get(`p${p.i}`)! } : {}),
  }));
}

function floats(b64: string): Float32Array {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Float32Array(u8.buffer);
}

function uints(b64: string): Uint32Array {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Uint32Array(u8.buffer);
}

/**
 * The floors of a level (faces pointing up, no sky or portal faces), lowest first, cut to the
 * area players reach.
 */
export function mapGeometry(level: LevelPreview): MapGeometry {
  const pts = floats(level.points);
  const raw = uints(level.polys);
  const [px0, py0, pz0] = level.play.min;
  const [px1, py1, pz1] = level.play.max;
  const floors: Floor[] = [];
  const walls: Floor[] = [];
  // movers (decision 349) come after the level's polygons: not on the 2D map (they move)
  const movers = level.movers ?? [];
  const firstMover = movers.length ? Math.min(...movers.map((m) => m.first)) : Infinity;
  let poly = -1;
  // the polygons of each mover, by mover (decision 351)
  const moverPolys = movers.map(() => [] as { pts: number[]; z: number; up: boolean }[]);
  for (let k = 0; k + 1 < raw.length;) {
    const s = level.surfs[raw[k]!];
    const n = raw[k + 1]!;
    const start = k + 2;
    k = start + n;
    if (++poly >= firstMover) {
      const mi = movers.findIndex((m) => poly >= m.first && poly < m.first + m.count);
      if (mi < 0 || !s || s.f & (PF_FAKE_BACKDROP | PF_PORTAL)) continue;
      const out: number[] = [];
      let z = 0;
      for (let j = 0; j < n; j++) {
        const p = raw[start + j]! * 3;
        out.push(pts[p]!, pts[p + 1]!);
        z += pts[p + 2]! / n;
      }
      moverPolys[mi]!.push({ pts: out, z, up: s.n[2] >= 0.7 });
      continue;
    }
    if (!s || s.f & (PF_FAKE_BACKDROP | PF_PORTAL | PF_TRANSLUCENT)) continue;
    const wall = Math.abs(s.n[2]) < 0.3;
    if (!wall && s.n[2] < 0.7) continue;
    const out: number[] = [];
    let z = 0;
    let inside = false;
    for (let j = 0; j < n; j++) {
      const p = raw[start + j]! * 3;
      const x = pts[p]!;
      const y = pts[p + 1]!;
      out.push(x, y);
      z += pts[p + 2]! / n;
      if (x >= px0 && x <= px1 && y >= py0 && y <= py1) inside = true;
    }
    if (!inside || z < pz0 || z > pz1) continue;
    (wall ? walls : floors).push({ pts: out, z });
  }
  floors.sort((a, b) => a.z - b.z);
  const zs = floors.map((f) => f.z);
  walls.sort((a, b) => a.z - b.z);
  return {
    floors,
    walls,
    minZ: zs.length ? Math.min(...zs) : 0,
    maxZ: zs.length ? Math.max(...zs) : 1,
    box: { x0: px0, y0: py0, x1: px1, y1: py1 },
    actors: level.actors,
    title: level.title || level.map,
    movers: movers.flatMap((m, i) => {
      const list = moverPolys[i]!;
      if (!list.length) return [];
      const up = list.filter((x) => x.up);
      const shapes = up.length
        ? up.map((x) => ({ pts: x.pts, z: x.z }))
        : [{ pts: hull(list.flatMap((x) => x.pts)), z: Math.max(...list.map((x) => x.z)) }];
      return [{ name: m.name, at: m.at, yaw: m.rot[1], shapes }];
    }),
  };
}

/** The convex hull of points (x0, y0, x1, y1, …), counter-clockwise. */
export function hull(flat: number[]): number[] {
  const p: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) p.push([flat[i]!, flat[i + 1]!]);
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p.flat();
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)].flat();
}

/**
 * A mover's shapes moved to `pose` (decision 351): turned by the yaw it turned since its first
 * key, shifted by how far it moved (pitch and roll are left out from above).
 */
export function moverShapes(m: MoverShape, pose: MoverPose | undefined): Floor[] {
  if (!pose) return m.shapes;
  const [ax, ay, az] = m.at;
  const turn = ((pose.yw - m.yaw) / 65536) * Math.PI * 2;
  const c = Math.cos(turn);
  const sn = Math.sin(turn);
  const dz = pose.z - az;
  return m.shapes.map((f) => {
    const pts: number[] = [];
    for (let i = 0; i + 1 < f.pts.length; i += 2) {
      const x = f.pts[i]! - ax;
      const y = f.pts[i + 1]! - ay;
      pts.push(pose.x + x * c - y * sn, pose.y + x * sn + y * c);
    }
    return { pts, z: f.z + dz };
  });
}

/** Screen transform: the box fits the canvas (css pixels) with a margin, aspect kept. */
export function fit(
  box: MapGeometry['box'],
  w: number,
  h: number,
  margin = 12,
): { scale: number; ox: number; oy: number } {
  const bw = Math.max(1, box.x1 - box.x0);
  const bh = Math.max(1, box.y1 - box.y0);
  const scale = Math.min((w - 2 * margin) / bw, (h - 2 * margin) / bh);
  return {
    scale,
    ox: (w - bw * scale) / 2 - box.x0 * scale,
    oy: (h - bh * scale) / 2 - box.y0 * scale,
  };
}

/** Height between the lowest (0) and highest floor (1). */
export function heightOf(g: MapGeometry, z: number): number {
  return g.maxZ > g.minZ ? Math.min(1, Math.max(0, (z - g.minZ) / (g.maxZ - g.minZ))) : 0.5;
}

const angleOf = (yaw: number) => (yaw / 256) * Math.PI * 2;

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

/** The dots of a live sample. */
export function dotsOf(s: PosSample): Dot[] {
  const out: Dot[] = s.pawns.map((p) => ({
    key: `p${p.i}`,
    name: p.name,
    side: p.side,
    bot: p.bot,
    monster: false,
    boss: false,
    x: p.x,
    y: p.y,
    z: p.z,
    angle: angleOf(p.yaw),
    pitch: p.pitch,
    speed: Math.hypot(p.vx, p.vy),
    firing: (p.flags & 4) !== 0,
    ...(p.weapon ? { weapon: p.weapon } : {}),
    ...(p.hit ? { hit: { x: p.hit[0], y: p.hit[1], z: p.hit[2] } } : {}),
    ...(p.dmg ? { dmg: p.dmg } : {}),
    ...(p.fired !== undefined ? { fired: p.fired } : {}),
  }));
  for (const m of s.monsters ?? [])
    out.push({
      key: `m${m.id}`,
      name: m.cls,
      side: null,
      bot: true,
      monster: true,
      boss: m.boss,
      x: m.x,
      y: m.y,
      z: m.z,
      angle: angleOf(m.yaw),
      firing: false,
      look: lookKey(m.cls, m.look),
      health: m.health,
    });
  return out;
}

/**
 * Dots between two moments (`t` 0..1): players move from `a` to `b`; those only in `b` appear,
 * those only in `a` stay where they were (a monster sample comes every second one).
 */
export function between(a: Dot[], b: Dot[], t: number): Dot[] {
  const prev = new Map(a.map((d) => [d.key, d]));
  const out = b.map((d) => {
    const p = prev.get(d.key);
    prev.delete(d.key);
    if (!p) return d;
    // a jump (teleporter, respawn): no sliding across the map
    if (Math.hypot(d.x - p.x, d.y - p.y) > 1500) return t < 0.5 ? p : d;
    return {
      ...d,
      x: p.x + (d.x - p.x) * t,
      y: p.y + (d.y - p.y) * t,
      z: p.z + (d.z - p.z) * t,
      angle: lerpAngle(p.angle, d.angle, t),
    };
  });
  for (const d of prev.values()) if (d.monster) out.push(d);
  return out;
}

/** A projectile of a stored track (track v2): letter, shooter slot, place, velocity. */
export type TrackProjectile = [string, number, number, number, number, number, number, number];

/**
 * A stored track (`GET …/tracks/:game/:run`). Version 2 (decision 419) adds, all optional, what a
 * replay needs to look like the live map: the view's pitch and the flags per sample, the weapon
 * held, health/armour/powerups, the single shots (mod 0.32.0), the projectiles, the monsters' view,
 * health and look, and how the monster classes look.
 */
export interface StoredTrack {
  v: 1 | 2;
  matchId: string;
  game: number;
  run: number;
  map?: string;
  players: Record<string, { name: string; side: string | null; bot: boolean }>;
  /** [sec, i, x, y, z, yaw, i, x, …] */
  samples: number[][];
  /** [sec, [id, boss, x, y, z], …]; v2: [id, boss, x, y, z, yaw, health, look] */
  monsters: [number, ...[string, number, number, number, number, number?, number?, number?][]][];
  /** Decision 351: lifts and doors when they moved, [sec, [id, x, y, z, pitch, yaw, roll], …]. */
  movers?: [number, ...[string, number, number, number, number, number, number][]][];
  /** Decision 381 (mod 0.29.0): hits, [sec, i, damage, i, damage, …]. */
  damage?: number[][];
  /**
   * Decision 388 (mod 0.30.0): items away and back, [sec, x, y, z, back] (back: the sec it lies
   * there again, 0 there, -1 gone for good).
   */
  items?: [number, number, number, number, number][];
  /** v2: per row of `samples` (same index): [i, pitch, flags, i, pitch, flags, …]. */
  pose?: number[][];
  /** v2: the weapon a player holds, when it changes: [sec, i, letter]. */
  weapons?: [number, number, string][];
  /** v2: health, armour and powerups, when they change: [sec, i, health, armour, powerups]. */
  vitals?: [number, number, number, number, number][];
  /** v2 (mod 0.32.0): single shots, [sec, i, letter, hit x, y, z]. */
  shots?: [number, number, string, number, number, number][];
  /** v2: the projectiles in flight of each sample, [sec, projectile, …]. */
  proj?: [number, ...TrackProjectile[]][];
  /** v2: how the monster classes looked (decision 354), for the models of a replay. */
  monsterLooks?: MonsterLook[];
}

/**
 * The movers of a stored track (decision 351) on the track's timeline in ms (sec × 1000), each
 * starting where the game starts it.
 */
export function trackMovers(
  tr: StoredTrack,
  start: (name: string) => MoverPose | undefined,
): MoverTrack {
  const out: MoverTrack = new Map();
  for (const [sec, ...list] of tr.movers ?? [])
    for (const [id, x, y, z, p, yw, r] of list) {
      let l = out.get(id);
      if (!l) {
        out.set(id, (l = []));
        const rest = start(id);
        // at rest until just before it first moved
        if (rest) l.push({ at: 0, pose: rest }, { at: Math.max(0, sec * 1000 - 500), pose: rest });
      }
      l.push({ at: sec * 1000, pose: { x, y, z, p, yw, r } });
    }
  return out;
}

/** Seconds a track covers. */
export function trackLength(tr: StoredTrack): number {
  return tr.samples.at(-1)?.[0] ?? 0;
}

function trackDots(tr: StoredTrack, row: number[], pose?: number[], sec = 0): Dot[] {
  const out: Dot[] = [];
  const poses = new Map<number, [number, number]>();
  for (let k = 0; pose && k + 2 < pose.length; k += 3)
    poses.set(pose[k]!, [pose[k + 1]!, pose[k + 2]!]);
  const ix = pose ? indexOf(tr) : undefined;
  for (let k = 1; k + 4 < row.length; k += 5) {
    const i = row[k]!;
    const p = tr.players[String(i)];
    const pz = poses.get(i);
    const w = ix ? latest(ix.weapons.get(i), sec) : undefined;
    out.push({
      key: `p${i}`,
      name: p?.name ?? `#${i}`,
      side: p?.side ?? null,
      bot: p?.bot ?? true,
      monster: false,
      boss: false,
      x: row[k + 1]!,
      y: row[k + 2]!,
      z: row[k + 3]!,
      angle: angleOf(row[k + 4]!),
      firing: !!pz && (pz[1] & 4) !== 0,
      ...(pz ? { pitch: pz[0] } : {}),
      ...(w ? { weapon: w[2] as string } : {}),
    });
  }
  return out;
}

/** Per player sorted lists of a track v2's weapons and vitals, made once per track. */
interface TrackIndex {
  weapons: Map<number, [number, number, string][]>;
  vitals: Map<number, [number, number, number, number, number][]>;
  proj: { t: number; shots: NonNullable<PosSample['shots']> }[];
}
const INDEXES = new WeakMap<StoredTrack, TrackIndex>();

function indexOf(tr: StoredTrack): TrackIndex {
  let ix = INDEXES.get(tr);
  if (ix) return ix;
  const by = <T extends [number, number, ...unknown[]]>(rows: readonly T[] | undefined) => {
    const m = new Map<number, T[]>();
    for (const r of rows ?? []) {
      const l = m.get(r[1]) ?? [];
      l.push(r);
      m.set(r[1], l);
    }
    return m;
  };
  ix = {
    weapons: by(tr.weapons),
    vitals: by(tr.vitals),
    proj: (tr.proj ?? []).map(([sec, ...list]) => ({
      t: sec * 1000,
      shots: list.map(([k, i, x, y, z, vx, vy, vz]) => ({ k, i, x, y, z, vx, vy, vz })),
    })),
  };
  INDEXES.set(tr, ix);
  return ix;
}

/** The last row of a sorted list (by its first value, seconds) at or before `sec`. */
function latest<T extends [number, ...unknown[]]>(
  rows: T[] | undefined,
  sec: number,
): T | undefined {
  if (!rows?.length) return undefined;
  const i = indexAt(rows, sec);
  return i >= 0 ? rows[i] : undefined;
}

/** Health, armour and powerups of a player of a track v2 at `sec` (null: the track has none). */
export function trackVitals(
  tr: StoredTrack,
  i: number,
  sec: number,
): { health: number; armor: number; powerups: number; ampSec: number } | null {
  if (!tr.vitals) return null;
  const r = latest(indexOf(tr).vitals.get(i), sec);
  return r ? { health: r[2], armor: r[3], powerups: r[4], ampSec: 0 } : null;
}

/**
 * The projectiles of a track v2 playing at `t` (ms of the game): the sample before `t` (at most a
 * second old), like a live sample.
 */
export function trackShotsAt(
  tr: StoredTrack | null,
  t: number,
): { a: { t: number; shots: NonNullable<PosSample['shots']> } } | undefined {
  if (!tr?.proj?.length) return undefined;
  const list = indexOf(tr).proj;
  let lo = 0;
  let hi = list.length - 1;
  if (list[0]!.t > t) return undefined;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (list[mid]!.t <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = list[lo]!;
  return t - a.t <= 1000 ? { a } : undefined;
}

/** The single shots of a track v2 (decision 419) as beams from where the shooters stood. */
export function trackBeams(tr: StoredTrack): Beam[] {
  const out: Beam[] = [];
  for (const [sec, i, w, hx, hy, hz] of tr.shots ?? []) {
    const d = trackAt(tr, sec).find((x) => x.key === `p${i}`);
    if (!d) continue;
    out.push({
      key: d.key,
      w,
      at: sec * 1000,
      from: { x: d.x, y: d.y, z: d.z },
      to: { x: hx, y: hy, z: hz },
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Index of the last entry whose first value (seconds) is at most `sec`. */
function indexAt<T extends unknown[]>(rows: T[], sec: number): number {
  let lo = 0;
  let hi = rows.length - 1;
  if (hi < 0 || (rows[0]![0] as number) > sec) return -1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((rows[mid]![0] as number) <= sec) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Everybody on the map at second `sec` of a track (players gliding, monsters per second). */
export function trackAt(tr: StoredTrack, sec: number): Dot[] {
  // before the first sample (the game's first seconds): where they began
  const i = Math.max(0, indexAt(tr.samples, sec));
  let dots: Dot[] = [];
  if (tr.samples.length) {
    const a = tr.samples[i]!;
    const b = tr.samples[i + 1];
    const da = trackDots(tr, a, tr.pose?.[i], sec);
    // a gap of more than 2 s: nobody alive in between (players are not sent while dead)
    if (b && b[0]! - a[0]! <= 2) {
      const t = (sec - a[0]!) / Math.max(0.001, b[0]! - a[0]!);
      const db = trackDots(tr, b, tr.pose?.[i + 1], sec);
      // tracks have no velocity: the way from one sample to the next
      const dt = Math.max(0.001, b[0]! - a[0]!);
      const before = new Map(da.map((d) => [d.key, d]));
      for (const d of db) {
        const p = before.get(d.key);
        if (p) d.speed = Math.hypot(d.x - p.x, d.y - p.y) / dt;
      }
      dots = between(da, db, Math.min(1, Math.max(0, t)));
    } else dots = da;
  }
  const m = indexAt(tr.monsters, sec);
  if (m >= 0 && sec - tr.monsters[m]![0] <= 2) {
    const [, ...list] = tr.monsters[m]!;
    for (const [id, boss, x, y, z, yaw, health, look] of list)
      dots.push({
        key: `m${id}`,
        name: id.replace(/\d+$/, ''),
        side: null,
        bot: true,
        monster: true,
        boss: boss === 1,
        x,
        y,
        z,
        // track v2 (decision 419): the monster's view, health and look
        angle: yaw === undefined ? 0 : angleOf(yaw),
        firing: false,
        ...(health !== undefined ? { health } : {}),
        ...(look ? { look: lookKey(id.replace(/\d+$/, ''), look) } : {}),
      });
  }
  return dots;
}

/** Item kinds drawn on the map (path nodes and lifts are not). */
export const ITEM_KINDS = new Set([
  'weapon',
  'redeemer',
  'health',
  'keg',
  'armor',
  'pads',
  'belt',
  'amp',
  'boots',
  'invis',
]);

/** Power items get a ring (they decide fights). */
export const POWER_KINDS = new Set(['keg', 'armor', 'belt', 'amp', 'redeemer', 'invis']);
