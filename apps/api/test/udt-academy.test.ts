import { afterEach, describe, expect, it } from 'vitest';
import { clubUpgradePrice, SCRAP, traitDef, type ClubUpgrade } from '@tourney/udt';
import type { RunningApi } from '../src/app.js';
import { BotsService } from '../src/bots/bots.service.js';
import { DB, type Db } from '../src/db/database.js';
import { eq } from 'drizzle-orm';
import {
  udtBlueprints,
  udtBots,
  udtClub,
  udtRoster,
  udtScouts,
  udtSignatures,
  udtTeams,
  udtTraits,
} from '../src/db/schema.js';
import { LedgerService } from '../src/ledger/ledger.service.js';
import { UdtService } from '../src/udt/udt.service.js';
import { Client, startApi, startSeason, tournamentBody } from './helpers.js';

let api: RunningApi | undefined;
afterEach(async () => {
  await api?.close();
  api = undefined;
});

async function setup() {
  ({ api } = await startApi());
  const admin = await Client.login(api, 'Boss', true);
  const mario = await Client.login(api, 'Mario');
  await admin.req('PUT', '/settings/udt', { enabled: true });
  await startSeason(admin);
  await mario.post('/udt/team', {
    name: 'Nexus',
    tag: '[NX]',
    starter: { name: 'Mira', skill: 3 },
  });
  const marioId = (await mario.get('/me')).body.id as string;
  api.app
    .get(LedgerService)
    .book({ season: 1, userId: marioId, kind: 'udt_reward', amount: 50_000, ref: 'gift' });
  return { admin, mario, marioId, db: api.app.get<Db>(DB), ledger: api.app.get(LedgerService) };
}

describe('Unreal Dream Team: academy', () => {
  it('talent scout in the roster: reports 25 % cheaper with four talents (decision 242)', async () => {
    const { mario, marioId, db, ledger } = await setup();
    const mira = (await mario.get('/udt')).body.roster[0].botId as string;
    db.insert(udtTraits)
      .values({
        id: 'tS',
        season: 1,
        userId: marioId,
        code: 'talent-scout',
        botId: mira,
        source: 'pack',
        createdAt: 'x',
        assignedAt: 'x',
      })
      .run();
    expect((await mario.get('/udt/academy')).body.scoutPrice).toBe(270);
    const before = ledger.spendable(marioId).balance;
    const v = (await mario.post('/udt/academy/scout')).body;
    expect(v.report).toHaveLength(4);
    expect(ledger.spendable(marioId).balance).toBe(before - 270);
  });

  it('scouts, signs a talent with a licence, develops it up to its potential', async () => {
    const { mario, marioId, db, ledger } = await setup();
    let v = (await mario.get('/udt/academy')).body;
    // The starter was the first (free) licence; the second costs 2000 × index 0.3.
    // A talent's licence costs half (decision 267).
    expect(v).toMatchObject({
      scoutPrice: 360,
      licence: { made: 1, nextPrice: 600, talentPrice: 300 },
      report: null,
    });
    expect((await mario.post('/udt/academy/sign', { pick: 0, name: 'Kid' })).status).toBe(409);
    const before = ledger.spendable(marioId).balance;
    v = (await mario.post('/udt/academy/scout')).body;
    expect(v.report).toHaveLength(3);
    expect(ledger.spendable(marioId).balance).toBe(before - 360);
    const r = v.report[1];
    expect(r.potential[1] - r.potential[0]).toBe(1);
    const signed = await mario.post('/udt/academy/sign', { pick: 1, name: 'Kid' });
    expect(signed.status, JSON.stringify(signed.body)).toBe(200);
    expect(signed.body).toMatchObject({ report: null, licence: { made: 2, nextPrice: 1200 } });
    expect(ledger.spendable(marioId).balance).toBe(before - 360 - 300);
    // Rough diamonds (decision 267): skill 2-3, the potential's window from 4 up.
    expect(r.skill).toBeGreaterThanOrEqual(2);
    expect(r.potential[1]).toBeGreaterThanOrEqual(4);
    const kid = signed.body.own.find((b: { name: string }) => b.name === 'Kid');
    expect(kid).toMatchObject({ skill: r.skill, own: { origin: 'academy', points: 0 } });
    // The roster shows the report's window (crossing two windows told the potential).
    expect(kid.own.potential).toEqual(r.potential);
    // The open yearbook does not tell it either before level 5.
    const book = JSON.stringify((await mario.get('/udt/yearbook')).body);
    expect(book).toContain('Kid');
    expect(book).not.toMatch(/"potential":\d/);
    // Own bots stay: not for sale.
    expect((await mario.post(`/udt/roster/${kid.botId}/sell`)).status).toBe(409);
    // One free renaming: the game name keeps the tag; a second one is refused.
    expect(kid.own.canRename).toBe(true);
    const renamed = await mario.post(`/udt/bots/${kid.botId}/rename`, { name: 'Kiddo' });
    expect(renamed.status, JSON.stringify(renamed.body)).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Kiddo' });
    const again = await mario.post(`/udt/bots/${kid.botId}/rename`, { name: 'Kidd' });
    expect(again.status).toBe(409);
    expect(again.body.key).toBe('the bot was renamed already (once per bot)');
    const kiddo = (await mario.get('/udt')).body.roster.find(
      (b: { botId: string }) => b.botId === kid.botId,
    );
    expect(kiddo).toMatchObject({
      name: 'Kiddo',
      gameName: '[NX]Kiddo',
      own: { canRename: false },
    });
    // Not someone else's bot, not a taken name.
    const starter = (await mario.get('/udt')).body.roster.find(
      (b: { starter: boolean }) => b.starter,
    );
    expect((await mario.post(`/udt/bots/${starter.botId}/rename`, { name: 'Kiddo' })).status).toBe(
      409,
    );
    // Level 4 (120 XP): three points.
    db.update(udtRoster).set({ xp: 120 }).run();
    const dev = await mario.post(`/udt/roster/${kid.botId}/develop`, { stat: 'accuracy' });
    expect(dev.status, JSON.stringify(dev.body)).toBe(200);
    const k2 = dev.body.roster.find((b: { botId: string }) => b.botId === kid.botId);
    expect(k2.own).toMatchObject({ points: 2, spent: 1 });
    expect(k2.traits.accuracy).toBeCloseTo((kid.traits.accuracy ?? 0) + 0.1);
    expect((await mario.post(`/udt/roster/${kid.botId}/develop`, { stat: 'skill' })).status).toBe(
      409,
    ); // 3 points needed
  });

  it('talents: hidden trait at level 10, faster learning, youth keepers (decision 267)', async () => {
    const { mario, marioId, db } = await setup();
    await mario.post('/udt/academy/scout');
    // A rough diamond of the report: signing keeps its hidden trait.
    const scout = db.select().from(udtScouts).get()!;
    const talents = JSON.parse(scout.talentsJson) as { anlage?: string }[];
    talents[0]!.anlage = 'vampire';
    db.update(udtScouts)
      .set({ talentsJson: JSON.stringify(talents) })
      .run();
    const signed = await mario.post('/udt/academy/sign', { pick: 0, name: 'Kid' });
    const kid = signed.body.own.find((b: { name: string }) => b.name === 'Kid');
    expect(db.select().from(udtBots).where(eq(udtBots.botId, kid.botId)).get()!.anlage).toBe(
      'vampire',
    );
    db.update(udtBots).set({ potential: 7 }).where(eq(udtBots.botId, kid.botId)).run();
    // Below level 10 nothing; at level 10 the trait goes into the inventory, once.
    db.update(udtRoster).set({ xp: 600 }).where(eq(udtRoster.botId, kid.botId)).run();
    expect((await mario.get('/udt')).body.anlagen).toEqual([]);
    db.update(udtRoster).set({ xp: 630 }).where(eq(udtRoster.botId, kid.botId)).run();
    expect((await mario.get('/udt')).body.anlagen).toEqual([{ code: 'vampire', scrap: false }]);
    expect((await mario.get('/udt')).body.anlagen).toEqual([]);
    const cards = db.select().from(udtTraits).where(eq(udtTraits.userId, marioId)).all();
    expect(cards.filter((c) => c.code === 'vampire' && c.source === 'talent')).toHaveLength(1);
    // The same trait a second time (already in the inventory) becomes scrap.
    const scrap0 = db.select().from(udtTeams).where(eq(udtTeams.userId, marioId)).get()!.scrap;
    db.update(udtBots).set({ anlageAt: null }).where(eq(udtBots.botId, kid.botId)).run();
    expect((await mario.get('/udt')).body.anlagen).toEqual([{ code: 'vampire', scrap: true }]);
    const after = db.select().from(udtTraits).where(eq(udtTraits.userId, marioId)).all();
    expect(after.filter((c) => c.code === 'vampire')).toHaveLength(1);
    expect(db.select().from(udtTeams).where(eq(udtTeams.userId, marioId)).get()!.scrap).toBe(
      scrap0 + SCRAP[traitDef('vampire')!.rarity],
    );
    // Came free after a game (no page open): the Dream Team page tells it once (decision 268).
    db.update(udtBots).set({ anlageAt: null }).where(eq(udtBots.botId, kid.botId)).run();
    expect(api!.app.get(UdtService).grantAnlagen(1, marioId)).toEqual(['vampire']);
    expect((await mario.get('/udt')).body.anlagen).toEqual([{ code: 'vampire', scrap: true }]);
    expect((await mario.get('/udt')).body.anlagen).toEqual([]);
    // Below its potential a talent learns 30 % faster (the training camp).
    const udt = api!.app.get(UdtService);
    expect(udt.talentLearners(1, marioId).has(kid.botId)).toBe(true);
    const xp0 = (await mario.get('/udt')).body.roster.find(
      (r: { botId: string }) => r.botId === kid.botId,
    ).xp;
    const camp = await mario.post(`/udt/roster/${kid.botId}/camp`);
    const xp1 = camp.body.roster.find((r: { botId: string }) => r.botId === kid.botId).xp;
    expect(xp1 - xp0).toBe(Math.round(60 * 1.3));
    // A scouted talent keeps its skill as a keeper.
    const c = udt.keeperCandidates(marioId, 1).find((x) => x.botId === kid.botId)!;
    expect(c.nextSkill).toBe(c.skill);
  });

  it('signatures: library bots draw one at the market day, mentors pass it on (decision 273)', async () => {
    const { admin, mario, marioId, db } = await setup();
    const lib = (await admin.post('/bots', { name: 'Sensei', skill: 6 })).body.id as string;
    db.insert(udtRoster)
      .values({ season: 1, botId: lib, userId: marioId, price: 9000, acquiredAt: 'x', xp: 70 })
      .run();
    db.insert(udtSignatures)
      .values({
        botId: lib,
        signatureJson: '{"code":"tough","level":2,"since":1}',
        updatedAt: 'x',
      })
      .run();
    const sensei = (await mario.get('/udt')).body.roster.find(
      (r: { botId: string }) => r.botId === lib,
    );
    expect(sensei.signature).toEqual({ code: 'tough', level: 2, since: 1 });
    const v = (await mario.get('/udt/academy')).body;
    const m = v.mentors.find((x: { botId: string }) => x.botId === lib);
    expect(m.signature).toEqual({ code: 'tough', level: 2, since: 1 });
    // The apprentice gets it (level 1, this season) or a trait as before, never both.
    const mira = v.mentors.find((x: { name: string }) => x.name === 'Mira').botId as string;
    const ok = await mario.post('/udt/academy/mentor', { mentorId: lib, apprenticeId: mira });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const got = ok.body.apprentice as { inherited: string | null; signature: unknown };
    const row = db.select().from(udtBots).where(eq(udtBots.botId, mira)).get()!;
    if (got.signature) {
      expect(got.signature).toEqual({ code: 'tough', level: 1, since: 1 });
      expect(JSON.parse(row.signatureJson!)).toEqual(got.signature);
      expect(got.inherited).toBeNull();
    } else expect(row.signatureJson).toBeNull();
    // The test mode draws the season's signatures (none here: no statistics yet).
    expect((await admin.post('/udt/test/signatures')).status).toBe(404); // not in test mode
  });

  it('a mentor of level 3 teaches a bot the team made, once per season', async () => {
    const { admin, mario, marioId, db } = await setup();
    const lib = (
      await admin.post('/bots', {
        name: 'Sensei',
        skill: 6,
        traits: { accuracy: 0.8, combatStyle: 1 },
      })
    ).body.id as string;
    const other = (await admin.post('/bots', { name: 'Hired', skill: 2 })).body.id as string;
    for (const botId of [lib, other])
      db.insert(udtRoster)
        .values({ season: 1, botId, userId: marioId, price: 9000, acquiredAt: 'x', xp: 0 })
        .run();
    let v = (await mario.get('/udt/academy')).body;
    const of = (name: string) => v.mentors.find((m: { name: string }) => m.name === name);
    // Every roster bot is listed; Sensei could teach the starter Mira (made by the team, lower
    // skill), not the bought Hired.
    expect(of('Sensei')).toMatchObject({ ready: false, own: false, inheritChance: 0.25 });
    expect(of('Sensei').pupils).toEqual([
      expect.objectContaining({
        name: 'Mira',
        before: expect.objectContaining({ accuracy: 0, combatStyle: 0 }),
        after: expect.objectContaining({ accuracy: 0.4, combatStyle: 0.5 }),
      }),
    ]);
    expect(of('Mira')).toMatchObject({ ready: false, own: true, why: 'skill' });
    const mira = of('Mira').botId as string;
    const teach = (mentorId: string, apprenticeId: string) =>
      mario.post('/udt/academy/mentor', { mentorId, apprenticeId });
    expect((await teach(lib, mira)).status).toBe(409); // level 1
    db.update(udtRoster).set({ xp: 70 }).run(); // level 3
    expect((await teach(lib, other)).status).toBe(409); // bought: not made by the team
    expect((await teach(lib, lib)).status).toBe(400);
    const ok = await teach(lib, mira);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const learned = ok.body.own.find((b: { name: string }) => b.name === 'Mira');
    expect(learned.traits).toMatchObject({ accuracy: 0.4, combatStyle: 0.5 });
    expect(db.select().from(udtBots).where(eq(udtBots.botId, mira)).get()?.mentorId).toBe(lib);
    v = ok.body;
    // No new bot, no licence used.
    expect(v.licence.made).toBe(1);
    expect(of('Sensei')).toMatchObject({
      used: true,
      ready: false,
      apprentice: { botId: mira, name: 'Mira', here: true },
    });
    expect(v.mentorships).toEqual([
      {
        mentor: { botId: lib, name: 'Sensei', here: true },
        apprentice: { botId: mira, name: 'Mira', here: true },
        active: true,
      },
    ]);
    expect(of('Sensei').notPupils).toEqual(
      expect.arrayContaining([
        { botId: other, why: 'bought' },
        { botId: mira, why: 'mentored' },
      ]),
    );
    expect((await teach(lib, mira)).status).toBe(409);
    // A mentor needs skill 6 (Mira has 3) besides level 3.
    expect(of('Mira')).toMatchObject({ ready: false, why: 'skill' });
    expect((await teach(mira, lib)).status).toBe(409);
    // Mira learns faster while Sensei is in the team (shown on her card).
    const r = ok.body.own.find((b: { name: string }) => b.name === 'Mira');
    expect(r.own.mentor).toEqual({ botId: lib, name: 'Sensei', here: true });
  });

  it('graduates an own bot with 15 games and level 5 after an admin approved', async () => {
    const { admin, mario, db } = await setup();
    let g = (await mario.get('/udt/graduation')).body;
    expect(g).toMatchObject({ games: 15, level: 5, left: 2 });
    const mira = g.bots[0].botId as string;
    expect(g.bots[0]).toMatchObject({ name: 'Mira', status: 'own', ready: false });
    expect((await mario.post(`/udt/graduation/${mira}`)).status).toBe(409);
    db.update(udtRoster).set({ xp: 640, games: 20 }).run(); // level 10: with honours
    g = (await mario.post(`/udt/graduation/${mira}`)).body;
    expect(g.bots[0]).toMatchObject({ status: 'nominated', honours: true });
    expect(g.left).toBe(1);
    expect((await mario.get('/udt/nominations')).status).toBe(403);
    const n = (await admin.get('/udt/nominations')).body;
    expect(n).toMatchObject([
      { name: 'Mira', team: 'Nexus', breeder: 'Mario', level: 10, approvable: false },
    ]);
    // Decision 333: the day it becomes approvable, the counters of the administration.
    const end = (await admin.get('/seasons')).body.seasons[0].endDate as string;
    const next = new Date(`${end}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    const from = next.toISOString().slice(0, 10);
    expect(n[0].from).toBe(from);
    expect((await mario.get('/udt/graduation')).body.approveFrom).toBe(from);
    expect((await admin.get('/admin/overview')).body.graduations).toEqual({
      waiting: 1,
      approvable: 0,
      from,
    });
    expect((await admin.get('/moderation/count')).body).toMatchObject({ graduations: 0 });
    // Approved only when the season is over.
    const early = await admin.post(`/udt/nominations/${mira}/approve`, { name: 'Mirabelle' });
    expect(early.status).toBe(409);
    expect((await admin.post('/seasons/1/end')).status).toBeLessThan(300);
    expect((await admin.get('/udt/nominations')).body[0]).toMatchObject({
      approvable: true,
      from: null,
    });
    expect((await admin.get('/admin/overview')).body.graduations).toMatchObject({
      waiting: 1,
      approvable: 1,
    });
    expect((await admin.get('/moderation/count')).body).toMatchObject({ graduations: 1 });
    const ok = await admin.post(`/udt/nominations/${mira}/approve`, { name: 'Mirabelle' });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toEqual([]);
    // A library bot now: in the control center (inactive), in the yearbook with honours.
    const cc = (await admin.get('/bots')).body.bots as { name: string; active: boolean }[];
    expect(cc.find((b) => b.name === 'Mirabelle')).toMatchObject({ active: false });
    const y = (await mario.get('/udt/yearbook')).body;
    expect(y).toMatchObject({ season: 1, seasons: [1] });
    expect(y.bots[0]).toMatchObject({ name: 'Mirabelle', status: 'graduated', honours: true });
    expect((await mario.get('/udt/breeders')).body).toMatchObject([
      { name: 'Mario', graduates: 1, honours: 1 },
    ]);
  });

  it('breakthrough: once, for a fully developed bot from level 15', async () => {
    const { mario, db } = await setup();
    const starter = (await mario.get('/udt')).body.roster[0];
    const id = starter.botId as string;
    const bt = () => mario.post(`/udt/roster/${id}/breakthrough`);
    // Level 14, skill 3 below the potential 5, values 50: refused for the level first; a hidden
    // potential 7 at level 3 gets the same answer (it does not tell the potential).
    db.update(udtRoster).set({ xp: 1200 }).where(eq(udtRoster.botId, id)).run();
    expect((await bt()).body.key).toBe('a breakthrough needs level {level}');
    db.update(udtRoster).set({ xp: 60 }).where(eq(udtRoster.botId, id)).run();
    db.update(udtBots).set({ potential: 7 }).where(eq(udtBots.botId, id)).run();
    expect((await bt()).body.key).toBe('a breakthrough needs level {level}');
    // Level 17 (16 points): skill at the potential, but the values (50) are below 60.
    db.update(udtRoster).set({ xp: 1700 }).where(eq(udtRoster.botId, id)).run();
    db.update(udtBots).set({ potential: 3 }).where(eq(udtBots.botId, id)).run();
    expect((await bt()).body.key).toBe('a breakthrough needs every value at {value} or more');
    api!.app
      .get(BotsService)
      .update(id, { traits: { ...starter.traits, accuracy: 1, alertness: 1, strafing: 1 } });
    let r = (await mario.get('/udt')).body.roster[0];
    expect(r.own).toMatchObject({
      potential: [3, 3],
      points: 16,
      breakthrough: false,
      maxed: false,
    });
    // Not enough points (16 - 13 spent = 3 of 4).
    db.update(udtBots).set({ pointsSpent: 13 }).where(eq(udtBots.botId, id)).run();
    expect((await bt()).body.key).toBe('the breakthrough costs {cost} points');
    db.update(udtBots).set({ pointsSpent: 0 }).where(eq(udtBots.botId, id)).run();
    const ok = await bt();
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    r = ok.body.roster[0];
    // Skill and potential 4, values 100 -> 65, 4 points spent.
    expect(r).toMatchObject({
      skill: 4,
      own: { potential: [4, 4], points: 12, breakthrough: true },
    });
    expect(r.traits).toMatchObject({ accuracy: 0.3, alertness: 0.3, strafing: 0.3 });
    // Once per bot.
    expect((await bt()).body.key).toBe('a bot has one breakthrough');
  });

  it('prestige: stage, menu, bought points, reset, ascension and stars (decision 262)', async () => {
    const { mario, db, ledger, marioId } = await setup();
    const starter = (await mario.get('/udt')).body.roster[0];
    const id = starter.botId as string;
    const post = (path: string, body?: unknown) => mario.post(`/udt/roster/${id}${path}`, body);
    const own = async () => (await mario.get('/udt')).body.roster[0].own;
    // Below level 5 nothing (the stage would tell the potential).
    db.update(udtBots).set({ potential: 3 }).where(eq(udtBots.botId, id)).run();
    expect((await own()).prestige).toBeNull();
    expect((await post('/prestige', { stat: 'aim' })).body.key).toBe(
      'prestige starts when the bot reached its potential (level 5)',
    );
    // Level 6 at its potential: mature, four points of room, none yet.
    db.update(udtRoster).set({ xp: 260 }).where(eq(udtRoster.botId, id)).run();
    let p = (await own()).prestige;
    expect(p).toMatchObject({ stage: 'mature', cap: 4, points: 0, free: 0, ascend: 'godlike' });
    expect(p.prices.point).toBeGreaterThan(0);
    expect(p.prices.respec).toBeNull();
    expect((await post('/prestige', { stat: 'aim' })).body.key).toBe('no free prestige point');
    const before = ledger.spendable(marioId).balance;
    for (let i = 0; i < 4; i++) expect((await post('/prestige/buy')).status).toBe(200);
    // The hub counts the free prestige points (decision 265).
    expect((await mario.get('/udt/hub')).body.team.prestige).toBe(4);
    expect(ledger.spendable(marioId).balance).toBeLessThan(before);
    expect((await post('/prestige/buy')).body.key).toBe(
      'the bot holds all the prestige points it can',
    );
    for (let i = 0; i < 3; i++) expect((await post('/prestige', { stat: 'aim' })).status).toBe(200);
    expect((await post('/prestige', { stat: 'aim' })).body.key).toBe(
      'a prestige stat takes at most {n} points',
    );
    expect((await post('/prestige', { stat: 'nope' })).status).toBe(400);
    const set = await post('/prestige', { stat: 'armour' });
    p = set.body.roster[0].own.prestige;
    expect(p).toMatchObject({ points: 4, spent: 4, free: 0, alloc: { aim: 3, armour: 1 } });
    const reset = await post('/prestige/reset');
    expect(reset.status).toBe(200);
    expect(reset.body.roster[0].own.prestige).toMatchObject({ spent: 0, free: 4, alloc: {} });
    // Godlike: no ascension below level 30 and with values below 100.
    api!.app.get(BotsService).update(id, { skill: 7 });
    db.update(udtBots).set({ potential: 7 }).where(eq(udtBots.botId, id)).run();
    expect((await own()).prestige).toMatchObject({ stage: 'godlike', cap: 6, points: 4 });
    expect((await post('/ascend')).body.key).toBe('an ascension needs level {level}');
    expect((await post('/star')).body.key).toBe('stars are for ascended bots');
    db.update(udtRoster).set({ xp: 5000 }).where(eq(udtRoster.botId, id)).run();
    expect((await post('/ascend')).body.key).toBe('an ascension needs every value at 100');
    api!.app
      .get(BotsService)
      .update(id, { traits: { ...starter.traits, accuracy: 1, alertness: 1, strafing: 1 } });
    // Fully developed at level 30: 29 left-over level points fill the cap.
    expect((await own()).prestige).toMatchObject({ stage: 'godlike', points: 6, ascend: null });
    const up = await post('/ascend');
    expect(up.status, JSON.stringify(up.body)).toBe(200);
    expect(up.body.roster[0].own.prestige).toMatchObject({ stage: 'ascended', cap: 6, stars: 0 });
    expect((await post('/ascend')).body.key).toBe('the bot ascended already');
    const star = await post('/star');
    expect(star.body.roster[0].own.prestige).toMatchObject({ cap: 7, stars: 1, points: 7 });
    db.update(udtBots).set({ stars: 5 }).where(eq(udtBots.botId, id)).run();
    expect((await post('/star')).body.key).toBe('the bot has all its stars');
  });

  it('club house: levels, effects, crest and trophies (decisions 264, 266)', async () => {
    const { mario, marioId, db } = await setup();
    const view = (await mario.get('/udt')).body;
    // Seven roster places; the boarding school shows its 8th on My team (decision 442).
    expect(view.places).toEqual({ max: 7, eighth: null });
    expect(view.club.map((c: { kind: string }) => c.kind)).toEqual([
      'training',
      'physio',
      'scouting',
      'analysis',
      'boarding',
      'workshop',
      'fanshop',
      'mentor',
      'psych',
      'trophy',
    ]);
    const training = view.club.find((c: { kind: string }) => c.kind === 'training');
    expect(training).toMatchObject({ level: 0, max: 3, earned: 0 });
    const rest = view.roster[0].restPrice as number;
    const scout = (await mario.get('/udt/academy')).body.scoutPrice as number;
    // Training ground up to its top level, one level after the other.
    for (let i = 0; i < 3; i++) expect((await mario.post('/udt/club/training')).status).toBe(200);
    expect((await mario.post('/udt/club/training')).body.key).toBe(
      'the club has this upgrade at its top level',
    );
    for (const kind of ['physio', 'physio', 'scouting', 'workshop', 'trophy', 'fanshop']) {
      const r = await mario.post(`/udt/club/${kind}`);
      expect(r.status, `${kind} ${JSON.stringify(r.body)}`).toBe(200);
    }
    expect((await mario.post('/udt/club/nope')).status).toBe(404);
    expect((await mario.post('/udt/club/boarding')).status).toBe(200);
    const after = (await mario.get('/udt')).body;
    // The starter is an own bot below level 10: any bot may take the 8th place.
    expect(after.places).toEqual({ max: 8, eighth: 'any' });
    expect(after.club.find((c: { kind: string }) => c.kind === 'training')).toMatchObject({
      level: 3,
      price: null,
    });
    expect(after.roster[0].restPrice).toBeCloseTo(rest * 0.8);
    expect((await mario.get('/udt/academy')).body.scoutPrice).toBe(Math.round(scout * 0.8));
    // The analysis needs its room; the crest the trophy room.
    expect((await mario.get('/udt/league/analysis')).body.key).toBe(
      'the analysis needs the analysis room',
    );
    expect(
      (await mario.req('PUT', '/udt/club/crest', { shape: 'star', color: '#f5c75e' })).status,
    ).toBe(200);
    expect(
      (await mario.req('PUT', '/udt/club/crest', { shape: 'x', color: '#f5c75e' })).status,
    ).toBe(400);
    const tro = (await mario.get('/udt/trophies')).body;
    expect(tro).toMatchObject({ crest: { shape: 'star', color: '#f5c75e' }, trophyRoom: true });
    // Decision 268: league titles on the wall, the crest in the views, Neuro put in, office level.
    expect(tro.league).toEqual([]);
    const v268 = (await mario.get('/udt')).body;
    expect(v268.crest).toEqual({ shape: 'star', color: '#f5c75e' });
    const paid = v268.club.reduce(
      (n: number, c: { kind: string; level: number }) =>
        n +
        Array.from({ length: c.level }, (_, l) =>
          clubUpgradePrice(c.kind as ClubUpgrade, l, v268.index)!,
        ).reduce((a, b) => a + b, 0),
      0,
    );
    expect(v268.clubSpent).toBe(paid);
    expect((await mario.get('/udt/hub')).body.team.crest).toEqual({
      shape: 'star',
      color: '#f5c75e',
    });
    expect((await mario.get('/udt/academy')).body.scoutLevel).toBe(1);
    // The fan shop pays a home game once (decision 266).
    const shop = api!.app.get(UdtService);
    shop.fanshopPay(1, marioId, 'home', 'fanshop:test');
    shop.fanshopPay(1, marioId, 'home', 'fanshop:test');
    const fan = (await mario.get('/udt')).body.club.find(
      (c: { kind: string }) => c.kind === 'fanshop',
    );
    expect(fan.earned).toBeGreaterThan(0);
    const row = db.select().from(udtClub).where(eq(udtClub.kind, 'fanshop')).get()!;
    expect(row.earned).toBe(fan.earned);
  });

  it('builds an own bot from a blueprint: skill 3, points, potential, model, start trait', async () => {
    const { mario, marioId, db } = await setup();
    for (const [id, rarity] of [
      ['pC', 'common'],
      ['pE', 'epic'],
    ] as const)
      db.insert(udtBlueprints)
        .values({ id, season: 1, userId: marioId, rarity, createdAt: 'x' })
        .run();
    const v = (await mario.get('/udt/academy')).body;
    expect(v.blueprints.map((b: { rarity: string }) => b.rarity).sort()).toEqual([
      'common',
      'epic',
    ]);
    const avg = { accuracy: 0, alertness: 0, strafing: 0 };
    expect(
      (
        await mario.post('/udt/academy/build', {
          blueprintId: 'pC',
          name: 'Blank',
          skill: 4,
          traits: avg,
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await mario.post('/udt/academy/build', {
          blueprintId: 'pC',
          name: 'Blank',
          skill: 3,
          traits: avg,
          botClass: 'BotPack.TFemale1Bot',
          look: {
            skin: 'FCommandoSkins.daco',
            personality: { lines: [{ kind: 'kill', text: 'Hi' }] },
          },
        })
      ).status,
    ).toBe(200); // the model is cosmetic: free for every blueprint
    // Epic: 1,625 points for skill 3 (always skill 3: no skill 4, no cheap skill 2).
    const top = { accuracy: 1, alertness: 1, strafing: 1 };
    for (const [skill, traits] of [
      [4, avg],
      [2, avg],
      [3, top],
    ] as const)
      expect(
        (
          await mario.post('/udt/academy/build', {
            blueprintId: 'pE',
            name: 'Signa',
            skill,
            traits,
          })
        ).status,
      ).toBe(400);
    const ok = await mario.post('/udt/academy/build', {
      blueprintId: 'pE',
      name: 'Signa',
      traits: { accuracy: 0.2, alertness: 0.2, strafing: 0.2 },
    });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.built.startTrait).toBeTruthy();
    const b = ok.body.own.find((x: { name: string }) => x.name === 'Signa');
    expect(b).toMatchObject({ skill: 3, own: { origin: 'blueprint' } });
    // The potential comes from the epic range 4-6.
    const pot = db.select().from(udtBots).where(eq(udtBots.botId, b.botId)).get()!.potential;
    expect(pot).toBeGreaterThanOrEqual(4);
    expect(pot).toBeLessThanOrEqual(6);
    expect(b.udtTraits[0].code).toBe(ok.body.built.startTrait);
    expect(ok.body.blueprints).toHaveLength(0);
    const blank = ok.body.own.find((x: { name: string }) => x.name === 'Blank');
    expect(blank).toMatchObject({ botClass: 'BotPack.TFemale1Bot', skin: 'FCommandoSkins.daco' });
  });

  it('careers: every bot has one; admins retire bots into the hall of fame', async () => {
    const { admin, mario, db, marioId } = await setup();
    const old = (await admin.post('/bots', { name: 'Oldtimer', skill: 5 })).body.id as string;
    // Twelve seasons of Dream Team games: in decline, retirement suggested.
    for (let s = 1; s <= 12; s++)
      db.insert(udtRoster)
        .values({
          season: 100 + s,
          botId: old,
          userId: marioId,
          price: 0,
          acquiredAt: 'x',
          games: 6,
        })
        .run();
    const c = (await mario.get(`/udt/career/${old}`)).body;
    expect(c).toMatchObject({ age: 12, phase: 'decline', retire: true, games: 72 });
    let h = (await admin.get('/udt/hall')).body;
    expect(h.candidates.map((x: { name: string }) => x.name)).toContain('Oldtimer');
    expect((await mario.get('/udt/hall')).body.candidates).toEqual([]);
    expect((await mario.post(`/udt/career/${old}/retire`)).status).toBe(403);
    const r = await admin.post(`/udt/career/${old}/retire`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body[0]).toMatchObject({ name: 'Oldtimer', career: { age: 12 } });
    h = (await admin.get('/udt/hall')).body;
    expect(h.retired).toHaveLength(1);
    expect(h.candidates).toEqual([]);
    expect(
      (await admin.get('/bots')).body.bots.find((b: { name: string }) => b.name === 'Oldtimer'),
    ).toMatchObject({ active: false });
    // The roster shows the career of its bots.
    const v = (await mario.get('/udt')).body;
    expect(v.roster[0].career).toMatchObject({ phase: 'rookie' });
  });

  it('an apprentice gains experience 50 % faster while its mentor is in the roster', async () => {
    ({ api } = await startApi({ TEST_MODE: 'true' }));
    const admin = await Client.login(api, 'Boss', true);
    const mario = await Client.login(api, 'Mario');
    const tim = await Client.login(api, 'Tim');
    await admin.post('/agents', { id: 'pi', name: 'Raspberry' });
    for (let i = 0; i < 6; i++) await admin.post('/bots', { name: `Lib${i}`, skill: 3 });
    await admin.req('PUT', '/settings/udt', { enabled: true });
    await startSeason(admin);
    for (const [c, n, tag] of [
      [mario, 'Nexus', '[NX]'],
      [tim, 'Iron', '[IG]'],
    ] as const)
      await c.post('/udt/team', { name: n, tag, starter: { name: `${tag.slice(1, 3)}bot` } });
    const marioId = (await mario.get('/me')).body.id as string;
    const db = api.app.get<Db>(DB);
    const sensei = (await admin.post('/bots', { name: 'Sensei', skill: 6 })).body.id as string;
    db.insert(udtRoster)
      .values({ season: 1, botId: sensei, userId: marioId, price: 9000, acquiredAt: 'x', bench: 1 })
      .run();
    const nx = (await mario.get('/udt')).body.roster.find((r: { starter: boolean }) => r.starter)
      .botId as string;
    db.update(udtBots)
      .set({ mentorId: sensei, mentorSeason: 1 })
      .where(eq(udtBots.botId, nx))
      .run();
    const cup = await admin.post(
      '/tournaments',
      tournamentBody(
        { name: 'Cup', botPool: [], kind: 'udt', udt: {} },
        { size: 4, format: 'single', teamSize: 1, botMatchMode: 'watch' },
      ),
    );
    for (const c of [mario, tim]) await c.post(`/udt/events/${cup.body.id}/enter`);
    const sim = await admin.post(`/udt/test/simulate/${cup.body.id}`);
    expect(sim.status, JSON.stringify(sim.body)).toBe(200);
    // Expected XP from the matches the team played: (10 per game + 15 for a win) × 1.5.
    const proj = (await admin.get(`/tournaments/${cup.body.id}`)).body.projection;
    const me = `udt-${marioId}`;
    const xp = (proj.results as { entrants: string[]; winnerId: string; games?: unknown[] }[])
      .filter((r) => r.entrants.includes(me))
      .reduce(
        (n, r) =>
          n +
          Math.round((Math.max(1, r.games?.length ?? 1) * 10 + (r.winnerId === me ? 15 : 0)) * 1.5),
        0,
      );
    expect(xp).toBeGreaterThan(0);
    const row = db.select().from(udtRoster).where(eq(udtRoster.botId, nx)).get()!;
    expect(row.xp).toBe(xp);
  });
});
