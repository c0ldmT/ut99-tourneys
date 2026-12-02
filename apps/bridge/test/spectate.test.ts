import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  LevelPreviewSchema,
  encodeModLine,
  type LevelPreview,
  type PosSample,
} from '@tourney/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../src/clock.js';
import type { LiveContext } from '../src/live-board.js';
import { fakeArena, fakeLevelPackage } from '../src/sim/fake-level.js';
import { bridgeLoad, parseItems, PosBoard } from '../src/spectate.js';
import { LookAssets } from '../src/ut99/look-preview.js';
import {
  mapFile,
  mapStamp,
  packLevel,
  PF_FAKE_BACKDROP,
  readLevel,
  rotationOf,
} from '../src/ut99/level-preview.js';
import { setup } from './harness.js';

type Env = Awaited<ReturnType<typeof setup>>;
let env: Env | undefined;
const dirs: string[] = [];
afterEach(async () => {
  await env?.close();
  env = undefined;
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const events = (e: Env, type: string) =>
  (e.director as any).events.filter((x: { type: string }) => x.type === type) as any[];

function install(files: Record<string, Buffer>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'level-'));
  dirs.push(root);
  fs.mkdirSync(path.join(root, 'Maps'));
  for (const [name, buf] of Object.entries(files))
    fs.writeFileSync(path.join(root, 'Maps', name), buf);
  return root;
}

function points(l: LevelPreview): number[] {
  return [...new Float32Array(new Uint8Array(Buffer.from(l.points, 'base64')).buffer)];
}

function polys(l: LevelPreview): { surf: number; idx: number[] }[] {
  const raw = new Uint32Array(new Uint8Array(Buffer.from(l.polys, 'base64')).buffer);
  const out: { surf: number; idx: number[] }[] = [];
  for (let k = 0; k < raw.length;) {
    const surf = raw[k]!;
    const n = raw[k + 1]!;
    out.push({ surf, idx: [...raw.subarray(k + 2, k + 2 + n)] });
    k += 2 + n;
  }
  return out;
}

describe('live map: map geometry (decision 341)', () => {
  it('reads the BSP polygons, textures and actors of a map, without the sky box', () => {
    const root = install({ 'DM-Arena.unr': fakeArena() });
    const file = mapFile(root, 'dm-arena');
    const level = readLevel(file);
    expect(LevelPreviewSchema.safeParse(level).success).toBe(true);
    expect(level).toMatchObject({ map: 'DM-Arena', title: 'Demo Arena', author: 'Tourney' });
    // 9 boxes in the level (6 faces, 6 blocks without a bottom: 5), the sky box left out; then
    // the lift's brush (decision 349)
    const list = polys(level);
    expect(list).toHaveLength(3 * 6 + 6 * 5 + 6);
    const pts = points(level);
    for (const p of list) {
      expect(p.idx).toHaveLength(4);
      for (const i of p.idx) expect(i * 3 + 2).toBeLessThan(pts.length);
    }
    expect(Math.max(...pts)).toBeLessThan(10_000); // nothing of the sky box at 20000
    expect(level.textures).toEqual(['DM-Arena.Ceiling', 'DM-Arena.Floor', 'DM-Arena.Wall']);
    // a floor surface points up and carries the floor texture
    const floor = level.surfs.find((s) => s.n[2] === 1 && level.textures[s.t] === 'DM-Arena.Floor');
    expect(floor).toBeTruthy();
    expect(level.bounds.min).toEqual([-3584, -2048, -320]);
    // actors: starts, items, weapons; path nodes only make the play area
    const kinds = level.actors.map((a) => a.kind).sort();
    expect(kinds).toEqual(
      [
        'start',
        'start',
        'start',
        'start',
        'amp',
        'belt',
        'keg',
        'armor',
        'weapon',
        'weapon',
        'weapon',
        'health',
        'lift',
      ].sort(),
    );
    expect(level.actors.find((a) => a.kind === 'start')).toMatchObject({ x: -1800, yaw: 32 });
    expect(level.play.min[0]).toBeLessThanOrEqual(-3200 - 384);
    // lights (decision 343): Light with the engine's defaults, colour from hue and saturation,
    // the spotlight with its direction and cone; the level's ambient light in zone 0
    expect(level.lights).toHaveLength(6);
    const plain = level.lights!.find((l) => l.x === 1200 && l.y === -1200)!;
    expect(plain).toMatchObject({ r: 25 * 65, b: 0.251, c: [1, 1, 1] });
    expect(level.lights!.find((l) => l.x === -2800)!.c[0]).toBeGreaterThan(0.9);
    const spot = level.lights!.find((l) => l.dir)!;
    expect(spot.dir![2]).toBeCloseTo(-1, 2);
    expect(spot.cone).toBeGreaterThan(0);
    expect(level.zones![0]).toEqual([0.094, 0.094, 0.094]);
    expect(Buffer.from(level.polyZones!, 'base64')).toHaveLength(list.length);
    expect(level.play.max[2]).toBeGreaterThanOrEqual(424);
    // packed for the website: deflated JSON
    const back = JSON.parse(zlib.inflateSync(Buffer.from(packLevel(level), 'base64')).toString());
    expect(back).toEqual(level);
    expect(mapStamp(file)).toMatch(/^[0-9a-f]{16}$/);
  });

  it('reads the movers: name, start, their brush in the world (decision 349)', () => {
    const level = readLevel(mapFile(install({ 'DM-Arena.unr': fakeArena() }), 'dm-arena'));
    expect(level.movers).toEqual([
      { name: 'ElevatorMover0', at: [0, 0, -330], rot: [0, 0, 0], first: 48, count: 6 },
    ]);
    const lift = polys(level).slice(48);
    const pts = points(level);
    const top = lift[0]!;
    expect(level.surfs[top.surf]!.n).toEqual([0, 0, 1]);
    expect(level.textures[level.surfs[top.surf]!.t]).toBe('DM-Arena.Wall');
    expect(top.idx.map((i) => [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]])).toEqual([
      [-128, -128, -320],
      [128, -128, -320],
      [128, 128, -320],
      [-128, 128, -320],
    ]);
    // the bounds are the level's
    expect(level.bounds.min[2]).toBe(-320);
  });

  it('turns like the engine: yaw from X towards Y, pitch up, roll', () => {
    const near = (a: number[], b: number[]) => a.forEach((x, k) => expect(x).toBeCloseTo(b[k]!, 6));
    const yaw = rotationOf([0, 16384, 0]);
    near(yaw[0], [0, 1, 0]);
    near(yaw[1], [-1, 0, 0]);
    const pitch = rotationOf([16384, 0, 0]);
    near(pitch[0], [0, 0, 1]);
    near(rotationOf([0, 0, 0])[2], [0, 0, 1]);
  });

  it('leaves invisible faces out, keeps the flags of the others', () => {
    const buf = fakeLevelPackage({
      boxes: [
        { min: [0, 0, 0], max: [100, 100, 100], room: true },
        { min: [10, 10, 0], max: [20, 20, 20], flags: 1 },
        { min: [30, 30, 0], max: [40, 40, 40], flags: PF_FAKE_BACKDROP },
      ],
      actors: [],
    });
    const level = readLevel(mapFile(install({ 'DM-Tiny.unr': buf }), 'DM-Tiny'));
    expect(polys(level)).toHaveLength(12);
    expect(level.surfs.filter((s) => s.f & PF_FAKE_BACKDROP)).toHaveLength(6);
    // no actors: the play area is the geometry
    expect(level.play).toEqual(level.bounds);
  });

  it('finds the textures of a map in its own package (decision 342)', () => {
    const root = install({ 'DM-Arena][.unr': fakeArena() });
    const level = readLevel(mapFile(root, 'DM-Arena]['));
    expect(level.textures).toContain('DM-Arena][.Floor');
    const png = new LookAssets(root).texture('DM-Arena][.Floor');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(() => new LookAssets(root).texture('DM-Arena][/../x.Floor')).toThrow(/bad texture name/);
  });

  it('refuses bad names, missing maps and files that are no level', () => {
    const root = install({ 'DM-Broken.unr': Buffer.from('nope') });
    expect(() => mapFile(root, '../System/Botpack')).toThrow(/bad map name/);
    expect(() => mapFile(root, 'DM-Missing')).toThrow(/no map/);
    expect(() => readLevel(mapFile(root, 'DM-Broken'))).toThrow();
  });
});

describe('live map: positions (decision 341)', () => {
  const ctx = (_clock: FakeClock): LiveContext => ({
    tournamentId: 't1',
    matchId: 'W1-1',
    game: 1,
    sideEntrant: (n) => (n === 0 ? 'a' : 'b'),
    player: () => undefined,
    sec: () => 12,
    ms: () => 12_340,
  });

  it('bundles the lines of one sample, skips slots without a roster line', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = (i: number) =>
      i < 2 ? { name: `P${i}`, side: i ? 'b' : 'a', bot: i === 1 } : undefined;
    const pp = (i: number, x: number) =>
      ({
        t: 'pp',
        mid: 'W1-1',
        g: 1,
        n: 0,
        i,
        x,
        y: 2,
        z: 3,
        yw: 10,
        pi: 250,
        vx: 1,
        vy: 2,
        vz: 3,
        f: 4,
      }) as const;
    board.handle(pp(0, 100), ctx(clock), who, true);
    board.handle(pp(1, 200), ctx(clock), who, true);
    board.handle(pp(5, 300), ctx(clock), who, true); // no roster line yet
    expect(out).toHaveLength(0);
    clock.advance(100);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ matchId: 'W1-1', game: 1, sec: 12.3, humans: true });
    expect(out[0]!.pawns.map((p) => [p.i, p.name, p.side, p.x, p.yaw, p.pitch, p.flags])).toEqual([
      [0, 'P0', 'a', 100, 10, 250, 4],
      [1, 'P1', 'b', 200, 10, 250, 4],
    ]);
    // the next sample begins when a slot comes again
    board.handle(pp(0, 110), ctx(clock), who, false);
    board.handle(pp(0, 120), ctx(clock), who, false);
    expect(out).toHaveLength(2);
    expect(out[1]!.pawns[0]!.x).toBe(110);
    // a new game drops what waits
    board.handle({ ...pp(0, 1), g: 2 }, { ...ctx(clock), game: 2 }, who, false);
    clock.advance(100);
    expect(out.at(-1)!.game).toBe(2);
    expect(out.at(-1)!.pawns[0]!.x).toBe(1);
  });

  it('passes the hits of a pawn on (mod 0.29.0, decision 381)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = (i: number) => ({ name: `P${i}`, side: i ? 'b' : 'a', bot: true });
    const pp = { t: 'pp', mid: 'W1-1', g: 1, n: 0, x: 0, y: 0, z: 0, yw: 0, pi: 0 } as const;
    const line = { ...pp, vx: 0, vy: 0, vz: 0, f: 0 };
    board.handle({ ...line, i: 0, d: 27 }, ctx(clock), who, false);
    board.handle({ ...line, i: 1 }, ctx(clock), who, false);
    clock.advance(100);
    expect(out[0]!.pawns.map((p) => p.dmg)).toEqual([27, undefined]);
  });

  it('passes the single shots a pawn counted on (mod 0.32.0, decision 418)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = (i: number) => ({ name: `P${i}`, side: i ? 'b' : 'a', bot: true });
    const pp = { t: 'pp', mid: 'W1-1', g: 1, n: 0, x: 0, y: 0, z: 0, yw: 0, pi: 0 } as const;
    const line = { ...pp, vx: 0, vy: 0, vz: 0, f: 4, w: 's' };
    board.handle({ ...line, i: 0, sh: 2, hx: 5, hy: 6, hz: 7 }, ctx(clock), who, false);
    board.handle({ ...line, i: 1, sh: 0 }, ctx(clock), who, false);
    board.handle({ ...line, i: 2 }, ctx(clock), who, false);
    clock.advance(100);
    expect(out[0]!.pawns.map((p) => p.fired)).toEqual([2, 0, undefined]);
    expect(out[0]!.pawns[0]!.hit).toEqual([5, 6, 7]);
  });

  it('adds how monster classes look to the next sample (mod 0.27.0, decision 354)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = () => undefined;
    board.handle(
      {
        t: 'ml',
        mid: 'W1-1',
        g: 1,
        n: 1,
        c: 'Skaarj',
        m: 'UnrealI.Skaarjw',
        s: 'UnrealI.Skins.Sk1',
        ms: ';UnrealI.Skins.Sk2',
        d: 150,
      },
      ctx(clock),
      who,
      false,
    );
    board.handle(
      {
        t: 'mp',
        mid: 'W1-1',
        g: 1,
        n: 1,
        id: 'Skaarj0',
        c: 'Skaarj',
        x: 1,
        y: 2,
        z: 3,
        yw: 0,
        b: false,
        h: 100,
      },
      ctx(clock),
      who,
      false,
    );
    clock.advance(100);
    expect(out[0]!.monsterLooks).toEqual([
      {
        cls: 'Skaarj',
        mesh: 'UnrealI.Skaarjw',
        skin: 'UnrealI.Skins.Sk1',
        multi: ['', 'UnrealI.Skins.Sk2'],
        scale: 1.5,
      },
    ]);
    // only once
    board.handle(
      {
        t: 'mp',
        mid: 'W1-1',
        g: 1,
        n: 1,
        id: 'Skaarj0',
        c: 'Skaarj',
        x: 1,
        y: 2,
        z: 3,
        yw: 0,
        b: false,
        h: 100,
      },
      ctx(clock),
      who,
      false,
    );
    clock.advance(100);
    expect(out[1]!.monsterLooks).toBeUndefined();
  });

  it('keeps the look of single monsters apart from their class (mod 0.28.1, decision 367)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = () => undefined;
    const ml = (l?: number) =>
      ({
        t: 'ml',
        mid: 'W1-1',
        g: 1,
        n: 1,
        c: 'IceSkaarj',
        m: 'UnrealShare.Skaarjw',
        s: l ? 'Liquids.liquid4' : 'UnrealI.Skins.Skaarjw3',
        d: l ? 300 : 100,
        ...(l ? { l } : {}),
      }) as const;
    const mp = (id: string, l?: number) =>
      ({
        t: 'mp',
        mid: 'W1-1',
        g: 1,
        n: 1,
        id,
        c: 'IceSkaarj',
        x: 1,
        y: 2,
        z: 3,
        yw: 0,
        b: !!l,
        h: 100,
        ...(l ? { l } : {}),
      }) as const;
    board.handle(ml(), ctx(clock), who, false);
    board.handle(ml(1), ctx(clock), who, false);
    board.handle(mp('IceSkaarj0'), ctx(clock), who, false);
    board.handle(mp('IceSkaarj9', 1), ctx(clock), who, false);
    clock.advance(100);
    expect(out[0]!.monsterLooks!.map((l) => [l.cls, l.skin, l.scale, l.look])).toEqual([
      ['IceSkaarj', 'UnrealI.Skins.Skaarjw3', 1, undefined],
      ['IceSkaarj', 'Liquids.liquid4', 3, 1],
    ]);
    expect(out[0]!.monsters!.map((m) => [m.id, m.look])).toEqual([
      ['IceSkaarj0', undefined],
      ['IceSkaarj9', 1],
    ]);
  });

  it('adds its diagnostics to a sample about every 5 s (decision 350)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    board.hz = 4;
    const who = () => ({ name: 'P0', side: 'a', bot: true });
    const pp = {
      t: 'pp',
      mid: 'W1-1',
      g: 1,
      n: 0,
      i: 0,
      x: 1,
      y: 2,
      z: 3,
      yw: 0,
      pi: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      f: 0,
    } as const;
    bridgeLoad.noteAsset(400);
    for (let k = 0; k < 24; k++) {
      board.handle(pp, ctx(clock), who, false);
      // the bridge hung once: two samples close together
      clock.advance(k === 10 ? 10 : k === 9 ? 490 : 250);
    }
    const withDiag = out.filter((s) => s.diag);
    expect(withDiag).toHaveLength(1);
    expect(withDiag[0]!.diag).toMatchObject({ burst: 1, assets: 1, assetMs: 400, assetMax: 400 });
    expect(withDiag[0]!.diag!.gapMax).toBeGreaterThanOrEqual(400);
    expect(withDiag[0]!.diag!.win).toBeGreaterThanOrEqual(5000);
    expect(withDiag[0]!.diag!.n).toBeGreaterThan(15);
    // the next window counts anew
    expect(bridgeLoad.take().assets).toBe(0);
  });

  it('adds the weapon, the aim of an instant hit and the projectiles (mod 0.25.0)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = (i: number) => ({ name: `P${i}`, side: 'a', bot: true });
    const base = {
      t: 'pp',
      mid: 'W1-1',
      g: 1,
      n: 0,
      x: 0,
      y: 0,
      z: 0,
      yw: 0,
      pi: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      f: 4,
    } as const;
    board.handle({ ...base, i: 0, w: 's', hx: 900, hy: -20, hz: 40 }, ctx(clock), who, false);
    board.handle({ ...base, i: 1, w: 'r' }, ctx(clock), who, false);
    const pj = (k: number, p: string) => ({ t: 'pj', mid: 'W1-1', g: 1, n: 0, k, p }) as const;
    board.handle(pj(0, 'r 1 100 -200 40 90 0 -5;x -1 0 0 0 60 0 0'), ctx(clock), who, false);
    board.handle(pj(1, 'f 0 1 2 3 250 0 0;bad;q 0 1 2'), ctx(clock), who, false);
    clock.advance(100);
    expect(out).toHaveLength(1);
    expect(out[0]!.pawns.map((p) => [p.weapon, p.hit])).toEqual([
      ['s', [900, -20, 40]],
      ['r', undefined],
    ]);
    expect(out[0]!.shots).toEqual([
      { k: 'r', i: 1, x: 100, y: -200, z: 40, vx: 900, vy: 0, vz: -50 },
      { k: 'x', i: -1, x: 0, y: 0, z: 0, vx: 600, vy: 0, vz: 0 },
      { k: 'f', i: 0, x: 1, y: 2, z: 3, vx: 2500, vy: 0, vz: 0 },
    ]);
    // a sample whose pawns did not come again: its first pj line again starts the next one
    board.handle({ ...base, i: 0 }, ctx(clock), who, false);
    board.handle(pj(0, 'g 0 5 5 5 0 0 0'), ctx(clock), who, false);
    board.handle(pj(0, 'g 0 6 6 6 0 0 0'), ctx(clock), who, false);
    expect(out).toHaveLength(2);
    expect(out[1]!.shots?.map((x) => x.x)).toEqual([5]);
  });

  it('adds the items of it lines to the sample and keeps them while nobody is alive (mod 0.30.0)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = () => ({ name: 'P0', side: 'a', bot: true });
    const pp = {
      t: 'pp',
      mid: 'W1-1',
      g: 1,
      n: 0,
      i: 0,
      x: 0,
      y: 0,
      z: 0,
      yw: 0,
      pi: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      f: 0,
    } as const;
    const itl = (k: number, i: string) => ({ t: 'it', mid: 'W1-1', g: 1, n: 0, k, i }) as const;
    expect(parseItems('1 2 3 300;4 5 6 0;7 8 9 -1;bad;1 2')).toEqual([
      { x: 1, y: 2, z: 3, r: 30 },
      { x: 4, y: 5, z: 6, r: 0 },
      { x: 7, y: 8, z: 9, r: -1 },
    ]);
    // nobody alive: the items wait for the next sample
    board.handle(itl(0, '0 0 -280 400'), ctx(clock), who, false);
    clock.advance(100);
    expect(out).toHaveLength(0);
    board.handle(pp, ctx(clock), who, false);
    board.handle(itl(0, '700 0 40 120'), ctx(clock), who, false);
    clock.advance(100);
    expect(out).toHaveLength(1);
    expect(out[0]!.items).toEqual([
      { x: 0, y: 0, z: -280, r: 40 },
      { x: 700, y: 0, z: 40, r: 12 },
    ]);
    // the same line number again starts the next sample; one without items has none
    board.handle(pp, ctx(clock), who, false);
    board.handle(itl(0, '1 1 1 0'), ctx(clock), who, false);
    board.handle(itl(0, '2 2 2 0'), ctx(clock), who, false);
    clock.advance(100);
    expect(out.slice(1).map((s) => s.items?.map((x) => x.x))).toEqual([[1]]);
    // the rest goes with the next sample that has someone in it
    board.handle(pp, ctx(clock), who, false);
    clock.advance(100);
    expect(out.slice(1).map((s) => s.items?.map((x) => x.x))).toEqual([[1], [2]]);
  });

  it('adds the movers of mv lines to the sample (mod 0.26.0)', () => {
    const clock = new FakeClock();
    const out: PosSample[] = [];
    const board = new PosBoard(clock, (s) => out.push(s));
    const who = () => ({ name: 'P0', side: 'a', bot: true });
    const pp = {
      t: 'pp',
      mid: 'W1-1',
      g: 1,
      n: 0,
      i: 0,
      x: 0,
      y: 0,
      z: 0,
      yw: 0,
      pi: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      f: 0,
    } as const;
    const mv = (k: number, m: string) => ({ t: 'mv', mid: 'W1-1', g: 1, n: 0, k, m }) as const;
    board.handle(pp, ctx(clock), who, false);
    board.handle(
      mv(0, 'Mover3 10 -20 30 0 16384 0;Bad name 1 2 3 4 5 6;ElevatorMover0 0 0 -100 0 0 0'),
      ctx(clock),
      who,
      false,
    );
    board.handle(mv(1, 'Door12 1 2 3 65535 70000 -1'), ctx(clock), who, false);
    clock.advance(100);
    expect(out[0]!.movers).toEqual([
      { id: 'Mover3', x: 10, y: -20, z: 30, p: 0, yw: 16384, r: 0 },
      { id: 'ElevatorMover0', x: 0, y: 0, z: -100, p: 0, yw: 0, r: 0 },
      { id: 'Door12', x: 1, y: 2, z: 3, p: 65535, yw: 70000 & 0xffff, r: 65535 },
    ]);
  });

  it('every line fits the mod protocol', () => {
    const big = {
      t: 'mp',
      mid: 'W12-345678901234',
      g: 99,
      n: 2,
      id: 'X'.repeat(32),
      c: 'Y'.repeat(24),
      x: -123456,
      y: -123456,
      z: -123456,
      yw: 255,
      b: false,
      h: -10000,
    } as const;
    expect(encodeModLine(big).length).toBeLessThanOrEqual(255);
    const pp = {
      t: 'pp',
      mid: 'W12-345678901234',
      g: 99,
      n: 2,
      i: 63,
      x: -1234567,
      y: -1234567,
      z: -1234567,
      yw: 255,
      pi: 255,
      vx: -123456,
      vy: -123456,
      vz: -123456,
      f: 15,
    } as const;
    expect(encodeModLine(pp).length).toBeLessThanOrEqual(255);
    // mod 0.25.0: firing with an instant hit weapon
    expect(
      encodeModLine({ ...pp, w: 's', hx: -1234567, hy: -1234567, hz: -1234567 }).length,
    ).toBeLessThanOrEqual(255);
    // a pj line holds at most 180 characters of projectiles
    const pj = {
      t: 'pj',
      mid: 'W12-345678901234',
      g: 99,
      n: 2,
      k: 15,
      p: 'x'.repeat(180),
    } as const;
    expect(encodeModLine(pj).length).toBeLessThanOrEqual(255);
    // mod 0.26.0: an mv line holds at most 180 characters of movers too
    expect(
      encodeModLine({ t: 'mv', mid: pj.mid, g: 99, n: 2, k: 15, m: 'x'.repeat(180) }).length,
    ).toBeLessThanOrEqual(255);
    // mod 0.27.0: a monster look at its longest
    const ml = {
      t: 'ml',
      mid: pj.mid,
      g: 99,
      n: 2,
      c: 'c'.repeat(24),
      m: 'm'.repeat(40),
      s: 's'.repeat(40),
      ms: 'u'.repeat(56),
      d: 9999,
    } as const;
    expect(encodeModLine(ml).length).toBeLessThanOrEqual(255);
  });

  it('asks the mod for positions only while on and sends them as pos samples', async () => {
    env = await setup({ spectateHz: 4 });
    const samples: PosSample[] = [];
    env.director.on('pos', (s: PosSample) => samples.push(s));
    await env.run(() => events(env!, 'match.gameFinished').length > 0);
    expect(env.sim.received.some((l) => l.t === 'spec' && l.hz === 4)).toBe(true);
    expect(samples.length).toBeGreaterThan(5);
    const started = events(env, 'match.started')[0].data;
    const mine = samples.filter((s) => s.matchId === started.matchId);
    expect(mine[0]!.pawns.length).toBeGreaterThanOrEqual(2);
    const state = new Set(Object.keys(env.director.projection.entrants));
    for (const p of mine[0]!.pawns) expect(state.has(p.side!)).toBe(true);
    // turned off: the mod gets hz 0 and nothing comes any more
    await env.director.setSpectateHz(0);
    for (let k = 0; k < 50 && !env.sim.received.some((l) => l.t === 'spec' && l.hz === 0); k++)
      await new Promise((r) => setTimeout(r, 10));
    expect(env.sim.received.filter((l) => l.t === 'spec').at(-1)).toEqual({ t: 'spec', hz: 0 });
  });

  it('off by default: no spec line, no samples', async () => {
    env = await setup({});
    const samples: PosSample[] = [];
    env.director.on('pos', (s: PosSample) => samples.push(s));
    await env.run(() => events(env!, 'match.gameFinished').length > 0);
    expect(env.sim.received.some((l) => l.t === 'spec')).toBe(false);
    expect(samples).toHaveLength(0);
    expect(env.sim.posSent).toBe(0);
  });
});
