import { describe, expect, it } from 'vitest';
import { BEAM_MS, BeamTracker, beamsAt, REFIRE_MS } from '../src/app/core/live-beams';
import { direct } from '../src/app/core/live-director';
import {
  callAt,
  FeedClock,
  killsByName,
  recentKills,
  sideScore,
  thoughtsAt,
  traitsAt,
  type FeedEntry,
} from '../src/app/core/live-hud';
import { killNear, marksOf } from '../src/app/core/live-markers';
import {
  trackAt,
  trackBeams,
  trackShotsAt,
  trackVitals,
  type Dot,
  type StoredTrack,
} from '../src/app/core/live-map';

const dot = (key: string, o: Partial<Dot> = {}): Dot => ({
  key,
  name: key,
  side: 'a',
  bot: true,
  monster: false,
  boss: false,
  x: 0,
  y: 0,
  z: 40,
  angle: 0,
  firing: false,
  ...o,
});

const kill = (o: Partial<FeedEntry>): FeedEntry => ({
  at: 0,
  sec: 0,
  killer: 'Xan',
  killerSide: 'a',
  victim: 'Brock',
  victimSide: 'b',
  weapon: 'Shock Rifle',
  headshot: false,
  firstBlood: false,
  suicide: false,
  teamKill: false,
  monster: false,
  spree: 0,
  multi: 0,
  ...o,
});

describe('single shots of the shock and sniper rifle (decision 414)', () => {
  it('draws one beam per shot at UT pace while the trigger is held, not one long beam', () => {
    const b = new BeamTracker();
    const firing = dot('p0', { firing: true, weapon: 's', hit: { x: 500, y: 0, z: 40 } });
    const shots = new Set<number>();
    const seen: number[] = [];
    for (let t = 0; t <= 2000; t += 50) {
      b.frame([firing], t);
      for (const x of b.beams) shots.add(x.at);
      seen.push(b.at(t).length);
    }
    // shots at 0, 790, 1580 ms (the pace from the frame the shot was due)
    expect([...shots]).toEqual([0, 800, 1600]);
    expect(REFIRE_MS['s']).toBe(790);
    // a beam is seen only BEAM_MS long: about a third of the time there is one
    expect(seen.filter((n) => n > 0).length).toBe(3 * Math.ceil(BEAM_MS / 50));
  });

  it('takes the counted shots of mod 0.32.0 and ignores the held trigger then', () => {
    const b = new BeamTracker();
    const counted = dot('p0', {
      firing: true,
      weapon: 's',
      fired: 2,
      hit: { x: 300, y: 0, z: 40 },
    });
    b.sample([counted], 1000, 500);
    b.frame([counted], 1000);
    expect(b.beams.map((x) => x.at)).toEqual([750, 1000]);
    // the minigun stays a steady beam (drawn from the dots)
    const mini = dot('p1', { firing: true, weapon: 'm', hit: { x: 1, y: 1, z: 1 } });
    b.frame([mini], 1100);
    expect(b.beams).toHaveLength(2);
  });

  it('starts the pace afresh when the trigger is released', () => {
    const b = new BeamTracker();
    const on = dot('p0', { firing: true, weapon: 'n', hit: { x: 1, y: 0, z: 0 } });
    b.frame([on], 0);
    b.frame([dot('p0', { weapon: 'n' })], 100);
    b.frame([on], 200);
    expect(b.beams.map((x) => x.at)).toEqual([0, 200]);
  });
});

describe('the HUD over the live map (decision 415)', () => {
  const feed: FeedEntry[] = [
    kill({ sec: 10, at: 10_000, firstBlood: true }),
    kill({
      sec: 20,
      at: 20_000,
      killer: 'Brock',
      killerSide: 'b',
      victim: 'Xan',
      victimSide: 'a',
      headshot: true,
    }),
    kill({ sec: 30, at: 30_000, multi: 2 }),
    kill({
      sec: 31,
      at: 31_000,
      suicide: true,
      killer: '',
      killerSide: null,
      victim: 'Xan',
      victimSide: 'a',
    }),
    {
      ...kill({ sec: 32, at: 32_000 }),
      kind: 'thought',
      thought: { state: 'hunt', target: 'Brock' },
    },
    {
      ...kill({ sec: 40, at: 40_000 }),
      kind: 'trait',
      trait: { code: 'qd', dur: 6, kills: 1, died: false },
    },
  ];

  it('counts the standing as UT does at the moment the map plays', () => {
    const c = new FeedClock(feed, false);
    const seen = c.upTo(31_000);
    expect(sideScore(seen, 'a')).toBe(1); // two kills, one suicide
    expect(sideScore(seen, 'b')).toBe(1);
    expect(killsByName(seen).get('xan')).toBe(1);
    // live: on the bridge's clock
    expect(new FeedClock(feed, true).upTo(15_000)).toHaveLength(1);
  });

  it('lists the last kills and plays the announcements', () => {
    const c = new FeedClock(feed, false);
    expect(recentKills(c.upTo(31_000), 31_000).map((x) => x.e.sec)).toEqual([30, 31]);
    expect(callAt(c.upTo(10_500), 10_500)?.text).toBe('First Blood');
    expect(callAt(c.upTo(20_100), 20_100)?.text).toBe('Head Shot');
    expect(callAt(c.upTo(30_100), 30_100)?.text).toBe('Double Kill');
    expect(callAt(c.upTo(29_000), 29_000)).toBeNull();
    // a Monster Hunt objective done a second ago
    expect(callAt([], 5000, [4000], 5)?.i18n).toEqual({
      key: 'lmap.call.objective',
      params: { n: 1, of: 5 },
    });
  });

  it('knows what the bots are up to and their trait episodes (decision 420)', () => {
    const c = new FeedClock(feed, false);
    expect(thoughtsAt(c.upTo(33_000)).get('xan')).toEqual({ state: 'hunt', target: 'Brock' });
    expect(traitsAt(c.entries, 36_000).get('xan')).toEqual(['qd']);
    expect(traitsAt(c.entries, 33_000).size).toBe(0);
  });
});

describe('the auto camera director (decision 416)', () => {
  it('shows a fight and names it, keeps the one shown when nothing happens', () => {
    const dots = [
      dot('p0', { x: 0, side: 'a' }),
      dot('p1', { x: 400, side: 'b' }),
      dot('p2', { x: 9000, side: 'a' }),
    ];
    const pick = direct(dots, 'p2', {
      hits: [{ key: 'p1', amount: 60 }],
      kills: new Map(),
      amps: new Set(),
    });
    expect(pick?.reason).toBe('fight');
    expect(['p0', 'p1']).toContain(pick?.key);
    const calm = direct([dot('p0', { x: 0 }), dot('p1', { x: 9000, side: 'b' })], 'p1', {
      hits: [],
      kills: new Map(),
      amps: new Set(),
    });
    expect(calm).toEqual({ key: 'p1', reason: 'calm' });
  });

  it('counts monsters and bosses in Monster Hunt (all hunters are one side)', () => {
    const dots = [
      dot('p0', { x: 0 }),
      dot('p1', { x: 5000 }),
      dot('mTitan', { x: 5600, monster: true, boss: true, side: null }),
    ];
    expect(direct(dots, 'p0', { hits: [], kills: new Map(), amps: new Set() })).toEqual({
      key: 'p1',
      reason: 'boss',
    });
  });
});

describe('the replay time bar (decision 417)', () => {
  it('marks kills, big ones, items and trait episodes, and jumps from kill to kill', () => {
    const marks = marksOf(
      [
        kill({ sec: 10, firstBlood: true }),
        kill({ sec: 50 }),
        { ...kill({ sec: 60 }), kind: 'item', item: 'amp' },
        {
          ...kill({ sec: 70 }),
          kind: 'trait',
          trait: { code: 'qd', dur: 5, kills: 0, died: false },
        },
      ],
      [80],
    );
    expect(marks.map((m) => [m.kind, m.sec])).toEqual([
      ['big', 10],
      ['kill', 50],
      ['item', 60],
      ['trait', 65],
      ['objective', 80],
    ]);
    expect(killNear(marks, 0, 1)).toBe(7);
    expect(killNear(marks, 7, 1)).toBe(47);
    expect(killNear(marks, 47, -1)).toBe(7);
  });
});

describe('track v2 (decision 419)', () => {
  const tr: StoredTrack = {
    v: 2,
    matchId: 'W1-1',
    game: 1,
    run: 0,
    players: { '0': { name: 'Xan', side: 'a', bot: true } },
    samples: [
      [0, 0, 0, 0, 40, 0],
      [0.5, 0, 100, 0, 40, 0],
    ],
    pose: [
      [0, 20, 4],
      [0, 20, 4],
    ],
    weapons: [
      [0, 0, 'r'],
      [0.4, 0, 's'],
    ],
    vitals: [
      [0, 0, 100, 0, 0],
      [0.3, 0, 55, 50, 1],
    ],
    shots: [[0.45, 0, 's', 900, 0, 40]],
    proj: [[0.2, ['r', 0, 10, 0, 40, 900, 0, 0]]],
    monsters: [[0, ['Titan1', 1, 500, 0, 40, 64, 900, 2]]],
  };

  it('replays pitch, firing, weapon, vitals, shots, projectiles and the monsters', () => {
    const [p, m] = trackAt(tr, 0.45);
    expect(p).toMatchObject({ key: 'p0', pitch: 20, firing: true, weapon: 's' });
    expect(m).toMatchObject({ monster: true, health: 900, look: 'titan~2' });
    expect(m!.angle).toBeCloseTo(Math.PI / 2);
    expect(trackVitals(tr, 0, 0.35)).toMatchObject({ health: 55, armor: 50, powerups: 1 });
    const beams = trackBeams(tr);
    expect(beams).toMatchObject([{ key: 'p0', w: 's', at: 450, to: { x: 900 } }]);
    expect(beamsAt(beams, 500)).toHaveLength(1);
    expect(trackShotsAt(tr, 300)?.a.shots).toMatchObject([{ k: 'r', x: 10, vx: 900 }]);
    expect(trackShotsAt(tr, 1500)).toBeUndefined();
    // a version 1 track has none of it
    const v1: StoredTrack = { ...tr, v: 1, pose: undefined, weapons: undefined, vitals: undefined };
    expect(trackAt(v1, 0.45)[0]!.weapon).toBeUndefined();
    expect(trackVitals(v1, 0, 1)).toBeNull();
  });
});
