import { describe, expect, it } from 'vitest';
import {
  beyond,
  byStart,
  forYou,
  inWorld,
  plannedEditions,
  readFilter,
  roundParts,
} from '../src/app/core/start-page';
import type { SeriesOverview, TournamentSummary } from '../src/app/core/types';

const tr = (k: string, p?: Record<string, string | number>) =>
  p ? `${k}(${Object.values(p).join(',')})` : k;
const NOW = Date.parse('2026-12-03T12:00:00Z');
const H = 3_600_000;

function t(over: Partial<TournamentSummary>): TournamentSummary {
  return {
    id: 'x',
    name: 'Cup',
    phase: 'draft',
    format: 'single',
    size: 8,
    teamSize: 1,
    teams: 0,
    registered: 0,
    registeredMe: false,
    registrationOpen: true,
    scheduledAt: null,
    createdAt: '2026-12-01T10:00:00Z',
    ...over,
  };
}

describe('the start page (decision 426)', () => {
  it('maps the stored filters of before to the two worlds', () => {
    expect(readFilter(JSON.stringify({ kind: 'league', mode: '1v1', mine: true }))).toEqual({
      kind: 'dt',
      mode: '1v1',
      mine: true,
    });
    expect(readFilter(JSON.stringify({ kind: 'classic', status: 'x' }))).toEqual({
      kind: 'classic',
    });
    expect(readFilter('not json')).toEqual({});
    expect(readFilter(null)).toEqual({});
  });

  it('puts every Dream Team tournament into its world', () => {
    expect(inWorld({ kind: 'udt' }, 'dt')).toBe(true);
    expect(inWorld({ kind: 'udt' }, 'classic')).toBe(false);
    expect(inWorld({ kind: 'standard' }, 'classic')).toBe(true);
    expect(inWorld({ kind: 'standard' }, undefined)).toBe(true);
  });

  it('sorts what comes up by start, those without a date last', () => {
    const list = [
      t({ id: 'none-old', createdAt: '2026-11-01T00:00:00Z' }),
      t({ id: 'sat', scheduledAt: '2026-12-05T20:00:00Z' }),
      t({ id: 'none-new', createdAt: '2026-12-02T00:00:00Z' }),
      t({ id: 'fri', scheduledAt: '2026-12-04T20:00:00Z' }),
    ];
    expect(byStart(list).map((x) => x.id)).toEqual(['fri', 'sat', 'none-old', 'none-new']);
    expect(beyond('2026-12-11T12:00:00Z', NOW)).toBe(true);
    expect(beyond('2026-12-09T12:00:00Z', NOW)).toBe(false);
    expect(beyond(null, NOW)).toBe(false);
  });

  it('names a round by its stage, else its number, with the side in a double elimination', () => {
    expect(roundParts({ side: 'W', round: 2, stage: 'semifinal', double: false }, tr)).toEqual([
      'match.stage.semifinal',
    ]);
    expect(roundParts({ side: 'L', round: 3, stage: null, double: true }, tr)).toEqual([
      'bracket.losers',
      'match.round(3)',
    ]);
    expect(roundParts({ side: 'GF', round: 1, stage: 'grandFinal', double: true }, tr)).toEqual([
      'match.stage.grandFinal',
    ]);
    expect(roundParts(null, tr)).toEqual([]);
  });

  it('shows the planned editions of the series within the week', () => {
    const s = (id: string, at: string, tid: string | null = null): SeriesOverview =>
      ({ id, active: true, next: { id: tid, name: id, at } }) as SeriesOverview;
    const list = [
      s('soon', '2026-12-04T20:00:00Z'),
      s('later', '2026-12-20T20:00:00Z'),
      s('made', '2026-12-04T20:00:00Z', 't1'),
    ];
    expect(plannedEditions(list, NOW).map((x) => x.id)).toEqual(['soon']);
  });

  it('lists the check-in first, then the own match, then registrations within two days', () => {
    const items = forYou(
      [
        t({
          id: 'reg',
          registeredMe: true,
          scheduledAt: new Date(NOW + 20 * H).toISOString(),
          kind: 'udt',
          myBots: { names: ['Nova'], ids: ['b1'], picked: false, tired: [] },
        }),
        t({ id: 'far', registeredMe: true, scheduledAt: new Date(NOW + 90 * H).toISOString() }),
        t({
          id: 'run',
          phase: 'running',
          registeredMe: true,
          myMatch: {
            matchId: 'W2-1',
            state: 'next',
            opponent: 'Brock',
            round: { side: 'W', round: 2, stage: 'semifinal', double: false },
            bestOf: 3,
          },
        }),
        t({
          id: 'ci',
          phase: 'checkIn',
          registeredMe: true,
          server: 'Main',
          checkIn: { until: '2026-12-03T12:10:00Z', done: false },
        }),
        t({
          id: 'in',
          phase: 'checkIn',
          registeredMe: true,
          checkIn: { until: '2026-12-03T12:10:00Z', done: true },
        }),
      ],
      NOW,
      tr,
      (iso) => iso.slice(11, 16),
    );
    expect(items.map((i) => i.id)).toEqual(['ci-ci', 'm-run', 'r-reg']);
    expect(items[0]).toMatchObject({ tone: 'hot', action: 'list.fy.connect' });
    expect(items[1]).toMatchObject({
      title: 'list.fy.next(Brock)',
      link: ['/t', 'run', 'm', 'W2-1'],
      facts: [
        { label: 'list.fy.round', value: 'match.stage.semifinal' },
        { label: 'list.fy.format', value: 'Bo3' },
      ],
    });
    // A Dream Team cup in the draft: the bots are picked right there.
    expect(items[2]).toMatchObject({ tone: 'dt', pick: true, action: 'udt.pick.open' });
  });
});
