import type { LevelPreview, PosSample } from '@tourney/protocol';
import { describe, expect, it } from 'vitest';
import {
  VIEW_MESHES,
  WEAPON_CODES,
  between,
  dotsOf,
  shotsAt,
  fit,
  heightOf,
  hull,
  mapGeometry,
  monsterSlots,
  moverShapes,
  moversAt,
  trackAt,
  trackMovers,
  trackLength,
  type StoredTrack,
} from '../src/app/core/live-map';

const b64 = (a: Float32Array | Uint32Array) =>
  Buffer.from(new Uint8Array(a.buffer)).toString('base64');

/** Two floors (one high), one wall, one sky face; the play area covers the floors. */
function level(): LevelPreview {
  const points = new Float32Array([
    // floor low (z 0)
    0, 0, 0, 100, 0, 0, 100, 100, 0, 0, 100, 0,
    // floor high (z 200)
    200, 0, 200, 300, 0, 200, 300, 100, 200,
    // wall
    0, 0, 0, 0, 0, 100, 0, 100, 100,
  ]);
  const polys = new Uint32Array([0, 4, 0, 1, 2, 3, 1, 3, 4, 5, 6, 2, 3, 7, 8, 9, 3, 3, 0, 1, 2]);
  const surf = (n: [number, number, number], f = 0) => ({
    t: -1,
    f,
    n,
    u: [1, 0, 0] as [number, number, number],
    v: [0, 1, 0] as [number, number, number],
    b: [0, 0, 0] as [number, number, number],
    pu: 0,
    pv: 0,
  });
  return {
    map: 'DM-Test',
    points: b64(points),
    polys: b64(polys),
    surfs: [surf([0, 0, 1]), surf([0, 0, 1]), surf([1, 0, 0]), surf([0, 0, 1], 0x80)],
    textures: [],
    actors: [{ kind: 'amp', cls: 'UDamage', x: 50, y: 50, z: 10, yaw: 0 }],
    bounds: { min: [0, 0, 0], max: [300, 100, 200] },
    play: { min: [-50, -50, -100], max: [350, 150, 300] },
  };
}

describe('live map (decision 341)', () => {
  it('keeps the floors (no walls, no sky), lowest first, with their height', () => {
    const g = mapGeometry(level());
    expect(g.floors.map((f) => f.z)).toEqual([0, 200]);
    expect(g.floors[0]!.pts).toEqual([0, 0, 100, 0, 100, 100, 0, 100]);
    expect(g.title).toBe('DM-Test');
    expect(heightOf(g, 0)).toBe(0);
    expect(heightOf(g, 200)).toBe(1);
    expect(heightOf(g, 100)).toBe(0.5);
  });

  it('fits the play area into the canvas, aspect kept', () => {
    const tf = fit({ x0: 0, y0: 0, x1: 400, y1: 200 }, 420, 420, 10);
    expect(tf.scale).toBe(1);
    expect(tf.ox).toBe(10);
    expect(tf.oy).toBe(110);
  });

  it('turns samples into dots and glides between two', () => {
    const s = (x: number, yaw: number): PosSample => ({
      tournamentId: 't',
      matchId: 'm',
      game: 1,
      at: 0,
      sec: 0,
      humans: false,
      pawns: [
        {
          i: 0,
          name: 'Xan',
          side: 'a',
          bot: true,
          x,
          y: 0,
          z: 0,
          yaw,
          pitch: 0,
          vx: 0,
          vy: 0,
          vz: 0,
          flags: 4,
        },
      ],
      monsters: [{ id: 'Krall1', cls: 'Krall', x: 5, y: 5, z: 0, yaw: 0, boss: false, health: 9 }],
    });
    const a = dotsOf(s(0, 250));
    expect(a[0]).toMatchObject({ key: 'p0', firing: true, side: 'a' });
    expect(a[1]).toMatchObject({ monster: true, name: 'Krall', look: 'krall~0' });
    // a monster with a look of its own (mod 0.28.1, decision 367): same name, other look
    const own = dotsOf({ ...s(0, 0), monsters: [{ ...s(0, 0).monsters![0]!, look: 2 }] });
    expect(own[1]).toMatchObject({ name: 'Krall', look: 'krall~2' });
    const b = dotsOf({ ...s(100, 6), monsters: [] });
    const mid = between(a, b, 0.5);
    expect(mid[0]!.x).toBe(50);
    // the short way round: 250 → 6 passes 0
    const turn = ((mid[0]!.angle / (2 * Math.PI)) * 256 + 256) % 256;
    expect(Math.round(turn)).toBe(0);
    // a monster missing in the next sample stays
    expect(mid.some((d) => d.monster)).toBe(true);
    // a jump (teleporter) does not slide
    expect(between(a, dotsOf(s(5000, 0)), 0.4)[0]!.x).toBe(0);
    // the speed on the ground picks the running animation in 3D (decision 344)
    const fast = s(0, 0);
    fast.pawns[0] = { ...fast.pawns[0]!, vx: 300, vy: -400, vz: 900 };
    expect(dotsOf(fast)[0]!.speed).toBe(500);
    // shots (mod 0.25.0): weapon and aim of the shooter, projectiles flown on with their owner
    const shooting = s(0, 0);
    shooting.pawns[0] = { ...shooting.pawns[0]!, weapon: 's', hit: [900, 10, 20] };
    shooting.shots = [
      { k: 'r', i: 0, x: 100, y: 0, z: 0, vx: 900, vy: 0, vz: 0 },
      { k: 'o', i: -1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 },
    ];
    const ds = dotsOf(shooting);
    expect(ds[0]).toMatchObject({ weapon: 's', hit: { x: 900, y: 10, z: 20 } });
    const flown = shotsAt(shooting.shots, ds, 0.25);
    expect(flown[0]).toMatchObject({ k: 'r', x: 325 });
    expect(flown[0]!.owner?.key).toBe('p0');
    expect(flown[1]!.owner).toBeUndefined();
    // never further than half a second
    expect(shotsAt(shooting.shots, ds, 9)[0]!.x).toBe(550);
    expect(shotsAt(undefined, ds, 0)).toEqual([]);
  });

  it('plays a stored track', () => {
    const tr: StoredTrack = {
      v: 1,
      matchId: 'm',
      game: 1,
      run: 0,
      players: { '0': { name: 'Xan', side: 'a', bot: true } },
      samples: [
        [0, 0, 0, 0, 0, 64],
        [0.5, 0, 100, 0, 0, 64],
        [10, 0, 900, 0, 0, 64],
      ],
      monsters: [[1, ['Krall3', 0, 7, 7, 0]]],
    };
    expect(trackLength(tr)).toBe(10);
    expect(trackAt(tr, 0.25)[0]!.x).toBe(50);
    // tracks have no velocity: 100 units in half a second
    expect(trackAt(tr, 0.25)[0]!.speed).toBe(200);
    // after a gap (dead), no gliding: it stands at the last place
    expect(trackAt(tr, 5)[0]!.x).toBe(100);
    expect(trackAt(tr, 1.5).find((d) => d.monster)).toMatchObject({ name: 'Krall', x: 7 });
    expect(trackAt(tr, 4).some((d) => d.monster)).toBe(false);
    expect(trackAt(tr, -1)[0]!.x).toBe(0);
    expect(trackAt({ ...tr, samples: [], monsters: [] }, 3)).toEqual([]);
  });

  it('shows lifts and doors from above where they are (decision 351)', () => {
    const lv = level();
    // a lift: a box of 40 x 40 at z 0-20 (top face up, one side face), after the level's polys
    const pts = new Float32Array([
      ...new Float32Array(Uint8Array.from(Buffer.from(lv.points, 'base64')).buffer),
      500,
      0,
      20,
      540,
      0,
      20,
      540,
      40,
      20,
      500,
      40,
      20,
      500,
      0,
      0,
      540,
      0,
      0,
      540,
      0,
      20,
    ]);
    const base = Array.from(
      new Uint32Array(Uint8Array.from(Buffer.from(lv.polys, 'base64')).buffer),
    );
    const polys = new Uint32Array([...base, 0, 4, 10, 11, 12, 13, 2, 3, 14, 15, 16]);
    const g = mapGeometry({
      ...lv,
      points: b64(pts),
      polys: b64(polys),
      movers: [{ name: 'Lift1', at: [520, 20, 10], rot: [0, 0, 0], first: 4, count: 2 }],
    });
    // the lift is no floor of the map, but a mover with its top face
    expect(g.floors.every((f) => f.pts[0]! < 500)).toBe(true);
    expect(g.movers).toHaveLength(1);
    expect(g.movers[0]!.shapes).toEqual([{ pts: [500, 0, 540, 0, 540, 40, 500, 40], z: 20 }]);
    // moved up 100 and turned a quarter: turned about where the game starts it
    const [f] = moverShapes(g.movers[0]!, { x: 520, y: 20, z: 110, p: 0, yw: 16384, r: 0 });
    expect(f!.z).toBeCloseTo(120);
    expect(f!.pts.map((v) => Math.round(v) + 0)).toEqual([540, 0, 540, 40, 500, 40, 500, 0]);
    expect(hull([0, 0, 2, 0, 1, 1, 2, 2, 0, 2])).toEqual([0, 0, 2, 0, 2, 2, 0, 2]);
  });

  it('plays the movers of a stored track (decision 351)', () => {
    const tr: StoredTrack = {
      v: 1,
      matchId: 'W1-1',
      game: 1,
      run: 0,
      players: {},
      samples: [[0], [10]],
      monsters: [],
      movers: [
        [4, ['Lift1', 0, 0, 50, 0, 0, 0]],
        [5, ['Lift1', 0, 0, 100, 0, 0, 0]],
      ],
    };
    const track = trackMovers(tr, () => ({ x: 0, y: 0, z: 0, p: 0, yw: 0, r: 0 }));
    expect(moversAt(track, 1000).get('Lift1')!.z).toBe(0);
    expect(moversAt(track, 4500).get('Lift1')!.z).toBeCloseTo(75);
    expect(moversAt(track, 9000).get('Lift1')!.z).toBe(100);
  });

  it('picks the textures of a monster per slot as UT does (decision 354)', () => {
    const look = {
      cls: 'Skaarj',
      mesh: 'UnrealI.Skaarjw',
      skin: 'U.Skin',
      multi: ['', 'U.Multi1'],
      scale: 1,
    };
    // multi skin first, then the mesh's own texture (not on slot 0), then the skin
    expect(monsterSlots(look, ['U.Own0', 'U.Own1', 'U.Own2'])).toEqual([
      'U.Skin',
      'U.Multi1',
      'U.Own2',
    ]);
    expect(monsterSlots({ ...look, skin: '', multi: [] }, ['U.Own0'])).toEqual(['U.Own0']);
  });
});

describe('first person weapons (decision 363)', () => {
  it('has UT view mesh, scale and offset for every weapon with a name', () => {
    for (const c of WEAPON_CODES) {
      const v = VIEW_MESHES[c];
      expect(v, c).toBeTruthy();
      expect(v![0]).toMatch(/^Botpack\.\w+$/);
      expect(v![1]).toBeGreaterThan(0);
      // in front of the eye, a little below it (UT's PlayerViewOffset)
      expect(v![2][0]).toBeGreaterThan(0);
      expect(v![2][2]).toBeLessThan(0);
    }
  });
});
