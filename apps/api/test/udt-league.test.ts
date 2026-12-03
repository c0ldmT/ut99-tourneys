import { afterEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tourney/bridge';
import { eq } from 'drizzle-orm';
import type { RunningApi } from '../src/app.js';
import { DB, type Db } from '../src/db/database.js';
import {
  events,
  leagueFixtures,
  leagueRuns,
  tournaments,
  udtRoster,
  udtTraits,
} from '../src/db/schema.js';
import { xpForLevel } from '@tourney/udt';
import { UdtService } from '../src/udt/udt.service.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { estimateEvening, leaguePlan } from '../src/udt/udt-league.service.js';
import { Client, startApi, startSeason } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

const LEAGUE = {
  enabled: true,
  tiers: 2,
  size: 8,
  slotDays: [0, 1, 2, 3, 4, 5, 6],
  agentId: 'pi',
  profileId: 'local',
  mapPool: ['DM-Deck16][', 'DM-Morpheus'],
};

async function setup(clock?: FakeClock) {
  ({ api } = await startApi({ TEST_MODE: 'true' }, clock ? { clock } : {}));
  const admin = await Client.login(api, 'Boss', true);
  const mario = await Client.login(api, 'Mario');
  const tim = await Client.login(api, 'Tim');
  await admin.post('/agents', { id: 'pi', name: 'Raspberry' });
  for (let i = 0; i < 6; i++) await admin.post('/bots', { name: `Lib${i}`, skill: 2 + (i % 4) });
  const put = await admin.req('PUT', '/settings/udt', { enabled: true });
  expect(put.status).toBe(200);
  await startSeason(admin, 30);
  for (const [c, n, tag] of [
    [mario, 'Nexus', 'NX'],
    [tim, 'Iron', 'IG'],
  ] as const)
    await c.post('/udt/team', { name: n, tag, starter: { name: `${tag}bot` } });
  const league = await admin.req('PUT', '/settings/udt', { league: LEAGUE });
  expect(league.status, JSON.stringify(league.body)).toBe(200);
  return { admin, mario, tim, db: api.app.get<Db>(DB) };
}

/** Plays every league tournament that is due (test mode: results by strength). */
async function playDue(admin: Client, db: Db) {
  const due = db
    .select()
    .from(tournaments)
    .where(eq(tournaments.kind, 'udt'))
    .all()
    .filter(
      (t) => t.udtJson?.includes('"league":{') && (t.phase === 'draft' || t.phase === 'seeded'),
    );
  for (const t of due) {
    const r = await admin.post(`/udt/test/simulate/${t.id}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  }
  return due.length;
}

describe('league plan (pure)', () => {
  it('puts the matchdays on the league evenings, relegation and final after them', () => {
    const p = leaguePlan({
      start: '2026-10-22',
      end: '2026-12-31',
      weekdays: [0, 1, 2, 3, 4, 5],
      perEvening: 1,
      size: 16,
      slotTime: '18:00',
    })!;
    expect(p.evenings).toHaveLength(30);
    expect(p.evenings.some((e) => e.day === '2026-10-25')).toBe(false); // a Sunday
    expect(p.relegation > p.evenings.at(-1)!.day).toBe(true);
    expect(
      leaguePlan({
        start: '2026-10-22',
        end: '2026-11-01',
        weekdays: [0],
        perEvening: 1,
        size: 16,
        slotTime: '18:00',
      }),
    ).toBeNull();
  });

  it('estimates the server time of an evening', () => {
    const all = estimateEvening({ managers: 6, tiers: 2, size: 16, perEvening: 1, aiGames: 'all' });
    expect(all.realPerMatchday).toBe(16);
    const sim = estimateEvening({
      managers: 6,
      tiers: 2,
      size: 16,
      perEvening: 1,
      aiGames: 'simulate',
    });
    expect(sim.realPerMatchday).toBeGreaterThan(4);
    expect(sim.realPerMatchday).toBeLessThan(6);
    expect(sim.minutes).toBe(Math.round(sim.realPerMatchday * 4));
    // Four servers of the pool play at once (decision 294): a quarter of the time.
    expect(
      estimateEvening({
        managers: 6,
        tiers: 2,
        size: 16,
        perEvening: 1,
        aiGames: 'all',
        servers: 4,
      }).minutes,
    ).toBe(16);
  });
});

describe('Dream Team league', () => {
  it('runs a season: start, played and simulated games, table money, relegation, final four', async () => {
    const { admin, mario, db } = await setup();
    expect((await mario.get('/udt/league')).body.run).toBeNull();
    // Day 4 (three days later): the league starts.
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    const v = (await mario.get('/udt/league')).body;
    expect(v.run).toMatchObject({ status: 'running', tiers: 2, size: 8, test: false });
    expect(v.tables).toHaveLength(2);
    expect(v.tables.flatMap((t: { rows: unknown[] }) => t.rows)).toHaveLength(16);
    expect(v.fixtures.filter((f: { kind: string }) => f.kind === 'league')).toHaveLength(
      2 * 14 * 4,
    );
    expect(v.myClub).toMatchObject({ name: 'Nexus', manager: true, me: true });
    expect(v.next).toMatchObject({ real: true, status: 'scheduled' });
    // Games with a manager are tournaments (autostart in the league slot), the rest simulated.
    await admin.post('/udt/test/advance', { hours: 1 });
    const games = db
      .select()
      .from(leagueFixtures)
      .all()
      .filter((f) => f.real && f.tournamentId);
    expect(games.length).toBeGreaterThan(0);
    // A cup cannot take the league slot of the server.
    const t = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, games[0]!.tournamentId!))
      .get()!;
    expect(JSON.parse(t.settingsJson)).toMatchObject({ format: 'fixtures', size: 2, teamSize: 5 });
    // The match list knows league games: evening, matchday, clubs, the user's own (decision 224).
    const list = (await mario.get('/tournaments?scope=active')).body as {
      id: string;
      registeredMe: boolean;
      league?: { kind: string; day: string; matchday: number | null; home: string; mine: boolean };
    }[];
    const tagged = list.filter((x) => x.league);
    expect(tagged.length).toBe(games.length);
    expect(tagged[0]!.league).toMatchObject({ kind: 'league', day: games[0]!.day });
    const own = tagged.filter((x) => x.league!.mine);
    expect(own.length).toBeGreaterThan(0);
    for (const x of own) expect(x.registeredMe).toBe(true);
    // The game's page knows it is a league game; nobody signs up for it (decision 234).
    const page = (await mario.get(`/tournaments/${own[0]!.id}`)).body;
    expect(page.league).toMatchObject({ kind: 'league', mine: true });
    const signUp = await mario.post(`/tournaments/${own[0]!.id}/registration`, {});
    expect(signUp.status).toBe(409);
    // Archive filters: "league" only league games, "Dream Team" only the cups.
    for (const g of games.slice(0, 2)) await admin.post(`/udt/test/simulate/${g.tournamentId}`);
    const done = async (kind: string) =>
      ((await mario.get(`/tournaments?scope=done&kind=${kind}`)).body as { total: number }).total;
    expect(await done('league')).toBe(2);
    expect(await done('udt')).toBe(0);
    // Play the whole season day by day.
    let played = 0;
    for (let d = 0; d < 20; d++) {
      await admin.post('/udt/test/advance', { hours: 12 });
      played += await playDue(admin, db);
      await admin.post('/udt/test/advance', { hours: 12 });
      played += await playDue(admin, db);
    }
    expect(played).toBeGreaterThan(14);
    const end = (await mario.get('/udt/league')).body;
    expect(end.run.status).toBe('done');
    expect(end.final.map((c: { place: number }) => c.place)).toEqual([1, 2, 3, 4]);
    const rows = db.select().from(leagueFixtures).all();
    const kinds = new Set(rows.map((f) => f.kind));
    expect([...kinds].sort()).toEqual(['final', 'league', 'relegation', 'semi', 'third']);
    expect(rows.filter((f) => f.status === 'scheduled')).toEqual([]);
    // Games of the season's end with a manager were played, not simulated.
    for (const f of rows.filter((x) => x.kind !== 'league' && x.real))
      expect(f.status, f.kind).toBe('played');
    // The league's own games never shrink its map pool.
    expect((await admin.get('/udt/league/admin')).body.mapPool).toEqual(LEAGUE.mapPool);
    for (const tb of end.tables) for (const r of tb.rows) expect(r.played).toBe(14);
    // No game money, but table money on Mondays.
    const marioId = (await mario.get('/me')).body.id as string;
    const kindsOf = api!.app
      .get(LedgerService)
      .entries(marioId, 1, 200)
      .map((e) => e.kind);
    expect(kindsOf).toContain('udt_league');
    expect(kindsOf).not.toContain('udt_reward');
    const hist = (await mario.get('/udt/league/history')).body;
    expect(hist[0]).toMatchObject({ season: 1, test: false });
    // The trophy wall's league titles (decision 268) follow the history (Nexus made champion).
    db.update(leagueRuns).set({ champion: end.myClub.id }).run();
    hist[0].champion = { name: 'Nexus' };
    const tier = (hist[0].tiers as { name: string }[][]).findIndex((t) =>
      t.some((c) => c.name === 'Nexus'),
    );
    const me = (
      hist[0].tiers[tier] as { name: string; finalPlace: number | null; nextTier: number | null }[]
    ).find((c) => c.name === 'Nexus')!;
    const want: unknown[] = [];
    if (hist[0].champion?.name === 'Nexus')
      want.push({ season: 1, kind: 'champion', tier, place: 1 });
    else if (me.finalPlace) want.push({ season: 1, kind: 'final', tier, place: me.finalPlace });
    if (me.nextTier !== null && me.nextTier < tier)
      want.push({ season: 1, kind: 'up', tier: me.nextTier, place: null });
    expect(want[0]).toMatchObject({ kind: 'champion' });
    expect((await mario.get('/udt/trophies')).body.league).toEqual(want);
  });

  it('the Dream Team hub shows the league and a short state of every area (decision 228)', async () => {
    const { admin, mario } = await setup();
    expect((await mario.get('/config')).body.udtLeague).toBe(true);
    let hub = (await mario.get('/udt/hub')).body;
    expect(hub.team).toMatchObject({ name: 'Nexus', bots: 1 });
    expect(hub.league).toMatchObject({ visible: true, running: false, next: null });
    expect(hub.packs.legendaryIn).toBeGreaterThan(0);
    expect(hub.cups).toMatchObject({ live: false, next: null });
    expect(hub.transfers.tradesIn).toBe(0);
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    hub = (await mario.get('/udt/hub')).body;
    expect(hub.league.running).toBe(true);
    expect(hub.league.next).toMatchObject({ kind: 'league', matchday: 1 });
    expect(hub.league.place).toBeGreaterThan(0);
    await admin.req('PUT', '/settings/udt', { league: { ...LEAGUE, enabled: false } });
    // A league running this season still shows.
    expect((await mario.get('/config')).body.udtLeague).toBe(true);
  });

  it('a test league in the running season: starts tomorrow, can be called off', async () => {
    const { admin, mario } = await setup();
    await admin.req('PUT', '/settings/udt', { league: { ...LEAGUE, enabled: false } });
    expect((await mario.post('/udt/league/test', {})).status).toBe(403);
    const r = await admin.post('/udt/league/test', { placement: 'one' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.run).toMatchObject({ test: true, status: 'running' });
    const v = (await mario.get('/udt/league')).body;
    expect(v.myClub.tier).toBe(0);
    const ab = await admin.req('DELETE', '/udt/league/test');
    expect(ab.status).toBe(200);
    expect((ab.body as { run: unknown }).run).toBeNull();
  });

  it('status for the settings tab: waiting, running, called off only before the first game (decision 230)', async () => {
    // Monday 19.10.2026, 17:30 in Berlin: three days later the first evening (18:00) is half an
    // hour ahead (with the real clock the test depended on the time of day).
    const { admin } = await setup(new FakeClock(Date.parse('2026-10-19T15:30:00Z')));
    let st = (await admin.get('/udt/league/admin')).body.status;
    expect(st).toMatchObject({ state: 'waiting', test: false, now: null, progress: null });
    expect(st.start).toMatchObject({ season: 1 });
    expect(st.start.plan.first).toBe(st.start.day);
    expect(st.start.plan.evenings).toBeGreaterThan(0);
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    st = (await admin.get('/udt/league/admin')).body.status;
    expect(st).toMatchObject({ state: 'running', test: false, start: null });
    expect(st.progress).toMatchObject({ evenings: 0, matchdays: 0, matchdaysTotal: 14 });
    expect(st.progress.next.matchdays[0]).toBe(1);
    // The first evening plays (AI games simulated at once): a regular league stays.
    await admin.post('/udt/test/advance', { hours: 1 });
    st = (await admin.get('/udt/league/admin')).body.status;
    expect(st.progress.abortable).toBe(false);
    expect((await admin.req('DELETE', '/udt/league/test')).status).toBe(409);
  });

  it('a regular league called off on its start day does not start again by itself (decision 230)', async () => {
    ({ api } = await startApi(
      { TEST_MODE: 'true' },
      { clock: new FakeClock(Date.parse('2026-10-19T08:00:00Z')) },
    ));
    const admin = await Client.login(api, 'Boss', true);
    const mario = await Client.login(api, 'Mario');
    await admin.post('/agents', { id: 'pi', name: 'Raspberry' });
    for (let i = 0; i < 6; i++) await admin.post('/bots', { name: `Lib${i}`, skill: 3 });
    await admin.req('PUT', '/settings/udt', { enabled: true });
    await startSeason(admin, 30);
    await mario.post('/udt/team', { name: 'Nexus', tag: 'NX', starter: { name: 'NXbot' } });
    await admin.req('PUT', '/settings/udt', { league: LEAGUE });
    // Day 4, 10:00: started, the first evening at 18:00 still to come.
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    const st = (await admin.get('/udt/league/admin')).body.status;
    expect(st).toMatchObject({ state: 'running', test: false });
    expect(st.progress.abortable).toBe(true);
    const ab = await admin.req('DELETE', '/udt/league/test');
    expect(ab.status, JSON.stringify(ab.body)).toBe(200);
    expect((await admin.get('/settings')).body.udt.league.enabled).toBe(false);
    await admin.post('/udt/test/advance', { hours: 1 });
    expect((await admin.get('/udt/league/admin')).body.run).toBeNull();
  });

  it('a regular league started in the running season after its start day (decision 230)', async () => {
    const { admin, mario } = await setup();
    await admin.req('PUT', '/settings/udt', { league: { ...LEAGUE, enabled: false } });
    let st = (await admin.get('/udt/league/admin')).body.status;
    expect(st).toMatchObject({ state: 'off', start: null });
    expect(st.now.evenings).toBeGreaterThan(0);
    // Switched on after the start day (and the day after): the league waits for the next season.
    await admin.post('/udt/test/advance', { hours: 5 * 24 });
    await admin.req('PUT', '/settings/udt', { league: LEAGUE });
    st = (await admin.get('/udt/league/admin')).body.status;
    expect(st.state).toBe('nextSeason');
    expect(st.now).not.toBeNull();
    await admin.post('/udt/test/advance', { hours: 24 });
    expect((await admin.get('/udt/league/admin')).body.run).toBeNull();
    expect((await mario.post('/udt/league/start', {})).status).toBe(403);
    const r = await admin.post('/udt/league/start', { placement: 'one' });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.run).toMatchObject({ test: false, status: 'running' });
    expect(r.body.status).toMatchObject({ state: 'running', test: false });
    expect(r.body.status.progress.abortable).toBe(true);
    expect((await mario.get('/udt/league')).body.myClub.tier).toBe(0);
    expect((await admin.post('/udt/league/start', {})).status).toBe(409);
    // Nothing played yet: it can still be called off.
    const ab = await admin.req('DELETE', '/udt/league/test');
    expect(ab.status).toBe(200);
    expect((ab.body as { status: { state: string } }).status.state).toBe('nextSeason');
  });

  it('AI managers get clubs: played against humans, simulated otherwise, table money but no cup bonus (decision 250)', async () => {
    const { admin, mario, db } = await setup();
    // One tier: humans and AI managers meet.
    await admin.req('PUT', '/settings/udt', { league: { ...LEAGUE, tiers: 1 } });
    await admin.req('PUT', '/settings/udt', { aiEnabled: true, aiCount: 2 });
    await admin.post('/udt/ai/ensure');
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    const v = (await mario.get('/udt/league')).body;
    expect(v.run).toMatchObject({ status: 'running' });
    const rows = v.tables.flatMap(
      (t: { rows: { club: string; manager: boolean; ai?: boolean }[] }) => t.rows,
    ) as { club: string; manager: boolean; ai?: boolean }[];
    // Two humans and two AI managers have clubs; the AI managers' clubs are marked.
    expect(rows.filter((r) => r.manager)).toHaveLength(4);
    // Managers' clubs link to their squads, AI clubs have none (decision 330).
    const linked = rows as { manager: boolean; userId?: string }[];
    expect(linked.filter((r) => r.userId)).toHaveLength(4);
    expect(linked.every((r) => !!r.userId === r.manager)).toBe(true);
    const squad = await mario.get(`/udt/teams/${linked.find((r) => r.userId)!.userId}`);
    expect(squad.status).toBe(200);
    const aiClubs = new Set(rows.filter((r) => r.ai).map((r) => r.club));
    expect(aiClubs.size).toBe(2);
    // A human's club carries the manager's name, an AI manager's and a placeholder none (438).
    const named = rows as unknown as {
      manager: boolean;
      ai?: boolean;
      me: boolean;
      managerName?: string;
    }[];
    expect(named.find((r) => r.me)?.managerName).toBe('Mario');
    expect(named.filter((r) => r.managerName)).toHaveLength(2);
    expect(named.every((r) => !r.managerName || (r.manager && !r.ai))).toBe(true);
    expect(v.rules.joinUntil).toBeGreaterThanOrEqual(0);
    // The viewer's lineup and the factor of the table money (decision 439).
    expect(v.myClub.lineup).toBeGreaterThanOrEqual(0);
    expect(v.rules.rewardIndex).toBeGreaterThan(0);
    const humans = new Set(rows.filter((r) => r.manager && !r.ai).map((r) => r.club));
    const fixtures = db.select().from(leagueFixtures).all();
    for (const f of fixtures.filter((x) => x.kind === 'league')) {
      const human = humans.has(f.home) || humans.has(f.away);
      expect(f.real, `${f.home}-${f.away}`).toBe(human);
    }
    // Some games of an AI manager against a human are played, against the rest simulated.
    const vsHuman = (f: { home: string; away: string }) =>
      (aiClubs.has(f.home) && humans.has(f.away)) || (aiClubs.has(f.away) && humans.has(f.home));
    expect(fixtures.some((f) => f.real && vsHuman(f))).toBe(true);
    expect(fixtures.some((f) => !f.real && (aiClubs.has(f.home) || aiClubs.has(f.away)))).toBe(
      true,
    );
    // Play into the next Monday: the AI managers get table money, never the cup bonus.
    for (let d = 0; d < 8; d++) {
      await admin.post('/udt/test/advance', { hours: 12 });
      await playDue(admin, db);
      await admin.post('/udt/test/advance', { hours: 12 });
      await playDue(admin, db);
    }
    const aiIds = ((await admin.get('/udt/ai')).body as { userId: string }[]).map((a) => a.userId);
    const ledger = api!.app.get(LedgerService);
    const kinds = aiIds.flatMap((id) => ledger.entries(id, 1, 500).map((e) => e.kind));
    expect(kinds).toContain('udt_league');
    expect(kinds).not.toContain('udt_cup_bonus');
    // Their simulated games have results.
    const sim = db
      .select()
      .from(leagueFixtures)
      .all()
      .filter((f) => !f.real && (aiClubs.has(f.home) || aiClubs.has(f.away)) && f.winner);
    expect(sim.length).toBeGreaterThan(0);
  });

  it('AI managers only take the places the humans leave (decision 250)', async () => {
    const { admin, mario } = await setup();
    await admin.req('PUT', '/settings/udt', { league: { ...LEAGUE, tiers: 1 } });
    await admin.req('PUT', '/settings/udt', { aiEnabled: true, aiCount: 8 });
    await admin.post('/udt/ai/ensure');
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    const v = (await mario.get('/udt/league')).body;
    expect(v.run).toMatchObject({ status: 'running' });
    const rows = v.tables[0].rows as { manager: boolean; ai?: boolean; me: boolean }[];
    expect(rows).toHaveLength(8);
    expect(rows.filter((r) => r.manager && !r.ai)).toHaveLength(2);
    expect(rows.filter((r) => r.ai)).toHaveLength(6);
  });

  it("AI clubs get traits like the humans of their tier, the humans' traits count in the band (decision 251)", async () => {
    const { admin, mario, tim, db } = await setup();
    // Every human bot with three traits.
    const codes = ['steady-hand', 'vulture', 'phoenix'];
    for (const c of [mario, tim]) {
      const me = (await c.get('/me')).body.id as string;
      for (const r of api!.app.get(UdtService).roster(me, 1)) {
        // Level 5: three trait slots.
        db.update(udtRoster)
          .set({ xp: xpForLevel(5) })
          .where(eq(udtRoster.botId, r.botId))
          .run();
        for (const code of codes)
          db.insert(udtTraits)
            .values({
              id: `t-${r.botId}-${code}`,
              season: 1,
              userId: me,
              code,
              botId: r.botId,
              source: 'craft',
              createdAt: new Date().toISOString(),
              assignedAt: new Date().toISOString(),
            })
            .run();
      }
    }
    await admin.post('/udt/test/advance', { hours: 3 * 24 + 1 });
    const run = db.select().from(leagueRuns).get()!;
    const band = JSON.parse(run.bandJson) as { traits: number }[];
    expect(band.map((b) => b.traits)).toEqual([3, 3]);
    // An AI club of a played game takes the field with traits.
    const f = db
      .select()
      .from(leagueFixtures)
      .all()
      .find((x) => x.real && x.tournamentId)!;
    await admin.post(`/udt/test/simulate/${f.tournamentId}`);
    const seeding = db
      .select()
      .from(events)
      .where(eq(events.tournamentId, f.tournamentId!))
      .all()
      .find((e) => e.type === 'seeding.set')!;
    const entrants = JSON.parse(seeding.json).data.entrants as {
      id: string;
      bots: { gameTraits?: string[] }[];
    }[];
    const aiClub = entrants.find((e) => e.id.startsWith('lg-'))!;
    for (const b of aiClub.bots) expect(b.gameTraits?.length).toBe(3);
  });

  it("the self-regulating band moves by the humans' played games against AI clubs (decision 252)", async () => {
    const { admin, db } = await setup();
    await admin.post('/udt/test/advance', { hours: 3 * 24 + 1 });
    let band = (await admin.get('/udt/league/admin')).body.band as {
      tier: number;
      factor: number;
      rate: number | null;
      games: number;
      settings: number;
    }[];
    expect(band).toHaveLength(2);
    expect(band[0]).toMatchObject({ factor: 0.85, rate: null, games: 0, settings: 1 });
    // The humans won their first 20 games against AI clubs of their tier (as if played).
    const run = db.select().from(leagueRuns).get()!;
    const clubs = (await admin.get('/udt/league')).body.tables.flatMap(
      (t: { rows: { club: string; manager: boolean }[] }) => t.rows,
    ) as { club: string; manager: boolean }[];
    const humans = new Set(clubs.filter((c) => c.manager).map((c) => c.club));
    const vsAi = db
      .select()
      .from(leagueFixtures)
      .all()
      .filter((f) => f.kind === 'league' && humans.has(f.home) !== humans.has(f.away));
    const tier = vsAi[0]!.tier;
    let n = 0;
    for (const f of vsAi.filter((x) => x.tier === tier).slice(0, 20)) {
      n++;
      db.update(leagueFixtures)
        .set({
          status: 'played',
          winner: humans.has(f.home) ? f.home : f.away,
          homeFrags: 50,
          awayFrags: 30,
          day: '2000-01-01',
        })
        .where(eq(leagueFixtures.id, f.id))
        .run();
    }
    expect(n).toBeGreaterThanOrEqual(10);
    // The next evening: +0.02 in that tier.
    await admin.post('/udt/test/advance', { hours: 24 });
    band = (await admin.get('/udt/league/admin')).body.band;
    expect(band[tier]).toMatchObject({ factor: 0.87, rate: 1, games: n });
    expect(run.season).toBe(1);
  });

  it('a manager who founds a team later takes over an AI club of the lowest tier', async () => {
    const { admin } = await setup();
    await admin.post('/udt/test/advance', { hours: 3 * 24 + 1 });
    const anna = await Client.login(api!, 'Anna');
    await anna.post('/udt/team', { name: 'Aces', tag: 'AC', starter: { name: 'ACbot' } });
    const v = (await anna.get('/udt/league')).body;
    expect(v.myClub).toMatchObject({ name: 'Aces', tier: 1 });
  });

  it("a league game's page lists the games of its evening that are on (decision 294)", async () => {
    const { admin, mario, db } = await setup();
    await admin.post('/udt/test/advance', { hours: 3 * 24 + 1 });
    const games = db
      .select()
      .from(tournaments)
      .all()
      .filter((t) => t.udtJson?.includes('"league":{'));
    expect(games.length).toBeGreaterThan(0);
    // Not on yet: no list.
    expect((await mario.get(`/tournaments/${games[0]!.id}`)).body.evening).toBeUndefined();
    // Check-in on every server (the bridges would open it).
    for (const g of games)
      db.update(tournaments).set({ phase: 'checkIn' }).where(eq(tournaments.id, g.id)).run();
    const d = (await mario.get(`/tournaments/${games[0]!.id}`)).body;
    expect(d.evening).toHaveLength(games.length);
    expect(d.evening.map((e: { id: string }) => e.id).sort()).toEqual(
      games.map((g) => g.id).sort(),
    );
    for (const e of d.evening) {
      expect(e).toMatchObject({
        phase: 'checkIn',
        server: 'Raspberry',
        league: { kind: 'league' },
      });
      expect(e.now).toBeUndefined();
    }
  });

  it('test mode: "matchday now" plays the next evening, "league season end" the rest', async () => {
    const { admin, mario } = await setup();
    expect((await admin.post('/udt/test/league/day')).status).toBe(409);
    await admin.post('/udt/test/advance', { hours: 3 * 24 });
    const day = await admin.post('/udt/test/league/day');
    expect(day.status, JSON.stringify(day.body)).toBe(200);
    const v = (await mario.get('/udt/league')).body;
    const first = v.fixtures.filter((f: { day: string }) => f.day === day.body.leagueDay);
    expect(first.length).toBeGreaterThan(0);
    expect(first.every((f: { winner: string | null }) => f.winner)).toBe(true);
    const end = await admin.post('/udt/test/league/end');
    expect(end.status, JSON.stringify(end.body)).toBe(200);
    expect(end.body.leagueDone).toBe(true);
    const done = (await mario.get('/udt/league')).body;
    expect(done.run.status).toBe('done');
    expect(done.final.map((c: { place: number }) => c.place)).toEqual([1, 2, 3, 4]);
  });

  it('moves a played game that did not happen on its day to the next evening', async () => {
    const { admin, db } = await setup();
    await admin.post('/udt/test/advance', { hours: 3 * 24 + 1 });
    const first = db
      .select()
      .from(leagueFixtures)
      .all()
      .filter((f) => f.real && f.tournamentId);
    expect(first.length).toBeGreaterThan(0);
    // Nobody plays it: the next day it is on a later evening, its tournament gone.
    await admin.post('/udt/test/advance', { hours: 24 });
    const after = db
      .select()
      .from(leagueFixtures)
      .where(eq(leagueFixtures.id, first[0]!.id))
      .get()!;
    expect(after.status).toBe('scheduled');
    expect(after.postponed).toBe(1);
    expect(after.day > first[0]!.day).toBe(true);
    const t = db
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, first[0]!.tournamentId!))
      .get();
    expect(!t || t.phase === 'aborted').toBe(true);
  });
});
