import { describe, expect, it } from 'vitest';
import { forecastMs, gamesOf, gamesPerMatch, runOf } from '../src/plan/plan-durations.js';
import {
  assign,
  capacity,
  fits,
  gaps,
  lengths,
  regular,
  stats,
  utilization,
  type PlanItem,
  type PlanServer,
} from '../src/plan/plan-model.js';

const MIN = 60_000;
const H = 60 * MIN;
const DAY0 = Date.UTC(2026, 11, 7); // a Monday, 00:00
const at = (h: number, m = 0) => DAY0 + h * H + m * MIN;

const servers: PlanServer[] = [
  { id: 'a', name: 'A', pool: true, online: true },
  { id: 'b', name: 'B', pool: true, online: true },
  { id: 'c', name: 'C', pool: false, online: true },
];

function item(over: Partial<PlanItem>): PlanItem {
  return {
    key: over.key ?? 'x',
    source: 'series',
    kind: 'tournament',
    title: over.key ?? 'x',
    ref: null,
    start: at(20),
    avgMs: 40 * MIN,
    safeMs: 50 * MIN,
    estimated: false,
    state: 'projected',
    place: { auto: null },
    extra: 0,
    link: null,
    ...over,
  };
}

describe('resource plan model (decision 408)', () => {
  it('places reservations and fixed servers first, then the pool by start', () => {
    const r = assign(
      [
        item({ key: 'auto1', start: at(20), place: { auto: 'a' } }),
        item({ key: 'fixedA', start: at(20, 30), place: { fixed: 'a' } }),
        item({
          key: 'league',
          source: 'league',
          kind: 'league',
          start: at(22),
          place: { all: ['a', 'b'] },
        }),
        item({ key: 'auto2', start: at(20, 10), place: { auto: null } }),
        item({ key: 'auto3', start: at(22, 10), place: { auto: 'b' } }),
      ],
      servers,
    );
    const where = (key: string) => r.blocks.filter((b) => b.key === key).map((b) => b.server);
    expect(where('league')).toEqual(['a', 'b']);
    expect(where('fixedA')).toEqual(['a']);
    // Its preferred server is taken at 20:30: the next one of the pool.
    expect(where('auto1')).toEqual(['b']);
    expect(r.blocks.find((b) => b.key === 'auto1')?.auto).toBe(true);
    // No pool server is free at 20:10: it would wait until auto1 is over on B.
    const c2 = r.conflicts.find((c) => c.key === 'auto2');
    expect(c2).toMatchObject({ reason: 'noServer', waitUntil: at(20, 50) });
    expect(r.conflicts.find((c) => c.key === 'auto3')).toMatchObject({ reason: 'noServer' });
    // The server out of the pool stays free.
    expect(r.busy.get('c')).toEqual([]);
  });

  it('reports two fixed tournaments on one server and keeps what ran', () => {
    const r = assign(
      [
        item({
          key: 'ran',
          state: 'done',
          start: at(19),
          avgMs: 90 * MIN,
          safeMs: 90 * MIN,
          place: { fixed: 'a' },
        }),
        item({ key: 'one', start: at(20), place: { fixed: 'a' } }),
      ],
      servers,
    );
    expect(r.blocks.map((b) => b.key)).toEqual(['ran']);
    expect(r.conflicts[0]).toMatchObject({
      key: 'one',
      reason: 'overlap',
      server: 'a',
      with: 'ran',
      withSource: 'series',
      // Its server is free again when the earlier one is over.
      waitUntil: at(20, 30),
    });
  });

  it('counts the extra servers of a parallel tournament as planned', () => {
    const r = assign(
      [
        item({ key: 'par', place: { auto: 'a' }, extra: 2 }),
        item({ key: 'late', start: at(20, 20), place: { auto: null } }),
      ],
      servers,
    );
    const par = r.blocks.filter((b) => b.key.startsWith('par'));
    expect(par.map((b) => [b.server, b.extra])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    // Only one extra server of the pool was free.
    expect(r.conflicts.find((c) => c.key === 'par')).toMatchObject({
      reason: 'extraShort',
      missing: 1,
    });
    expect(r.conflicts.find((c) => c.key === 'late')?.reason).toBe('noServer');
  });

  it('takes the preferred server without a pool and runs where it ran', () => {
    const solo: PlanServer[] = [{ id: 'a', name: 'A', pool: false, online: true }];
    const r = assign(
      [
        item({ key: 'auto', place: { auto: 'a' } }),
        item({ key: 'live', state: 'live', start: at(18), place: { fixed: 'a' }, alsoOn: ['z'] }),
      ],
      solo,
    );
    expect(r.blocks.map((b) => [b.key, b.server])).toEqual([
      ['live', 'a'],
      ['live+z', 'z'],
      ['auto', 'a'],
    ]);
  });

  it('finds gaps on the quarter hours, free servers per quarter and the use of a day', () => {
    const r = assign(
      [
        item({
          key: 'x',
          start: at(10, 5),
          avgMs: 40 * MIN,
          safeMs: 50 * MIN,
          place: { fixed: 'a' },
        }),
        item({ key: 'y', start: at(12), avgMs: 60 * MIN, safeMs: 60 * MIN, place: { fixed: 'a' } }),
      ],
      servers,
    );
    const g = gaps(r.busy, ['a'], DAY0, DAY0 + 24 * H);
    expect(g.map((x) => [(x.start - DAY0) / MIN, (x.end - DAY0) / MIN])).toEqual([
      [0, 600],
      [660, 720],
      [780, 1440],
    ]);
    const cap = capacity(r.busy, ['a', 'b'], DAY0, DAY0 + 24 * H);
    expect(cap).toHaveLength(96);
    expect(cap[40]).toBe(1); // 10:00-10:15 (10:05 starts in it)
    expect(cap[39]).toBe(2);
    expect(cap[44]).toBe(2); // 11:00: x is over at 10:55
    expect(utilization(r.blocks, ['a'], DAY0, DAY0 + 24 * H)).toBeCloseTo(100 / 1440);
  });

  it('finds windows free in every week and checks a new start', () => {
    const week = 7 * 24 * H;
    const items = [0, 1, 2].map((w) =>
      item({
        key: `m${w}`,
        start: at(18) + w * week,
        avgMs: 60 * MIN,
        safeMs: 60 * MIN,
        place: { fixed: 'a' },
      }),
    );
    // Only in the second week: the window shrinks to the time free in all three.
    items.push(
      item({
        key: 'once',
        start: at(21) + week,
        avgMs: 60 * MIN,
        safeMs: 60 * MIN,
        place: { fixed: 'a' },
      }),
    );
    const r = assign(items, servers);
    const days = [0, 1, 2].map((w) => ({
      weekday: 1,
      start: DAY0 + w * week,
      end: DAY0 + w * week + 24 * H,
    }));
    const w = regular(r.busy, ['a'], days);
    expect(w.map((x) => [x.from, x.to, x.weeks])).toEqual([
      [0, 1080, 3],
      [1140, 1260, 3],
      [1320, 1440, 3],
    ]);
    expect(fits(r.busy, servers, 'a', at(18, 30), 30 * MIN)).toEqual({ ok: false, with: 'm0' });
    expect(fits(r.busy, servers, null, at(18, 30), 30 * MIN)).toEqual({ ok: true, server: 'b' });
  });

  it('trusts measured lengths from three runs on', () => {
    expect(stats([30, 10, 20, 40])).toEqual({ n: 4, avg: 25, median: 20, p10: 10, p90: 40 });
    expect(lengths(stats([40 * MIN, 50 * MIN, 60 * MIN]), 30 * MIN)).toEqual({
      avgMs: 50 * MIN,
      safeMs: 60 * MIN,
      estimated: false,
    });
    expect(lengths(stats([40 * MIN]), 40 * MIN)).toEqual({
      avgMs: 40 * MIN,
      safeMs: 50 * MIN,
      estimated: true,
    });
  });
});

describe('durations from the event log (decision 408)', () => {
  const ev = (type: string, min: number, matchId?: string, game?: number) => ({
    type,
    at: DAY0 + min * MIN,
    ...(matchId ? { matchId } : {}),
    ...(game ? { game } : {}),
  });

  it('measures a run without its pauses', () => {
    const run = runOf([
      ev('tournament.started', 0),
      ev('tournament.paused', 10),
      ev('tournament.resumed', 25),
      ev('tournament.finished', 60),
    ]);
    expect(run).toMatchObject({ start: DAY0, finished: true, pausedMs: 15 * MIN, ms: 45 * MIN });
    expect(runOf([ev('tournament.started', 0)]).ms).toBeNull();
    expect(runOf([ev('tournament.started', 0), ev('tournament.aborted', 5)])).toMatchObject({
      finished: false,
      ms: 5 * MIN,
    });
  });

  it('measures games and the breaks between them', () => {
    const g = gamesOf([
      ev('tournament.started', 0),
      ev('match.started', 1, 'W1-1', 1),
      ev('match.gameFinished', 7, 'W1-1', 1),
      ev('match.started', 8, 'W1-1', 2),
      ev('match.started', 9, 'W1-1', 2), // a second start of the same game (restart) counts once
      ev('match.gameFinished', 14, 'W1-1', 2),
      ev('tournament.paused', 15),
      ev('tournament.resumed', 40),
      ev('match.started', 41, 'W1-2', 1),
      ev('match.gameFinished', 47, 'W1-2', 1),
    ]);
    expect(g.games.map((x) => x / MIN)).toEqual([6, 6, 6]);
    expect(g.breaks.map((x) => x / MIN)).toEqual([1]);
  });

  it('forecasts a format from the game and break of its mode', () => {
    expect([1, 3, 5].map(gamesPerMatch)).toEqual([1, 2.5, 4]);
    const game = { gameMs: 6 * MIN, breakMs: 1 * MIN };
    // Single elimination of 8: 7 matches, 7 games, 6 breaks.
    expect(forecastMs({ format: 'single', size: 8, bestOf: 1, parallel: 1 }, game)).toBe(48 * MIN);
    // Two servers: half of the gain of a second server.
    expect(forecastMs({ format: 'single', size: 8, bestOf: 1, parallel: 2 }, game)).toBe(32 * MIN);
  });
});
