import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RunningApi } from '../src/app.js';
import { DB, type Db } from '../src/db/database.js';
import { eq } from 'drizzle-orm';
import {
  bots,
  tournaments,
  udtAutoSkips,
  udtDrawLog,
  udtBots,
  udtRoster,
  udtSignatures,
  udtTraits,
  users,
} from '../src/db/schema.js';
import type { DiscordOut } from '../src/notify/discord-out.js';
import { UdtEventsService } from '../src/udt/udt-events.service.js';
import { StatsService } from '../src/stats/stats.service.js';
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

async function setup(env: Record<string, string> = {}, discordOut?: DiscordOut) {
  ({ api } = await startApi(env, discordOut ? { discordOut } : {}));
  const admin = await Client.login(api, 'Boss', true);
  const mario = await Client.login(api, 'Mario');
  const tim = await Client.login(api, 'Tim');
  const anna = await Client.login(api, 'Anna');
  await admin.post('/agents', { id: 'pi', name: 'Raspberry' });
  for (let i = 0; i < 10; i++)
    await admin.post('/bots', { name: `Lib${i}`, skill: [1, 2, 2, 3, 3, 4, 5, 6, 7, 2][i] });
  await admin.req('PUT', '/settings/udt', { enabled: true });
  await startSeason(admin);
  await mario.post('/udt/team', {
    name: 'Nexus',
    tag: '[NX]',
    starter: { name: 'Mira', skill: 3 },
  });
  await tim.post('/udt/team', { name: 'Iron', tag: '[IG]', starter: { name: 'Tox' } });
  return { admin, mario, tim, anna };
}

const udtCup = (teamSize: number, udt: Record<string, unknown> = {}) =>
  tournamentBody(
    { name: `Daily Cup ${teamSize}`, botPool: [], kind: 'udt', udt },
    { size: 4, format: 'single', teamSize },
  );

describe('Unreal Dream Team: events', () => {
  it('1v1: managers enter, the seeding plays their lineups and fills up with library bots', async () => {
    const { admin, mario, tim, anna } = await setup();
    const t = await admin.post('/tournaments', udtCup(1));
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const id = t.body.id as string;
    expect((await admin.get(`/tournaments/${id}`)).body).toMatchObject({ kind: 'udt' });
    const ev = (await mario.get('/udt/events')).body;
    expect(ev[0]).toMatchObject({ id, teamSize: 1, open: true, entered: false });
    expect(ev[0].lineup).toMatchObject({ bots: ['Mira'], problems: [] });
    // Traits reach the game: Claudius' heir gives the starter (skill 3) one step more.
    const mid = (await mario.get('/me')).body.id as string;
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    const db = api!.app.get<Db>(DB);
    db.insert(udtTraits)
      .values({
        id: 'tC',
        season: 1,
        userId: mid,
        code: 'claudius',
        source: 'pack',
        createdAt: 'x',
      })
      .run();
    expect((await mario.post('/udt/traits/tC/assign', { botId: mira })).status).toBe(200);
    expect((await mario.post(`/udt/events/${id}/enter`)).status).toBe(200);
    expect((await tim.post(`/udt/events/${id}/enter`)).status).toBe(200);
    expect((await anna.post(`/udt/events/${id}/enter`)).status).toBe(409); // no team
    const strength = vi.spyOn(api!.app.get(StatsService), 'strength');
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const entrants = Object.values(seeded.body.projection.entrants) as any[];
    expect(entrants).toHaveLength(4);
    // Ratings for the bracket and the betting bots, looked up by bot id (not by name).
    expect(Object.keys(seeded.body.projection.seedRatings ?? {}).sort()).toEqual(
      entrants.map((e) => e.id).sort(),
    );
    const ids = entrants.map((e) => `b:${String(e.bot.id).toLowerCase()}`);
    expect(strength.mock.calls.map((c) => c[1]).sort()).toEqual(ids.sort());
    const marioId = (await mario.get('/me')).body.id as string;
    const nx = entrants.find((e) => e.id === `udt-${marioId}`);
    expect(nx, JSON.stringify(nx)).toMatchObject({
      kind: 'bot',
      displayName: 'Nexus',
      bot: { name: '[NX]Mira', skill: 4 },
    });
    // Two free library bots fill the bracket (not the managers' starter bots).
    const fill = entrants.filter((e) => !e.id.startsWith('udt-'));
    expect(fill).toHaveLength(2);
    expect(fill.every((e) => e.kind === 'bot' && /^Lib/.test(e.bot.name))).toBe(true);
    // The manager does not bet on the own match.
    const bets = (await mario.get(`/bets/tournaments/${id}`)).body;
    const own = bets.matches.find((m: any) => m.entrants.includes(nx.id));
    // The expert tip names the side, not the entrant id.
    for (const m of bets.matches) if (m.expert) expect(m.expert.pickName).not.toMatch(/^udt-/);
    if (own) {
      const r = await mario.req('PUT', `/bets/tournaments/${id}/${own.matchId}`, {
        pick: own.entrants[0],
        amount: 10,
      });
      expect(r.status).toBe(403);
    }
    // Sign-up closed after the seeding.
    expect((await mario.req('DELETE', `/udt/events/${id}/enter`)).status).toBe(409);
  });

  it('a bot in a seeded or running Dream Team tournament cannot be sold until it ends', async () => {
    const { admin, mario, tim } = await setup();
    const marioId = (await mario.get('/me')).body.id as string;
    const lib = (await admin.get('/bots')).body.bots as { id: string; name: string }[];
    const bought = lib.find((b) => b.name === 'Lib5')!.id;
    const db = api!.app.get<Db>(DB);
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    db.update(udtRoster).set({ dmSlot: null }).where(eq(udtRoster.botId, mira)).run();
    db.insert(udtRoster)
      .values({ season: 1, botId: bought, userId: marioId, price: 500, acquiredAt: 'x', dmSlot: 1 })
      .run();
    const id = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    expect((await mario.post(`/udt/events/${id}/enter`)).status).toBe(200);
    expect((await tim.post(`/udt/events/${id}/enter`)).status).toBe(200);
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const nx = seeded.body.projection.entrants[`udt-${marioId}`];
    expect(nx.bot.id).toBe(bought);
    const sell = await mario.post(`/udt/roster/${bought}/sell`);
    expect(sell.status).toBe(409);
    expect(JSON.stringify(sell.body)).toMatch(/plays in a running Dream Team tournament/);
    // Called off: the bot is free again.
    const off = await admin.post(`/tournaments/${id}/command`, { kind: 'abort', reason: 'test' });
    expect(off.status, JSON.stringify(off.body)).toBe(204);
    expect((await mario.post(`/udt/roster/${bought}/sell`)).status).toBe(200);
  });

  it('the team value cap counts own bots as they are now, the starter above a default one', async () => {
    const { admin, mario } = await setup();
    const id = (await admin.post('/tournaments', udtCup(1, { valueCap: 1000 }))).body.id as string;
    const lineup = async () =>
      (
        (await mario.get('/udt/events')).body as { id: string; lineup: { problems: string[] } }[]
      ).find((e) => e.id === id)!.lineup;
    // A fresh starter counts (almost) nothing.
    expect((await lineup()).problems).toEqual([]);
    // Developed to skill 5 (here set directly): it counts with its value above a default starter.
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    const db = api!.app.get<Db>(DB);
    db.update(bots).set({ skill: 5 }).where(eq(bots.id, mira)).run();
    expect((await lineup()).problems.join()).toMatch(/team value cap/);
  });

  it('limits count at the draw: a bot developed past them after the sign-up does not play', async () => {
    const { admin, mario } = await setup();
    const marioId = (await mario.get('/me')).body.id as string;
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    const db = api!.app.get<Db>(DB);
    const skill = (n: number) => db.update(bots).set({ skill: n }).where(eq(bots.id, mira)).run();
    const seed = (id: string) =>
      admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    // Value cap: entered and picked within the cap, developed to skill 5 before the start.
    const capped = (await admin.post('/tournaments', udtCup(1, { valueCap: 1000 }))).body
      .id as string;
    expect((await mario.post(`/udt/events/${capped}/enter`)).status).toBe(200);
    expect((await mario.req('PUT', `/udt/picks/cup/${capped}`, { bots: [mira] })).status).toBe(200);
    skill(5);
    const a = await seed(capped);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.projection.entrants[`udt-${marioId}`]).toBeUndefined();
    // Star limit: at most 0 bots of skill 6-7, Mira developed to 6.
    skill(5);
    const starred = (await admin.post('/tournaments', udtCup(1, { starLimit: 0 }))).body
      .id as string;
    expect((await mario.post(`/udt/events/${starred}/enter`)).status).toBe(200);
    skill(6);
    const b = await seed(starred);
    expect(b.body.projection.entrants[`udt-${marioId}`]).toBeUndefined();
    // After the draw the game keeps the bot as it was drawn.
    skill(3);
    const open = (await admin.post('/tournaments', udtCup(1, { starLimit: 0 }))).body.id as string;
    expect((await mario.post(`/udt/events/${open}/enter`)).status).toBe(200);
    const c = await seed(open);
    const drawn = c.body.projection.entrants[`udt-${marioId}`];
    expect(drawn.bot.skill).toBeLessThan(6);
    skill(7);
    const after = (await admin.get(`/tournaments/${open}`)).body.projection.entrants[
      `udt-${marioId}`
    ];
    expect(after.bot.skill).toBe(drawn.bot.skill);
  });

  it('a bot in a drawn cup takes no upgrade until the cup is over; rest stays open (decisions 430, 431)', async () => {
    const { admin, mario } = await setup();
    const marioId = (await mario.get('/me')).body.id as string;
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    const db = api!.app.get<Db>(DB);
    // The starter is an own bot: potential 6, level 10 (points for a skill step and a value).
    db.update(udtBots).set({ potential: 6 }).where(eq(udtBots.botId, mira)).run();
    db.update(udtRoster).set({ xp: 2000 }).where(eq(udtRoster.botId, mira)).run();
    const miraOf = async () =>
      (
        (await mario.get('/udt')).body.roster as {
          botId: string;
          skill: number;
          playing: boolean;
        }[]
      ).find((b) => b.botId === mira)!;
    expect(await miraOf()).toMatchObject({ skill: 3, playing: false });
    // Skill cap 4: Mira (3) enters and is drawn.
    const id = (await admin.post('/tournaments', udtCup(1, { skillCap: 4 }))).body.id as string;
    expect((await mario.post(`/udt/events/${id}/enter`)).status).toBe(200);
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const drawnSkill = async () =>
      (await admin.get(`/tournaments/${id}`)).body.projection.entrants[`udt-${marioId}`].bot.skill;
    expect(await drawnSkill()).toBe(3);
    // While it plays: no upgrade of any kind (a skill step would show 5 in a cup up to 4).
    expect(await miraOf()).toMatchObject({ playing: true });
    const locked = '{name} plays in a running Dream Team tournament: upgrades after it';
    for (const stat of ['skill', 'accuracy']) {
      const step = await mario.post(`/udt/roster/${mira}/develop`, { stat });
      expect(step.status).toBe(409);
      expect(step.body.key).toBe(locked);
    }
    db.insert(udtTraits)
      .values({
        id: 'tL',
        season: 1,
        userId: marioId,
        code: 'steady-hand',
        source: 'pack',
        createdAt: 'x',
      })
      .run();
    for (const res of [
      await mario.post(`/udt/roster/${mira}/camp`),
      await mario.post(`/udt/roster/${mira}/breakthrough`),
      await mario.post(`/udt/roster/${mira}/prestige/buy`),
      await mario.post('/udt/traits/tL/assign', { botId: mira }),
    ]) {
      expect(res.status, JSON.stringify(res.body)).toBe(409);
      expect(res.body.key).toBe(locked);
    }
    // Rest stays open.
    db.update(udtRoster).set({ stamina: 50 }).where(eq(udtRoster.botId, mira)).run();
    const rest = await mario.post(`/udt/roster/${mira}/rest`, { points: 5 });
    expect(rest.status, JSON.stringify(rest.body)).toBe(201);
    expect((await miraOf()).skill).toBe(3);
    // The log the game server plays from keeps the drawn bot.
    expect(await drawnSkill()).toBe(3);
    // Over: the skill step is open again.
    db.update(tournaments).set({ phase: 'finished' }).where(eq(tournaments.id, id)).run();
    expect(await miraOf()).toMatchObject({ playing: false });
    const after = await mario.post(`/udt/roster/${mira}/develop`, { stat: 'skill' });
    expect(after.status, JSON.stringify(after.body)).toBe(200);
    expect((await miraOf()).skill).toBe(4);
    expect((await mario.post('/udt/traits/tL/assign', { botId: mira })).status).toBe(200);
  });

  it('skill and rating caps per bot: the skill on the card, the rating of the match; fillers too', async () => {
    const { admin, mario } = await setup();
    const marioId = (await mario.get('/me')).body.id as string;
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    const db = api!.app.get<Db>(DB);
    const skill = (n: number) => db.update(bots).set({ skill: n }).where(eq(bots.id, mira)).run();
    const seed = (id: string) =>
      admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    const lineupOf = async (id: string) =>
      (
        (await mario.get('/udt/events')).body as { id: string; lineup: { problems: string[] } }[]
      ).find((e) => e.id === id)!.lineup;
    const skills = (p: any) =>
      Object.values(p.entrants).map((e: any) => (e.kind === 'bot' ? e.bot : e.bots[0]));
    // Skill cap 4: Mira (3) plays, library bots of skill 5-7 do not fill the bracket.
    const capped = (await admin.post('/tournaments', udtCup(1, { skillCap: 4 }))).body.id as string;
    expect((await admin.get(`/tournaments/${capped}`)).body.udt).toMatchObject({ skillCap: 4 });
    expect((await mario.post(`/udt/events/${capped}/enter`)).status).toBe(200);
    const a = await seed(capped);
    expect(a.status, JSON.stringify(a.body)).toBe(200);
    expect(a.body.projection.entrants[`udt-${marioId}`]).toBeTruthy();
    const lib = new Map(
      (await admin.get('/bots')).body.bots.map((b: { id: string; skill: number }) => [
        b.id,
        b.skill,
      ]),
    );
    for (const b of skills(a.body.projection)) expect(lib.get(b.id) ?? 0).toBeLessThanOrEqual(4);
    // Developed to skill 5: over the cap, at the sign-up and at the draw.
    skill(5);
    const again = (await admin.post('/tournaments', udtCup(1, { skillCap: 4 }))).body.id as string;
    expect((await lineupOf(again)).problems.join()).toMatch(/bots up to skill 4/);
    expect((await mario.post(`/udt/events/${again}/enter`)).status).toBe(409);
    // Rating cap: the strength the match shows (a skill-5 bot without games: 1700).
    const rated = (await admin.post('/tournaments', udtCup(1, { ratingCap: 1600 }))).body
      .id as string;
    expect((await lineupOf(rated)).problems.join()).toMatch(/bots up to rating 1600/);
    skill(3);
    expect((await lineupOf(rated)).problems).toEqual([]);
    expect((await mario.post(`/udt/events/${rated}/enter`)).status).toBe(200);
    skill(5);
    const r = await seed(rated);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.projection.entrants[`udt-${marioId}`]).toBeUndefined();
    for (const v of Object.values(r.body.projection.seedRatings ?? {}))
      expect(v as number).toBeLessThanOrEqual(1600);
  });

  it('a team whose bots developed over the skill cap after entering leaves the cup before the draw (decision 412)', async () => {
    const dms: { to: string; text: string }[] = [];
    const out: DiscordOut = {
      webhook: () => {},
      dm: (to, text) => void dms.push({ to, text }),
      idle: async () => {},
    };
    const { admin, mario } = await setup({ DISCORD_BOT_TOKEN: 't', NOTIFY_LANG: 'de' }, out);
    const marioId = (await mario.get('/me')).body.id as string;
    const db = api!.app.get<Db>(DB);
    db.update(users)
      .set({ discordId: '300000000000000009', notifyDm: true })
      .where(eq(users.id, marioId))
      .run();
    // Three bots of skill 3 for a 3v3 cup with skill cap 4.
    const lib = (await admin.get('/bots')).body.bots as { id: string; name: string }[];
    for (const n of ['Lib3', 'Lib4'])
      db.insert(udtRoster)
        .values({
          season: 1,
          botId: lib.find((b) => b.name === n)!.id,
          userId: marioId,
          price: 100,
          acquiredAt: new Date().toISOString(),
        })
        .run();
    const roster = (await mario.get('/udt')).body.roster as { botId: string }[];
    expect(roster).toHaveLength(3);
    await mario.req('PUT', '/udt/lineup', { dm: roster.map((r) => r.botId) });
    const cup = (await admin.post('/tournaments', udtCup(3, { skillCap: 4 }))).body.id as string;
    expect((await mario.post(`/udt/events/${cup}/enter`)).status).toBe(200);
    const svc = api!.app.get(UdtEventsService);
    expect(svc.dropUnfit()).toBe(0);
    // A strike (salary unpaid) passes: the team stays in.
    db.update(udtRoster).set({ striking: true }).where(eq(udtRoster.botId, roster[0]!.botId)).run();
    expect(svc.dropUnfit()).toBe(0);
    db.update(udtRoster)
      .set({ striking: false })
      .where(eq(udtRoster.botId, roster[0]!.botId))
      .run();
    // Two bots develop to skill 5: one of three may play, the team leaves and hears why.
    for (const r of roster.slice(0, 2))
      db.update(bots).set({ skill: 5 }).where(eq(bots.id, r.botId)).run();
    expect(svc.dropUnfit()).toBe(1);
    const ev = ((await mario.get('/udt/events')).body as any[]).find((e) => e.id === cup);
    expect(ev.entered).toBe(false);
    expect(ev.lineup.problems.join()).toMatch(/bots up to skill 4/);
    const page = (await mario.get(`/tournaments/${cup}`)).body;
    expect(page.me.registered).toBe(false);
    expect(page.registrations).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 20));
    expect(dms.map((d) => d.text).join()).toMatch(/> 1 von 3 Bots dürfen spielen\n> Skill bis 4/);
    // Not left by hand: "enter automatically" would enter it again once it fits.
    expect(db.select().from(udtAutoSkips).all()).toHaveLength(0);
  });

  it('a bot plays one Dream Team tournament at a time; matches are never simulated', async () => {
    const { admin, mario, tim } = await setup();
    const marioId = (await mario.get('/me')).body.id as string;
    const a = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    const b = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    for (const id of [a, b]) {
      expect((await mario.post(`/udt/events/${id}/enter`)).status).toBe(200);
      expect((await tim.post(`/udt/events/${id}/enter`)).status).toBe(200);
    }
    const seed = (id: string) =>
      admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect((await seed(a)).body.projection.entrants[`udt-${marioId}`]).toBeTruthy();
    // Drawn again: its own bots are not "busy elsewhere".
    const again = await seed(a);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.projection.entrants[`udt-${marioId}`]).toBeTruthy();
    // Signing up for another cup stays possible while Mira plays.
    const c = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    expect((await mario.post(`/udt/events/${c}/enter`)).status).toBe(200);
    // Mario sees it before the draw: on the Dream Team page and on the tournament page.
    const cupA = (await admin.get(`/tournaments/${a}`)).body.name as string;
    const ev = (await mario.get('/udt/events')).body as {
      id: string;
      lineup: { busyIn: string[]; problems: string[] };
    }[];
    expect(ev.find((e) => e.id === b)!.lineup).toMatchObject({ problems: [], busyIn: [cupA] });
    expect((await mario.get(`/tournaments/${b}`)).body.signup.busyIn).toEqual([cupA]);
    expect((await tim.get(`/tournaments/${b}`)).body.signup.busyIn).toEqual([cupA]);
    // Automatic sign-up enters anyway (decision 392): whether the bots are free at its start,
    // the draw sees (before 392 it waited while they played elsewhere).
    await mario.req('PUT', '/udt/auto-enter', { on: true });
    const d = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    expect(
      ((await mario.get('/udt/events')).body as { id: string; entered: boolean }[]).find(
        (e) => e.id === d,
      )!.entered,
    ).toBe(true);
    // Mira plays in cup A: cup B goes on without Mario's team (only one bot), and the
    // organizer is told why.
    const second = await seed(b);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(second.body.projection.entrants[`udt-${marioId}`]).toBeUndefined();
    expect(second.body.dropped).toEqual(
      expect.arrayContaining([{ name: '[NX] Nexus', reason: 'busy', busyIn: [cupA] }]),
    );
    // Simulated bot matches are refused for Dream Team tournaments.
    const sim = await admin.post(
      '/tournaments',
      tournamentBody(
        { name: 'Sim Cup', botPool: [], kind: 'udt', udt: {} },
        { size: 4, format: 'single', teamSize: 1, botMatchMode: 'simulate' },
      ),
    );
    expect(sim.status).toBe(400);
    expect(JSON.stringify(sim.body)).toMatch(/not simulated/);
  });

  it('enter automatically: later into cups the team can play by now, not into those left by hand (decision 390)', async () => {
    const { admin, mario } = await setup();
    const duo = (await admin.post('/tournaments', udtCup(2))).body.id as string;
    const solo = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    expect((await mario.req('PUT', '/udt/auto-enter', { on: true })).status).toBe(200);
    const entered = async () =>
      ((await mario.get('/udt/events')).body as { id: string; entered: boolean }[])
        .filter((e) => e.entered)
        .map((e) => e.id)
        .sort();
    // one bot: the 1v1 only; Mario leaves it by hand
    expect(await entered()).toEqual([solo]);
    expect((await mario.req('DELETE', `/udt/events/${solo}/enter`)).status).toBe(200);
    const events = api!.app.get(UdtEventsService);
    expect(events.autoFillOpen()).toBe(0);
    // a second bot (bought, back from a loan ...): the 2v2 fits now, the 1v1 stays left
    const db = api!.app.get<Db>(DB);
    const marioId = (await mario.get('/me')).body.id as string;
    const lib = (await admin.post('/bots', { name: 'Second', skill: 2 })).body.id as string;
    db.insert(udtRoster)
      .values({
        season: 1,
        botId: lib,
        userId: marioId,
        price: 900,
        acquiredAt: 'x',
        xp: 0,
        bench: 0,
      })
      .run();
    expect(events.autoFillOpen()).toBe(1);
    expect(await entered()).toEqual([duo]);
    // entering by hand lifts the mark; a closed sign-up drops the marks of its cup
    expect((await mario.post(`/udt/events/${solo}/enter`)).status).toBe(200);
    expect(db.select().from(udtAutoSkips).all()).toHaveLength(0);
    expect((await mario.req('DELETE', `/udt/events/${duo}/enter`)).status).toBe(200);
    expect(db.select().from(udtAutoSkips).all()).toHaveLength(1);
    await admin.req('PATCH', `/tournaments/${duo}`, { registrationOpen: false });
    events.autoFillOpen();
    expect(db.select().from(udtAutoSkips).all()).toHaveLength(0);
  });

  it('the tournament page signs up through the Dream Team: one count, one season', async () => {
    const { admin, mario, tim, anna } = await setup();
    // No season switch of its own: a Dream Team tournament always belongs to the season.
    const t = await admin.post('/tournaments', { ...udtCup(1), seasonal: false });
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const id = t.body.id as string;
    expect((await admin.get(`/tournaments/${id}`)).body.seasonal).toBe(true);
    // Register on the tournament page = enter the team.
    expect((await mario.post(`/tournaments/${id}/registration`)).status).toBeLessThan(300);
    expect((await anna.post(`/tournaments/${id}/registration`)).status).toBe(409); // no team
    const ev = (await mario.get('/udt/events')).body.find((e: any) => e.id === id);
    expect(ev).toMatchObject({ entered: true });
    const page = (await mario.get(`/tournaments/${id}`)).body;
    expect(page.me.registered).toBe(true);
    expect(page.registrations).toEqual([
      expect.objectContaining({ label: '[NX] Nexus', displayName: 'Mario' }),
    ]);
    // Entered on the Dream Team page: the tournament page and list count it too.
    expect((await tim.post(`/udt/events/${id}/enter`)).status).toBe(200);
    expect((await tim.get(`/tournaments/${id}`)).body.registrations).toHaveLength(2);
    const row = (await tim.get('/tournaments')).body.find((x: any) => x.id === id);
    expect(row).toMatchObject({ registered: 2, registeredMe: true, kind: 'udt' });
    // Withdraw on the tournament page = the team leaves; an admin can take a team out.
    expect((await mario.req('DELETE', `/tournaments/${id}/registration`)).status).toBeLessThan(300);
    expect((await mario.get('/udt/events')).body.find((e: any) => e.id === id).entered).toBe(false);
    const timId = (await tim.get('/me')).body.id as string;
    expect((await admin.req('DELETE', `/tournaments/${id}/registrations/${timId}`)).status).toBe(
      204,
    );
    expect((await admin.get(`/tournaments/${id}`)).body.registrations).toHaveLength(0);
  });

  it('fair draw: after the draw of a cup with more players than places each one hears by direct message whether the team is in (decision 394)', async () => {
    const dms: { to: string; text: string }[] = [];
    const out: DiscordOut = {
      webhook: () => {},
      dm: (to, text) => void dms.push({ to, text }),
      idle: async () => {},
    };
    const { admin, mario, tim } = await setup({ DISCORD_BOT_TOKEN: 't', NOTIFY_LANG: 'de' }, out);
    const all = [mario, tim];
    for (const [i, n] of ['Ida', 'Jon', 'Kai', 'Lea'].entries()) {
      const c = await Client.login(api!, n);
      await c.post('/udt/team', { name: `Team ${n}`, tag: `[T${i}]`, starter: { name: `S${n}` } });
      all.push(c);
    }
    const db = api!.app.get<Db>(DB);
    for (const [i, c] of all.entries()) {
      const id = (await c.get('/me')).body.id as string;
      db.update(users)
        .set({ discordId: `30000000000000000${i}`, notifyDm: true })
        .where(eq(users.id, id))
        .run();
    }
    const cup = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    for (const c of all) expect((await c.post(`/udt/events/${cup}/enter`)).status).toBe(200);
    const seeded = await admin.post(`/tournaments/${cup}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    await new Promise((r) => setTimeout(r, 20));
    const draw = dms.filter((d) => d.text.includes('> 6 Teams wollten\n> 4 Plätze'));
    expect(draw).toHaveLength(6);
    expect(draw.filter((d) => d.text.includes('Dein Team ist dabei'))).toHaveLength(4);
    expect(draw.filter((d) => d.text.includes('andere an der Reihe'))).toHaveLength(2);
    // a cup with room sends nothing
    db.update(tournaments).set({ phase: 'finished' }).where(eq(tournaments.id, cup)).run();
    const small = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    for (const c of all.slice(0, 3))
      expect((await c.post(`/udt/events/${small}/enter`)).status).toBe(200);
    const before = dms.length;
    expect(
      (await admin.post(`/tournaments/${small}/seed`, { mode: 'auto', rngSeed: 's' })).status,
    ).toBe(200);
    expect(dms.slice(before).filter((d) => d.text.includes('Plätze'))).toHaveLength(0);
  });

  it('fair draw: players enter a full cup, the draw gives the places to those furthest behind their fair share (decision 392)', async () => {
    const { admin, mario, tim } = await setup();
    const more = [];
    for (const [i, n] of ['Ida', 'Jon', 'Kai', 'Lea'].entries()) {
      const c = await Client.login(api!, n);
      await c.post('/udt/team', { name: `Team ${n}`, tag: `[T${i}]`, starter: { name: `S${n}` } });
      more.push(c);
    }
    const all = [mario, tim, ...more];
    const db = api!.app.get<Db>(DB);
    const idOf = async (c: Client) => (await c.get('/me')).body.id as string;
    const ids = await Promise.all(all.map(idOf));
    const view = async (c: Client, id: string) =>
      ((await c.get('/udt/events')).body as any[]).find((e) => e.id === id);
    // Cup A (4 places): all six enter, nobody hears "full"
    const a = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    for (const c of all) expect((await c.post(`/udt/events/${a}/enter`)).status).toBe(200);
    const forecast = await Promise.all(all.map(async (c) => (await view(c, a)).forecast));
    expect(forecast.filter((f) => f.inNow)).toHaveLength(4);
    expect(forecast.map((f) => f.rank).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect((await view(mario, a)).humans).toBe(6);
    // the tournament page lists them in the same order, a line after the fourth
    const page = (await admin.get(`/tournaments/${a}`)).body;
    expect(page.registrations.map((r: any) => r.inNow)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
    ]);
    // decision 393: the lists and the tournament page carry the standing with the team's bots,
    // the hub says how many entered for how many places
    const st = await Promise.all(
      all.map(
        async (c) =>
          ((await c.get('/tournaments')).body as any[]).find((x) => x.id === a).myBots.standing,
      ),
    );
    expect(st.map((x) => x.rank).sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(st.filter((x) => x.inNow).every((x) => x.rank <= 4 && x.size === 4)).toBe(true);
    const mine = (await mario.get(`/tournaments/${a}`)).body.signup.myBots.standing;
    expect(mine).toEqual(st[0]);
    expect((await mario.get('/udt/hub')).body.cups.next).toMatchObject({ humans: 6, size: 4 });
    const seededA = await admin.post(`/tournaments/${a}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seededA.status, JSON.stringify(seededA.body)).toBe(200);
    const inA = Object.keys(seededA.body.projection.entrants).filter((k) => k.startsWith('udt-'));
    expect(inA).toHaveLength(4);
    expect(seededA.body.dropped.map((d: any) => d.reason)).toEqual(['full', 'full']);
    const left = all.filter((_, i) => !inA.includes(`udt-${ids[i]}`));
    expect(left).toHaveLength(2);
    for (const c of left) expect((await view(c, a)).missed).toBe(true);
    const log = db.select().from(udtDrawLog).where(eq(udtDrawLog.tournamentId, a)).all();
    expect(log).toHaveLength(6);
    expect(log.every((r) => Math.abs(r.share - 4 / 6) < 1e-9)).toBe(true);
    expect(log.filter((r) => r.drawn)).toHaveLength(4);
    // A is over (the bots are free again); cup B: the two left out come first
    db.update(tournaments).set({ phase: 'finished' }).where(eq(tournaments.id, a)).run();
    const b = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    for (const c of all) expect((await c.post(`/udt/events/${b}/enter`)).status).toBe(200);
    for (const c of left) expect((await view(c, b)).forecast.rank).toBeLessThanOrEqual(2);
    const seededB = await admin.post(`/tournaments/${b}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seededB.status, JSON.stringify(seededB.body)).toBe(200);
    const inB = Object.keys(seededB.body.projection.entrants);
    for (const c of left) expect(inB).toContain(`udt-${await idOf(c)}`);
    // a seeding thrown away does not count: back in draft, B's draw is out of the standing
    const events = api!.app.get(UdtEventsService);
    const before = events.standing(1).get(await idOf(left[0]!))!;
    expect(before.played).toBe(1);
    db.update(tournaments).set({ phase: 'draft' }).where(eq(tournaments.id, b)).run();
    expect(events.standing(1).get(await idOf(left[0]!))!.played).toBe(0);
  });

  it('fair draw off: first come, first served as before (decision 392)', async () => {
    const { admin, mario, tim } = await setup();
    await admin.req('PUT', '/settings/udt', { fairDraw: false });
    const t = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    const more = [];
    for (const [i, n] of ['Ida', 'Jon', 'Kai'].entries()) {
      const c = await Client.login(api!, n);
      await c.post('/udt/team', { name: `Team ${n}`, tag: `[T${i}]`, starter: { name: `S${n}` } });
      more.push(c);
    }
    for (const c of [mario, tim, more[0]!, more[1]!])
      expect((await c.post(`/udt/events/${t}/enter`)).status).toBe(200);
    expect((await more[2]!.post(`/udt/events/${t}/enter`)).status).toBe(409); // the bracket is full
  });

  it('AI managers enter when the sign-up opens; a human takes the place of the last AI team', async () => {
    const { admin, mario, tim } = await setup();
    await admin.req('PUT', '/settings/udt', { aiEnabled: true, aiCount: 4 });
    // The cup opens: the four AI teams fill it at once.
    const t = await admin.post('/tournaments', udtCup(1));
    const id = t.body.id as string;
    let page = (await admin.get(`/tournaments/${id}`)).body;
    expect(page.registrations).toHaveLength(4);
    expect(page.registrations.every((r: any) => r.ai)).toBe(true);
    expect(page.signup).toMatchObject({ aiOn: true, aiCount: 4 });
    // Humans first: Mario and Tim enter the full bracket, two AI teams make room.
    expect((await mario.post(`/tournaments/${id}/registration`)).status).toBe(204);
    expect((await tim.post(`/udt/events/${id}/enter`)).status).toBe(200);
    page = (await admin.get(`/tournaments/${id}`)).body;
    expect(page.registrations).toHaveLength(4);
    expect(page.registrations.filter((r: any) => !r.ai)).toHaveLength(2);
    // The seeding plays them all.
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    expect(
      Object.keys(seeded.body.projection.entrants).filter((k) => k.startsWith('udt-')),
    ).toHaveLength(4);
  });

  it('the seeding lets AI managers fill free places (AI switched on later)', async () => {
    const { admin, mario } = await setup();
    const t = await admin.post('/tournaments', udtCup(1));
    const id = t.body.id as string;
    expect((await mario.post(`/udt/events/${id}/enter`)).status).toBe(200);
    await admin.req('PUT', '/settings/udt', { aiEnabled: true, aiCount: 2 });
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const ids = Object.keys(seeded.body.projection.entrants);
    expect(ids.filter((k) => k.startsWith('udt-'))).toHaveLength(3); // Mario and two AI teams
  });

  it('bot teams that fill the bracket never take the name of an AI team', async () => {
    const { admin, mario } = await setup();
    await admin.req('PUT', '/settings/team-names', { names: ['Kack', 'Bratz', 'Zeta'] });
    await admin.req('PUT', '/settings/udt', { aiEnabled: true, aiCount: 2 });
    await admin.post('/udt/ai/ensure');
    const aiNames = ((await admin.get('/udt/ai')).body as { team: { name: string } }[]).map(
      (a) => a.team.name,
    );
    expect(aiNames).toHaveLength(2);
    // Mario gets a second bot for a 2v2 cup; the AI teams (starter only) cannot play it.
    const marioId = (await mario.get('/me')).body.id as string;
    const lib = (await admin.get('/bots')).body.bots as { id: string; name: string }[];
    api!.app
      .get<Db>(DB)
      .insert(udtRoster)
      .values({
        season: 1,
        botId: lib.find((b) => b.name === 'Lib0')!.id,
        userId: marioId,
        price: 100,
        acquiredAt: new Date().toISOString(),
      })
      .run();
    const roster = (await mario.get('/udt')).body.roster as { botId: string }[];
    await mario.req('PUT', '/udt/lineup', { dm: roster.map((r) => r.botId) });
    const id = (await admin.post('/tournaments', udtCup(2))).body.id as string;
    const entered = await mario.post(`/udt/events/${id}/enter`);
    expect(entered.status, JSON.stringify(entered.body)).toBe(200);
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const fill = Object.values(seeded.body.projection.entrants as Record<string, any>)
      .filter((e) => !e.id.startsWith('udt-'))
      .map((e) => e.displayName as string);
    expect(fill.length).toBeGreaterThan(0);
    expect(new Set(fill).size).toBe(fill.length);
    for (const n of fill) expect(aiNames).not.toContain(n);
  });

  it('enters automatically where possible; rests bots with Neuro', async () => {
    const { admin, mario, tim } = await setup();
    const cup1 = (await admin.post('/tournaments', udtCup(1))).body.id as string;
    const duo = (await admin.post('/tournaments', udtCup(2))).body.id as string;
    const on = await mario.req('PUT', '/udt/auto-enter', { on: true });
    expect(on.status, JSON.stringify(on.body)).toBe(200);
    expect(on.body).toMatchObject({ team: { autoEnter: true }, entered: 1 });
    const ev = (await mario.get('/udt/events')).body;
    expect(ev.find((e: any) => e.id === cup1).entered).toBe(true);
    // Only one bot: no 2v2.
    expect(ev.find((e: any) => e.id === duo).entered).toBe(false);
    // A new cup: in at once, even when Mario is not on the page; Tim (switch off) is not.
    const cup2 = (await admin.post('/tournaments', { ...udtCup(1), name: 'Cup Two' })).body
      .id as string;
    const page = (await admin.get(`/tournaments/${cup2}`)).body;
    expect(page.registrations.map((r: any) => r.displayName)).toEqual(['Mario']);
    expect((await tim.get('/udt')).body.team.autoEnter).toBe(false);
    // Rest with Neuro: 2 per point, not above 100.
    const db = api!.app.get<Db>(DB);
    const marioId = (await mario.get('/me')).body.id as string;
    db.update(udtRoster).set({ stamina: 60 }).where(eq(udtRoster.userId, marioId)).run();
    const before = (await mario.get('/udt')).body;
    const bot = before.roster[0].botId as string;
    const rested = await mario.post(`/udt/roster/${bot}/rest`, { points: 50 });
    expect(rested.status, JSON.stringify(rested.body)).toBe(201);
    expect(rested.body.roster[0].stamina).toBe(100);
    expect(before.wallet.spendable - rested.body.wallet.spendable).toBe(280); // 40 points × 7
    expect((await mario.post(`/udt/roster/${bot}/rest`, { points: 5 })).status).toBe(409);
    // Thrifty (decision 242): this bot rests for 75 %.
    db.insert(udtTraits)
      .values({
        id: 'tT',
        season: 1,
        userId: marioId,
        code: 'thrifty',
        botId: bot,
        source: 'pack',
        createdAt: 'x',
        assignedAt: 'x',
      })
      .run();
    db.update(udtRoster).set({ stamina: 60 }).where(eq(udtRoster.userId, marioId)).run();
    const mid = (await mario.get('/udt')).body;
    expect(mid.roster[0].restPrice).toBeCloseTo(5.25);
    const cheap = await mario.post(`/udt/roster/${bot}/rest`, { points: 40 });
    expect(cheap.status, JSON.stringify(cheap.body)).toBe(201);
    expect(mid.wallet.spendable - cheap.body.wallet.spendable).toBe(210); // 40 × 7 × 0.75
  });

  it('Monster Hunt: every bot plays its own focus (decisions 238, 239)', async () => {
    const { admin, mario } = await setup();
    // A second bot for the 2on2 (Monster Hunt is played by teams).
    const mid = (await mario.get('/me')).body.id as string;
    const lib = ((await admin.get('/bots')).body.bots as { id: string; name: string }[]).find(
      (x) => x.name === 'Lib1',
    )!;
    api!.app
      .get<Db>(DB)
      .insert(udtRoster)
      .values({ season: 1, botId: lib.id, userId: mid, price: 100, acquiredAt: 'x', mhSlot: 2 })
      .run();
    const mira = ((await mario.get('/udt')).body.roster as any[]).find((r) => r.starter).botId;
    const set = await mario.req('PUT', `/udt/roster/${mira}/mh-focus`, { focus: 2 });
    expect(set.status).toBe(200);
    expect((set.body as any).roster.find((r: any) => r.botId === mira).mhFocus).toBe(2);
    expect((await mario.req('PUT', `/udt/roster/${mira}/mh-focus`, { focus: 3 })).status).toBe(400);
    expect((await mario.req('PUT', `/udt/roster/nope/mh-focus`, { focus: 1 })).status).toBe(404);
    expect((await mario.req('PUT', `/udt/roster/${lib.id}/mh-focus`, { focus: -2 })).status).toBe(
      200,
    );
    // Prestige (decision 262): Mira at her potential with a point on aim plays it (mod code).
    const db = api!.app.get<Db>(DB);
    db.update(udtBots)
      .set({ potential: 3, prestigeBought: 1, prestigeJson: '{"aim":1}' })
      .where(eq(udtBots.botId, mira))
      .run();
    db.update(udtRoster).set({ xp: 260 }).where(eq(udtRoster.botId, mira)).run();
    // A library bot's signature (decision 273) plays as its bsig line.
    db.insert(udtSignatures)
      .values({
        botId: lib.id,
        signatureJson: '{"code":"weapon","level":2,"weapon":"ShockRifle","since":1}',
        updatedAt: 'x',
      })
      .run();
    const body = udtCup(2) as any;
    body.settings.game = {
      adapter: 'ut99-mh',
      rules: { mapPool: ['MH-NaliVillage'], timeLimitMin: 20, fragLimit: 0 },
    };
    const t = await admin.post('/tournaments', body);
    expect(t.status, JSON.stringify(t.body)).toBe(201);
    const id = t.body.id as string;
    const entered = await mario.post(`/udt/events/${id}/enter`);
    expect(entered.status, JSON.stringify(entered.body)).toBe(200);
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const entrants = Object.values(seeded.body.projection.entrants) as any[];
    const nexus = entrants.find((e) => e.displayName === 'Nexus');
    expect(nexus.bots.map((b: any) => b.mhFocus).sort()).toEqual([-2, 2]);
    expect(nexus.bots.map((b: any) => b.prestige ?? null).sort()).toEqual(['100000000', null]);
    expect(nexus.bots.map((b: any) => b.signature ?? null)).toContainEqual({
      s: 'w2',
      w: 'ShockRifle',
    });
    // Bots of other teams play as Monster Hunt sets them.
    for (const e of entrants.filter((x) => x !== nexus))
      expect(e.bots.every((b: any) => b.mhFocus === undefined)).toBe(true);
  });

  it('2v2: a team needs two playable bots; value cap and star limit apply', async () => {
    const { admin, mario } = await setup();
    const t = await admin.post('/tournaments', udtCup(2, { starLimit: 0 }));
    const id = t.body.id as string;
    const ev = (await mario.get('/udt/events')).body.find((e: any) => e.id === id);
    expect(ev.lineup.problems.join(' ')).toMatch(/1 of 2/);
    expect((await mario.post(`/udt/events/${id}/enter`)).status).toBe(409);
    // A team of base bots only can still be seeded (bots against bots).
    const seeded = await admin.post(`/tournaments/${id}/seed`, { mode: 'auto', rngSeed: 's' });
    expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
    const entrants = Object.values(seeded.body.projection.entrants) as any[];
    expect(entrants.every((e) => e.kind === 'team' && e.bots.length === 2)).toBe(true);
  });
});
