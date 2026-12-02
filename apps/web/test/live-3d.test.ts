import type { LevelPreview } from '@tourney/protocol';
import { Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  levelBatches,
  overview,
  poseMatrix,
  rollOff,
  toThree,
} from '../src/app/core/live-3d-geometry';
import {
  addMovers,
  mapGeometry,
  moversAt,
  type Dot,
  type MoverTrack,
} from '../src/app/core/live-map';

const b64 = (a: Float32Array | Uint32Array) =>
  Buffer.from(new Uint8Array(a.buffer)).toString('base64');

/** A floor quad (normal up, texture 0), a masked wall, a sky face and an invisible one. */
function level(): LevelPreview {
  const points = new Float32Array([
    0, 0, 0, 100, 0, 0, 100, 100, 0, 0, 100, 0, 0, 0, 100, 0, 100, 100,
  ]);
  // the floor once counter-clockwise (a quad), once clockwise (a triangle): both must face up
  const polys = new Uint32Array([
    0, 4, 0, 1, 2, 3, 0, 3, 3, 2, 1, 1, 4, 0, 3, 5, 4, 2, 3, 0, 1, 2, 3, 3, 0, 1, 2,
  ]);
  const surf = (n: [number, number, number], f: number, t = 0) => ({
    t,
    f,
    n,
    u: [1, 0, 0] as [number, number, number],
    v: [0, 1, 0] as [number, number, number],
    b: [0, 0, 0] as [number, number, number],
    pu: 8,
    pv: 0,
  });
  return {
    map: 'DM-T',
    points: b64(points),
    polys: b64(polys),
    surfs: [
      surf([0, 0, 1], 0),
      surf([1, 0, 0], 0x2, 1),
      surf([0, 0, 1], 0x80),
      surf([0, 0, 1], 0x1),
    ],
    textures: ['DM-T.Floor', 'DM-T.Grate'],
    actors: [],
    bounds: { min: [0, 0, 0], max: [100, 100, 100] },
    play: { min: [0, 0, 0], max: [100, 100, 100] },
  };
}

/** Normal of triangle k (three coordinates). */
function faceNormal(p: Float32Array, k: number): number[] {
  const a = [p[k * 9]!, p[k * 9 + 1]!, p[k * 9 + 2]!];
  const b = [p[k * 9 + 3]!, p[k * 9 + 4]!, p[k * 9 + 5]!];
  const c = [p[k * 9 + 6]!, p[k * 9 + 7]!, p[k * 9 + 8]!];
  const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
  const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
  return [
    u[1]! * v[2]! - u[2]! * v[1]!,
    u[2]! * v[0]! - u[0]! * v[2]!,
    u[0]! * v[1]! - u[1]! * v[0]!,
  ];
}

describe('live map in 3D (decision 342)', () => {
  it('batches by texture and kind, invisible faces left out', () => {
    const bs = levelBatches(level());
    const solid = bs.find((b) => b.kind === 'solid')!;
    expect(solid.tex).toBe(0);
    expect(solid.positions.length / 9).toBe(3); // a quad and a triangle
    expect(bs.find((b) => b.kind === 'masked')?.tex).toBe(1);
    expect(bs.find((b) => b.kind === 'sky')?.tex).toBe(-1);
    expect(bs).toHaveLength(3);
  });

  it('winds every triangle to face along its normal (Y up in three)', () => {
    const solid = levelBatches(level()).find((b) => b.kind === 'solid')!;
    for (let k = 0; k < solid.positions.length / 9; k++)
      expect(faceNormal(solid.positions, k)[1]).toBeGreaterThan(0);
    const wall = levelBatches(level()).find((b) => b.kind === 'masked')!;
    // Unreal normal +x stays +x in three
    expect(faceNormal(wall.positions, 0)[0]).toBeGreaterThan(0);
    expect([...solid.normals.slice(0, 3)]).toEqual([0, 1, 0]);
  });

  it('keeps texture coordinates in texels with the pan', () => {
    const solid = levelBatches(level()).find((b) => b.kind === 'solid')!;
    const us = new Set<number>();
    for (let k = 0; k < solid.uvs.length; k += 2) us.add(solid.uvs[k]!);
    expect([...us].sort((a, b) => a - b)).toEqual([8, 108]);
  });

  it('maps Unreal to three and looks at the play area from above', () => {
    expect(toThree(1, 2, 3)).toEqual([1, 3, 2]);
    const v = overview(level());
    expect(v.target).toEqual([50, 50, 50]);
    expect(v.eye[1]).toBeGreaterThan(100);
  });
});

describe('light of the map (decision 343)', () => {
  it('adds zone ambient and lights within their radius, facing them', async () => {
    const { lightAt } = await import('../src/app/core/live-3d-geometry');
    const light = {
      x: 0,
      y: 0,
      z: 100,
      r: 200,
      b: 0.5,
      c: [1, 0.5, 0] as [number, number, number],
    };
    const up = [0, 0, 1];
    const lit = lightAt([light], [0.1, 0.1, 0.1], [0, 0, 0], up);
    expect(lit[0]).toBeGreaterThan(lit[1]);
    expect(lit[2]).toBeCloseTo(0.1, 5);
    // out of reach, and facing away: only the ambient light
    expect(lightAt([light], [0.1, 0.1, 0.1], [0, 0, 400], up)).toEqual([0.1, 0.1, 0.1]);
    expect(lightAt([light], [0, 0, 0], [0, 0, 0], [0, 0, -1])).toEqual([0, 0, 0]);
    // a spot only within its cone
    const spot = { ...light, dir: [0, 0, -1] as [number, number, number], cone: 0.9 };
    expect(lightAt([spot], [0, 0, 0], [0, 0, 0], up)[0]).toBeGreaterThan(0);
    expect(lightAt([spot], [0, 0, 0], [150, 0, 0], up)[0]).toBe(0);
  });

  it('exposes the map so its middle is lit; even light without lights', () => {
    const dark = {
      ...level(),
      lights: [{ x: 50, y: 50, z: 60, r: 400, b: 0.1, c: [1, 1, 1] as [number, number, number] }],
    };
    const solid = levelBatches(dark).find((b) => b.kind === 'solid')!;
    // without the exposure a light of 0.1 would leave it nearly black
    expect(Math.max(...solid.light.map)).toBeGreaterThan(0.7);
    expect(Math.min(...solid.light.map)).toBeGreaterThanOrEqual(0.08);
    const plain = levelBatches(level()).find((b) => b.kind === 'solid')!;
    expect([...plain.light.map]).toEqual([...plain.light.even]);
  });

  it('rolls bright light off softly, the colour kept (Grinder burnt out)', () => {
    expect(rollOff([0.5, 0.4, 0.3])).toEqual([0.5, 0.4, 0.3]);
    const hot = rollOff([8, 4, 2]);
    expect(hot[0]).toBeLessThan(1.3);
    expect(hot[0]).toBeGreaterThan(1.2);
    expect(hot[1]! / hot[0]!).toBeCloseTo(0.5);
    // monotone: brighter stays brighter
    expect(rollOff([1.2, 0, 0])[0]).toBeLessThan(rollOff([1.5, 0, 0])[0]);
    const bright = {
      ...level(),
      lights: [{ x: 50, y: 50, z: 10, r: 2000, b: 4, c: [1, 1, 1] as [number, number, number] }],
    };
    const solid = levelBatches(bright).find((b) => b.kind === 'solid')!;
    expect(Math.max(...solid.light.map)).toBeLessThan(1.3);
  });
});

describe('movers (decision 349)', () => {
  const withLift = (): LevelPreview => ({
    ...level(),
    movers: [{ name: 'Lift', at: [50, 50, 0], rot: [0, 0, 0], first: 1, count: 1 }],
  });

  it('batches the polygons of a mover apart and leaves them off the 2D map', () => {
    const batches = levelBatches(withLift()).filter((b) => b.kind === 'solid');
    expect(batches.map((b) => [b.tex, b.mover, b.positions.length / 9])).toEqual([
      [0, -1, 2],
      [0, 0, 1],
    ]);
    // the floor quad only (the triangle is the lift)
    expect(mapGeometry(withLift()).floors).toHaveLength(1);
    expect(mapGeometry(level()).floors.length).toBeGreaterThan(1);
  });

  it('turns a pose into the axes of three: up is y, yaw turns X towards Y', () => {
    const m = poseMatrix({ x: 10, y: 20, z: 30, p: 0, yw: 0, r: 0 });
    expect(m.slice(12, 15)).toEqual([10, 30, 20]);
    const yaw = poseMatrix({ x: 0, y: 0, z: 0, p: 0, yw: 16384, r: 0 });
    // the actor's X (three's x column) points along Unreal's Y = three's z
    expect(yaw.slice(0, 3).map((v) => Math.round(v * 1e6) / 1e6 || 0)).toEqual([0, 0, 1]);
    // three's y column (Unreal Z) stays up
    expect(yaw.slice(4, 7).map((v) => Math.round(v * 1e6) / 1e6 || 0)).toEqual([0, 1, 0]);
  });

  it('moves the brush from its first key to the pose of the sample', () => {
    const base = { x: 0, y: 0, z: -330, p: 0, yw: 0, r: 0 };
    const move = (pose: typeof base, v: [number, number, number]) =>
      new Vector3(...toThree(...v)).applyMatrix4(
        new Matrix4()
          .fromArray(poseMatrix(pose))
          .multiply(new Matrix4().fromArray(poseMatrix(base)).invert()),
      );
    // a corner of the lift's top, 320 units up
    const up = move({ ...base, z: -10 }, [128, -128, -320]);
    expect([up.x, up.y, up.z].map((v) => Math.round(v))).toEqual(toThree(128, -128, 0));
    // a door turning a quarter round its pivot (yaw): X becomes Y
    const door = move({ ...base, yw: 16384 }, [100, 0, -330]);
    expect([door.x, door.y, door.z].map((v) => Math.round(v) || 0)).toEqual(toThree(0, 100, -330));
  });

  it('glides a mover from where it rested to where the samples have it', () => {
    const track: MoverTrack = new Map();
    const start = () => ({ x: 0, y: 0, z: 0, p: 0, yw: 0, r: 0 });
    const lift = (z: number, yw = 0) => [{ id: 'Lift', x: 0, y: 0, z, p: 0, yw, r: 0 }];
    // first sample at 1000 (before it, at 750, the previous one): it rested at its start
    addMovers(track, lift(100), 1000, 750, start);
    expect(moversAt(track, 500).has('Lift')).toBe(false);
    expect(moversAt(track, 875).get('Lift')!.z).toBe(50);
    addMovers(track, lift(200, 65000), 1250, 1000, start);
    // the short way round: 0 → 65000 turns backwards
    expect(moversAt(track, 1125).get('Lift')).toMatchObject({ z: 150, yw: -268 });
    expect(moversAt(track, 9999).get('Lift')!.z).toBe(200);
    // not sent for a while, then again: it rested where it was last
    addMovers(track, lift(300), 3000, 2750, start);
    expect(moversAt(track, 2750).get('Lift')!.z).toBe(200);
    expect(moversAt(track, 2875).get('Lift')!.z).toBe(250);
  });
});

describe('auto camera', () => {
  const dot = (key: string, side: string, x: number, firing = false): Dot => ({
    key,
    name: key,
    side,
    bot: true,
    monster: false,
    boss: false,
    x,
    y: 0,
    z: 0,
    angle: 0,
    firing,
  });
  it('picks a fight, then whoever fires (the director, decision 416)', async () => {
    const { direct } = await import('../src/app/core/live-director');
    const none = { hits: [], kills: new Map<string, number>(), amps: new Set<string>() };
    const far = [dot('a', 'A', 0), dot('b', 'B', 5000), dot('c', 'B', 400)];
    expect(['a', 'c']).toContain(direct(far, '', none)!.key);
    expect(direct([...far, dot('d', 'A', 4900, true)], '', none)!.key).toMatch(/[bd]/);
  });
});
