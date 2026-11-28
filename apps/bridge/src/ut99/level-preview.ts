import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { LevelActorKind, LevelPreview } from '@tourney/protocol';
import { findDir } from './inventory.js';
import { MissingAsset } from './look-preview.js';
import { PackageFile, type PackageObject, type PropertyValue } from './package-file.js';
import { Reader } from './unreal-package.js';

/**
 * Live map (experimental, decision 341): a map's geometry for the website, read straight from
 * the .unr of the installation – nothing of the game is shipped with the project. The level's
 * BSP (UModel: points, vectors, nodes, surfaces, vertices; the format as SurrealEngine and UE
 * Viewer read it) gives the polygons; the level's actors give player starts, items, lifts and
 * the area players reach.
 */

/** Poly flags (Engine.uc / UnObj.h) the website needs. */
export const PF_INVISIBLE = 0x1;
export const PF_FAKE_BACKDROP = 0x80;
export const PF_PORTAL = 0x4000000;

/** Larger maps are not sent (the website's frame limit). */
const MAX_POINTS = 200_000;
const MAX_POLYS = 120_000;
const MAX_SURFS = 60_000;
const MAX_ACTORS = 5000;
/** Margin around the places players reach (Unreal units). */
const PLAY_MARGIN = 384;

/** Actor classes of the stock game the live map shows (lower case → kind). */
const KINDS: Record<string, LevelActorKind> = {
  playerstart: 'start',
  // weapons (Botpack)
  shockrifle: 'weapon',
  supershockrifle: 'weapon',
  ut_flakcannon: 'weapon',
  ut_eightball: 'weapon',
  pulsegun: 'weapon',
  minigun2: 'weapon',
  sniperrifle: 'weapon',
  ripper: 'weapon',
  ut_biorifle: 'weapon',
  enforcer: 'weapon',
  doubleenforcer: 'weapon',
  chainsaw: 'weapon',
  impacthammer: 'weapon',
  translocator: 'weapon',
  warheadlauncher: 'redeemer',
  // ammo
  shockcore: 'ammo',
  flakammo: 'ammo',
  flakbox: 'ammo',
  rocketpack: 'ammo',
  pammo: 'ammo',
  miniammo: 'ammo',
  bulletbox: 'ammo',
  rifleshell: 'ammo',
  bladehopper: 'ammo',
  bioammo: 'ammo',
  eclip: 'ammo',
  // pickups
  healthvial: 'health',
  medbox: 'health',
  healthpack: 'keg',
  armor2: 'armor',
  thighpads: 'pads',
  ut_shieldbelt: 'belt',
  udamage: 'amp',
  ut_jumpboots: 'boots',
  ut_invisibility: 'invis',
  teleporter: 'teleporter',
  visibleteleporter: 'teleporter',
  mover: 'lift',
  elevatormover: 'lift',
  assertmover: 'lift',
  attachmover: 'lift',
  gradualmover: 'lift',
  loopmover: 'lift',
  mixmover: 'lift',
  rotatingmover: 'lift',
};

/** Navigation points: only for the area players reach (not sent). */
const NAV = new Set([
  'pathnode',
  'inventoryspot',
  'playerstart',
  'ambushpoint',
  'defensepoint',
  'alternatepath',
  'liftcenter',
  'liftexit',
  'jumpspot',
  'translocdest',
  'teleporter',
  'visibleteleporter',
]);

type Vec = [number, number, number];

interface Node {
  vertPool: number;
  surf: number;
  zone1: number;
  numVerts: number;
}

interface Surf {
  material: number;
  flags: number;
  base: number;
  normal: number;
  u: number;
  v: number;
  panU: number;
  panV: number;
}

/** The map file `<map>.unr` in Maps (case-insensitive), or throws MissingAsset. */
export function mapFile(installDir: string, map: string): string {
  if (!/^[\w\-[\]().!~@#$%^&+=' ]{1,64}$/.test(map) || map.includes('..'))
    throw new MissingAsset('bad map name');
  const dir = findDir(installDir, 'Maps');
  if (!dir) throw new MissingAsset('no Maps folder');
  const want = `${map}.unr`.toLowerCase();
  const hit = fs.readdirSync(dir).find((f) => f.toLowerCase() === want);
  if (!hit) throw new MissingAsset(`no map ${map}`);
  return path.join(dir, hit);
}

/** Size and time of the map file, hashed: the website keeps a map per stamp. */
export function mapStamp(file: string): string {
  const st = fs.statSync(file);
  return crypto
    .createHash('sha1')
    .update(`${path.basename(file).toLowerCase()}:${st.size}:${Math.round(st.mtimeMs)}`)
    .digest('hex')
    .slice(0, 16);
}

/** The level's geometry and actors (throws MissingAsset when the file holds no usable level). */
export function readLevel(file: string): LevelPreview {
  const pkg = PackageFile.open(file);
  const own = path.basename(file).replace(/\.unr$/i, '');
  const levelObj = pkg.ofClass('Level')[0];
  if (!levelObj) throw new MissingAsset('no level in the map');
  const modelRef = levelModel(pkg, levelObj);
  const modelObj = modelRef > 0 ? pkg.objects[modelRef - 1] : undefined;
  if (!modelObj || modelObj.className !== 'Model') throw new MissingAsset('no level model');
  const m = readModel(pkg, modelObj);

  // Zones whose actor is a sky zone: their polygons are the sky box.
  const skyZones = new Set<number>();
  m.zoneActors.forEach((ref, i) => {
    const cls = ref > 0 ? pkg.objects[ref - 1]?.className : undefined;
    if (cls && /skyzone/i.test(cls)) skyZones.add(i);
  });

  const polyZones: number[] = [];
  const pointMap = new Map<number, number>();
  const surfMap = new Map<number, number>();
  const texMap = new Map<string, number>();
  const points: number[] = [];
  const polys: number[] = [];
  const surfs: LevelPreview['surfs'] = [];
  const textures: string[] = [];
  const box = emptyBox();
  let polyCount = 0;
  const texIndex = (material: number): number => {
    const texName = material ? pkg.refPath(material, own) : undefined;
    if (!texName) return -1;
    let ti = texMap.get(texName) ?? -1;
    if (ti < 0) {
      ti = textures.length;
      textures.push(texName.slice(0, 128));
      texMap.set(texName, ti);
    }
    return ti;
  };

  for (const n of m.nodes) {
    if (n.numVerts < 3 || n.surf < 0 || n.surf >= m.surfs.length) continue;
    if (skyZones.has(n.zone1)) continue;
    const s = m.surfs[n.surf]!;
    if (s.flags & PF_INVISIBLE) continue;
    let si = surfMap.get(n.surf);
    if (si === undefined) {
      const ti = texIndex(s.material);
      si = surfs.length;
      surfs.push({
        t: ti,
        f: s.flags | 0,
        n: round(m.vectors[s.normal] ?? [0, 0, 1], 1e4),
        u: round(m.vectors[s.u] ?? [1, 0, 0], 1e4),
        v: round(m.vectors[s.v] ?? [0, 1, 0], 1e4),
        b: round(m.points[s.base] ?? [0, 0, 0], 100),
        pu: s.panU,
        pv: s.panV,
      });
      surfMap.set(n.surf, si);
    }
    const idx: number[] = [];
    for (let k = 0; k < n.numVerts; k++) {
      const vert = m.verts[n.vertPool + k];
      if (vert === undefined || vert < 0 || vert >= m.points.length) continue;
      let pi = pointMap.get(vert);
      if (pi === undefined) {
        const p = m.points[vert]!;
        pi = points.length / 3;
        points.push(p[0], p[1], p[2]);
        grow(box, p);
        pointMap.set(vert, pi);
      }
      idx.push(pi);
    }
    if (idx.length < 3) continue;
    polys.push(si, idx.length, ...idx);
    polyZones.push(Math.min(63, Math.max(0, n.zone1)));
    polyCount++;
    if (points.length / 3 > MAX_POINTS || polyCount > MAX_POLYS || surfs.length > MAX_SURFS)
      throw new MissingAsset('the map is too large for the live map');
  }
  if (!polyCount) throw new MissingAsset('the map has no polygons');

  // Movers (lifts, doors; decision 349): their brushes after the level's polygons, in the world
  // where the game starts them; the live data moves them from there.
  const movers: NonNullable<LevelPreview['movers']> = [];
  for (const mv of readMovers(pkg)) {
    const first = polyCount;
    for (const q of mv.polys) {
      const ti = texIndex(q.texture);
      const si = surfs.length;
      surfs.push({
        t: ti,
        f: q.flags | 0,
        n: round(q.n, 1e4),
        u: round(q.u, 1e4),
        v: round(q.v, 1e4),
        b: round(q.b, 100),
        pu: q.panU,
        pv: q.panV,
      });
      const idx: number[] = [];
      for (const p of q.verts) {
        idx.push(points.length / 3);
        points.push(p[0], p[1], p[2]);
      }
      polys.push(si, idx.length, ...idx);
      polyZones.push(0);
      polyCount++;
    }
    if (polyCount > first)
      movers.push({
        name: mv.name,
        at: round(mv.at, 10),
        rot: mv.rot,
        first,
        count: polyCount - first,
      });
    if (
      points.length / 3 > MAX_POINTS ||
      polyCount > MAX_POLYS ||
      surfs.length > MAX_SURFS ||
      movers.length >= MAX_MOVERS
    )
      break;
  }

  const { actors, play, lights } = readActors(pkg);
  const info = levelInfo(pkg);
  const zones = zoneAmbients(pkg, m.zoneActors);
  return {
    map: own.slice(0, 64),
    ...(info.title ? { title: info.title.slice(0, 128) } : {}),
    ...(info.author ? { author: info.author.slice(0, 128) } : {}),
    points: Buffer.from(new Float32Array(points).buffer).toString('base64'),
    polys: Buffer.from(new Uint32Array(polys).buffer).toString('base64'),
    surfs,
    textures,
    actors,
    bounds: { min: round(box.min, 1), max: round(box.max, 1) },
    play: play.min[0] <= play.max[0] ? pad(play, PLAY_MARGIN) : box,
    lights,
    zones,
    polyZones: Buffer.from(Uint8Array.from(polyZones)).toString('base64'),
    ...(movers.length ? { movers } : {}),
  };
}

/** The level as `asset.data` carries it: JSON, deflated, base64. */
export function packLevel(level: LevelPreview): string {
  return zlib.deflateSync(JSON.stringify(level), { level: 9 }).toString('base64');
}

/**
 * A top view of the level as SVG (the `level` command, to check a map by eye): floors (faces
 * pointing up) from low and dark to high and light, walls left out; starts green, items yellow.
 */
export function levelSvg(level: LevelPreview): string {
  const pts = new Float32Array(new Uint8Array(Buffer.from(level.points, 'base64')).buffer);
  const raw = new Uint32Array(new Uint8Array(Buffer.from(level.polys, 'base64')).buffer);
  const { min, max } = level.play;
  const w = max[0] - min[0];
  const h = max[1] - min[1];
  const zSpan = Math.max(1, max[2] - min[2]);
  const floors: { z: number; d: string }[] = [];
  for (let k = 0; k < raw.length; k += 2 + raw[k + 1]!) {
    const s = level.surfs[raw[k]!];
    if (!s || s.n[2] < 0.7 || s.f & (PF_FAKE_BACKDROP | PF_PORTAL)) continue;
    let z = 0;
    const d: string[] = [];
    const n = raw[k + 1]!;
    for (let j = 0; j < n; j++) {
      const p = raw[k + 2 + j]! * 3;
      d.push(`${Math.round(pts[p]! - min[0])},${Math.round(pts[p + 1]! - min[1])}`);
      z += pts[p + 2]! / n;
    }
    floors.push({ z, d: d.join(' ') });
  }
  floors.sort((a, b) => a.z - b.z);
  const shade = (z: number) =>
    Math.round(40 + 160 * Math.min(1, Math.max(0, (z - min[2]) / zSpan)));
  const body = floors
    .map(
      (f) =>
        `<polygon points="${f.d}" fill="rgb(${shade(f.z)},${shade(f.z)},${shade(f.z) + 30})"/>`,
    )
    .join('');
  const dots = level.actors
    .filter((a) => a.kind !== 'nav')
    .map(
      (a) =>
        `<circle cx="${a.x - min[0]}" cy="${a.y - min[1]}" r="${Math.max(16, w / 200)}" fill="${a.kind === 'start' ? '#3c3' : '#fc3'}"><title>${a.cls}</title></circle>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="background:#111">${body}${dots}</svg>\n`;
}

// --- model --------------------------------------------------------------------------------

/** ULevel: actor list, URL, then the model (ULevelBase::Load, ULevel::Load). */
function levelModel(pkg: PackageFile, o: PackageObject): number {
  const { r } = pkg.readObject(o);
  const count = r.i32();
  r.i32(); // max
  if (count < 0 || count > 1_000_000) throw new MissingAsset('bad level');
  for (let i = 0; i < count; i++) r.index();
  for (let i = 0; i < 4; i++) r.str(pkg.version); // protocol, host, map, portal
  const opts = r.index();
  for (let i = 0; i < opts; i++) r.str(pkg.version);
  r.i32(); // port
  r.u32();
  return r.index();
}

function readModel(pkg: PackageFile, o: PackageObject) {
  if (pkg.version <= 61) throw new MissingAsset('map format too old');
  const { r } = pkg.readObject(o);
  // UPrimitive: bounding box and sphere
  r.skip(24);
  r.u8();
  r.skip(16);
  const vec = (): Vec => [r.f32(), r.f32(), r.f32()];
  const vectors = array(r, vec);
  const points = array(r, vec);
  const nodes = array(r, (): Node => {
    r.skip(16); // plane
    r.skip(8); // zone mask
    r.u8(); // node flags
    const vertPool = r.index();
    const surf = r.index();
    r.index(); // back
    r.index(); // front
    r.index(); // plane
    r.index(); // collision bound
    r.index(); // render bound
    r.index(); // zone 0 (back)
    const zone1 = r.index(); // zone 1 (front)
    const numVerts = r.u8();
    r.skip(8); // leaves
    return { vertPool, surf, zone1, numVerts };
  });
  const surfs = array(r, (): Surf => {
    const material = r.index();
    const flags = r.u32();
    const base = r.index();
    const normal = r.index();
    const u = r.index();
    const v = r.index();
    r.index(); // light map
    r.index(); // brush poly
    const panU = i16(r);
    const panV = i16(r);
    r.index(); // brush actor
    return { material, flags, base, normal, u, v, panU, panV };
  });
  const verts = array(r, () => {
    const vertex = r.index();
    r.index(); // side
    return vertex;
  });
  r.i32(); // shared sides
  const zoneCount = r.i32();
  if (zoneCount < 0 || zoneCount > 64) throw new MissingAsset('bad zones');
  const zoneActors: number[] = [];
  for (let i = 0; i < zoneCount; i++) {
    zoneActors.push(r.index());
    r.skip(16); // connectivity, visibility
  }
  // the brush's polygons (movers draw these, decision 349)
  const polysRef = r.index();
  return { vectors, points, nodes, surfs, verts, zoneActors, polysRef };
}

function array<T>(r: Reader, item: () => T, max = 2_000_000): T[] {
  const n = r.index();
  if (n < 0 || n > max) throw new MissingAsset('bad array in the map');
  const out: T[] = [];
  for (let i = 0; i < n; i++) out.push(item());
  return out;
}

function i16(r: Reader): number {
  const v = r.buf.readInt16LE(r.pos);
  r.skip(2);
  return v;
}

// --- movers (decision 349) -----------------------------------------------------------------

const MAX_MOVERS = 512;

interface MoverPoly {
  verts: Vec[];
  n: Vec;
  u: Vec;
  v: Vec;
  b: Vec;
  flags: number;
  texture: number;
  panU: number;
  panV: number;
}

/**
 * The movers of the level: actor name, its first key (BasePos + KeyPos[0], BaseRot + KeyRot[0])
 * and its brush's polygons in the world there (Location * Rotation * MainScale * (v - PrePivot),
 * as the engine draws a brush).
 */
function readMovers(pkg: PackageFile): { name: string; at: Vec; rot: Vec; polys: MoverPoly[] }[] {
  const out: { name: string; at: Vec; rot: Vec; polys: MoverPoly[] }[] = [];
  for (const o of pkg.objects) {
    if (o.size <= 0 || !/mover/i.test(o.className) || out.length >= MAX_MOVERS) continue;
    try {
      const props = pkg.readObject(o).props;
      const brush = props.get('Brush');
      if (typeof brush !== 'number' || brush <= 0) continue;
      const model = pkg.objects[brush - 1];
      if (!model || model.className !== 'Model') continue;
      // the first key: where the game starts most movers (Loop-, Gradual-, Assert- and MixMover
      // always); the mod sends any other at once (decision 349)
      const base = vector(props.get('BasePos'));
      const keyPos = vector(props.get('KeyPos')) ?? [0, 0, 0];
      const at: Vec = base
        ? [base[0] + keyPos[0], base[1] + keyPos[1], base[2] + keyPos[2]]
        : (vector(props.get('Location')) ?? [0, 0, 0]);
      const baseRot = rotator(props.get('BaseRot'));
      const keyRot = rotator(props.get('KeyRot'));
      const rot: Vec = [0, 1, 2].map((k) => (baseRot[k]! + keyRot[k]!) & 0xffff) as Vec;
      const pivot = vector(props.get('PrePivot')) ?? [0, 0, 0];
      const scale = (vector(props.get('MainScale')) ?? [1, 1, 1]).map((x) => x || 1) as Vec;
      const R = rotationOf(rot);
      const turn = (d: Vec): Vec => [
        d[0] * R[0][0] + d[1] * R[1][0] + d[2] * R[2][0],
        d[0] * R[0][1] + d[1] * R[1][1] + d[2] * R[2][1],
        d[0] * R[0][2] + d[1] * R[1][2] + d[2] * R[2][2],
      ];
      const place = (p: Vec): Vec => {
        const d = turn([
          (p[0] - pivot[0]) * scale[0],
          (p[1] - pivot[1]) * scale[1],
          (p[2] - pivot[2]) * scale[2],
        ]);
        return [at[0] + d[0], at[1] + d[1], at[2] + d[2]];
      };
      // texture axes: (w - b') . u' = (v - b) . u with u' = R (u / scale)
      const axis = (u: Vec): Vec => turn([u[0] / scale[0], u[1] / scale[1], u[2] / scale[2]]);
      const polys = readPolys(pkg, readModel(pkg, model).polysRef)
        .filter((q) => !(q.flags & PF_INVISIBLE) && q.verts.length >= 3)
        .map((q) => ({
          ...q,
          verts: q.verts.map(place),
          b: place(q.b),
          n: turn(q.n),
          u: axis(q.u),
          v: axis(q.v),
        }));
      if (polys.length) out.push({ name: o.name.slice(0, 32), at, rot, polys });
    } catch {
      // a mover that does not read: the level without it
    }
  }
  return out;
}

/** UPolys: the polygons of a brush (as SurrealEngine's UPolys::Load). */
function readPolys(pkg: PackageFile, ref: number): MoverPoly[] {
  const o = ref > 0 ? pkg.objects[ref - 1] : undefined;
  if (!o || o.className !== 'Polys') return [];
  const { r } = pkg.readObject(o);
  const count = r.i32();
  r.i32(); // max
  if (count < 0 || count > 20_000) throw new MissingAsset('bad brush');
  const vec = (): Vec => [r.f32(), r.f32(), r.f32()];
  const out: MoverPoly[] = [];
  for (let i = 0; i < count; i++) {
    const nv = r.index();
    if (nv < 0 || nv > 64) throw new MissingAsset('bad brush polygon');
    const b = vec();
    const n = vec();
    const u = vec();
    const v = vec();
    const verts: Vec[] = [];
    for (let k = 0; k < nv; k++) verts.push(vec());
    const flags = r.u32();
    r.index(); // brush actor
    const texture = r.index();
    r.index(); // item name
    r.index(); // link
    r.index(); // brush poly
    const panU = i16(r);
    const panV = i16(r);
    out.push({ verts, n, u, v, b, flags, texture, panU, panV });
  }
  return out;
}

/** A Rotator struct (pitch, yaw, roll) as numbers. */
function rotator(v: PropertyValue | undefined): Vec {
  if (!Buffer.isBuffer(v) || v.length < 12) return [0, 0, 0];
  return [v.readInt32LE(0), v.readInt32LE(4), v.readInt32LE(8)];
}

/**
 * The axes of a rotation (pitch, yaw, roll; 65536 a turn) in Unreal's coordinates: where X, Y
 * and Z of the actor point in the world (yaw turns X towards Y).
 */
export function rotationOf(rot: readonly number[]): [Vec, Vec, Vec] {
  const a = (x: number) => (x / 65536) * 2 * Math.PI;
  const [sp, cp] = [Math.sin(a(rot[0]!)), Math.cos(a(rot[0]!))];
  const [sy, cy] = [Math.sin(a(rot[1]!)), Math.cos(a(rot[1]!))];
  const [sr, cr] = [Math.sin(a(rot[2]!)), Math.cos(a(rot[2]!))];
  return [
    [cp * cy, cp * sy, sp],
    [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, -sr * cp],
    [-(cr * sp * cy + sr * sy), cy * sr - cr * sp * sy, cr * cp],
  ];
}

// --- actors -------------------------------------------------------------------------------

function readActors(pkg: PackageFile): {
  actors: LevelPreview['actors'];
  play: { min: Vec; max: Vec };
  lights: NonNullable<LevelPreview['lights']>;
} {
  const actors: LevelPreview['actors'] = [];
  const lights: NonNullable<LevelPreview['lights']> = [];
  const play = emptyBox();
  for (const o of pkg.objects) {
    const cls = o.className.toLowerCase();
    const kind = KINDS[cls];
    const nav = NAV.has(cls);
    // decision 343: lights (any small actor may carry one; Light and its kin by class)
    const lightClass = cls.endsWith('light') && !DYNAMIC_LIGHTS.has(cls);
    const maybeLight = o.size > 0 && o.size < 4096 && !NOT_ACTORS.has(cls);
    if ((!kind && !nav && !maybeLight) || o.size <= 0) continue;
    let props: Map<string, PropertyValue>;
    try {
      props = pkg.readObject(o).props;
    } catch {
      continue;
    }
    const loc = vector(props.get('Location'));
    if (!loc) continue;
    if (lights.length < MAX_LIGHTS) {
      const l = lightOf(props, lightClass, loc);
      if (l) lights.push(l);
    }
    if (!kind && !nav) continue;
    if (nav || (kind && kind !== 'lift')) grow(play, loc);
    if (!kind || actors.length >= MAX_ACTORS) continue;
    actors.push({
      kind,
      cls: o.className.slice(0, 64),
      x: Math.round(loc[0]),
      y: Math.round(loc[1]),
      z: Math.round(loc[2]),
      yaw: yaw(props.get('Rotation')),
    });
  }
  return { actors, play, lights };
}

/** Lights of the engine that only exist in a running game (weapons, effects). */
const DYNAMIC_LIGHTS = new Set([
  'flashlight',
  'overheatlight',
  'chargelight',
  'queenteleportlight',
  'searchlight',
  'effectlight',
]);
/** Classes that are no actors (their objects are never lights). */
const NOT_ACTORS = new Set([
  'texture',
  'palette',
  'model',
  'polys',
  'level',
  'sound',
  'music',
  'firetexture',
  'wettexture',
  'icetexture',
  'wavetexture',
  'scriptedtexture',
  'textbuffer',
  'class',
  'function',
  'state',
  'mesh',
  'lodmesh',
]);
const MAX_LIGHTS = 8000;

/** Unreal's light colour: hue around the circle, saturation 255 = white. */
function hsv(hue: number, saturation: number): [number, number, number] {
  const h = ((hue / 256) * 6) % 6;
  const s = 1 - saturation / 255;
  const f = h - Math.floor(h);
  const p = 1 - s;
  const q = 1 - s * f;
  const t = 1 - s * (1 - f);
  const c: [number, number, number][] = [
    [1, t, p],
    [q, 1, p],
    [p, 1, t],
    [p, q, 1],
    [t, p, 1],
    [1, p, q],
  ];
  const r = c[Math.floor(h)] ?? [1, 1, 1];
  return [round3(r[0]), round3(r[1]), round3(r[2])];
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: PropertyValue | undefined, d: number) => (typeof v === 'number' ? v : d);

/**
 * A static light: Light and its subclasses with the engine's defaults (steady, brightness 64,
 * radius 64, white), any other actor only when it sets a light type. Backdrop lights (only the
 * sky) and lights without brightness are left out. Radius as the engine has it: 25 × (r + 1).
 */
function lightOf(
  props: Map<string, PropertyValue>,
  lightClass: boolean,
  loc: Vec,
): NonNullable<LevelPreview['lights']>[number] | undefined {
  const type = num(props.get('LightType'), lightClass ? 1 : 0);
  if (type === 0 || type === 6) return undefined;
  const brightness = num(props.get('LightBrightness'), lightClass ? 64 : 0);
  if (brightness <= 0) return undefined;
  const radius = 25 * (num(props.get('LightRadius'), lightClass ? 64 : 0) + 1);
  const out: NonNullable<LevelPreview['lights']>[number] = {
    x: Math.round(loc[0]),
    y: Math.round(loc[1]),
    z: Math.round(loc[2]),
    r: radius,
    b: round3(Math.min(255, brightness) / 255),
    c: hsv(num(props.get('LightHue'), 0), num(props.get('LightSaturation'), lightClass ? 255 : 0)),
  };
  // spotlights (light effect 12) shine along their rotation, within their cone
  if (num(props.get('LightEffect'), 0) === 12) {
    const rot = props.get('Rotation');
    if (Buffer.isBuffer(rot) && rot.length >= 12) {
      const pitch = (rot.readInt32LE(0) / 65536) * Math.PI * 2;
      const yw = (rot.readInt32LE(4) / 65536) * Math.PI * 2;
      out.dir = [
        round3(Math.cos(pitch) * Math.cos(yw)),
        round3(Math.cos(pitch) * Math.sin(yw)),
        round3(Math.sin(pitch)),
      ];
    } else out.dir = [1, 0, 0];
    // LightCone 0-255 = 0-90 degrees off the axis
    out.cone = round3(Math.cos((num(props.get('LightCone'), 128) / 255) * (Math.PI / 2)));
  }
  return out;
}

/**
 * Ambient light per zone (by zone number): the zone actor's AmbientBrightness, hue and
 * saturation; a zone without actor is the level's (LevelInfo).
 */
function zoneAmbients(pkg: PackageFile, zoneActors: number[]): [number, number, number][] {
  const levelInfo = pkg.ofClass('LevelInfo')[0];
  const out: [number, number, number][] = [];
  for (let i = 0; i < Math.max(1, zoneActors.length); i++) {
    const ref = zoneActors[i] ?? 0;
    const o = ref > 0 ? pkg.objects[ref - 1] : levelInfo;
    let c: [number, number, number] = [0, 0, 0];
    try {
      if (o) {
        const { props } = pkg.readObject(o);
        const b = num(props.get('AmbientBrightness'), 0) / 255;
        const col = hsv(num(props.get('AmbientHue'), 0), num(props.get('AmbientSaturation'), 255));
        c = [round3(col[0] * b), round3(col[1] * b), round3(col[2] * b)];
      }
    } catch {
      // unreadable: no ambient light
    }
    out.push(c);
  }
  return out;
}

/** Title and author of the LevelInfo (string properties: compact length, then the text). */
function levelInfo(pkg: PackageFile): { title?: string; author?: string } {
  const o = pkg.ofClass('LevelInfo')[0];
  if (!o) return {};
  try {
    const { props } = pkg.readObject(o);
    return { title: text(props.get('Title')), author: text(props.get('Author')) };
  } catch {
    return {};
  }
}

function text(v: PropertyValue | undefined): string | undefined {
  if (!Buffer.isBuffer(v) || !v.length) return undefined;
  try {
    // StrProperty: an FString (compact length, latin1 bytes, zero)
    return new Reader(v).fstring().trim() || undefined;
  } catch {
    return undefined;
  }
}

function vector(v: PropertyValue | undefined): Vec | undefined {
  if (!Buffer.isBuffer(v) || v.length < 12) return undefined;
  const p: Vec = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)];
  return p.every(Number.isFinite) ? p : undefined;
}

/** Yaw of a Rotation struct (pitch, yaw, roll as int) as 0-255. */
function yaw(v: PropertyValue | undefined): number {
  if (!Buffer.isBuffer(v) || v.length < 8) return 0;
  return ((v.readInt32LE(4) & 0xffff) >> 8) & 0xff;
}

// --- helpers ------------------------------------------------------------------------------

function emptyBox(): { min: Vec; max: Vec } {
  return { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
}

function grow(b: { min: Vec; max: Vec }, p: Vec): void {
  for (let k = 0; k < 3; k++) {
    if (p[k]! < b.min[k]!) b.min[k] = p[k]!;
    if (p[k]! > b.max[k]!) b.max[k] = p[k]!;
  }
}

function pad(b: { min: Vec; max: Vec }, m: number): { min: Vec; max: Vec } {
  return {
    min: [Math.round(b.min[0] - m), Math.round(b.min[1] - m), Math.round(b.min[2] - m)],
    max: [Math.round(b.max[0] + m), Math.round(b.max[1] + m), Math.round(b.max[2] + m)],
  };
}

function round(v: readonly number[], f: number): Vec {
  // `|| 0`: no negative zero (JSON writes it as 0)
  const r = (x: number) => Math.round(x * f) / f || 0;
  return [r(v[0]!), r(v[1]!), r(v[2]!)];
}
