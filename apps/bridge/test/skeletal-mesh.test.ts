import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  addFakeAnimation,
  addFakeSkeletalMesh,
  FakePackageBuilder,
} from '../src/sim/fake-packages.js';
import { LookAssets } from '../src/ut99/look-preview.js';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true });
});

const S = Math.SQRT1_2;

/** Two bones (root, arm 10 up), three points: one on the root, two on the arm. */
function skeletalPackage(): Buffer {
  const b = new FakePackageBuilder();
  const id: [number, number, number, number] = [0, 0, 0, 1];
  // the arm turned a quarter about Z, stored conjugated (as for every bone but the root)
  const turned: [number, number, number, number] = [0, 0, -S, S];
  const bones = [
    { name: 'Root', parent: 0 },
    { name: 'Arm', parent: 0 },
  ];
  // the mesh comes before its Animation: reference 2
  addFakeSkeletalMesh(b, 'Robot', {
    points: [
      [0, 0, 0],
      [0, 5, 10],
      [5, 0, 10],
    ],
    wedges: [
      [0, 0, 0],
      [1, 255, 0],
      [2, 0, 255],
    ],
    faces: [[0, 1, 2, 0]],
    bones: [
      { name: 'Root', q: id, p: [0, 0, 0], parent: 0 },
      { name: 'Arm', q: id, p: [0, 0, 10], parent: 0 },
    ],
    weights: [
      [[0, 65535, [0, 0, 0]]],
      [
        [1, 65535, [0, 5, 0]],
        [2, 65535, [5, 0, 0]],
      ],
    ],
    anim: 2,
  });
  const still = { q: [id], p: [[0, 0, 0]] as [number, number, number][], t: [0] };
  addFakeAnimation(b, 'RobotAnim', bones, [
    { name: 'Breath1', frames: 2, rate: 2, tracks: [still, { q: [id], p: [[0, 0, 10]], t: [0] }] },
    {
      name: 'RunLg',
      frames: 2,
      rate: 2,
      tracks: [still, { q: [id, turned], p: [[0, 0, 10]], t: [0, 0.5] }],
    },
  ]);
  return b.build();
}

/** The points of a frame in the mesh's space (before its scale and origin). */
function points(
  m: { verts: string; modelVerts: number; scale: number[]; origin: number[] },
  f: number,
) {
  const buf = Buffer.from(m.verts, 'base64');
  const k = 0.5 / m.scale[0]!;
  const out: number[][] = [];
  for (let i = 0; i < m.modelVerts; i++) {
    const v = buf.readUInt32LE((f * m.modelVerts + i) * 4);
    const x = ((v & 0x7ff) ^ 0x400) - 0x400;
    const y = (((v >>> 11) & 0x7ff) ^ 0x400) - 0x400;
    const z = (((v >>> 22) & 0x3ff) ^ 0x200) - 0x200;
    out.push([x / k, y / k, z / k].map((n) => Math.round(n * 10) / 10 + 0));
  }
  return out;
}

describe('skeletal meshes (decision 352)', () => {
  it('poses and skins the idle and the running animation into vertex frames', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skel-'));
    dirs.push(root);
    fs.mkdirSync(path.join(root, 'System'));
    fs.writeFileSync(path.join(root, 'System', 'RoboChars.u'), skeletalPackage());
    const assets = new LookAssets(root);
    const idle = assets.mesh('Robot', 'RoboChars', 'idle');
    expect(idle).toMatchObject({ name: 'Robot', seq: 'Breath1', frames: 2, modelVerts: 3 });
    expect(idle.rotOrigin).toEqual([0, 49152, 0]);
    // scaled up for the bits: scale and origin say how (origin 10 at scale 0.5)
    expect(idle.origin[2]! * idle.scale[2]!).toBeCloseTo(5);
    // the reference pose, mirrored along Y (UT's models are left-handed)
    expect(points(idle, 0)).toEqual([
      [0, 0, 0],
      [0, -5, 10],
      [5, 0, 10],
    ]);
    // the faces' winding turns with the mirror
    expect([...Buffer.from(idle.faces, 'base64')].slice(0, 6)).toEqual([0, 0, 2, 0, 1, 0]);
    const run = assets.mesh('Robot', 'RoboChars', 'run');
    expect(run).toMatchObject({ seq: 'RunLg', frames: 2, rate: 2 });
    expect(points(run, 0)[1]).toEqual([0, -5, 10]);
    // half a second in: the arm turned a quarter (X towards Y), then mirrored
    expect(points(run, 1)).toEqual([
      [0, 0, 0],
      [-5, 0, 10],
      [0, -5, 10],
    ]);
  });
});
