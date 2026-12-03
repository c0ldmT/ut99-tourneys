import { describe, expect, it } from 'vitest';
import { pageForYou } from '../src/app/core/tournament-for-you';
import type { BracketState, MatchState, TournamentDetail } from '../src/app/core/types';

const tr = (k: string, p?: Record<string, string | number>) =>
  p ? `${k}(${Object.values(p).join(',')})` : k;

function match(over: Partial<MatchState> & { id: string }): MatchState {
  return {
    side: 'W',
    round: 1,
    index: 1,
    bestOf: 1,
    stage: null,
    status: 'ready',
    entrants: [null, null],
    sources: [
      { kind: 'slot', slot: 0 },
      { kind: 'slot', slot: 1 },
    ],
    winnerId: null,
    loserId: null,
    ...over,
  } as MatchState;
}

/** A single elimination of four: two semi finals and the final. */
function bracket(over: { standings?: BracketState['standings'] } = {}): BracketState {
  const matches = [
    match({ id: 'W1-1', index: 1, stage: 'semifinal', entrants: ['me', 'a'] }),
    match({ id: 'W1-2', index: 2, stage: 'semifinal', entrants: ['b', 'c'] }),
    match({
      id: 'W2-1',
      round: 2,
      stage: 'final',
      status: 'waiting',
      bestOf: 3,
      entrants: ['me', null],
      sources: [
        { kind: 'winner', matchId: 'W1-1' },
        { kind: 'winner', matchId: 'W1-2' },
      ],
    } as Partial<MatchState> & { id: string }),
  ];
  return {
    definition: { format: 'single', size: 4 },
    matches,
    byId: Object.fromEntries(matches.map((m) => [m.id, m])),
    standings: over.standings ?? [],
  } as unknown as BracketState;
}

const human = (id: string, name: string) => ({ id, kind: 'human', displayName: name, userId: id });

function detail(over: Record<string, unknown> = {}): TournamentDetail {
  return {
    id: 'cup',
    name: 'Cup',
    phase: 'running',
    kind: 'standard',
    settings: { teamSize: 1 },
    me: { registered: true, watching: false, entrantId: 'me', hasAccess: true },
    projection: {
      entrants: { me: human('me', 'Mario'), a: human('a', 'Anna'), b: human('b', 'Ben') },
      checkedIn: ['a'],
      bracket: bracket(),
    },
    ...over,
  } as unknown as TournamentDetail;
}

const mine = (matchId: string, state: string, opponent: string | null, bestOf = 1) => ({
  matchId,
  state,
  opponent,
  round: null,
  bestOf,
});

describe('for you on the tournament page (decision 436)', () => {
  it('shows the check-in to everyone, with who is on the server', () => {
    const t = detail({
      phase: 'checkIn',
      checkIn: { until: '2026-12-03T20:10:00Z', plays: true, done: false },
    });
    const fy = pageForYou(t, 'me', tr)!;
    expect(fy).toMatchObject({ kind: 'checkIn', tone: 'hot', connect: true, action: null });
    expect(fy.title).toBe('tp.fy.ciGo');
    expect(fy.until).toBe('2026-12-03T20:10:00Z');
    expect(fy.people.map((p) => [p.name, p.done])).toEqual([
      ['Mario', false],
      ['Anna', true],
      ['Ben', false],
    ]);
    // A spectator reads how many are there and gets no command.
    const watch = pageForYou(
      { ...t, checkIn: { until: t.checkIn!.until, plays: false, done: false } },
      null,
      tr,
    )!;
    expect(watch.title).toBe('tp.checkedIn(1,3)');
    expect(watch.connect).toBe(false);
  });

  it('names the own match by its round and the opponent', () => {
    const next = pageForYou(detail({ myMatch: mine('W1-1', 'next', 'Anna') }), 'me', tr)!;
    expect(next).toMatchObject({
      kind: 'next',
      tone: 't',
      title: 'list.fy.against(Anna)',
      note: 'tp.fy.stay',
      connect: true,
      matchId: 'W1-1',
    });
    expect(next.tags).toEqual(['bracket.nth(match.stage.semifinal,1)']);
    expect(next.action).toEqual({
      key: 'list.fy.toMatch',
      link: ['/t', 'cup', 'm', 'W1-1'],
      tone: '',
    });

    // Being played: the tile below has the way to the match.
    const live = pageForYou(detail({ myMatch: mine('W1-1', 'live', 'Anna') }), 'me', tr)!;
    expect(live).toMatchObject({ kind: 'live', note: null, action: null });

    // Drawn, not started: the first match.
    const first = pageForYou(
      detail({ phase: 'seeded', myMatch: mine('W1-1', 'next', 'Anna') }),
      'me',
      tr,
    )!;
    // The command waits in the fold below the bracket (decision 437).
    expect(first).toMatchObject({
      kind: 'first',
      label: 'tp.fy.first',
      note: null,
      connect: false,
    });
  });

  it('says who takes the open place of the next match', () => {
    const fy = pageForYou(detail({ myMatch: mine('W2-1', 'waiting', null, 3) }), 'me', tr)!;
    expect(fy.kind).toBe('waiting');
    expect(fy.title).toBe(
      'list.fy.against(bracket.winnerOf(bracket.nth(match.stage.semifinal,2)))',
    );
    expect(fy.tags).toEqual(['match.stage.final', 'Bo3']);
  });

  it('gives a Dream Team manager no command, and says when the team is out', () => {
    const t = detail({
      kind: 'udt',
      me: { registered: true, watching: false, entrantId: null, hasAccess: false },
      myMatch: mine('W1-1', 'next', 'Anna'),
    });
    expect(pageForYou(t, 'me', tr)).toMatchObject({ tone: 'dt', connect: false, note: null });
    const out = detail({
      projection: {
        entrants: {},
        checkedIn: [],
        bracket: bracket({
          standings: [{ entrantId: 'me', placement: 3, wins: 1, losses: 1 }],
        } as never),
      },
    });
    expect(pageForYou(out, 'me', tr)).toMatchObject({
      kind: 'out',
      tone: 'off',
      title: 'tp.res.place(3)',
      tags: ['tp.res.record(1,1)'],
    });
    // Who only watches gets nothing.
    expect(pageForYou(detail(), null, tr)).toBeNull();
  });

  it('points the own league game to the lineup until it is drawn', () => {
    const league = { home: 'Aces', away: 'Nexus', mine: true };
    const open = pageForYou(
      detail({ kind: 'udt', phase: 'draft', league, projection: null }),
      null,
      tr,
    )!;
    expect(open).toMatchObject({
      kind: 'fixture',
      tone: 'dt',
      label: 'tp.fy.league',
      title: 'tp.fy.lineupOpen',
      note: 'tp.fy.lgLineup',
      action: { key: 'list.fy.lineup', link: ['/udt/team'], tone: 'udt' },
    });
    const drawn = pageForYou(
      detail({ kind: 'udt', phase: 'seeded', league, myMatch: mine('W1-1', 'next', 'Aces') }),
      'me',
      tr,
    )!;
    expect(drawn).toMatchObject({
      title: 'list.fy.against(Aces)',
      note: 'tp.fy.drawn',
      action: null,
    });
    // Someone else's game, a game that is over and a brawl: nothing.
    expect(
      pageForYou(
        detail({ kind: 'udt', phase: 'draft', league: { ...league, mine: false } }),
        null,
        tr,
      ),
    ).toBeNull();
    expect(pageForYou(detail({ kind: 'udt', phase: 'finished', league }), 'me', tr)).toBeNull();
    expect(pageForYou(detail({ brawl: {} }), 'me', tr)).toBeNull();
  });
});
