import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import type { RunningApi } from '../src/app.js';
import { DB, type Db } from '../src/db/database.js';
import { udtRoster } from '../src/db/schema.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

/** Mario with three bots: Mira and Lib0 in the deathmatch lineup, Lib1 in the roster only. */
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
  const id = (n: string) => lib.find((b) => b.name === n)!.id;
  for (const n of ['Lib0', 'Lib1'])
    db.insert(udtRoster)
      .values({ season: 1, botId: id(n), userId: marioId, price: 100, acquiredAt: 'x' })
      .run();
  const mira = ((await mario.get('/udt')).body.roster as { botId: string; name: string }[]).find(
    (r) => r.name === 'Mira',
  )!.botId;
  await mario.req('PUT', '/udt/lineup', { dm: [mira, id('Lib0')], bench: [] });
  const stamina = (botId: string, n: number) =>
    db.update(udtRoster).set({ stamina: n }).where(eq(udtRoster.botId, botId)).run();
  return { admin, mario, tim, mira, lib0: id('Lib0'), lib1: id('Lib1'), stamina };
}

const cup = (name: string, teamSize: number) =>
  tournamentBody(
    { name, botPool: [], kind: 'udt', udt: {} },
    { size: 4, format: 'single', teamSize },
  );

type Ev = {
  id: string;
  lineup: { bots: string[]; ids: string[]; picks: string[] | null; tired: string[] };
};

describe('Dream Team bots picked per cup (decision 383)', () => {
  it('plays the picked bots, the lineup fills the rest, tired picks play with a warning', async () => {
    const { admin, mario, tim, mira, lib0, lib1, stamina } = await setup();
    const id = (await admin.post('/tournaments', cup('Pick Cup', 2))).body.id as string;
    const ev = async () =>
      ((await mario.get('/udt/events')).body as Ev[]).find((e) => e.id === id)!.lineup;
    // without picks: the lineup
    expect(await ev()).toMatchObject({ ids: [mira, lib0], picks: null, tired: [] });
    // one pick: it plays first, the lineup's first fills the second place
    let r = await mario.req('PUT', `/udt/picks/cup/${id}`, { bots: [lib1] });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await ev()).toMatchObject({ ids: [lib1, mira], picks: [lib1] });
    // a tired pick still plays (the warning lists it); a tired lineup bot would not
    stamina(lib1, 20);
    expect((await ev()).ids).toEqual([lib1, mira]);
    expect((await ev()).tired).toEqual(['Lib1']);
    // refused: too many, a foreign bot
    r = await mario.req('PUT', `/udt/picks/cup/${id}`, { bots: [lib1, mira, lib0] });
    expect(r.status).toBe(400);
    r = await tim.req('PUT', `/udt/picks/cup/${id}`, { bots: [lib1] });
    expect(r.status).toBe(400);
    // the draw plays the picks
    await mario.post(`/udt/events/${id}/enter`);
    await tim.post(`/udt/events/${id}/enter`);
    // the lists and the tournament page name them
    const row = ((await mario.get('/tournaments')).body as { id: string; myBots?: unknown }[]).find(
      (x) => x.id === id,
    );
    expect(row?.myBots).toMatchObject({
      names: ['Lib1', 'Mira'],
      ids: [lib1, mira],
      picked: true,
      tired: ['Lib1'],
    });
    // The faces of the start page (decision 427): skill, rarity, level, tired.
    expect((row?.myBots as { bots: unknown[] }).bots).toMatchObject([
      { id: lib1, name: 'Lib1', tired: true },
      { id: mira, name: 'Mira', tired: false },
    ]);
    expect((row?.myBots as { bots: { rarity: string; level: number }[] }).bots[0]).toHaveProperty(
      'rarity',
    );
    expect((await mario.get(`/tournaments/${id}`)).body.signup.myBots.names).toEqual([
      'Lib1',
      'Mira',
    ]);
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const t = (await admin.get(`/tournaments/${id}`)).body;
    const mine = Object.values(t.projection.entrants as Record<string, any>).find(
      (e) => e.displayName === 'Nexus',
    );
    expect(mine.bots.map((b: { name: string }) => b.name)).toEqual(['[NX]Lib1', '[NX]Mira']);
    const after = ((await mario.get('/tournaments')).body as { id: string; myBots?: any }[]).find(
      (x) => x.id === id,
    );
    expect(after?.myBots.names).toEqual(['Lib1', 'Mira']);
    // seeded: the bots are set
    r = await mario.req('PUT', `/udt/picks/cup/${id}`, { bots: null });
    expect(r.status).toBe(409);
  });

  it('back to the lineup with an empty pick', async () => {
    const { admin, mario, mira, lib0, lib1 } = await setup();
    const id = (await admin.post('/tournaments', cup('Pick Cup', 1))).body.id as string;
    await mario.req('PUT', `/udt/picks/cup/${id}`, { bots: [lib1] });
    const r = await mario.req('PUT', `/udt/picks/cup/${id}`, { bots: [] });
    expect(r.body).toEqual({ picks: null });
    const l = ((await mario.get('/udt/events')).body as Ev[]).find((e) => e.id === id)!.lineup;
    expect(l.ids).toEqual([mira]);
    expect(l.ids).not.toContain(lib0);
  });

  it('shows the next cup opponent with the analysis room (decision 385)', async () => {
    const { admin, mario, tim } = await setup();
    const id = (await admin.post('/tournaments', cup('Scout Cup', 1))).body.id as string;
    await mario.post(`/udt/events/${id}/enter`);
    await tim.post(`/udt/events/${id}/enter`);
    // without the room: locked (the page says what it would show)
    expect((await mario.get(`/udt/events/${id}/analysis`)).body).toEqual({
      locked: true,
      next: null,
    });
    const marioId = (await mario.get('/me')).body.id as string;
    api!.app.get(LedgerService).book({
      season: 1,
      userId: marioId,
      kind: 'udt_reward',
      amount: 50_000,
      ref: 'test-money',
    });
    const built = await mario.post('/udt/club/analysis');
    expect(built.status, JSON.stringify(built.body)).toBe(200);
    // not drawn yet: nothing to show
    expect((await mario.get(`/udt/events/${id}/analysis`)).body).toEqual({
      locked: false,
      next: null,
    });
    expect((await admin.post(`/tournaments/${id}/seed`, { mode: 'auto' })).status).toBe(200);
    const a = (await mario.get(`/udt/events/${id}/analysis`)).body;
    expect(a.locked).toBe(false);
    expect(a.next.matchId).toBeTruthy();
    expect(a.next.opponent).toBeTruthy();
    expect(a.next.bots.length).toBe(1);
    expect(a.next.bots[0]).toMatchObject({ skill: expect.any(Number), traits: expect.any(Array) });
    expect(a.next.chance).toBeGreaterThan(0);
    expect(a.next.chance).toBeLessThan(1);
  });
});
