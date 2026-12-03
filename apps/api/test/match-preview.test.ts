import { afterEach, describe, expect, it } from 'vitest';
import type { RunningApi } from '../src/app.js';
import type { PlayerRow } from '../src/stats/aggregate.js';
import type { TournamentFacts } from '../src/stats/facts.js';
import { entrantHeadToHead, previewNumbers } from '../src/stats/match-preview.js';
import { EventLogService } from '../src/tournaments/event-log.service.js';
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

const row = (p: Partial<PlayerRow>): PlayerRow =>
  ({
    matches: 0,
    matchesWon: 0,
    games: 0,
    gamesWon: 0,
    statGames: 0,
    frags: 0,
    headshots: 0,
    kd: 0,
    ...p,
  }) as PlayerRow;

describe('match preview numbers', () => {
  it('a player: per game values from the games with statistics', () => {
    expect(
      previewNumbers([
        row({
          matches: 3,
          matchesWon: 2,
          games: 4,
          gamesWon: 3,
          statGames: 2,
          frags: 30,
          headshots: 4,
          kd: 1.5,
        }),
      ]),
    ).toEqual({
      matches: 3,
      matchesWon: 2,
      games: 4,
      gamesWon: 3,
      statGames: 2,
      fragsPerGame: 15,
      headshotsPerGame: 2,
      kd: 1.5,
    });
  });

  it('a team: the members average, without statistics no per game values', () => {
    const n = previewNumbers([
      row({ matches: 2, matchesWon: 2, statGames: 2, frags: 20, kd: 2 }),
      row({ matches: 4, matchesWon: 0, statGames: 1, frags: 6, kd: 1 }),
    ]);
    expect(n).toMatchObject({ matches: 3, matchesWon: 1, fragsPerGame: 8, kd: 1.5 });
    expect(previewNumbers([row({ matches: 1 })])).toMatchObject({
      fragsPerGame: null,
      headshotsPerGame: null,
      kd: null,
    });
    expect(previewNumbers([])).toMatchObject({ matches: 0, kd: null });
  });

  it('head to head: matches of the two entrants in every tournament', () => {
    const t = (matches: [string, string, string][]): TournamentFacts =>
      ({
        matches: matches.map(([a, b, w], i) => ({
          matchId: `M${i}`,
          at: '2026-12-01T20:00:00Z',
          entrants: [a, b],
          winnerEntrantId: w,
          outcome: 'played',
          players: [],
        })),
      }) as unknown as TournamentFacts;
    expect(
      entrantHeadToHead(
        [
          t([
            ['udt-a', 'udt-b', 'udt-a'],
            ['udt-a', 'udt-c', 'udt-a'],
          ]),
          t([['udt-b', 'udt-a', 'udt-b']]),
          t([['udt-b', 'udt-a', 'udt-a']]),
        ],
        'udt-a',
        'udt-b',
      ),
    ).toEqual({ matches: 3, wins: { 'udt-a': 2, 'udt-b': 1 } });
  });
});

describe('match preview endpoint', () => {
  it('rating, form and numbers of both sides, the head to head, nothing for an open place', async () => {
    ({ api } = await startApi());
    const admin = await Client.login(api, 'Boss', true);
    const mario = await Client.login(api, 'Mario');
    await admin.post('/agents', { id: 'pi', name: 'Pi' });
    await startSeason(admin);
    const ids: string[] = [];
    for (const name of ['Abe', 'Bea', 'Cid', 'Dot'])
      ids.push((await admin.post('/bots', { name, skill: 4 })).body.id);
    const t = await admin.post('/tournaments', {
      ...tournamentBody({ name: 'Preview Cup' }, { size: 4, format: 'single' }),
      botPool: ids.map((id) => ({ id, name: 'x', skill: 4 })),
    });
    const id = t.body.id as string;
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    const node = seeded.body.projection.bracket.matches[0];
    const [a, b] = node.entrants as [string, string];
    const nameOf = (e: string) => seeded.body.projection.entrants[e].bot.name as string;
    const stat = (e: string, kills: number) => ({
      name: nameOf(e),
      entrantId: e,
      bot: true,
      kills,
      deaths: 5,
      suicides: 0,
      teamKills: 0,
      headshots: 2,
      firstBlood: false,
      bestSpree: 3,
      sprees: 0,
      multi2: 0,
      multi3: 0,
      multi4: 0,
      multi5: 0,
      timeSec: 300,
      monsters: 0,
      monsterPoints: 0,
      weapons: {},
    });
    const log = api!.app.get(EventLogService);
    const append = (events: Record<string, unknown>[]) => {
      const r = log.append(
        id,
        log.load(id).length,
        events.map((e) => ({ actor: { kind: 'bridge' }, ...e })),
      );
      if (!r.accepted) throw new Error(r.reason);
    };
    // Before the match: both sides, no numbers yet.
    const before = await mario.get(`/tournaments/${id}/matches/${node.id}/preview`);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(before.body).toMatchObject({ mode: 'dm', h2h: { matches: 0 } });
    expect(before.body.sides.map((s: { entrantId: string }) => s.entrantId)).toEqual([a, b]);
    expect(before.body.sides[0]).toMatchObject({ matches: 0, rating: null, form: [], skill: 4 });

    append([
      { type: 'checkin.opened', data: { serverProfileId: 'local' } },
      { type: 'tournament.started', data: {} },
      { type: 'match.called', data: { matchId: node.id, entrants: [a, b] } },
      { type: 'match.started', data: { matchId: node.id, game: 1 } },
      {
        type: 'match.playerStats',
        data: {
          matchId: node.id,
          game: 1,
          map: 'DM-Deck16][',
          durationSec: 300,
          players: [stat(a, 20), stat(b, 10)],
        },
      },
      {
        type: 'match.gameFinished',
        data: {
          matchId: node.id,
          game: 1,
          map: 'DM-Deck16][',
          scores: { [a]: 20, [b]: 10 },
          winnerId: a,
          endReason: 'fragLimit',
        },
      },
      {
        type: 'match.result',
        data: {
          result: {
            matchId: node.id,
            entrants: [a, b],
            winnerId: a,
            outcome: 'played',
            games: [{ map: 'DM-Deck16][', scores: { [a]: 20, [b]: 10 }, winnerId: a }],
          },
        },
      },
    ]);
    const after = (await mario.get(`/tournaments/${id}/matches/${node.id}/preview`)).body;
    expect(after.h2h).toEqual({ matches: 1, wins: { [a]: 1, [b]: 0 } });
    expect(after.sides[0]).toMatchObject({
      matches: 1,
      matchesWon: 1,
      fragsPerGame: 20,
      headshotsPerGame: 2,
      form: [true],
    });
    expect(after.sides[0].rating).toBeGreaterThan(after.sides[1].rating);
    expect(after.sides[1]).toMatchObject({ matchesWon: 0, form: [false] });

    // The final: the winner of the first semi final, the other place still open.
    const final = seeded.body.projection.bracket.matches.find(
      (m: { round: number }) => m.round === 2,
    );
    const open = (await mario.get(`/tournaments/${id}/matches/${final.id}/preview`)).body;
    expect(open.sides.map((s: { entrantId: string }) => s.entrantId)).toEqual([a]);
    expect(open.h2h).toBeNull();
    expect((await mario.get(`/tournaments/${id}/matches/X9/preview`)).status).toBe(404);
  });
});
