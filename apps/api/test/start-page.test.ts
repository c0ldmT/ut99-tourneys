import { afterEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tourney/bridge';
import type { NewTournamentEvent } from '@tourney/protocol';
import type { RunningApi } from '../src/app.js';
import { EventLogService } from '../src/tournaments/event-log.service.js';
import { Client, startApi, tournamentBody } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

interface Row {
  id: string;
  checkIn?: { until: string; done: boolean };
  myMatch?: {
    matchId: string;
    state: string;
    opponent: string | null;
    round: {
      side: string;
      round: number;
      stage: string | null;
      double: boolean;
      of: number;
    } | null;
    bestOf: number;
  };
  now?: { matchId: string; round?: { stage: string | null } };
  final?: {
    matchId: string;
    names: [string, string];
    score: [number, number] | null;
    mine?: number;
  };
  myPlace?: number;
}

const actor = { kind: 'system' as const };

/** A single elimination of four: Mario, Anna and two bots, seeded and checked in by events. */
async function setup() {
  const clock = new FakeClock(Date.parse('2026-10-19T10:00:00Z'));
  ({ api } = await startApi({}, { clock }));
  const admin = await Client.login(api, 'Boss', true);
  const mario = await Client.login(api, 'Mario');
  const anna = await Client.login(api, 'Anna');
  await admin.post('/agents', { id: 'pi', name: 'Pi' });
  const r = await admin.post(
    '/tournaments',
    tournamentBody({ name: 'Start Cup' }, { size: 4, format: 'single' }),
  );
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  const id = r.body.id as string;
  await mario.post(`/tournaments/${id}/registration`);
  await anna.post(`/tournaments/${id}/registration`);
  const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
  expect(seeded.status, JSON.stringify(seeded.body)).toBeLessThan(300);
  const log = api.app.get(EventLogService);
  const append = (batch: NewTournamentEvent[]) => {
    const res = log.append(id, log.load(id).length, batch);
    if (!res.accepted) throw new Error(res.reason);
    return res.projection;
  };
  const row = async (c: Client, scope = 'active') => {
    const body = (await c.get(`/tournaments?scope=${scope}`)).body as Row[] | { items: Row[] };
    const list = Array.isArray(body) ? body : body.items;
    return list.find((t) => t.id === id)!;
  };
  return { id, mario, anna, log, append, row };
}

describe('the start page (decision 426)', () => {
  it('shows the check-in, the own match with its round, and the final with the place', async () => {
    const { id, mario, anna, log, append, row } = await setup();

    append([{ type: 'checkin.opened', actor, data: { serverProfileId: 'local' } }]);
    const ci = await row(mario);
    expect(ci.checkIn?.done).toBe(false);
    // The check-in window of the test body: one minute from the fake clock's opening.
    expect(ci.checkIn?.until).toBe('2026-10-19T10:01:00.000Z');

    let p = append([{ type: 'tournament.started', actor, data: {} }]);
    const mine = Object.values(p.entrants).find((e) => e.displayName === 'Mario')!.id;
    const first = p.bracket!.matches.find((m) => m.entrants.includes(mine))!;
    const opp = first.entrants.find((x) => x !== mine)!;
    const next = await row(mario);
    expect(next.checkIn).toBeUndefined();
    expect(next.myMatch).toMatchObject({
      matchId: first.id,
      state: 'next',
      opponent: p.entrants[opp]!.displayName,
      round: { side: 'W', round: 1, stage: 'semifinal', double: false, of: 2 },
    });

    // Every match: the first entrant wins 20 : 7, Mario's first match is live for a moment.
    append([
      { type: 'match.called', actor, data: { matchId: first.id, entrants: [mine, opp] } },
      { type: 'match.started', actor, data: { matchId: first.id, game: 1 } },
    ] as NewTournamentEvent[]);
    expect((await row(mario)).myMatch?.state).toBe('live');
    expect((await row(mario)).now?.round?.stage).toBe('semifinal');
    for (let guard = 0; guard < 10; guard++) {
      p = log.projection(id)!;
      const m = p.bracket!.matches.find(
        (x) => x.status === 'ready' && x.entrants[0] && x.entrants[1],
      );
      if (!m) break;
      const [a, b] = m.entrants as [string, string];
      const winner = a === mine || b === mine ? (a === mine ? b : a) : a;
      const scores = { [a]: winner === a ? 20 : 7, [b]: winner === b ? 20 : 7 };
      const batch = [
        ...(m.id === first.id
          ? []
          : [
              { type: 'match.called', actor, data: { matchId: m.id, entrants: [a, b] } },
              { type: 'match.started', actor, data: { matchId: m.id, game: 1 } },
            ]),
        {
          type: 'match.gameFinished',
          actor,
          data: {
            matchId: m.id,
            game: 1,
            map: 'DM-Codex',
            scores,
            winnerId: winner,
            endReason: 'fragLimit',
          },
        },
        {
          type: 'match.result',
          actor,
          data: {
            result: {
              matchId: m.id,
              entrants: [a, b],
              winnerId: winner,
              outcome: 'played',
              games: [{ map: 'DM-Codex', scores, winnerId: winner }],
            },
          },
        },
      ];
      p = append(batch as NewTournamentEvent[]);
    }
    append([{ type: 'tournament.finished', actor, data: { championId: p.bracket!.championId } }]);

    const done = await row(mario, 'done&limit=10');
    expect(done.myMatch).toBeUndefined();
    // Mario lost his semi final: third place (shared), not in the final.
    expect(done.myPlace).toBe(3);
    expect(done.final?.score).toEqual([20, 7]);
    expect(done.final?.mine).toBeUndefined();
    const other = await row(anna, 'done&limit=10');
    if (other.final?.names.includes('Anna')) expect(other.final.mine).toBeGreaterThanOrEqual(0);
  });

  it('gives the tournament page the own match, the check-in and what is played (decision 436)', async () => {
    const { id, mario, append } = await setup();
    const watcher = await Client.login(api!, 'Zoe');
    type Detail = Pick<Row, 'myMatch'> & {
      checkIn?: { until: string; plays: boolean; done: boolean };
      playing?: { matchId: string; names: [string, string]; round?: { stage: string | null } }[];
    };
    const detail = async (c: Client) => (await c.get(`/tournaments/${id}`)).body as Detail;

    // Drawn: the first match of who plays, nothing for who watches.
    const drawn = await detail(mario);
    expect(drawn.myMatch).toMatchObject({ state: 'next', round: { stage: 'semifinal' } });
    expect(drawn.checkIn).toBeUndefined();
    expect(drawn.playing).toBeUndefined();
    expect((await detail(watcher)).myMatch).toBeUndefined();

    // The check-in: its end for everyone, whether the viewer plays and is in.
    append([{ type: 'checkin.opened', actor, data: { serverProfileId: 'local' } }]);
    expect((await detail(mario)).checkIn).toEqual({
      until: '2026-10-19T10:01:00.000Z',
      plays: true,
      done: false,
    });
    expect((await detail(watcher)).checkIn).toMatchObject({ plays: false, done: false });

    const p = append([{ type: 'tournament.started', actor, data: {} }]);
    const mine = Object.values(p.entrants).find((e) => e.displayName === 'Mario')!.id;
    const first = p.bracket!.matches.find((m) => m.entrants.includes(mine))!;
    expect((await detail(mario)).playing).toEqual([]);
    append([
      { type: 'match.called', actor, data: { matchId: first.id, entrants: first.entrants } },
      { type: 'match.started', actor, data: { matchId: first.id, game: 1 } },
    ] as NewTournamentEvent[]);
    const live = await detail(mario);
    expect(live.checkIn).toBeUndefined();
    expect(live.myMatch).toMatchObject({ matchId: first.id, state: 'live' });
    expect(live.playing).toHaveLength(1);
    expect(live.playing![0]).toMatchObject({ matchId: first.id, round: { stage: 'semifinal' } });
    expect(live.playing![0]!.names).toContain('Mario');
  });

  it('filters the archive by the Dream Team world', async () => {
    const { mario } = await setup();
    const res = await mario.get('/tournaments?scope=done&kind=dt');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });
});
