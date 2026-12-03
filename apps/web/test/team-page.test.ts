import { describe, expect, it } from 'vitest';
import { ledgerDays, localDay } from '../src/app/core/finance';
import { teamTodo } from '../src/app/core/team-todo';
import type { UdtLedgerEntry, UdtRosterBot } from '../src/app/core/types';

const bot = (name: string, over: Record<string, unknown> = {}): UdtRosterBot =>
  ({
    botId: name.toLowerCase(),
    name,
    stamina: 100,
    slots: 1,
    udtTraits: [],
    dmSlot: null,
    mhSlot: null,
    bench: null,
    own: null,
    prestige: null,
    ...over,
  }) as unknown as UdtRosterBot;
const own = (points: number, maxed = false) => ({ points, maxed, prestige: null });

describe('the to-do list of My team (decision 441)', () => {
  it('lists points to give, then tired bots, then free trait slots', () => {
    const roster = [
      bot('Nova', { own: own(4), dmSlot: 1, slots: 3, udtTraits: [{}, {}, {}] }),
      bot('Visse', { stamina: 34, dmSlot: 2, slots: 5, udtTraits: [{}, {}] }),
      bot('Echo', { own: own(1), slots: 3, udtTraits: [{}] }),
    ];
    expect(teamTodo(roster, 2, 40).map((x) => [x.kind, x.name, x.n, x.tab])).toEqual([
      ['points', 'Nova', 4, 'dev'],
      ['points', 'Echo', 1, 'dev'],
      ['tired', 'Visse', 34, 'stamina'],
      ['slots', 'Visse', 3, 'traits'],
      ['slots', 'Echo', 2, 'traits'],
    ]);
  });

  it('names free slots only while trait cards wait, the three emptiest bots', () => {
    const roster = [1, 2, 3, 4].map((n) =>
      bot(`B${n}`, { slots: 5, udtTraits: Array.from({ length: n }, () => ({})) }),
    );
    expect(teamTodo(roster, 0, 40)).toEqual([]);
    expect(teamTodo(roster, 1, 40).map((x) => [x.name, x.n])).toEqual([
      ['B1', 4],
      ['B2', 3],
      ['B3', 2],
    ]);
  });

  it('leaves out what cannot be done: a playing bot, a maxed bot, a tired bot without a place', () => {
    const roster = [
      bot('Playing', { own: own(3), playing: true, slots: 3 }),
      bot('Maxed', { own: own(2, true) }),
      bot('Resting', { stamina: 10 }),
      bot('Prestige', { own: { points: 0, maxed: true, prestige: { free: 2 } } }),
    ];
    expect(teamTodo(roster, 0, 40).map((x) => [x.kind, x.name, x.n])).toEqual([
      ['prestige', 'Prestige', 2],
    ]);
  });
});

describe('the ledger by day (decision 441)', () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 0, 0).toISOString();
  const entry = (id: string, amount: number, iso: string): UdtLedgerEntry => ({
    id,
    season: 1,
    kind: 'udt_reward',
    amount,
    ref: id,
    at: iso,
    meta: null,
  });
  const entries = [
    entry('a', -500, at(14, 13)),
    entry('b', 90, at(14, 9)),
    entry('c', 1420, at(12, 4)),
    entry('d', -360, at(12, 4)),
  ];

  it('groups the bookings by the local day, each day with its sum', () => {
    const days = ledgerDays(entries);
    expect(days.map((d) => [d.day, d.sum, d.entries.map((e) => e.id).join('')])).toEqual([
      ['2026-12-14', -410, 'ab'],
      ['2026-12-12', 1060, 'cd'],
    ]);
    expect(localDay(at(5, 23))).toBe('2026-12-05');
  });

  it('keeps what came in or what went out', () => {
    expect(ledgerDays(entries, 'in').map((d) => [d.day, d.sum])).toEqual([
      ['2026-12-14', 90],
      ['2026-12-12', 1420],
    ]);
    expect(ledgerDays(entries, 'out').map((d) => d.sum)).toEqual([-500, -360]);
    expect(ledgerDays([], 'all')).toEqual([]);
  });
});
