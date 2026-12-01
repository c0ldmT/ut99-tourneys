import { afterEach, describe, expect, it } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { RunningApi } from '../src/app.js';
import { DB, type Db } from '../src/db/database.js';
import { neuroLedger, udtRoster } from '../src/db/schema.js';
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

/** Mario with two bots in the deathmatch lineup (Mira, Lib0), Tim with his starter. */
async function setup() {
  ({ api } = await startApi({ TEST_MODE: 'true' }));
  const admin = await Client.login(api, 'Boss', true);
  const mario = await Client.login(api, 'Mario');
  const tim = await Client.login(api, 'Tim');
  await admin.post('/agents', { id: 'pi', name: 'Raspberry' });
  for (let i = 0; i < 14; i++) await admin.post('/bots', { name: `Lib${i}`, skill: 2 + (i % 3) });
  await admin.req('PUT', '/settings/udt', { enabled: true });
  await startSeason(admin);
  await mario.post('/udt/team', {
    name: 'Nexus',
    tag: '[NX]',
    starter: { name: 'Mira', skill: 3 },
  });
  await tim.post('/udt/team', { name: 'Iron', tag: '[IG]', starter: { name: 'Tox' } });
  const db = api.app.get<Db>(DB);
  const marioId = (await mario.get('/me')).body.id as string;
  const lib = (await admin.get('/bots')).body.bots as { id: string; name: string }[];
  const second = lib.find((b) => b.name === 'Lib0')!.id;
  db.insert(udtRoster)
    .values({ season: 1, botId: second, userId: marioId, price: 100, acquiredAt: 'x' })
    .run();
  const mira = ((await mario.get('/udt')).body.roster as { botId: string; name: string }[]).find(
    (r) => r.name === 'Mira',
  )!.botId;
  await mario.req('PUT', '/udt/lineup', { dm: [mira, second], bench: [] });
  const stamina = (botId: string, n?: number) => {
    if (n !== undefined)
      db.update(udtRoster).set({ stamina: n }).where(eq(udtRoster.botId, botId)).run();
    return db.select().from(udtRoster).where(eq(udtRoster.botId, botId)).get()!.stamina;
  };
  const auto = () =>
    db
      .select()
      .from(neuroLedger)
      .where(and(eq(neuroLedger.userId, marioId), eq(neuroLedger.kind, 'udt_rest_auto')))
      .all();
  return { admin, mario, tim, db, marioId, mira, second, stamina, auto };
}

const cup = (name: string, teamSize: number) =>
  tournamentBody(
    { name, botPool: [], kind: 'udt', udt: {} },
    { size: 4, format: 'single', teamSize },
  );

describe('Dream Team stamina (decisions 371, 372)', () => {
  it('shows the rules, each bot with its forecast, the automatic rest and the log', async () => {
    const { mario, mira, second, stamina } = await setup();
    stamina(mira, 30);
    const v = (await mario.get('/udt/stamina')).body;
    expect(v.rules).toEqual({ perGame: 6, perDay: 30, tiredBelow: 40 });
    expect(v.auto).toEqual({ on: false, target: 60, daily: 300, spentToday: 0 });
    expect(typeof v.nextDayAt).toBe('string');
    expect(v.bots.find((b: any) => b.botId === mira)).toMatchObject({
      stamina: 30,
      tired: true,
      loss: 6,
      gain: 30,
      restPrice: 7,
      gamesLeft: 0,
    });
    // 100: six games stay at 40 or more (the seventh makes it tired).
    expect(v.bots.find((b: any) => b.botId === second)).toMatchObject({ gamesLeft: 10 });
    expect(v.log).toEqual([]);
    // Rest by hand: written to the log with the new value.
    expect((await mario.post(`/udt/roster/${mira}/rest`, { points: 5 })).status).toBe(201);
    const log = (await mario.get(`/udt/stamina?bot=${mira}`)).body.log;
    expect(log).toEqual([expect.objectContaining({ reason: 'rest', delta: 5, after: 35 })]);
  });

  it('rests tired bots that would play right before the draw, within the daily limit', async () => {
    const { admin, mario, tim, mira, second, stamina, auto } = await setup();
    stamina(mira, 30);
    stamina(second, 35);
    // Off: the draw leaves them tired.
    const off = (await admin.post('/tournaments', cup('Cup Off', 1))).body.id as string;
    await mario.post(`/udt/events/${off}/enter`);
    await tim.post(`/udt/events/${off}/enter`);
    expect((await admin.post(`/tournaments/${off}/seed`, { mode: 'auto' })).status).toBe(200);
    expect(stamina(mira)).toBe(30);
    expect(auto()).toHaveLength(0);
    expect((await admin.req('DELETE', `/tournaments/${off}`)).status).toBeLessThan(300);
    // Settings are checked.
    expect(
      (await mario.req('PUT', '/udt/stamina/auto', { on: true, target: 50, daily: 300 })).status,
    ).toBe(400);
    const on = await mario.req('PUT', '/udt/stamina/auto', { on: true, target: 60, daily: 300 });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect((on.body as { auto: unknown }).auto).toMatchObject({ on: true, target: 60, daily: 300 });
    // 1v1: only the first lineup place plays - Mira rests to 60 (30 points × 7), Lib0 does not.
    const one = (await admin.post('/tournaments', cup('Cup One', 1))).body.id as string;
    await mario.post(`/udt/events/${one}/enter`);
    await tim.post(`/udt/events/${one}/enter`);
    const seeded = await admin.post(`/tournaments/${one}/seed`, { mode: 'auto' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    expect(stamina(mira)).toBe(60);
    expect(stamina(second)).toBe(35);
    expect(auto().map((l) => l.amount)).toEqual([-210]);
    const log = (await mario.get('/udt/stamina')).body;
    expect(log.auto.spentToday).toBe(210);
    expect(log.log[0]).toMatchObject({
      reason: 'auto',
      delta: 30,
      after: 60,
      ref: one,
      title: 'Cup One',
    });
    // The rested bot plays fit: no accuracy penalty.
    const marioId = (await mario.get('/me')).body.id as string;
    const nx = seeded.body.projection.entrants[`udt-${marioId}`];
    expect(nx.bot.traits?.accuracy ?? 0).toBeGreaterThan(-1);
    expect((await admin.req('DELETE', `/tournaments/${one}`)).status).toBeLessThan(300);
    // 2v2: 90 are left today = 12 points. Lib0 at 25 needs 15 to be fit: points that leave it
    // tired would be lost, so it gets nothing.
    stamina(mira, 50);
    stamina(second, 25);
    const two = (await admin.post('/tournaments', cup('Cup Two', 2))).body.id as string;
    await mario.post(`/udt/events/${two}/enter`);
    const s2 = await admin.post(`/tournaments/${two}/seed`, { mode: 'auto' });
    expect(s2.status, JSON.stringify(s2.body)).toBe(200);
    expect(stamina(second)).toBe(25);
    expect(auto()).toHaveLength(1);
    expect((await admin.req('DELETE', `/tournaments/${two}`)).status).toBeLessThan(300);
    // Without a daily limit it rests (the rescue floor still holds).
    await mario.req('PUT', '/udt/stamina/auto', { on: true, target: 0, daily: 0 });
    const three = (await admin.post('/tournaments', cup('Cup Three', 2))).body.id as string;
    await mario.post(`/udt/events/${three}/enter`);
    expect((await admin.post(`/tournaments/${three}/seed`, { mode: 'auto' })).status).toBe(200);
    // Target "just fit": up to the tired limit.
    expect(stamina(second)).toBe(40);
  });

  it('rests every tired bot in one go up to the target', async () => {
    const { mario, mira, second, stamina } = await setup();
    expect((await mario.post('/udt/stamina/rest-tired', { target: 80 })).status).toBe(409);
    stamina(mira, 20);
    stamina(second, 39);
    const before = (await mario.get('/udt')).body.wallet.spendable as number;
    const r = await mario.post('/udt/stamina/rest-tired', { target: 80 });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(stamina(mira)).toBe(80);
    expect(stamina(second)).toBe(80);
    expect(before - (await mario.get('/udt')).body.wallet.spendable).toBe((60 + 41) * 7);
    expect(r.body.log.filter((e: any) => e.reason === 'rest')).toHaveLength(2);
  });

  it('logs games and market days', async () => {
    const { admin, mario, tim, mira, stamina } = await setup();
    const id = (await admin.post('/tournaments', cup('Cup Log', 1))).body.id as string;
    await mario.post(`/udt/events/${id}/enter`);
    await tim.post(`/udt/events/${id}/enter`);
    const sim = await admin.post(`/udt/test/simulate/${id}`);
    expect(sim.status, JSON.stringify(sim.body)).toBeLessThan(300);
    const games = (await mario.get(`/udt/stamina?bot=${mira}`)).body.log;
    expect(games.length).toBeGreaterThan(0);
    expect(games[0]).toMatchObject({
      reason: 'game',
      ref: id,
      title: 'Cup Log',
      games: 1,
      delta: -6,
    });
    const now = stamina(mira);
    expect(games[0].after).toBe(now);
    // The next market day brings the day's rest back. 30 hours: past the next 04:00 at any time
    // of day (24 hours from 00:00-04:00 ended before it and the test failed at night).
    await admin.post('/udt/test/market-day');
    await admin.post('/udt/test/advance', { hours: 30 });
    const day = (await mario.get(`/udt/stamina?bot=${mira}`)).body.log[0];
    expect(day).toMatchObject({ reason: 'day', after: stamina(mira) });
    expect(day.delta).toBe(stamina(mira) - now);
  });
});
