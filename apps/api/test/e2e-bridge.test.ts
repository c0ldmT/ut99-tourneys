import {
  BridgeConfigSchema,
  FakeClock,
  memoryLogger,
  ModServer,
  ModSimulator,
  WebsiteAgent,
} from '@tourney/bridge';
import { afterEach, describe, expect, it } from 'vitest';
import type { RunningApi } from '../src/app.js';
import { DB, type Db } from '../src/db/database.js';
import { users } from '../src/db/schema.js';
import { TournamentsService } from '../src/tournaments/tournaments.service.js';
import type { DiscordOut, DiscordPost } from '../src/notify/discord-out.js';
import { LiveHub } from '../src/tournaments/hub.js';
import { LiveRecorder } from '../src/tournaments/live-recorder.js';
import { SettingsService } from '../src/settings/settings.service.js';

const d0 = (v: unknown) => typeof v === 'string' && v.length > 0;
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';
import { eq } from 'drizzle-orm';

const KEY = 'test-shared-key';
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

async function until(cond: () => boolean | Promise<boolean>, ms = 10_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await cond()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error('timeout');
}

async function setup(
  opts: {
    players?: string[];
    size?: number;
    settings?: Record<string, unknown>;
    env?: Record<string, string>;
    discordOut?: DiscordOut;
    beforeCreate?: (api: RunningApi) => void;
    /** Out of season: no season is started before the tournament is created. */
    noSeason?: boolean;
    /** Extra fields of the tournament (e.g. a Dream Team tournament). */
    tournament?: Record<string, unknown>;
    /** Runs after the season started, before the tournament is created. */
    afterSeason?: (admin: Client, players: Client[]) => Promise<void>;
  } = {},
) {
  const clock = new FakeClock();
  const { api } = await startApi(opts.env ?? {}, {
    clock,
    ...(opts.discordOut ? { discordOut: opts.discordOut } : {}),
  });
  cleanups.push(() => api.close());
  const admin = await Client.login(api, 'Boss', true);
  const { token } = (await admin.post('/agents', { id: 'pi', name: 'Raspberry' })).body;

  const blog = memoryLogger();
  const mod = new ModServer({
    host: '127.0.0.1',
    port: 0,
    sharedKey: KEY,
    log: blog,
    idleTimeoutMs: 600_000,
  });
  await mod.listen();
  cleanups.push(() => mod.close());
  const config = BridgeConfigSchema.parse({
    agentId: 'pi',
    mod: { host: '127.0.0.1', port: 7790, sharedKey: KEY },
    server: {
      id: 'local',
      name: 'Test server',
      os: 'linux',
      installDir: '/nonexistent',
      lobbyMap: 'DM-Deck16][',
      publicAddress: 'ut.test:7777',
      manage: false,
    },
    website: { url: `${api.url.replace('http', 'ws')}/api/agent`, token },
  });
  const agent = new WebsiteAgent({
    config: { ...config, website: config.website! },
    baseDir: '.',
    mod,
    clock,
    log: blog,
    memoryOnly: true,
    timing: { postGameDelayMs: 2_000, simulateDelayMs: 1_000, loadingTimeoutMs: 30_000 },
  });
  agent.start();
  cleanups.push(() => agent.stop());
  await until(async () => (await admin.get('/agents')).body[0]?.online === true);

  const names = opts.players ?? ['Mario', 'Anna', 'Jonas'];
  const players = await Promise.all(names.map((n) => Client.login(api, n)));
  opts.beforeCreate?.(api);
  if (!opts.noSeason) await startSeason(admin);
  await opts.afterSeason?.(admin, players);
  const created = await admin.post(
    '/tournaments',
    tournamentBody(opts.tournament ?? {}, {
      ...(opts.size ? { size: opts.size } : {}),
      ...opts.settings,
    }),
  );
  expect(created.status).toBe(201);
  const id: string = created.body.id;
  if (!opts.settings?.['teamSize'] && !opts.tournament?.['kind'])
    for (const p of players) await p.post(`/tournaments/${id}/registration`);
  const tokens = await Promise.all(players.map(async (p) => (await p.get('/me')).body));

  const startSim = (absent: string[] = []) => {
    const sim = new ModSimulator({
      host: '127.0.0.1',
      port: mod.address!.port,
      sharedKey: KEY,
      players: tokens.map((t) => ({ token: t.joinToken, name: t.displayName })),
      clock,
      log: blog,
      behaviour: {
        gameDurationMs: 10_000,
        scoreIntervalMs: 3_000,
        absent: absent.map((n) => tokens.find((t) => t.displayName === n)!.joinToken),
      },
    });
    sim.start();
    cleanups.push(() => sim.stop());
    return sim;
  };

  const settle = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
    await new Promise((r) => setTimeout(r, 2));
    await agent.director?.idle();
  };
  const run = async (cond: () => Promise<boolean>, maxSteps = 8_000) => {
    for (let i = 0; i < maxSteps; i++) {
      await settle();
      if (i % 4 === 0 && (await cond())) return;
      clock.advance(500);
    }
    throw new Error(`condition not reached\n${blog.lines.slice(-40).join('\n')}`);
  };
  return { api, clock, admin, players, agent, id, startSim, run, blog, tokens };
}

describe('website + bridge + simulated UT server', () => {
  it("plays a Dream Team cup: managers' lineups, rewards, tired bots, season table", async () => {
    const env = await setup({
      players: ['Mario', 'Tim'],
      settings: { size: 4, format: 'single' },
      tournament: { name: 'Daily Cup', botPool: [], kind: 'udt' },
      afterSeason: async (admin, [mario, tim]) => {
        for (let i = 0; i < 4; i++) await admin.post('/bots', { name: `Lib${i}`, skill: 2 + i });
        await admin.req('PUT', '/settings/udt', { enabled: true });
        await mario!.post('/udt/team', {
          name: 'Nexus',
          tag: '[NX]',
          starter: { name: 'Mira', skill: 3 },
        });
        await tim!.post('/udt/team', {
          name: 'Iron',
          tag: '[IG]',
          starter: { name: 'Tox', skill: 3 },
        });
      },
    });
    const { admin, id, players } = env;
    const [mario, tim] = players;
    expect((await mario!.post(`/udt/events/${id}/enter`)).status).toBe(200);
    expect((await tim!.post(`/udt/events/${id}/enter`)).status).toBe(200);
    expect(
      (await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 'u' })).status,
    ).toBe(200);
    expect((await admin.post(`/tournaments/${id}/run`)).status).toBe(204);
    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished');
    const d = (await admin.get(`/tournaments/${id}`)).body;
    expect(d.projection.results).toHaveLength(3);
    // The bots played under the team tags.
    const names = Object.values(d.projection.entrants).map((e: any) => e.bot?.name);
    expect(names).toEqual(expect.arrayContaining(['[NX]Mira', '[IG]Tox']));
    // Every manager got paid per match and a place; the bots are tired and learned.
    for (const c of [mario!, tim!]) {
      const ledger = (await c.get('/udt/ledger')).body as { kind: string; amount: number }[];
      expect(ledger.filter((l) => l.kind === 'udt_reward').length).toBeGreaterThanOrEqual(1);
      expect(ledger.filter((l) => l.kind === 'udt_place')).toHaveLength(1);
      const r = (await c.get('/udt')).body.roster[0];
      expect(r.stamina).toBeLessThan(100);
      expect(r.xp).toBeGreaterThan(0);
    }
    const table = (await mario!.get('/udt/table')).body as { tag: string; points: number }[];
    expect(table.map((r) => r.tag).sort()).toEqual(['[IG]', '[NX]']);
    expect(table[0]!.points).toBeGreaterThan(0);
    // Dream Team games stay out of the statistics.
    const stats = (await mario!.get('/stats/players?mode=dm&bots=1')).body as any[];
    expect(stats.some((r) => /Mira|Tox|Lib/.test(r.name))).toBe(false);
    // ... but count on the bots' Dream Team pages: games, wins (also in the career), matches.
    const pages = [];
    for (const c of [mario!, tim!]) {
      const botId = (await c.get('/udt')).body.roster[0].botId as string;
      const page = await c.get(`/udt/bots/${botId}`);
      expect(page.status).toBe(200);
      pages.push(page.body);
    }
    for (const p of pages) {
      expect(p.team.mine).toBe(true);
      expect(p.made.origin).toBe('starter');
      expect(p.stats.games).toBeGreaterThan(0);
      expect(p.recent.length).toBeGreaterThan(0);
      expect(p.career.wins).toBe(p.stats.gamesWon);
      expect(p.normalGames).toBe(0);
    }
    expect(pages.some((p) => p.stats.gamesWon > 0)).toBe(true);
  });

  it('runs a 2on2 team tournament with a line-up change during a game', async () => {
    const env = await setup({
      players: ['Mario', 'Anna', 'Jonas', 'Lea', 'Tim'],
      settings: { size: 4, teamSize: 2, format: 'single' },
    });
    const { admin, id, players } = env;
    const [mario, anna, jonas, lea, tim] = players;
    const team = (await mario!.post(`/tournaments/${id}/teams`, { name: 'Red' })).body.teams[0];
    await anna!.post(`/tournaments/${id}/teams/join`, { code: team.inviteCode });
    await jonas!.post(`/tournaments/${id}/teams/join`, { code: team.inviteCode }); // substitute
    for (const p of [lea, tim]) await p!.post(`/tournaments/${id}/registration`);
    expect(
      (await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 't' })).status,
    ).toBe(200);
    expect((await admin.post(`/tournaments/${id}/run`)).status).toBe(204);
    await until(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'checkIn');
    env.startSim();

    let changed = false;
    await env.run(async () => {
      const d = (await admin.get(`/tournaments/${id}`)).body;
      if (!changed && d.live?.phase === 'live') {
        // Mario puts Jonas in for Anna; applies from Red's next game.
        const ids = d.teams[0].members.map((m: { userId: string }) => m.userId);
        const res = await mario!.req('PUT', `/tournaments/${id}/teams/${team.id}/lineup`, {
          starters: [ids[0], ids[2]],
        });
        expect(res.status).toBe(204);
        changed = true;
      }
      return d.phase === 'finished';
    });
    const d = (await admin.get(`/tournaments/${id}`)).body;
    expect(changed).toBe(true);
    expect(d.projection.results).toHaveLength(3);
    expect(d.projection.results.every((r: { outcome: string }) => r.outcome === 'played')).toBe(
      true,
    );
    const events = (await admin.get(`/tournaments/${id}/events`)).body as any[];
    expect(events.some((e) => e.type === 'team.lineupSet' && e.actor.kind === 'player')).toBe(true);
    expect(events.filter((e) => e.type === 'match.started').every((e) => e.data.lineups)).toBe(
      true,
    );
    expect(env.blog.lines.some((l) => l.includes('re-planning'))).toBe(false);

    // Statistics: team players with kills from the mod; the champion team's players got a title.
    const stats = (await mario!.get('/stats/players?mode=tdm')).body as any[];
    // (who is in the list comes from the server's statistics: players who really played)
    const marioRow = stats.find((r) => r.name === 'Jonas');
    expect(marioRow).toMatchObject({ tournaments: 1, bot: false });
    expect(marioRow.statGames).toBeGreaterThan(0);
    expect(stats.some((r) => r.bot)).toBe(false); // bots only on request
    const withBots = (await mario!.get('/stats/players?mode=tdm&bots=1')).body as any[];
    expect(withBots.length).toBeGreaterThanOrEqual(stats.length);
    expect(withBots.reduce((n, r) => n + r.titles, 0)).toBe(2); // the two players of the winning team
    const detail = (await mario!.get(`/stats/players/${encodeURIComponent(marioRow.key)}`)).body;
    expect(detail.row.key).toBe(marioRow.key);
    expect(detail.recent.length).toBeGreaterThan(0);
    const rec = (await mario!.get('/stats/records')).body;
    expect(rec.records.map((r: { id: string }) => r.id)).toContain('game.frags');
  });

  it('sends the Monster Hunt map records with the log (HUD)', async () => {
    const env = await setup({ players: ['Mario'] });
    const body = tournamentBody({ name: 'Hunt' }, { teamSize: 2 });
    const rules = { mapPool: ['MH-NaliVillage'], timeLimitMin: 20, fragLimit: 0 };
    const created = await env.admin.post('/tournaments', {
      ...body,
      settings: { ...body.settings, game: { adapter: 'ut99-mh', rules } },
    });
    expect(created.status).toBe(201);
    const id: string = created.body.id;
    const service = env.api.app.get(TournamentsService);
    const records = () => (env.agent as any).records.get(id);
    service.syncToAgent(service.get(id)!, 0);
    await until(() => records() !== undefined);
    expect(records()).toEqual({ counts: true, maps: [] });
    // Not counted for the statistics: records are shown, a better time is no new record.
    expect((await env.admin.req('PATCH', `/tournaments/${id}`, { seasonal: false })).status).toBe(
      200,
    );
    service.syncToAgent(service.get(id)!, 0);
    await until(() => records()?.counts === false);
    // Other games carry no records.
    service.syncToAgent(service.get(env.id)!, 0);
    await new Promise((r) => setTimeout(r, 50));
    expect((env.agent as any).records.get(env.id)).toBeUndefined();
  });

  it('runs a whole tournament started from the website', async () => {
    const env = await setup();
    const { admin, id } = env;
    expect(
      (await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's1' })).status,
    ).toBe(200);
    // Players see where to connect.
    const view = (await env.players[0]!.get(`/tournaments/${id}`)).body;
    expect(view.connectAddress).toBe('ut.test:7777');
    expect(view.me.hasAccess).toBe(true);

    const run = await admin.post(`/tournaments/${id}/run`);
    expect(run.status, JSON.stringify(run.body)).toBe(204);
    await until(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'checkIn');
    env.startSim();

    let sawLive = false;
    // Kill feed: the simulated server reports frags, the website relays them to the streams.
    const kills: any[] = [];
    const off = env.api.app
      .get(LiveHub)
      .subscribe(id, (m) => void (m.type === 'feed' && kills.push(m.data)));
    await env.run(async () => {
      const d = (await admin.get(`/tournaments/${id}`)).body;
      if (d.live) sawLive = true;
      return d.phase === 'finished';
    });
    off();
    expect(kills.length).toBeGreaterThan(0);
    expect(kills[0]).toMatchObject({ tournamentId: id, suicide: false });
    expect(d0(kills[0].killerSide)).toBe(true);
    const d = (await admin.get(`/tournaments/${id}`)).body;
    expect(d.projection.championId).toBeDefined();
    expect(d.projection.bracket.status).toBe('finished');
    expect(d.projection.checkedIn).toHaveLength(3);
    expect([14, 15]).toContain(d.projection.results.length);
    expect(d.projection.results.some((r: { outcome: string }) => r.outcome === 'played')).toBe(
      true,
    );
    expect(sawLive).toBe(true);
    const events = (await admin.get(`/tournaments/${id}/events`)).body as {
      actor: { kind: string; id?: string };
    }[];
    expect(events.filter((e) => e.actor.kind === 'bridge').every((e) => e.actor.id === 'pi')).toBe(
      true,
    );
    // A tournament counts for the statistics unless switched off.
    expect(d.seasonal).toBe(true);
    expect(d.season).toBe(1);
    expect(((await admin.get('/stats/players?mode=dm')).body as any[]).length).toBeGreaterThan(0);
    // Ranked: every game played on the server changed ratings (simulated bot games do not).

    const rated = (await admin.get(`/tournaments/${id}/ratings`)).body as any[];
    expect(rated.length).toBeGreaterThan(0);
    expect(rated.every((g) => g.changes.length === 2)).toBe(true);
    const list = (await admin.get('/stats/ratings?mode=dm')).body as any[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.some((r) => r.bot)).toBe(true);
    expect(
      ((await admin.get('/stats/ratings?mode=dm&bots=0')).body as any[]).every((r) => !r.bot),
    ).toBe(true);
    // Games with bots switched off in the settings: only human-only games would count.
    await admin.req('PUT', '/settings/rating', { botGames: false });
    expect(
      ((await admin.get(`/tournaments/${id}/ratings`)).body as any[]).every((g) =>
        g.changes.every((c: { bot: boolean }) => !c.bot),
      ),
    ).toBe(true);
    // No season tournament: out of the season statistics, records and ratings; lifetime keeps it.
    await admin.req('PUT', '/settings/rating', { botGames: true });
    await admin.req('PATCH', `/tournaments/${id}`, { seasonal: false });
    expect((await admin.get('/stats/ratings?mode=dm')).body).toEqual([]);
    expect((await admin.get('/stats/players?mode=dm')).body).toEqual([]);
    expect((await admin.get('/stats/records')).body.records).toEqual([]);
    const lifetime = (await admin.get('/stats/players?mode=dm&season=lifetime')).body as any[];
    expect(lifetime.length).toBeGreaterThan(0);
    expect((await admin.get('/stats/records?season=lifetime')).body).toEqual({
      records: [],
      maps: [],
    });
    // Out of season it cannot be switched on again.
    await admin.post('/seasons/1/end');
    expect((await admin.req('PATCH', `/tournaments/${id}`, { seasonal: true })).status).toBe(409);
    // The agent reported its status.
    const agents = (await admin.get('/agents')).body;
    expect(agents[0].status.modConnected).toBe(true);
    expect(env.blog.lines.filter((l) => /^error:/.test(l))).toEqual([]);
  });

  it('runs a tournament of bots only (nobody registered)', async () => {
    const env = await setup({ players: [], size: 4 });
    const { admin, id } = env;
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 'b' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const entrants = Object.values(seeded.body.projection.entrants) as { kind: string }[];
    expect(entrants).toHaveLength(4);
    expect(entrants.every((e) => e.kind === 'bot')).toBe(true);
    // By rating works too (strengths come from the bots' difficulty).
    expect(
      (await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', humanOrder: 'rating' })).status,
    ).toBe(200);
    expect((await admin.post(`/tournaments/${id}/run`)).status).toBe(204);
    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished');
    const d = (await admin.get(`/tournaments/${id}`)).body;
    expect(d.projection.championId).toMatch(/^bot-/);
    expect(d.projection.results.some((r: { outcome: string }) => r.outcome === 'played')).toBe(
      true,
    );
    expect(env.blog.lines.filter((l) => /^error:/.test(l))).toEqual([]);
  });

  it('pauses, resumes and aborts through admin commands; spectators get access by watching', async () => {
    const env = await setup({ players: ['Mario', 'Anna'] });
    const { admin, id } = env;
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
    await admin.post(`/tournaments/${id}/run`);
    await until(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'checkIn');

    // A spectator clicks "watch": the bridge gets the new access list.
    const guest = await Client.login(env.api, 'Guest');
    expect((await guest.post(`/tournaments/${id}/watch`)).status).toBe(204);
    expect((await guest.get(`/tournaments/${id}`)).body.me.hasAccess).toBe(true);

    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'running');

    expect(
      (await admin.post(`/tournaments/${id}/command`, { kind: 'pause', reason: 'pizza' })).status,
    ).toBe(204);
    expect((await admin.get(`/tournaments/${id}`)).body.phase).toBe('paused');
    expect((await admin.post(`/tournaments/${id}/command`, { kind: 'resume' })).status).toBe(204);
    expect((await admin.get(`/tournaments/${id}`)).body.phase).toBe('running');
    expect(
      (await admin.post(`/tournaments/${id}/command`, { kind: 'announce', message: 'hi all' }))
        .status,
    ).toBe(204);
    expect(env.blog.lines.some((l) => l.includes('say: hi all'))).toBe(true);

    expect(
      (await admin.post(`/tournaments/${id}/command`, { kind: 'abort', reason: 'server on fire' }))
        .status,
    ).toBe(204);
    const d = (await admin.get(`/tournaments/${id}`)).body;
    expect(d.phase).toBe('aborted');
    expect(env.agent.active).toBeUndefined();
  });

  it('restarts a game and sets results through the organizer tools', async () => {
    const env = await setup({ players: ['Mario', 'Anna'] });
    const { admin, id } = env;
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
    // Not running yet: no results, no restart.
    expect(
      (await admin.post(`/tournaments/${id}/override`, { matchId: 'W1-1', winnerId: 'x' })).status,
    ).toBe(409);
    await admin.post(`/tournaments/${id}/run`);
    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.live?.phase === 'live');

    let d = (await admin.get(`/tournaments/${id}`)).body;
    const cm = d.projection.currentMatch;
    expect((await admin.post(`/tournaments/${id}/command`, { kind: 'restart' })).status).toBe(204);
    await until(() => env.blog.lines.some((l) => l.includes(`restarting ${cm.matchId}`)));

    // A player may not set results; a stranger is no winner.
    const mario = await Client.login(env.api, 'Mario');
    const body = { matchId: cm.matchId, winnerId: cm.entrants[1] };
    expect((await mario.post(`/tournaments/${id}/override`, body)).status).toBe(403);
    expect(
      (await admin.post(`/tournaments/${id}/override`, { ...body, winnerId: 'nobody' })).status,
    ).toBe(400);
    expect((await admin.post(`/tournaments/${id}/override`, body)).status).toBe(204);
    await until(() =>
      env.blog.lines.some((l) => l.includes(`The organizer decided ${cm.matchId}`)),
    );
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished');
    d = (await admin.get(`/tournaments/${id}`)).body;
    expect(d.projection.bracket.byId[cm.matchId].winnerId).toBe(cm.entrants[1]);
    expect(d.projection.results.find((r: any) => r.matchId === cm.matchId).outcome).toBe(
      'override',
    );
  });

  it('sends Discord notifications when they are configured', async () => {
    const posts: string[] = [];
    const dms: { to: string; text: string }[] = [];
    // Channel posts are embeds: flattened to text here (author, title, description, fields).
    const flat = (p: string | DiscordPost) =>
      typeof p === 'string'
        ? p
        : p.embeds
            .map((e) =>
              [
                e.author?.name,
                e.title,
                e.description,
                ...(e.fields ?? []).map((f) => `${f.name}: ${f.value}`),
              ]
                .filter(Boolean)
                .join('\n'),
            )
            .join('\n');
    const out: DiscordOut = {
      webhook: (_url, text) => void posts.push(flat(text)),
      dm: (to, text) => void dms.push({ to, text }),
      idle: async () => {},
    };
    const env = await setup({
      players: ['Mario', 'Anna'],
      env: {
        DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123456/abc-DEF_1',
        DISCORD_BOT_TOKEN: 'bot-token',
        NOTIFY_LANG: 'en',
      },
      discordOut: out,
      // The players log in with Discord: give them Discord ids (dev logins have none).
      beforeCreate: (api) => {
        const db = api.app.get<Db>(DB);
        db.update(users)
          .set({ discordId: '300000000000000001' })
          .where(eq(users.displayName, 'Mario'))
          .run();
        db.update(users)
          .set({ discordId: '300000000000000002' })
          .where(eq(users.displayName, 'Anna'))
          .run();
      },
    });
    const { admin, id } = env;
    expect(posts[0]).toMatch(/^Registration open\n📣 Friday Cup[\s\S]*Sign up now →/);
    // Anna does not want direct messages.
    expect((await env.players[1]!.patch('/me', { notifyDm: false })).body.notifyDm).toBe(false);

    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
    await admin.post(`/tournaments/${id}/run`);
    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished');
    const d = (await admin.get(`/tournaments/${id}`)).body;

    expect(posts.some((p) => p.startsWith('Friday Cup\n🟢 Check-in is open'))).toBe(true);
    // A result names its round in the author line (decision 445), not the match id.
    const results = posts.filter((p) => /^Friday Cup › .+\n(⚔️|⏭️) /.test(p));
    expect(results.some((p) => /[WLG]\d-\d/.test(p))).toBe(false);
    expect(results).toHaveLength(d.projection.results.length);
    expect(posts.at(-1)).toMatch(/^Friday Cup\n🏆 .+ wins Friday Cup!/);

    // Only Mario gets DMs: check-in with his connect command, his matches, his place.
    expect(dms.every((m) => m.to === '300000000000000001')).toBe(true);
    const mario = env.tokens.find((t) => t.displayName === 'Mario')!;
    expect(dms[0]!.text).toContain(`open ut.test:7777?tk=${mario.joinToken}`);
    expect(dms.some((m) => m.text.startsWith('⚔️ **Your match starts now**'))).toBe(true);
    expect(dms.some((m) => /Place \d|You won\./.test(m.text))).toBe(true);
    expect(d.notify).toMatchObject({ mode: 'default', defaultChannel: true, directMessages: true });
  });

  it('keeps working without and with broken notification settings', async () => {
    const env = await setup({
      players: ['Mario', 'Anna'],
      env: { DISCORD_WEBHOOK_URL: 'https://example.com/hook', NOTIFY_REMIND_MIN: 'soon' },
    });
    const { admin, id } = env;
    // A wrong webhook URL on a tournament is refused; "off" is fine.
    expect(
      (await admin.patch(`/tournaments/${id}`, { notifyMode: 'custom', webhookUrl: 'https://x.y' }))
        .status,
    ).toBe(400);
    expect((await admin.patch(`/tournaments/${id}`, { notifyMode: 'off' })).status).toBe(200);
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
    await admin.post(`/tournaments/${id}/run`);
    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished');
  });

  it('resumes a running tournament after the bridge reconnects', async () => {
    const env = await setup({ players: ['Mario', 'Anna'] });
    const { admin, id } = env;
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
    await admin.post(`/tournaments/${id}/run`);
    env.startSim();
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'running');

    // Connection drop: the bridge keeps the director; the website re-sends run on hello.
    env.agent.link.stop();
    await until(async () => (await admin.get('/agents')).body[0]?.online === false);
    env.agent.link.start();
    await until(async () => (await admin.get('/agents')).body[0]?.online === true);
    await env.run(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished');
  });

  it('relays the live state, stores replays of every game and deletes them after the set days', async () => {
    const env = await setup();
    const { admin, id } = env;
    // No delay here (the hub's delay has its own test).
    expect((await admin.req('PUT', '/settings/live', { delaySec: 0 })).status).toBe(200);
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's1' });
    expect((await admin.post(`/tournaments/${id}/run`)).status).toBe(204);
    await until(async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'checkIn');
    env.startSim();
    const states: any[] = [];
    const off = env.api.app
      .get(LiveHub)
      .subscribe(id, (m) => void (m.type === 'state' && states.push(m.data)));
    let snapshot: any;
    await env.run(async () => {
      if (!snapshot) {
        const l = (await admin.get(`/tournaments/${id}/live-state`)).body;
        if (l.state?.players.length >= 2) snapshot = l;
      }
      return (await admin.get(`/tournaments/${id}`)).body.phase === 'finished';
    });
    off();
    expect(states.length).toBeGreaterThan(0);
    expect(snapshot.state.players[0]).toMatchObject({ alive: true, weapon: 'Shock Rifle' });
    expect(snapshot.timeline.samples.length).toBeGreaterThan(0);
    // Humans play: the state says so (the website would hold it back).
    expect(states.some((s) => s.humans)).toBe(true);

    const d = (await admin.get(`/tournaments/${id}`)).body;
    const played = d.projection.results.find((r: any) => r.outcome === 'played');
    const replays = (await admin.get(`/tournaments/${id}/matches/${played.matchId}/replays`)).body;
    expect(replays.length).toBeGreaterThanOrEqual(1);
    const r = replays[0];
    expect(r.game).toBe(1);
    expect(r.feed.some((e: any) => e.kind === 'item' && e.item === 'amp')).toBe(true);
    expect(r.feed.some((e: any) => e.kind === 'kill' && e.killerHealth > 0)).toBe(true);
    expect(r.samples.length).toBeGreaterThan(0);
    expect(r.samples[0]).toHaveLength(5);
    expect(r.players.length).toBeGreaterThanOrEqual(2);
    // Damage and items are in the match's statistics.
    const m = (await admin.get(`/tournaments/${id}/matches/${played.matchId}`)).body;
    expect(m.games[0].players[0]).toMatchObject({
      damageDealt: expect.any(Number),
      items: { belt: 1, keg: 2 },
    });

    const recorder = env.api.app.get(LiveRecorder);
    // A late line of a finished game does not replace its replay.
    const line = { ...r.feed[0], tournamentId: id, matchId: 'X1', game: 1 };
    recorder.feed(id, line);
    recorder.feed(id, { ...line, at: line.at + 1 });
    recorder.finish(id, 'X1', 1);
    recorder.feed(id, { ...line, at: line.at + 2 });
    recorder.finishMatch(id, 'X1');
    expect(recorder.replays(id, 'X1')[0]!.feed).toHaveLength(2);

    // Monster Hunt split times (decision 340): the second each objective was first seen done.
    const ob = (sec: number, a: number, b: number) =>
      recorder.state(id, {
        tournamentId: id,
        matchId: 'X2',
        game: 1,
        run: 1,
        at: sec,
        sec,
        humans: false,
        players: [],
        objectives: [
          { text: 'Gate', state: a },
          { text: 'Titan', state: b },
        ],
      });
    expect(ob(10, 1, 0).objectives).toEqual([
      { text: 'Gate', state: 1 },
      { text: 'Titan', state: 0 },
    ]);
    expect(ob(95, 2, 1).objectives![0]).toEqual({ text: 'Gate', state: 2, at: 95 });
    expect(ob(140, 2, 2).objectives).toEqual([
      { text: 'Gate', state: 2, at: 95 },
      { text: 'Titan', state: 2, at: 140 },
    ]);
    recorder.finishMatch(id, 'X2');
    expect(recorder.replays(id, 'X2')[0]!.objectives).toEqual([
      { text: 'Gate', state: 2, at: 95 },
      { text: 'Titan', state: 2, at: 140 },
    ]);

    // Kept for the set days (default 60), then deleted; 0 keeps them for good.
    const settings = env.api.app.get(SettingsService);
    env.clock.advance(59 * 86_400_000);
    expect(recorder.cleanup()).toBe(0);
    settings.setLive({ replayDays: 0 });
    env.clock.advance(5 * 86_400_000);
    expect(recorder.cleanup()).toBe(0);
    settings.setLive({ replayDays: 60 });
    expect(recorder.cleanup()).toBeGreaterThan(0);
    expect(recorder.replays(id, played.matchId)).toEqual([]);
  });
});
