import type { PlayerGameStats } from '@tourney/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunningApi } from '../src/app.js';
import type { PlayerGameFact, TournamentFacts } from '../src/stats/facts.js';
import type { RatedGame } from '../src/stats/ratings.js';
import { ratingTrend } from '../src/stats/stats.service.js';
import { lastTeams, teamStats, traitMeta, udtTotals } from '../src/stats/udt-stats.js';
import { Client, startApi, startSeason } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

const stat = (p: Partial<PlayerGameStats> = {}): PlayerGameStats => ({
  name: 'x',
  kills: 0,
  deaths: 0,
  suicides: 0,
  teamKills: 0,
  headshots: 0,
  firstBlood: false,
  bestSpree: 0,
  sprees: 0,
  multi2: 0,
  multi3: 0,
  multi4: 0,
  multi5: 0,
  timeSec: 300,
  monsters: 0,
  monsterPoints: 0,
  weapons: {},
  ...p,
});

const player = (
  key: string,
  entrantId: string,
  won: boolean,
  at: string,
  s: Partial<PlayerGameStats> = {},
  skill = 4,
): PlayerGameFact => ({
  key,
  name: key,
  bot: true,
  skill,
  matchId: 'W1',
  game: 1,
  run: 0,
  entrantId,
  won,
  map: 'DM-Deck16][',
  at,
  stats: stat(s),
});

/** A tournament with one match (one game) of two Dream Team entrants. */
function cup(
  id: string,
  at: string,
  a: string,
  b: string,
  winner: string,
  players: PlayerGameFact[],
  names: Record<string, string> = {},
): TournamentFacts {
  return {
    tournamentId: id,
    name: id,
    mode: 'tdm',
    at,
    finished: true,
    entrantNames: { [a]: names[a] ?? a, [b]: names[b] ?? b },
    games: [
      {
        matchId: 'W1',
        game: 1,
        map: 'DM-Deck16][',
        at,
        entrants: [a, b],
        winnerEntrantId: winner,
        endReason: 'fragLimit',
        scores: {},
      },
    ],
    players,
    runs: [],
    matches: [
      {
        matchId: 'W1',
        at,
        entrants: [a, b],
        winnerEntrantId: winner,
        outcome: 'played',
        players: [],
      },
    ],
    participants: [],
  };
}

describe('Dream Team statistics (decision 423)', () => {
  it('a game counts for the team the bot played for then; challenges and form per team', () => {
    const t1 = cup(
      'c1',
      '2026-12-01T20:00:00.000Z',
      'udt-u1',
      'udt-u2',
      'udt-u1',
      [
        player('b:nova', 'udt-u1', true, '2026-12-01T20:00:00.000Z', { kills: 10, deaths: 2 }),
        player('b:vex', 'udt-u2', false, '2026-12-01T20:00:00.000Z', {
          kills: 2,
          deaths: 10,
          suicides: 1,
        }),
      ],
      { 'udt-u1': 'Nexus', 'udt-u2': 'Frag Factory' },
    );
    // Nova was traded to u2 and plays a challenge for it, which u2 loses.
    const t2 = cup('ch1', '2026-12-02T20:00:00.000Z', 'udt-u2', 'udt-u3', 'udt-u3', [
      player('b:nova', 'udt-u2', false, '2026-12-02T20:00:00.000Z', { kills: 4, deaths: 5 }),
      player('b:kragh', 'udt-u3', true, '2026-12-02T20:00:00.000Z', { kills: 5, deaths: 4 }),
    ]);
    const rows = teamStats([
      { facts: t1, comp: 'cup' },
      { facts: t2, comp: 'challenge' },
    ]);
    const u1 = rows.find((r) => r.userId === 'u1')!;
    const u2 = rows.find((r) => r.userId === 'u2')!;
    expect(u1).toMatchObject({
      name: 'Nexus',
      matches: 1,
      matchesWon: 1,
      games: 1,
      gamesWon: 1,
      kills: 10,
      frags: 10,
    });
    expect(u1.kd).toBe(5);
    expect(u2).toMatchObject({
      matches: 2,
      matchesWon: 0,
      challenges: 1,
      challengesWon: 0,
      kills: 6,
      frags: 5,
    });
    expect(u2.form).toEqual([false, false]);
    expect(lastTeams([t1, t2]).get('b:nova')).toBe('u2');
    expect(
      udtTotals([
        { facts: t1, comp: 'cup' },
        { facts: t2, comp: 'challenge' },
      ]),
    ).toEqual({ games: 2, frags: 20, cups: 1, leagueDays: 0, challenges: 1, bots: 3 });
  });

  it('the trait meta compares with bots of the same skill and keeps the trait lab apart', () => {
    const players: PlayerGameFact[] = [];
    const at = '2026-12-01T20:00:00.000Z';
    // Skill 6: 20 games with Eagle eye (mod ee), 15 won; 20 without, 10 won.
    for (let i = 0; i < 20; i++) {
      players.push(
        player(
          `b:e${i % 4}`,
          'udt-u1',
          i < 15,
          at,
          {
            kills: 8,
            traits: [{ code: 'ee', uses: 3, sec: 300, kills: 2, deaths: 0, value: 0, value2: 0 }],
          },
          6,
        ),
      );
      players.push(
        player(
          `b:o${i % 4}`,
          'udt-u2',
          i < 10,
          at,
          {
            kills: 6,
            traits: [{ code: 'sh', uses: 0, sec: 300, kills: 0, deaths: 0, value: 0, value2: 0 }],
          },
          6,
        ),
      );
    }
    // Skill 2 without Eagle eye: all lost - must not lower the expectation of Eagle eye.
    for (let i = 0; i < 10; i++)
      players.push(
        player(
          'b:weak',
          'udt-u2',
          false,
          at,
          {
            kills: 1,
            traits: [{ code: 'sh', uses: 0, sec: 300, kills: 0, deaths: 0, value: 0, value2: 0 }],
          },
          2,
        ),
      );
    // The trait lab plays Eagle eye too, and always loses.
    for (let i = 0; i < 25; i++)
      players.push(
        player(
          'b:lab',
          'aiclub-1',
          false,
          at,
          { traits: [{ code: 'ee', uses: 1, sec: 300, kills: 0, deaths: 0, value: 0, value2: 0 }] },
          6,
        ),
      );
    const facts = cup('c', at, 'udt-u1', 'udt-u2', 'udt-u1', players);
    const lab = (id: string) => id.startsWith('aiclub-');
    const meta = traitMeta([facts], lab, false);
    const ee = meta.rows.find((r) => r.trait === 'eagle-eye')!;
    expect(ee).toMatchObject({
      rarity: 'rare',
      bots: 4,
      games: 20,
      winRate: 0.75,
      expected: 0.5,
      kills: 8,
      expectedKills: 6,
      uses: 3,
      activeKills: 2,
    });
    expect(meta.games).toBe(50);
    // Steady hand: 30 games, 10 won; expected at skill 6 = Eagle eye's 15/20, at skill 2 none.
    const sh = meta.rows.find((r) => r.trait === 'steady-hand')!;
    expect(sh.games).toBe(30);
    expect(sh.expected).toBeCloseTo(0.75);
    expect(meta.rows[0]!.trait).toBe('eagle-eye');
    const labMeta = traitMeta([facts], lab, true);
    expect(labMeta.rows).toEqual([]);
    expect(labMeta).toMatchObject({ games: 25, hidden: 1 });
    expect(traitMeta([facts], lab, false, 25).rows.map((r) => r.trait)).toEqual(['steady-hand']);
  });

  it('the rating list trend: changes of the last days and the last five results per mode', () => {
    const g = (at: string, mode: 'dm' | 'tdm', winner: string, deltaA: number): RatedGame => ({
      tournamentId: 't',
      matchId: 'W1',
      game: 1,
      at,
      mode,
      winnerEntrantId: winner,
      factor: 1,
      changes: [
        {
          key: 'u:a',
          name: 'A',
          bot: false,
          entrantId: 'a',
          before: 1500,
          after: 1500 + deltaA,
          delta: deltaA,
        },
        {
          key: 'u:b',
          name: 'B',
          bot: false,
          entrantId: 'b',
          before: 1500,
          after: 1500 - deltaA,
          delta: -deltaA,
        },
      ],
    });
    const games = [
      g('2026-11-01T20:00:00.000Z', 'dm', 'a', 30),
      ...[1, 2, 3, 4, 5].map((d) =>
        g(`2026-12-0${d}T20:00:00.000Z`, 'dm', d % 2 ? 'a' : 'b', d % 2 ? 10 : -10),
      ),
      g('2026-12-05T21:00:00.000Z', 'tdm', 'b', -50),
    ];
    const t = ratingTrend(games, 'dm', Date.parse('2026-11-28T00:00:00.000Z'));
    expect(t.get('u:a')).toEqual({ delta: 10, form: [true, false, true, false, true] });
    expect(t.get('u:b')).toEqual({ delta: -10, form: [false, true, false, true, false] });
  });

  it('GET /stats/udt: the teams of the season, a competition filter, 403 while the Dream Team is off', async () => {
    ({ api } = await startApi());
    const admin = await Client.login(api, 'Boss', true);
    expect((await admin.get('/stats/udt')).status).toBe(403);
    expect((await admin.put('/settings/udt', { enabled: true })).status).toBe(200);
    const season = await startSeason(admin);
    const mario = await Client.login(api, 'Mario');
    expect(
      (await mario.post('/udt/team', { name: 'Nexus', tag: '[NX]', starter: { name: 'Nova' } }))
        .status,
    ).toBe(201);
    const res = await mario.get('/stats/udt?comp=league');
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toMatchObject({
      season,
      comp: 'league',
      totals: { games: 0, bots: 0 },
      bots: [],
      records: [],
      traits: { rows: [], min: 20 },
    });
    expect(res.body.teams).toMatchObject([
      { name: 'Nexus', tag: '[NX]', manager: 'Mario', ai: false, matches: 0, form: [] },
    ]);
    expect((await mario.get('/stats/udt?comp=brawl')).status).toBe(400);
  });
});
