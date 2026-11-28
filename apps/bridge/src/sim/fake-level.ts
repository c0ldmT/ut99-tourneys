import { addFakeTexture, Bytes, FakePackageBuilder, type FakeProp } from './fake-packages.js';

/**
 * Fake maps for the live map (experimental, decision 341): a level laid out as UT99 stores it
 * (Level → Model with points, vectors, BSP nodes, surfaces, vertices and zones; actors with
 * their Location), for tests and the demo website. The real maps cannot be part of the project.
 */

type Vec = [number, number, number];

/** A box: `room` faces point inwards (a hall), else outwards (a block standing in a hall). */
export interface FakeBox {
  min: Vec;
  max: Vec;
  room?: boolean;
  /** Zone of the faces' front side (0 = the level). */
  zone?: number;
  /** Poly flags of the faces. */
  flags?: number;
  /** Leave the bottom face out (blocks standing on a floor). */
  noBottom?: boolean;
}

export interface FakeActor {
  cls: string;
  at: Vec;
  yaw?: number;
  /** More properties (lights: LightBrightness, LightEffect …). */
  props?: FakeProp[];
}

export interface FakeLevelSpec {
  title?: string;
  author?: string;
  boxes: FakeBox[];
  actors: FakeActor[];
  /** Zone numbers whose zone actor is a SkyZoneInfo. */
  skyZones?: number[];
  /** The level's ambient brightness (LevelInfo, zone 0), 0-255. */
  ambient?: number;
  /** Movers (decision 349): a box brush of half size `half` around `at` (its BasePos). */
  movers?: { cls?: string; at: Vec; half: Vec }[];
}

/** Adds the textures, actors, model and level of `spec`; returns the package bytes. */
export function fakeLevelPackage(spec: FakeLevelSpec): Buffer {
  const b = new FakePackageBuilder();
  const tex = {
    floor: addFakeTexture(
      b,
      'Floor',
      2,
      2,
      [0, 1, 1, 0],
      [
        [90, 90, 100],
        [70, 70, 80],
      ],
    ),
    wall: addFakeTexture(
      b,
      'Wall',
      2,
      2,
      [0, 0, 1, 1],
      [
        [120, 100, 80],
        [100, 80, 60],
      ],
    ),
    ceil: addFakeTexture(b, 'Ceiling', 2, 2, [0, 0, 0, 0], [[40, 40, 50]]),
  };

  const actorRefs: number[] = [];
  const prop = (a: FakeActor): FakeProp[] => [
    { name: 'Location', vector: a.at },
    ...(a.yaw ? [{ name: 'Rotation', rotator: [0, a.yaw, 0] as Vec }] : []),
    ...(a.props ?? []),
  ];
  actorRefs.push(
    b.add('LevelInfo0', 'LevelInfo', (n) =>
      FakePackageBuilder.props(n, [
        ...(spec.title ? [{ name: 'Title', str: spec.title }] : []),
        ...(spec.author ? [{ name: 'Author', str: spec.author }] : []),
        ...(spec.ambient ? [{ name: 'AmbientBrightness', byte: spec.ambient }] : []),
      ]),
    ),
  );
  const counts = new Map<string, number>();
  for (const a of spec.actors) {
    const k = counts.get(a.cls) ?? 0;
    counts.set(a.cls, k + 1);
    actorRefs.push(b.add(`${a.cls}${k}`, a.cls, (n) => FakePackageBuilder.props(n, prop(a))));
  }
  (spec.movers ?? []).forEach((mv, i) => {
    const polys = b.add(`Polys${i}`, 'Polys', (n) => {
      const [hx, hy, hz] = mv.half;
      const faces: { n: Vec; c: Vec[] }[] = [
        {
          n: [0, 0, 1],
          c: [
            [-hx, -hy, hz],
            [hx, -hy, hz],
            [hx, hy, hz],
            [-hx, hy, hz],
          ],
        },
        {
          n: [0, 0, -1],
          c: [
            [-hx, -hy, -hz],
            [-hx, hy, -hz],
            [hx, hy, -hz],
            [hx, -hy, -hz],
          ],
        },
        {
          n: [1, 0, 0],
          c: [
            [hx, -hy, -hz],
            [hx, hy, -hz],
            [hx, hy, hz],
            [hx, -hy, hz],
          ],
        },
        {
          n: [-1, 0, 0],
          c: [
            [-hx, -hy, -hz],
            [-hx, -hy, hz],
            [-hx, hy, hz],
            [-hx, hy, -hz],
          ],
        },
        {
          n: [0, 1, 0],
          c: [
            [-hx, hy, -hz],
            [-hx, hy, hz],
            [hx, hy, hz],
            [hx, hy, -hz],
          ],
        },
        {
          n: [0, -1, 0],
          c: [
            [-hx, -hy, -hz],
            [hx, -hy, -hz],
            [hx, -hy, hz],
            [-hx, -hy, hz],
          ],
        },
      ];
      const x = new Bytes().i32(faces.length).i32(faces.length);
      for (const f of faces) {
        x.ci(f.c.length);
        const v3 = (v: Vec) => x.f32(v[0]).f32(v[1]).f32(v[2]);
        v3(f.c[0]!);
        v3(f.n);
        v3(Math.abs(f.n[2]) > 0.5 ? [1, 0, 0] : [f.n[1], -f.n[0], 0]);
        v3(Math.abs(f.n[2]) > 0.5 ? [0, 1, 0] : [0, 0, -1]);
        for (const c of f.c) v3(c);
        x.u32(0).ci(0).ci(tex.wall).ci(0).ci(-1).ci(-1);
        x.raw(Buffer.from([0, 0, 0, 0])); // pan
      }
      return FakePackageBuilder.props(n, [], x.done());
    });
    const brush = b.add(`Model${i + 1}`, 'Model', (n) => {
      const x = new Bytes();
      x.f32(0).f32(0).f32(0).f32(1).f32(1).f32(1).u8(1); // bounding box
      x.f32(0).f32(0).f32(0).f32(1); // sphere
      x.ci(0).ci(0).ci(0).ci(0).ci(0); // no BSP of its own
      x.i32(0).i32(0); // shared sides, zones
      x.ci(polys);
      return FakePackageBuilder.props(n, [], x.done());
    });
    const cls = mv.cls ?? 'ElevatorMover';
    const k = counts.get(cls) ?? 0;
    counts.set(cls, k + 1);
    actorRefs.push(
      b.add(`${cls}${k}`, cls, (n) =>
        FakePackageBuilder.props(n, [
          { name: 'Location', vector: mv.at },
          { name: 'BasePos', vector: mv.at },
          { name: 'Brush', object: brush },
        ]),
      ),
    );
  });
  const zoneRefs: number[] = [];
  for (const z of spec.skyZones ?? []) {
    zoneRefs[z] = b.add(`SkyZoneInfo${z}`, 'SkyZoneInfo', (n) =>
      FakePackageBuilder.props(n, [{ name: 'Location', vector: [0, 0, 0] }]),
    );
    actorRefs.push(zoneRefs[z]);
  }

  // Geometry: one BSP node (and surface) per face, four vertices each.
  const points: Vec[] = [];
  const vectors: Vec[] = [];
  const nodes: { pool: number; surf: number; zone: number }[] = [];
  const surfs: {
    tex: number;
    flags: number;
    base: number;
    normal: number;
    u: number;
    v: number;
  }[] = [];
  const verts: number[] = [];
  const vecIndex = (v: Vec) => vectors.push(v) - 1;
  const face = (corners: Vec[], normal: Vec, texRef: number, zone: number, flags: number) => {
    const pool = verts.length;
    for (const c of corners) verts.push(points.push(c) - 1);
    const u: Vec = Math.abs(normal[2]) > 0.5 ? [1, 0, 0] : [normal[1], -normal[0], 0];
    surfs.push({
      tex: texRef,
      flags,
      base: pool === verts.length ? 0 : verts[pool]!,
      normal: vecIndex(normal),
      u: vecIndex(u),
      v: vecIndex(Math.abs(normal[2]) > 0.5 ? [0, 1, 0] : [0, 0, -1]),
    });
    nodes.push({ pool, surf: surfs.length - 1, zone });
  };
  for (const box of spec.boxes) {
    const [x0, y0, z0] = box.min;
    const [x1, y1, z1] = box.max;
    const s = box.room ? -1 : 1; // normals point into the room
    const zone = box.zone ?? 0;
    const flags = box.flags ?? 0;
    face(
      [
        [x0, y0, z1],
        [x1, y0, z1],
        [x1, y1, z1],
        [x0, y1, z1],
      ],
      [0, 0, s],
      box.room ? tex.ceil : tex.floor,
      zone,
      flags,
    );
    if (!box.noBottom || box.room)
      face(
        [
          [x0, y0, z0],
          [x0, y1, z0],
          [x1, y1, z0],
          [x1, y0, z0],
        ],
        [0, 0, -s],
        box.room ? tex.floor : tex.ceil,
        zone,
        flags,
      );
    face(
      [
        [x0, y0, z0],
        [x1, y0, z0],
        [x1, y0, z1],
        [x0, y0, z1],
      ],
      [0, -s, 0],
      tex.wall,
      zone,
      flags,
    );
    face(
      [
        [x0, y1, z0],
        [x0, y1, z1],
        [x1, y1, z1],
        [x1, y1, z0],
      ],
      [0, s, 0],
      tex.wall,
      zone,
      flags,
    );
    face(
      [
        [x0, y0, z0],
        [x0, y0, z1],
        [x0, y1, z1],
        [x0, y1, z0],
      ],
      [-s, 0, 0],
      tex.wall,
      zone,
      flags,
    );
    face(
      [
        [x1, y0, z0],
        [x1, y1, z0],
        [x1, y1, z1],
        [x1, y0, z1],
      ],
      [s, 0, 0],
      tex.wall,
      zone,
      flags,
    );
  }

  const model = b.add('Model0', 'Model', (n) => {
    const x = new Bytes();
    x.f32(0).f32(0).f32(0).f32(1).f32(1).f32(1).u8(1); // bounding box
    x.f32(0).f32(0).f32(0).f32(1); // sphere
    x.ci(vectors.length);
    for (const v of vectors) x.f32(v[0]).f32(v[1]).f32(v[2]);
    x.ci(points.length);
    for (const p of points) x.f32(p[0]).f32(p[1]).f32(p[2]);
    x.ci(nodes.length);
    for (const nd of nodes) {
      x.f32(0).f32(0).f32(1).f32(0); // plane
      x.u32(0).u32(0); // zone mask
      x.u8(0); // flags
      x.ci(nd.pool).ci(nd.surf).ci(-1).ci(-1).ci(0).ci(-1).ci(-1);
      x.ci(nd.zone).ci(nd.zone);
      x.u8(4);
      x.i32(-1).i32(-1);
    }
    x.ci(surfs.length);
    for (const sf of surfs) {
      x.ci(sf.tex).u32(sf.flags).ci(sf.base).ci(sf.normal).ci(sf.u).ci(sf.v);
      x.ci(-1).ci(-1);
      x.raw(Buffer.from([0, 0, 0, 0])); // pan
      x.ci(0); // brush actor
    }
    x.ci(verts.length);
    for (const v of verts) x.ci(v).ci(0);
    x.i32(0); // shared sides
    const zones = Math.max(
      1,
      (spec.skyZones ?? []).reduce((m, z) => Math.max(m, z + 1), 1),
    );
    x.i32(zones);
    for (let i = 0; i < zones; i++)
      x.ci(zoneRefs[i] ?? 0)
        .u32(0)
        .u32(0)
        .u32(0)
        .u32(0);
    x.ci(0); // polys
    return FakePackageBuilder.props(n, [], x.done());
  });

  b.add('MyLevel', 'Level', (n) => {
    const x = new Bytes();
    x.i32(actorRefs.length).i32(actorRefs.length);
    for (const r of actorRefs) x.ci(r);
    for (const s of ['unreal', '', 'Index.unr', '']) {
      x.ci(s.length + 1).raw(Buffer.from(`${s}\0`, 'latin1'));
    }
    x.ci(0); // options
    x.i32(7777).u32(0);
    x.ci(model);
    x.ci(0); // reach specs
    return FakePackageBuilder.props(n, [], x.done());
  });
  return b.build();
}

/**
 * A small arena for the demo website and tests: a hall with a balcony on two sides, four
 * pillars, a lower pit and a side room, items and player starts.
 */
export function fakeArena(): Buffer {
  return fakeLevelPackage({
    title: 'Demo Arena',
    author: 'Tourney',
    ambient: 24,
    skyZones: [1],
    // a lift in the pit (the simulator moves it up and down)
    movers: [{ at: [0, 0, -330], half: [128, 128, 10] }],
    boxes: [
      { min: [-2048, -2048, 0], max: [2048, 2048, 1024], room: true },
      // balconies (blocks the players stand on)
      { min: [-2048, 1024, 0], max: [2048, 2048, 384], noBottom: true },
      { min: [1024, -2048, 0], max: [2048, 1024, 384], noBottom: true },
      // pillars
      { min: [-1280, -1280, 0], max: [-1024, -1024, 1024], noBottom: true },
      { min: [-1280, 512, 0], max: [-1024, 768, 1024], noBottom: true },
      { min: [256, -1280, 0], max: [512, -1024, 1024], noBottom: true },
      { min: [256, 512, 0], max: [512, 768, 1024], noBottom: true },
      // pit and side room
      { min: [-512, -512, -320], max: [512, 512, 0], room: true },
      { min: [-3584, -768, 0], max: [-2048, 768, 512], room: true },
      // sky box (left out by the reader)
      { min: [20000, 20000, 20000], max: [21000, 21000, 21000], room: true, zone: 1 },
    ],
    actors: [
      { cls: 'PlayerStart', at: [-1800, -1800, 40], yaw: 8192 },
      { cls: 'PlayerStart', at: [1500, 1500, 424], yaw: 40960 },
      { cls: 'PlayerStart', at: [-3200, 0, 40] },
      { cls: 'PlayerStart', at: [1500, -1500, 424], yaw: 24576 },
      { cls: 'UDamage', at: [0, 0, -280] },
      { cls: 'UT_ShieldBelt', at: [1500, 0, 424] },
      { cls: 'HealthPack', at: [-3200, 600, 40] },
      { cls: 'Armor2', at: [0, 1500, 424] },
      { cls: 'ShockRifle', at: [-1500, 0, 40] },
      { cls: 'UT_FlakCannon', at: [0, -1500, 40] },
      { cls: 'UT_Eightball', at: [-600, 1500, 424] },
      { cls: 'MedBox', at: [700, 0, 40] },
      { cls: 'PathNode', at: [0, 0, 40] },
      { cls: 'PathNode', at: [-1500, -1500, 40] },
      // lights: white ones in the hall, a warm one in the side room, a blue spot on the pit
      { cls: 'Light', at: [-1200, -1200, 700], props: [{ name: 'LightRadius', byte: 80 }] },
      { cls: 'Light', at: [1200, 1200, 800], props: [{ name: 'LightRadius', byte: 80 }] },
      { cls: 'Light', at: [-1200, 1200, 700], props: [{ name: 'LightBrightness', byte: 128 }] },
      { cls: 'Light', at: [1200, -1200, 700] },
      {
        cls: 'Light',
        at: [-2800, 0, 400],
        props: [
          { name: 'LightHue', byte: 24 },
          { name: 'LightSaturation', byte: 80 },
          { name: 'LightBrightness', byte: 160 },
        ],
      },
      {
        cls: 'Spotlight',
        at: [0, 0, 900],
        props: [
          { name: 'Rotation', rotator: [-16384, 0, 0] },
          { name: 'LightEffect', byte: 12 },
          { name: 'LightHue', byte: 160 },
          { name: 'LightSaturation', byte: 60 },
          { name: 'LightBrightness', byte: 255 },
          { name: 'LightRadius', byte: 60 },
        ],
      },
    ],
  });
}
