import { describe, expect, it, vi } from 'vitest';
import { FakeClock } from '@tourney/bridge';
import { eq } from 'drizzle-orm';
import { AgentsService } from '../src/agents/agents.service.js';
import { AgentConnections } from '../src/agents/connections.js';
import { DB, type Db } from '../src/db/database.js';
import { events, tournaments } from '../src/db/schema.js';
import { Client, startApi, tournamentBody } from './helpers.js';

const MIN = 60_000;
const profile = (port: number) => ({
  id: 'local',
  name: 'UT server',
  os: 'linux' as const,
  port,
  lobbyMap: 'DM-Deck16][',
  manage: true,
});

interface Block {
  key: string;
  title: string;
  server: string;
  start: number;
  end: number;
  safeEnd: number;
  auto: boolean;
  extra: boolean;
  estimated: boolean;
  state: string;
  source: string;
}

/** Two pool servers that look online (Tuesday 1 December, 11:00 in Berlin). */
async function planApi() {
  const clock = new FakeClock(Date.parse('2026-12-01T10:00:00Z'));
  const { api } = await startApi({}, { clock });
  const admin = await Client.login(api, 'Boss', true);
  const agents = api.app.get(AgentsService);
  for (const [id, port] of [
    ['s1', 7777],
    ['s2', 7787],
  ] as const) {
    await admin.post('/agents', { id, name: `Server ${id}` });
    agents.saveHello(id, { profiles: [profile(port)] });
  }
  vi.spyOn(api.app.get(AgentConnections), 'isOnline').mockReturnValue(true);
  return { api, admin, clock, db: api.app.get<Db>(DB) };
}

/** A series from a template tournament (made, then the series copies it). */
async function series(
  admin: Client,
  name: string,
  over: Record<string, unknown>,
  schedule: Record<string, unknown>,
  settings: Record<string, unknown> = { size: 4, format: 'single' },
) {
  const t = await admin.post(
    '/tournaments',
    tournamentBody({ name, agentId: 's1', ...over }, settings),
  );
  expect(t.status, JSON.stringify(t.body)).toBe(201);
  const s = await admin.post('/series', {
    fromTournament: t.body.id,
    name: `${name} #{n}`,
    leadMinutes: 0,
    ...schedule,
  });
  expect(s.status, JSON.stringify(s.body)).toBe(201);
  return { seriesId: s.body.id as string, templateId: t.body.id as string };
}

describe('resource plan (decision 408)', () => {
  it('places series on the servers, measures runs and checks new starts', async () => {
    const { api, admin, db } = await planApi();
    try {
      const fixed = await series(
        admin,
        'Fixed',
        { serverAuto: false },
        { days: [1, 2, 3, 4, 5, 6, 7], times: ['20:00'] },
      );
      await series(
        admin,
        'Pool',
        { serverAuto: true, parallel: 2 },
        { days: [2], times: ['19:50'] },
        { size: 8, format: 'single' },
      );

      // Three earlier runs of the fixed series: 40 minutes each, started 2 minutes late.
      const tpl = db.select().from(tournaments).where(eq(tournaments.id, fixed.templateId)).get()!;
      for (const [i, day] of ['2026-11-24', '2026-11-25', '2026-11-26'].entries()) {
        const id = `old${i}`;
        const start = Date.parse(`${day}T19:00:00Z`);
        db.insert(tournaments)
          .values({
            ...tpl,
            id,
            name: `Fixed #${i}`,
            seriesId: fixed.seriesId,
            phase: 'finished',
            scheduledAt: new Date(start).toISOString(),
            createdAt: `${day}T10:00:00.000Z`,
          })
          .run();
        const ev = (seq: number, type: string, at: number) => ({
          tournamentId: id,
          seq,
          type,
          at: new Date(at).toISOString(),
          json: JSON.stringify({
            type,
            seq,
            at: new Date(at).toISOString(),
            actor: { kind: 'system' },
            data: {},
          }),
        });
        // Four games of 8 minutes, a minute between them.
        const games = [0, 1, 2, 3].flatMap((g) => {
          const data = { matchId: `W1-${g + 1}`, game: 1 };
          const at = start + (3 + 9 * g) * MIN;
          return [
            {
              ...ev(3 + 2 * g, 'match.started', at),
              json: JSON.stringify({ type: 'match.started', data }),
            },
            {
              ...ev(4 + 2 * g, 'match.gameFinished', at + 8 * MIN),
              json: JSON.stringify({ type: 'match.gameFinished', data }),
            },
          ];
        });
        db.insert(events)
          .values([
            ev(1, 'tournament.started', start + 2 * MIN),
            ...games,
            ev(2, 'tournament.finished', start + 42 * MIN),
          ])
          .run();
      }

      const d = await admin.get('/admin/plan/durations?range=all');
      expect(d.status, JSON.stringify(d.body)).toBe(200);
      expect(
        d.body.groups.find((g: { key: string }) => g.key === `s:${fixed.seriesId}`),
      ).toMatchObject({
        source: 'series',
        title: 'Fixed',
        n: 3,
        avgMs: 40 * MIN,
        lateMs: 2 * MIN,
        format: { game: 'dm', teamSize: 1, size: 4, format: 'single' },
      });

      // What the tournament form estimates with (decision 410).
      const pace = await admin.get('/admin/plan/pace');
      expect(pace.status, JSON.stringify(pace.body)).toBe(200);
      expect(pace.body).toEqual({
        modes: [{ key: 'dm:1', game: 'dm', teamSize: 1, games: 12, gameMs: 8 * MIN, breakMs: MIN }],
        series: [{ seriesId: fixed.seriesId, n: 3, avgMs: 40 * MIN, p90Ms: 40 * MIN }],
      });

      const res = await admin.get('/admin/plan');
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      const p = res.body;
      expect(p).toMatchObject({
        monday: '2026-11-30',
        current: '2026-11-30',
        today: '2026-12-01',
        timeZone: 'Europe/Berlin',
      });
      expect(p.servers.map((s: { id: string; pool: boolean }) => [s.id, s.pool])).toEqual([
        ['s1', true],
        ['s2', true],
      ]);
      expect(p.days).toHaveLength(7);
      expect(p.days[1].capacity).toHaveLength(96);
      const blocks = p.blocks as Block[];
      // The fixed series from today on, measured: 40 minutes; earlier runs of the week are done.
      const tue = blocks.find(
        (b) => b.title === 'Fixed' && b.start === Date.parse('2026-12-01T19:00:00Z'),
      )!;
      expect(tue).toMatchObject({
        server: 's1',
        auto: false,
        estimated: false,
        state: 'projected',
      });
      expect(tue.end - tue.start).toBe(40 * MIN);
      // The pool series prefers s1, which is busy at 20:00: s2; its extra server is missing.
      const pool = blocks.filter((b) => b.title === 'Pool');
      expect(pool.map((b) => [b.server, b.auto, b.extra])).toEqual([['s2', true, false]]);
      expect(pool[0]!.estimated).toBe(true);
      expect(p.conflicts).toEqual([
        expect.objectContaining({ title: 'Pool', reason: 'extraShort', missing: 1, server: 's2' }),
      ]);
      expect(p.kpis).toMatchObject({ conflicts: 0, extraShort: 1 });
      // Gaps from now on around them (on the quarter hour after the safe end); 8 weeks ahead.
      const s1 = (p.gaps as { server: string; start: number; end: number }[]).filter(
        (g) => g.server === 's1',
      );
      expect(s1.slice(0, 2)).toEqual([
        {
          server: 's1',
          start: Date.parse('2026-12-01T10:00:00Z'),
          end: Date.parse('2026-12-01T19:00:00Z'),
        },
        {
          server: 's1',
          start: Date.parse('2026-12-01T19:45:00Z'),
          end: Date.parse('2026-12-01T23:00:00Z'),
        },
      ]);
      expect(p.outlook).toHaveLength(8);
      expect(p.outlook[0].days).toHaveLength(7);
      // Free every week: s2 on Mondays all day (the pool series plays on Tuesdays).
      expect(p.regular).toContainEqual({ weekday: 1, server: 's2', from: 0, to: 1440, weeks: 7 });

      // A week ahead, and the range is limited.
      expect((await admin.get('/admin/plan?week=2026-12-10')).body.monday).toBe('2026-12-07');
      expect((await admin.get('/admin/plan?week=2027-12-10')).status).toBe(400);

      // A new series on Wednesdays at 20:00: s1 is taken by Fixed, the pool still has s2.
      const fit = await admin.post('/admin/plan/fit', {
        days: [3],
        times: ['20:00'],
        agentId: 's1',
        minutes: 30,
      });
      expect(fit.status, JSON.stringify(fit.body)).toBe(200);
      expect(fit.body.fits).toBe(0);
      expect(fit.body.starts[0]).toMatchObject({ ok: false, with: 'Fixed' });
      const auto = await admin.post('/admin/plan/fit', {
        days: [3],
        times: ['20:00'],
        agentId: null,
        minutes: 30,
        extra: 1,
      });
      expect(auto.body.fits).toBe(auto.body.starts.length);
      expect(auto.body.starts[0]).toMatchObject({ ok: true, server: 's2', extraFree: 0 });
      expect(auto.body.fullyFits).toBe(0);

      const mario = await Client.login(api, 'Mario');
      expect((await mario.get('/admin/plan')).status).toBe(403);
    } finally {
      vi.restoreAllMocks();
      await api.close();
    }
  });
});
