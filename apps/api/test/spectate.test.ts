import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  BridgeConfigSchema,
  fakeArena,
  FakeClock,
  memoryLogger,
  ModServer,
  ModSimulator,
  WebsiteAgent,
} from '@tourney/bridge';
import type { LevelPreview, PosSample } from '@tourney/protocol';
import { afterEach, describe, expect, it } from 'vitest';
import { SettingsService } from '../src/settings/settings.service.js';
import { itemChange, SpectateService } from '../src/spectate/spectate.service.js';
import { Client, RULES, startApi, startSeason, tournamentBody } from './helpers.js';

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

/** A UT installation with the pool's maps (the fake arena under each name). */
function install(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spectate-'));
  cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'Maps'));
  for (const m of RULES.mapPool) fs.writeFileSync(path.join(root, 'Maps', `${m}.unr`), fakeArena());
  return root;
}

async function setup(env: Record<string, string> = {}, deaths = false) {
  const clock = new FakeClock();
  const { api } = await startApi(env, { clock });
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
      installDir: install(),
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
  const players = await Promise.all(['Mario', 'Anna'].map((n) => Client.login(api, n)));
  await startSeason(admin);
  const created = await admin.post(
    '/tournaments',
    tournamentBody({}, { size: 4, format: 'single' }),
  );
  const id: string = created.body.id;
  for (const p of players) await p.post(`/tournaments/${id}/registration`);
  const tokens = await Promise.all(players.map(async (p) => (await p.get('/me')).body));
  const sim = new ModSimulator({
    host: '127.0.0.1',
    port: mod.address!.port,
    sharedKey: KEY,
    players: tokens.map((t) => ({ token: t.joinToken, name: t.displayName })),
    clock,
    log: blog,
    behaviour: { gameDurationMs: 20_000, scoreIntervalMs: 2_000, spectateDeaths: deaths },
  });
  const settle = async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => setImmediate(r));
    await new Promise((r) => setTimeout(r, 2));
    await agent.director?.idle();
  };
  const run = async (cond: () => Promise<boolean> | boolean, maxSteps = 8_000, step = 250) => {
    for (let i = 0; i < maxSteps; i++) {
      await settle();
      if (i % 4 === 0 && (await cond())) return;
      clock.advance(step);
    }
    throw new Error(`condition not reached\n${blog.lines.slice(-40).join('\n')}`);
  };
  return { api, clock, admin, players, agent, id, sim, run, blog };
}

describe('live map (experimental, decision 341)', () => {
  it('is off by default: config, endpoints and the bridge know nothing of it', async () => {
    const env = await setup();
    const cfg = (await env.players[0]!.get('/config')).body;
    expect(cfg.spectate).toEqual({ enabled: false, experimental: true });
    expect((await env.players[0]!.get(`/tournaments/${env.id}/matches/W1-1/tracks`)).status).toBe(
      404,
    );
    expect((await env.players[0]!.req('PUT', '/spectate/settings', { enabled: true })).status).toBe(
      403,
    );
  });

  it('streams positions, serves the map and stores a track per game', async () => {
    const env = await setup();
    const { admin, id, api } = env;
    const set = await admin.req('PUT', '/spectate/settings', { enabled: true, hz: 4 });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ enabled: true, hz: 4, experimental: true });
    expect((await admin.get('/config')).body.spectate.enabled).toBe(true);
    const svc = api.app.get(SpectateService);
    const seen: PosSample[] = [];
    svc.subscribe(id, (s) => seen.push(s));

    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    await admin.post(`/tournaments/${id}/run`);
    env.sim.start();
    cleanups.push(() => env.sim.stop());
    // samples of games with a human come 20 s late (like the live state)
    await env.run(() => seen.length > 3, 4000);
    const s = seen[0]!;
    expect(s.tournamentId).toBe(id);
    expect(s.pawns.length).toBeGreaterThanOrEqual(1);
    expect(s.humans).toBe(s.pawns.some((p) => !p.bot));
    expect(s.pawns[0]!.name).toBeTruthy();
    expect(svc.latestOf(id, s.matchId)).toBeTruthy();
    // shots (mod 0.25.0): the aim of an instant hit and projectiles come along
    await env.run(
      () => seen.some((x) => x.shots?.length) && seen.some((x) => x.pawns.some((p) => p.hit)),
      2000,
    );
    // the simulator's second player takes turns with the projectile weapons (mod 0.27.0)
    const first = seen.find((x) => x.shots?.length)!.shots![0]!;
    expect(first.i).toBe(1);
    expect('rfgpdbkx').toContain(first.k);

    // the map of the live match, read by the bridge from the installation
    const lv = await admin.get(`/tournaments/${id}/spectate/level?match=${s.matchId}`);
    expect(lv.status).toBe(200);
    const level = lv.body as LevelPreview;
    expect(level.title).toBe('Demo Arena');
    // the live game's map is never taken from the browser's cache (decision 365)
    const cc = (q: string) =>
      fetch(`${api.url}/api/tournaments/${id}/spectate/level?match=${s.matchId}${q}`, {
        headers: { Cookie: admin.cookie },
      }).then((r) => r.headers.get('cache-control') ?? '');
    expect(await cc('&live=1')).toContain('no-cache');
    expect(level.actors.length).toBeGreaterThan(5);
    // its textures for the 3D view, from the map's own package (decision 342)
    const tex = await admin.get(
      `/tournaments/${id}/spectate/texture?match=${s.matchId}&name=${encodeURIComponent(level.textures[0]!)}`,
    );
    expect(tex.status).toBe(200);
    expect(String(tex.body).slice(0, 8)).toContain('PNG');
    const bad = await admin.get(
      `/tournaments/${id}/spectate/texture?match=${s.matchId}&name=..%2Fx`,
    );
    expect(bad.status).toBe(404);
    // the bots' looks for the models in 3D (decision 344); a 1-on-1 has no team colours
    const looks = await env.players[0]!.get(`/tournaments/${id}/spectate/looks`);
    expect(looks.status).toBe(200);
    expect(looks.body.team).toBe(false);
    expect(Array.isArray(looks.body.bots)).toBe(true);

    // turned off: the bridges are told, the endpoints answer 404
    await admin.req('PUT', '/spectate/settings', { enabled: false });
    await until(() => env.sim.received.some((l) => l.t === 'spec' && l.hz === 0));
    expect((await admin.get(`/tournaments/${id}/spectate/level?match=${s.matchId}`)).status).toBe(
      404,
    );
    expect((await admin.get(`/tournaments/${id}/spectate/looks`)).status).toBe(404);
    await admin.req('PUT', '/spectate/settings', { enabled: true });
    await until(() => env.sim.received.filter((l) => l.t === 'spec').at(-1)?.hz === 4);

    // a track per game, stored once the game is over (or asked for after it)
    await env.run(
      async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished',
      8000,
      500,
    );
    env.clock.advance(60_000);
    svc.sweep();
    const list = (await admin.get(`/tournaments/${id}/matches/${s.matchId}/tracks`)).body as {
      game: number;
      run: number;
    }[];
    expect(list.length).toBeGreaterThanOrEqual(1);
    const tr = await admin.get(`/tournaments/${id}/matches/${s.matchId}/tracks/${list[0]!.game}/0`);
    expect(tr.status).toBe(200);
    expect(tr.body.samples.length).toBeGreaterThan(2);
    expect(Object.keys(tr.body.players).length).toBeGreaterThanOrEqual(1);
    expect(RULES.mapPool).toContain(tr.body.map);
    // the fake arena's lift moved: its poses are in the track (decision 351)
    expect(tr.body.movers?.length).toBeGreaterThan(1);
    expect(tr.body.movers[0][1][0]).toBe('ElevatorMover0');
    // the stored track knows its map
    const again = await admin.get(
      `/tournaments/${id}/spectate/level?match=${s.matchId}&game=${list[0]!.game}&run=0`,
    );
    expect(again.status).toBe(200);
    expect(await cc(`&game=${list[0]!.game}&run=0`)).toContain('no-cache');
    // two samples a second at most
    const secs = (tr.body.samples as number[][]).map((r) => r[0]!);
    for (let i = 1; i < secs.length; i++)
      expect(secs[i]! - secs[i - 1]!).toBeGreaterThanOrEqual(0.5);
    expect(zlib).toBeTruthy();
    expect(api.app.get(SettingsService).get().spectate.hz).toBe(4);
  });

  it('stores the track when the game ends: the replay is there at once (decision 356)', async () => {
    // players take hits and die on the live map (mod 0.29.0, decision 381)
    const env = await setup({}, true);
    const { admin, id, api } = env;
    await admin.req('PUT', '/spectate/settings', { enabled: true, hz: 4 });
    const svc = api.app.get(SpectateService);
    const seen: PosSample[] = [];
    svc.subscribe(id, (s) => seen.push(s));
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    await admin.post(`/tournaments/${id}/run`);
    env.sim.start();
    cleanups.push(() => env.sim.stop());
    await env.run(() => seen.length > 3, 4000);
    const match = seen[0]!.matchId;
    const done = async () =>
      ((await admin.get(`/tournaments/${id}`)).body.projection.results as { matchId: string }[])
        .map((r) => r.matchId)
        .includes(match);
    // the game ended: listed right away, without waiting for the samples to stop for a while
    await env.run(done, 8000, 250);
    const list = (await admin.get(`/tournaments/${id}/matches/${match}/tracks`)).body as {
      game: number;
      run: number;
    }[];
    expect(list.map((t) => t.game)).toContain(1);
    const tr = (await admin.get(`/tournaments/${id}/matches/${match}/tracks/1/0`)).body;
    const n = tr.samples.length as number;
    expect(n).toBeGreaterThan(2);
    // the hits of every sample, also between the stored positions (decision 381)
    const hits = seen
      .filter((x) => x.matchId === match)
      .flatMap((x) => x.pawns.filter((p) => p.dmg));
    expect(hits.length).toBeGreaterThan(0);
    const rows = tr.damage as number[][];
    expect(rows.reduce((k, r) => k + (r.length - 1) / 2, 0)).toBe(hits.length);
    // track v2 (decision 419): pose per sample, weapons held, health and armour from the live
    // state, single shots (mod 0.32.0) and projectiles
    expect(tr.v).toBe(2);
    expect((tr.pose as number[][]).length).toBe(n);
    expect((tr.weapons as unknown[][]).length).toBeGreaterThan(0);
    expect((tr.vitals as unknown[][]).length).toBeGreaterThan(0);
    const fired = seen
      .filter((x) => x.matchId === match)
      .flatMap((x) => x.pawns.map((p) => p.fired ?? 0))
      .reduce((a, b) => a + b, 0);
    expect(fired).toBeGreaterThan(0);
    expect((tr.shots as unknown[][]).length).toBeLessThanOrEqual(fired);
    expect((tr.shots as unknown[][]).length).toBeGreaterThan(0);
    expect((tr.proj as unknown[][]).length).toBeGreaterThan(0);
    // a late sample does not start a new, short track over the stored one
    const late = { ...seen.filter((x) => x.matchId === match).at(-1)!, sec: 9999 };
    env.clock.advance(60_000);
    svc.onPos('pi', late);
    svc.sweep();
    const after = (await admin.get(`/tournaments/${id}/matches/${match}/tracks/1/0`)).body;
    expect(after.samples.length).toBe(n);
    // textures need no game: live and replay share the URL (one cache entry in the browser)
    const lv = await admin.get(`/tournaments/${id}/spectate/level?match=${match}&game=1&run=0`);
    expect(lv.status).toBe(200);
    const name = encodeURIComponent((lv.body as LevelPreview).textures[0]!);
    const tex = await admin.get(`/tournaments/${id}/spectate/texture?match=${match}&name=${name}`);
    expect(tex.status).toBe(200);
  });

  it('stores an item in the track when it goes away or comes back (decision 388)', () => {
    const state = new Map<string, number>();
    const at = (sec: number, r: number) => itemChange(state, sec, { x: 1, y: 2, z: 3, r });
    expect(at(10, 30)).toEqual([10, 1, 2, 3, 40]);
    // sent again every 5 s while away: no change
    expect(at(15, 25.2)).toBeNull();
    // back, taken again, gone for good
    expect(at(40, 0)).toEqual([40, 1, 2, 3, 0]);
    expect(at(41, 0)).toBeNull();
    expect(at(45, 20)).toEqual([45, 1, 2, 3, 65]);
    expect(at(46, -1)).toEqual([46, 1, 2, 3, -1]);
    expect(at(50, -1)).toBeNull();
  });

  it('keeps diagnostics per game: bridge, website and the browsers (decision 350)', async () => {
    const env = await setup();
    const { admin, id, api } = env;
    await admin.req('PUT', '/spectate/settings', { enabled: true, hz: 4 });
    const svc = api.app.get(SpectateService);
    const seen: PosSample[] = [];
    svc.subscribe(id, (s) => seen.push(s));
    await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    await admin.post(`/tournaments/${id}/run`);
    env.sim.start();
    cleanups.push(() => env.sim.stop());
    await env.run(() => seen.length > 30, 6000);
    const match = seen[0]!.matchId;
    // the bridge's diagnostics are for the file only
    expect(seen.some((s) => s.diag)).toBe(false);
    const report = {
      match,
      client: 'abc123',
      win: 30_000,
      hidden: 0,
      view: '3d',
      frames: 1700,
      frameMax: 120,
      longFrames: 3,
      fps: 57,
      arrivals: 118,
      gapMax: 900,
      jitterP95: 420,
      bufferMs: 700,
      bufferMax: 900,
      resyncs: 1,
      starveMs: 0,
      reconnects: 0,
      textures: { ok: 30, fail: 1, pending: 0, msAvg: 80, msMax: 900 },
      models: { ok: 2, fail: 0, msMax: 1500 },
    };
    const player = env.players[0]!;
    expect((await player.post(`/tournaments/${id}/spectate/diag`, report)).status).toBe(204);
    // again at once: not taken (at most one every few seconds per page)
    expect((await player.post(`/tournaments/${id}/spectate/diag`, report)).status).toBe(204);
    expect(
      (await player.post(`/tournaments/${id}/spectate/diag`, { ...report, view: 'vr' })).status,
    ).toBe(400);
    expect((await player.get('/spectate/diag')).status).toBe(403);

    await env.run(
      async () => (await admin.get(`/tournaments/${id}`)).body.phase === 'finished',
      8000,
      500,
    );
    env.clock.advance(60_000);
    svc.sweep();
    const list = (await admin.get('/spectate/diag')).body as {
      tournamentId: string;
      file: string;
    }[];
    expect(list.length).toBeGreaterThanOrEqual(1);
    const mine = list.find((d) => d.file.startsWith(`${match}-`))!;
    expect(mine.tournamentId).toBe(id);
    const raw = async (p: string) => {
      const res = await fetch(`${api.url}/api${p}`, { headers: { Cookie: admin.cookie } });
      return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
    };
    const file = await raw(`/spectate/diag/${mine.tournamentId}/${mine.file}`);
    expect(file.status).toBe(200);
    const diag = JSON.parse(zlib.gunzipSync(file.body).toString('utf8'));
    expect(diag).toMatchObject({ v: 1, tournamentId: id, matchId: match, hz: 4 });
    expect(diag.summary.samples).toBeGreaterThan(30);
    expect(diag.summary.browsers).toBe(1);
    expect(diag.browsers).toHaveLength(1);
    expect(diag.windows.length).toBeGreaterThanOrEqual(2);
    expect(diag.windows.some((w: { bridge?: { n: number } }) => (w.bridge?.n ?? 0) > 0)).toBe(true);
    expect(diag.windows[0].lag).toHaveLength(4);
    const bundle = await raw('/spectate/diag/bundle?hours=24');
    expect(bundle.status).toBe(200);
    const all = JSON.parse(zlib.gunzipSync(bundle.body).toString('utf8'));
    expect(all.some((d: { matchId: string }) => d.matchId === match)).toBe(true);
    expect((await admin.get(`/spectate/diag/${id}/..%2Fx.json.gz`)).status).toBe(404);
  });
});
