import { describe, expect, it } from 'vitest';
import {
  betsOpen,
  challengeForYou,
  challengeState,
  challengeTile,
  eveningDates,
  eveningParts,
  formatTags,
  scoreParts,
  winnerSide,
} from '../src/app/core/challenge-page';
import type { UdtChallenge, UdtChallenges } from '../src/app/core/types';

const tr = (k: string, p?: Record<string, string | number>) =>
  p ? `${k}(${Object.values(p).join(',')})` : k;

const ch = (over: Partial<UdtChallenge> = {}): UdtChallenge =>
  ({
    id: 'c1',
    status: 'accepted',
    mode: 'dm',
    teamSize: 1,
    bestOf: 1,
    map: null,
    hardness: null,
    stake: 200,
    pot: 400,
    prize: 380,
    scheduledAt: '2026-12-15T18:00:00.000Z',
    round: 1,
    tournamentId: null,
    winner: null,
    from: { userId: 'me', name: 'Nexus', tag: 'NX', ai: false },
    to: { userId: 'u2', name: 'Iron', tag: 'IG', ai: false },
    open: null,
    incoming: false,
    mine: true,
    ...over,
  }) as UdtChallenge;

const view = (over: Partial<UdtChallenges> = {}): UdtChallenges =>
  ({
    incoming: [],
    outgoing: [],
    open: [],
    upcoming: [],
    recent: [],
    rules: { from: '19:00', to: '22:00' },
    spendable: 1000,
    tier: 0,
    me: 'me',
    ...over,
  }) as UdtChallenges;

describe('challenge pages (decision 440)', () => {
  it('names the format as tags', () => {
    expect(formatTags(ch({ teamSize: 3, bestOf: 5 }), tr)).toEqual(['3v3', 'Bo5']);
    expect(formatTags(ch({ mode: 'mh', hardness: 'hard' }), tr)).toEqual([
      'udt.ch.mode.mh',
      'udt.ch.hard.hard',
    ]);
  });

  it('shows the score challenger first: frags, games, race times', () => {
    expect(scoreParts(ch())).toBeNull();
    expect(scoreParts(ch({ score: { kind: 'frags', from: 20, to: 13 } }))).toEqual(['20', '13']);
    expect(scoreParts(ch({ score: { kind: 'games', from: 1, to: 2 } }))).toEqual(['1', '2']);
    expect(scoreParts(ch({ score: { kind: 'time', from: 598_000, to: null } }))).toEqual([
      '9:58',
      '–',
    ]);
    expect(winnerSide(ch({ winner: 'u2' }))).toBe(1);
    expect(winnerSide(ch({ winner: 'me' }))).toBe(0);
    expect(winnerSide(ch())).toBeNull();
  });

  it('tells where a challenge stands and when the bets are open', () => {
    expect(challengeState(ch({ status: 'pending' }))).toBe('pending');
    expect(challengeState(ch())).toBe('booked');
    const drawn = ch({ status: 'locked', phase: 'seeded', tournamentId: 't' });
    expect(challengeState(drawn)).toBe('drawn');
    expect(betsOpen(drawn)).toBe(true);
    const live = ch({ status: 'locked', phase: 'running', tournamentId: 't' });
    expect(challengeState(live)).toBe('live');
    expect(betsOpen(live)).toBe(false);
    expect(challengeState(ch({ status: 'played' }))).toBe('done');
    expect(challengeState(ch({ status: 'expired' }))).toBe('off');
  });

  it('makes the tile of the start page: soon, then the result with the loser', () => {
    const soon = challengeTile(ch(), 'me');
    expect(soon).toMatchObject({ soon: true, result: null });
    expect(soon.t).toMatchObject({
      kind: 'udt',
      format: 'fixtures',
      myMatch: { opponent: 'Iron' },
    });
    expect(soon.now.names).toEqual(['Nexus', 'Iron']);
    const done = challengeTile(
      ch({
        status: 'played',
        winner: 'u2',
        tournamentId: 't',
        score: { kind: 'frags', from: 9, to: 20 },
      }),
      null,
    );
    expect(done).toMatchObject({ soon: false, result: { score: ['9', '20'], winner: 1 } });
    expect(done.t.myMatch).toBeUndefined();
    expect(done.now.matchId).toBe('W1-1');
  });

  it('splits an evening: the main fight, on the server, next, results', () => {
    const items = [
      ch({ id: 'a', status: 'played' }),
      ch({ id: 'b', status: 'locked', phase: 'running' }),
      ch({ id: 'c', status: 'locked', phase: 'seeded' }),
      ch({ id: 'd' }),
    ];
    const p = eveningParts(items, 'd');
    expect(p.main?.id).toBe('d');
    expect(p.live.map((x) => x.id)).toEqual(['b']);
    expect(p.next.map((x) => x.id)).toEqual(['c']);
    expect(p.done.map((x) => x.id)).toEqual(['a']);
    // On the server the main fight is one of the tiles.
    const q = eveningParts(items, 'b');
    expect(q.main).toBeNull();
    expect(q.live.map((x) => x.id)).toEqual(['b']);
    expect(
      eveningDates({ today: '2026-12-15', days: [{ date: '2026-12-16', main: null, items: [] }] }),
    ).toEqual(['2026-12-15', '2026-12-16']);
  });

  it('for you: the next own challenge, the first step, nothing while the own game runs', () => {
    const when = (iso: string) => iso.slice(11, 16);
    const neuro = (n: number) => `${n} N`;
    const first = challengeForYou(view(), tr, when, neuro);
    expect(first).toMatchObject({ challenge: null, strip: { label: 'udt.ch.fy.first' } });
    expect(challengeForYou(view({ team: false }), tr, when, neuro)?.strip).toMatchObject({
      title: 'udt.ch.fy.noTeam',
      action: { link: ['/udt/team'] },
    });
    // A manager with results but nothing booked gets no strip.
    expect(
      challengeForYou(view({ recent: [ch({ status: 'played' })] }), tr, when, neuro),
    ).toBeNull();
    const next = challengeForYou(
      view({
        upcoming: [ch({ myBots: { names: ['Nova'], ids: ['b1'], picked: false, tired: [] } })],
      }),
      tr,
      when,
      neuro,
    );
    expect(next?.strip).toMatchObject({
      tone: 'chall',
      title: 'udt.ch.vs(Iron)',
      tags: ['18:00', '1v1', 'Bo1', 'udt.ch.fy.stake(200 N)', 'udt.ch.fy.prize(380 N)'],
      note: 'udt.ch.fy.lineup(Nova,1)',
      action: null,
    });
    const drawn = challengeForYou(
      view({ upcoming: [ch({ status: 'locked', phase: 'seeded', tournamentId: 't' })] }),
      tr,
      when,
      neuro,
    );
    expect(drawn?.strip.action).toMatchObject({ link: ['/t', 't'] });
    expect(
      challengeForYou(
        view({ upcoming: [ch({ status: 'locked', phase: 'running', tournamentId: 't' })] }),
        tr,
        when,
        neuro,
      ),
    ).toBeNull();
  });
});
