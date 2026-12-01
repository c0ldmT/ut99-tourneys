import { afterEach, describe, expect, it } from 'vitest';
import { FakeClock } from '@tourney/bridge';
import { and, eq } from 'drizzle-orm';
import type { RunningApi } from '../src/app.js';
import { AgentsService } from '../src/agents/agents.service.js';
import { DB, type Db } from '../src/db/database.js';
import {
  bets,
  neuroLedger,
  udtBrawlEntries,
  udtBrawls,
  udtRoster,
  users,
} from '../src/db/schema.js';
import { MIGRATIONS } from '../src/db/migrations.js';
import { EventLogService } from '../src/tournaments/event-log.service.js';
import { LiveHub } from '../src/tournaments/hub.js';
import { TournamentsService } from '../src/tournaments/tournaments.service.js';
import { UdtBrawlService } from '../src/udt/udt-brawl.service.js';
import { Client, startApi, startSeason } from './helpers.js';
import type { DiscordOut, DiscordPost } from '../src/notify/discord-out.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

const MIN = 60_000;
/** Friday, 27.11.2026, 13:00 in Berlin (week 2026-W48); the window 19:00-22:00 Berlin. */
const NOW = Date.parse('2026-11-27T12:00:00Z');
const MAPS = ['DM-Deck16][', 'DM-Morpheus', 'DM-Phobos'];

const profile = (port: number) => ({
  id: 'local',
  name: 'UT server',
  os: 'linux' as const,
  port,
  lobbyMap: 'DM-Deck16][',
  manage: true,
});

async function setup(brawl: Record<string, unknown> = {}, discordOut?: DiscordOut) {
  const clock = new FakeClock(NOW);
  ({ api } = await startApi(
    {
      TEST_MODE: 'true',
      ...(discordOut
        ? {
            DISCORD_WEBHOOK_URL: 'https://discord.com/api/webhooks/123456/abc-DEF_1',
            DISCORD_BOT_TOKEN: 't',
            NOTIFY_LANG: 'de',
          }
        : {}),
    },
    { clock, ...(discordOut ? { discordOut } : {}) },
  ));
  const admin = await Client.login(api, 'Boss', true);
  const agents = api.app.get(AgentsService);
  await admin.post('/agents', { id: 's1', name: 'Server 1' });
  agents.saveHello('s1', { profiles: [profile(7777)] });
  for (let i = 1; i <= 16; i++) await admin.post('/bots', { name: `Lib${i}`, skill: 2 + (i % 5) });
  expect((await admin.put('/settings/udt', { enabled: true })).status).toBe(200);
  await startSeason(admin);
  const mario = await Client.login(api, 'Mario');
  const tim = await Client.login(api, 'Tim');
  const ana = await Client.login(api, 'Ana');
  for (const [c, name, tag] of [
    [mario, 'Nexus', '[NX]'],
    [tim, 'Iron', '[IG]'],
    [ana, 'Comets', '[RC]'],
  ] as const)
    expect((await c.post('/udt/team', { name, tag, starter: { name: `${name}1` } })).status).toBe(
      201,
    );
  const id = async (c: Client) => (await c.get('/me')).body.id as string;
  const on = await admin.put('/settings/udt', {
    brawl: { enabled: true, mapPool: MAPS, ...brawl },
  });
  expect(on.status, JSON.stringify(on.body)).toBe(200);
  return {
    clock,
    admin,
    mario,
    tim,
    ana,
    marioId: await id(mario),
    timId: await id(tim),
    anaId: await id(ana),
    svc: api.app.get(UdtBrawlService),
    db: api.app.get<Db>(DB),
  };
}

describe('Neuro Brawl (decision 398)', () => {
  it('switched on in the middle of a week: plans a start of this week in the window, on a free server', async () => {
    const { svc, mario, db } = await setup();
    svc.tick();
    const b = db.select().from(udtBrawls).get()!;
    expect(b).toMatchObject({ week: '2026-W48', status: 'open', agentId: 's1' });
    // Friday to Sunday, 19:00-21:20 Berlin (18:00-20:20 UTC), at least 90 minutes from now
    const start = new Date(b.scheduledAt);
    expect(['2026-11-27', '2026-11-28', '2026-11-29']).toContain(b.scheduledAt.slice(0, 10));
    expect(start.getUTCHours() * 60 + start.getUTCMinutes()).toBeGreaterThanOrEqual(18 * 60);
    expect(start.getUTCHours() * 60 + start.getUTCMinutes()).toBeLessThanOrEqual(20 * 60 + 20);
    expect(b.size).toBeGreaterThanOrEqual(8);
    expect(b.size).toBeLessThanOrEqual(16);
    expect(MAPS).toContain(b.map);
    expect(b.mode === 'lms' ? b.lives : b.fragLimit).toBeGreaterThan(20);
    expect(b.timeLimit).toBe(60);
    // once a week: the next tick keeps it
    svc.tick();
    expect(db.select().from(udtBrawls).all()).toHaveLength(1);
    // everybody with a team is in automatically
    const v = (await mario.get('/udt/brawl')).body;
    expect(v.brawl).toMatchObject({ status: 'open', entered: true, players: 3 });
    expect(v.brawl.field.every((f: any) => f.inNow && f.bot)).toBe(true);
    expect(v.prizes).toHaveLength(3);
    expect(v.prizes[0]).toBeGreaterThan(v.prizes[1]);
    // the server is reserved for the brawl
    const cal = (await mario.get('/udt/hub')).body.brawl;
    expect(cal).toMatchObject({ status: 'open', entered: true });
  });

  it('Discord: the planned brawl and its result in the default channel (decision 400)', async () => {
    const posts: DiscordPost[] = [];
    const out: DiscordOut = {
      webhook: (_u, text) =>
        void posts.push(typeof text === 'string' ? { content: text, embeds: [] } : text),
      dm: () => {},
      idle: async () => {},
    };
    const { svc, admin, db } = await setup({}, out);
    svc.tick();
    await new Promise((r) => setTimeout(r, 10));
    const planned = posts.find((p) => p.embeds[0]?.title?.includes('Neuro Brawl'));
    expect(planned?.embeds[0]?.title).toContain('KW 48');
    const b = (await admin.post('/udt/brawl/admin/start', { minutes: 5 })).body;
    await admin.post(`/udt/test/simulate/${b.tournamentId}`);
    await new Promise((r) => setTimeout(r, 10));
    expect(db.select().from(udtBrawls).get()!.status).toBe('played');
    const result = posts.find((p) => p.embeds[0]?.title?.includes('gewinnt'));
    expect(result?.embeds[0]?.fields?.[0]?.value).toContain('**1.**');
  });

  it('Discord: a reminder half an hour before the lock, the field at the lock, the players left out (decision 401)', async () => {
    const posts: DiscordPost[] = [];
    const dms: { to: string; text: string }[] = [];
    const out: DiscordOut = {
      webhook: (_u, text) =>
        void posts.push(typeof text === 'string' ? { content: text, embeds: [] } : text),
      dm: (to, text) => void dms.push({ to, text }),
      idle: async () => {},
    };
    const { svc, db, clock, marioId, timId, anaId } = await setup({ sizeMin: 4, sizeMax: 4 }, out);
    [marioId, timId, anaId].forEach((u, i) =>
      db
        .update(users)
        .set({ discordId: `30000000000000000${i}`, notifyDm: true })
        .where(eq(users.id, u))
        .run(),
    );
    svc.tick();
    const b = db.select().from(udtBrawls).get()!;
    const lock = Date.parse(b.scheduledAt) - 60 * MIN;
    clock.advance(lock - 40 * MIN - NOW);
    svc.tick();
    await new Promise((r) => setTimeout(r, 10));
    expect(dms.filter((d) => d.text.includes('Neuro Brawl'))).toHaveLength(0);
    clock.advance(15 * MIN);
    svc.tick();
    svc.tick();
    await new Promise((r) => setTimeout(r, 10));
    const reminders = dms.filter((d) => d.text.includes('beginnt'));
    expect(reminders).toHaveLength(3);
    expect(reminders[0]!.text).toContain('Bot wechseln');
    // the lock: 3 players for 4 places - all in, the field (with a filler) in the channel
    clock.advance(30 * MIN);
    svc.tick();
    await new Promise((r) => setTimeout(r, 10));
    const field = posts.find((p) => p.embeds[0]?.title?.includes('das Feld steht'));
    expect(field?.embeds[0]?.fields?.[0]?.value.split('\n')).toHaveLength(3);
    expect(dms.filter((d) => d.text.includes('nicht dabei'))).toHaveLength(0);
  });

  it('no start left this week: nothing until the next week', async () => {
    const { svc, db, clock } = await setup({ days: [0] }); // Mondays only, it is Friday
    svc.tick();
    expect(db.select().from(udtBrawls).all()).toHaveLength(0);
    clock.advance(3 * 24 * 60 * MIN); // Monday 30.11., 13:00
    svc.tick();
    expect(db.select().from(udtBrawls).get()).toMatchObject({ week: '2026-W49' });
  });

  it('entries, the lock, the field with filler bots, the result: prizes, stamina, hall', async () => {
    const { svc, admin, mario, tim, ana, marioId, timId, anaId, db, clock } = await setup();
    svc.tick();
    let b = db.select().from(udtBrawls).get()!;
    // Tim leaves, Ana picks her bot
    expect((await tim.post('/udt/brawl/leave')).body.brawl.entered).toBe(false);
    const anaBot = (await ana.get('/udt')).body.roster[0].botId as string;
    expect((await ana.post('/udt/brawl/enter', { botId: anaBot })).body.brawl.botId).toBe(anaBot);
    expect((await ana.post('/udt/brawl/enter', { botId: 'nope' })).status).toBe(404);
    // the lock: start - 60 minutes
    clock.advance(Date.parse(b.scheduledAt) - 60 * MIN - NOW);
    svc.tick();
    b = db.select().from(udtBrawls).get()!;
    expect(b.status).toBe('locked');
    expect(b.reference).toBeGreaterThan(0);
    const entries = db.select().from(udtBrawlEntries).all();
    expect(
      entries
        .filter((e) => e.drawn)
        .map((e) => e.userId)
        .sort(),
    ).toEqual([marioId, anaId].sort());
    const log = api!.app.get(EventLogService);
    const p = log.projection(b.tournamentId!)!;
    expect(p.phase).toBe('seeded');
    expect(p.bracketDefinition).toMatchObject({ format: 'ffa', size: b.size });
    expect(p.bracketDefinition!.slots).toHaveLength(b.size);
    expect(p.entrants[`udt-${marioId}`]).toBeTruthy();
    expect(p.entrants[`udt-${timId}`]).toBeUndefined();
    const anaEntrant = p.entrants[`udt-${anaId}`];
    expect(anaEntrant?.kind === 'bot' && anaEntrant.bot.id).toBe(anaBot);
    const fillers = p.bracketDefinition!.slots.filter((s) => !s.startsWith('udt-'));
    expect(fillers).toHaveLength(b.size - 2);
    // fillers are free library bots, never a manager's bot (decision 402)
    const owned = db
      .select()
      .from(udtRoster)
      .all()
      .map((r) => r.botId);
    for (const f of fillers) {
      const e = p.entrants[f]!;
      expect(e.kind === 'bot' && owned.includes(e.bot.id ?? '')).toBe(false);
    }
    const rules = p.settings.game.rules as Record<string, unknown>;
    expect(rules['lastManStanding']).toBe(b.mode === 'lms');
    expect(rules['mapPool']).toEqual([b.map]);
    // the lists mark the brawl, and "mine" for drawn managers only (decision 403)
    type Item = { id: string; brawl?: { week: string; mode: string; size: number; mine: boolean } };
    const listed = async (c: typeof tim) =>
      ((await c.get('/tournaments?scope=active')).body as Item[]).find(
        (x) => x.id === b.tournamentId,
      );
    expect((await listed(mario))?.brawl).toMatchObject({ week: b.week, size: b.size, mine: true });
    expect((await listed(tim))?.brawl?.mine).toBe(false);
    // decision 406: no bets on the brawl, and the tournament page gets the event's block
    const bet = await tim.req('PUT', `/bets/tournaments/${b.tournamentId}/W1-1`, {
      pick: `udt-${marioId}`,
      amount: 50,
    });
    expect(bet.status).toBe(409);
    expect((await tim.get(`/bets/tournaments/${b.tournamentId}`)).body.reason).toBe('event');
    const tpage = (await mario.get(`/tournaments/${b.tournamentId}`)).body;
    expect(tpage.brawl).toMatchObject({ id: b.id, mode: b.mode, size: b.size });
    expect(tpage.brawl.players.sort()).toEqual([`udt-${marioId}`, `udt-${anaId}`].sort());
    // bets placed on a brawl before 406 do not count (migration 68 removes them)
    db.insert(bets)
      .values({
        id: 'old-bet',
        season: b.season,
        tournamentId: b.tournamentId!,
        matchId: 'W1-1',
        kind: 'winner',
        userId: timId,
        pick: `udt-${marioId}`,
        amount: 50,
        placedAt: new Date(NOW).toISOString(),
      })
      .run();
    db.$client.exec(MIGRATIONS[67]!);
    expect(db.select().from(bets).all()).toHaveLength(0);
    // decision 407: the list's live tile shows the free for all's standing, not a pairing
    const lives = (rules['fragLimit'] as number) ?? 1;
    const player = (side: string, kills: number, deaths: number, out?: number) => ({
      name: side,
      side,
      bot: true,
      alive: !out,
      health: 100,
      armor: 0,
      weapon: '',
      powerups: 0,
      ampSec: 0,
      kills,
      deaths,
      suicides: 0,
      damageDealt: 0,
      damageTaken: 0,
      ...(out ? { out } : {}),
    });
    api!.app.get(LiveHub).publish(b.tournamentId!, {
      type: 'state',
      data: {
        tournamentId: b.tournamentId!,
        matchId: 'W1-1',
        game: 1,
        at: NOW,
        sec: 60,
        humans: false,
        players: [
          player(`udt-${marioId}`, 3, 0),
          player(`udt-${anaId}`, 1, 2),
          player(fillers[0]!, 0, lives, b.size),
        ],
      },
    } as never);
    const tsvc = api!.app.get(TournamentsService) as unknown as {
      ffaNow: (t: unknown, proj: unknown, matchId: string) => { ffa?: any };
      require: (id: string) => unknown;
    };
    const tile = tsvc.ffaNow(tsvc.require(b.tournamentId!), p, 'W1-1').ffa;
    expect(tile).toMatchObject({ size: b.size, alive: b.size - 1, limit: lives });
    expect(tile.top).toHaveLength(3);
    // Mario leads both ways: most lives left (no deaths) and most kills
    expect(tile.top[0].id).toBe(`udt-${marioId}`);
    // locked: no more entries
    expect((await tim.post('/udt/brawl/enter', {})).status).toBe(409);
    const stamina = (u: string) =>
      db.select().from(udtRoster).where(eq(udtRoster.userId, u)).get()!.stamina;
    const before = stamina(marioId);
    // played (simulated): settled at once
    const sim = await admin.post(`/udt/test/simulate/${b.tournamentId}`);
    expect(sim.status, JSON.stringify(sim.body)).toBeLessThan(300);
    b = db.select().from(udtBrawls).get()!;
    expect(b.status).toBe('played');
    const places = JSON.parse(b.resultJson!).places as any[];
    expect(places).toHaveLength(b.size);
    expect(places.map((x) => x.place)).toEqual(Array.from({ length: b.size }, (_, i) => i + 1));
    // the two managers get the prizes of ranks 1 and 2 (less when filler bots were ahead)
    const prizes = db.select().from(neuroLedger).where(eq(neuroLedger.kind, 'udt_brawl')).all();
    expect(prizes.map((x) => x.userId).sort()).toEqual([marioId, anaId].sort());
    const first = places.find((x) => x.userId)!;
    const top = prizes.find((x) => x.userId === first.userId)!;
    const other = prizes.find((x) => x.userId !== first.userId)!;
    expect(top.amount).toBeGreaterThan(other.amount);
    expect(stamina(marioId)).toBe(before - 6);
    expect(stamina(timId)).toBe(100);
    // the hall and the view
    const v = (await mario.get('/udt/brawl')).body;
    expect(v.brawl.status).toBe('played');
    expect(v.brawl.places[0].place).toBe(1);
    expect(v.hall[0]).toMatchObject({ id: b.id, bestManager: { userId: first.userId } });
    // decision 402: the bot's record and the yearbook
    const marioBot = (await mario.get('/udt')).body.roster[0].botId as string;
    const page = (await mario.get(`/udt/bots/${marioBot}`)).body;
    const mine = places.find((x) => x.userId === marioId)!;
    expect(page.brawl).toMatchObject({
      played: 1,
      best: mine.place,
      wins: mine.place === 1 ? 1 : 0,
    });
    expect((await mario.get(`/udt/bots/${anaBot}`)).body.brawl.played).toBe(1);
    // decision 411: played, the calendar leads to its match (the replay)
    const day = b.scheduledAt.slice(0, 10);
    const cal = (await mario.get(`/calendar?from=${day}&to=${day}`)).body as {
      items: { id: string; link: string | null }[];
    };
    expect(cal.items.find((x) => x.id === `br:${b.id}`)?.link).toBe(`/t/${b.tournamentId}/m/W1-1`);
    const book = (await mario.get('/udt/yearbook')).body;
    expect(book.brawls[0]).toMatchObject({ id: b.id });
    // decision 404: the archive's category "event"; not among the Dream Team cups
    const archive = async (kind: string) =>
      (
        (await mario.get(`/tournaments?scope=done&kind=${kind}`)).body as {
          items: { id: string }[];
        }
      ).items.map((x) => x.id);
    expect(await archive('event')).toEqual([b.tournamentId]);
    expect(await archive('udt')).not.toContain(b.tournamentId);
    // settling again changes nothing
    svc.settle(b.tournamentId!);
    expect(
      db.select().from(neuroLedger).where(eq(neuroLedger.kind, 'udt_brawl')).all(),
    ).toHaveLength(2);
  });

  it('admin: the week s brawl in a few minutes, drawn at once; a brawl without managers is void', async () => {
    const { admin, mario, db, svc } = await setup();
    const r = await admin.post('/udt/brawl/admin/start', { minutes: 5 });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ status: 'locked' });
    expect(Date.parse(r.body.scheduledAt) - NOW).toBe(5 * MIN);
    expect((await mario.post('/udt/brawl/admin/start', { minutes: 5 })).status).toBe(403);
    // decision 404: what Auto uses (challenge window, league pool) and the maps to pick from
    const view = (await admin.get('/udt/brawl/admin')).body;
    expect(view.auto.window.days.length).toBeGreaterThan(0);
    expect(Array.isArray(view.auto.maps)).toBe(true);
    expect(Array.isArray(view.choices)).toBe(true);
    expect((await admin.post('/udt/brawl/admin/start', { minutes: 5 })).status).toBe(409);
    // the settings check
    expect(
      (await admin.put('/settings/udt', { brawl: { enabled: true, targetMin: 50, limitMin: 30 } }))
        .status,
    ).toBe(400);
    // nobody: void
    const b = db.select().from(udtBrawls).get()!;
    db.update(udtBrawls)
      .set({ status: 'open', tournamentId: null })
      .where(eq(udtBrawls.id, b.id))
      .run();
    db.delete(udtBrawlEntries).run();
    for (const u of ['Mario', 'Tim', 'Ana']) {
      const c = await Client.login(api!, u);
      await c.put('/udt/brawl/auto', { auto: false });
    }
    svc.lock(db.select().from(udtBrawls).get()!);
    expect(
      db
        .select()
        .from(udtBrawls)
        .where(and(eq(udtBrawls.id, b.id)))
        .get()!.status,
    ).toBe('void');
  });
});
