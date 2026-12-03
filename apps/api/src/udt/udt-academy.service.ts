import { randomInt } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import {
  drawPotentialWindow,
  APPRENTICE_XP,
  apprenticeTraitChance,
  inheritedTrait,
  MENTOR_SKILL,
  mentorLesson,
  BLUEPRINTS,
  blueprintPotential,
  BREAKTHROUGH_LEVEL,
  BREAKTHROUGH_VALUE,
  breakthroughStep,
  breakthroughValues,
  buildCost,
  cannotBreakthrough,
  cannotBuild,
  cannotDevelop,
  DEVELOP_COST,
  developPoints,
  developValue,
  levelOf,
  licencePrice,
  scoutPrice,
  scoutTalents,
  talentReport,
  traitOfRarity,
  cannotAllocate,
  drawAnlage,
  TALENT_LICENCE,
  SETTLE_GAMES,
  SIGNATURE_INHERIT,
  type PrestigeAlloc,
  type Signature,
  type DevelopStat,
  type PrestigeStat,
  type Rarity,
  type Talent,
  type TalentReport,
} from '@tourney/udt';
import { z } from 'zod';
import type { User } from '../auth/users.service.js';
import { BotsService } from '../bots/bots.service.js';
import { badRequest, conflict, notFound } from '../common/http.js';
import { randomId } from '../common/ids.js';
import { CLOCK, type ApiClock } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { bots, udtBlueprints, udtBots, udtRoster, udtScouts, udtTraits } from '../db/schema.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { ROSTER_MAX } from './udt-market.service.js';
import {
  BotLookBody,
  gameName,
  lookFields,
  UdtService,
  windowOf,
  type BotLook,
  type RosterBot,
} from './udt.service.js';

export const BotName = z
  .string()
  .trim()
  .min(2)
  .max(20)
  .regex(/^[\x20-\x7e]+$/, 'ASCII letters, digits and signs only (UT99 names)');

export const SignBody = z.object({
  pick: z.number().int().min(0).max(2),
  name: BotName,
  look: BotLookBody.optional(),
});
export const MentorBody = z.object({
  mentorId: z.string().min(1).max(40),
  /** A bot the team made: it learns from the mentor (no new bot, decision 208). */
  apprenticeId: z.string().min(1).max(40),
});
const Value = z.number().min(-1).max(1);
export const BuildBody = z.object({
  blueprintId: z.string().min(1).max(40),
  name: BotName,
  /** Blueprints build skill 3; another skill is refused (older clients sent their choice). */
  skill: z.number().int().min(0).max(7).optional(),
  traits: z.object({ accuracy: Value, alertness: Value, strafing: Value }),
  botClass: z.string().max(128).optional(),
  look: BotLookBody.optional(),
});
export type BuildInput = z.infer<typeof BuildBody>;

export const DevelopBody = z.object({
  stat: z.enum(['accuracy', 'alertness', 'strafing', 'skill']),
});

const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;

/** A mentor needs some experience in the team: level 3 (bought or own bots, decision 207). */
const MENTOR_LEVEL = 3;

/**
 * Dream Team academy: scouting (three talents, values and potential as ranges), creation
 * licences (the starter is the first, then 2,000 / 4,000 / 8,000 × index), apprentices of
 * mentors (any roster bot of level 3+, one apprentice each per season), developing own bots with
 * points from their levels up to their potential.
 */
/** The model a new bot gets: the look's (even empty: the default) before the blueprint's. */
function modelOf(botClass: string | undefined, look: BotLook | undefined): string | undefined {
  return look?.botClass !== undefined ? look.botClass : botClass;
}

@Injectable()
export class UdtAcademyService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(UdtService) private readonly udt: UdtService,
  ) {}

  private now() {
    return new Date(this.clock.now()).toISOString();
  }

  /** Bots the manager made this season (licences count them, also after a trade). */
  private made(season: number, userId: string): number {
    return this.udt.madeCount(season, userId);
  }

  private scout(season: number, userId: string) {
    return this.db
      .select()
      .from(udtScouts)
      .where(and(eq(udtScouts.season, season), eq(udtScouts.userId, userId)))
      .get();
  }

  /**
   * Mentors that taught as often as they may this season: once, twice with the club's mentor
   * wing (decision 266).
   */
  private mentorsUsed(season: number, lessons = 1): Set<string> {
    const n = new Map<string, number>();
    for (const b of this.udt.ownBots(season).values())
      if (b.mentorId && b.mentorSeason === season) n.set(b.mentorId, (n.get(b.mentorId) ?? 0) + 1);
    return new Set([...n].filter(([, c]) => c >= lessons).map(([id]) => id));
  }

  view(user: User) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const index = this.udt.index(season);
    const team = this.udt.team(user.id, season);
    const made = this.made(season, user.id);
    const roster = team ? this.udt.roster(user.id, season) : [];
    const used = this.mentorsUsed(season, this.udt.clubFx(season, user.id).mentorLessons);
    const own = this.udt.ownBots(season, user.id);
    const s = this.scout(season, user.id);
    const mentorships = this.mentorships(season, user.id, roster);
    // A bot of a seeded or running Dream Team tournament learns after it (decision 431).
    const playing = team ? this.udt.playingBots(user.id) : new Set<string>();
    return {
      hasTeam: !!team,
      tag: team?.tag ?? '',
      index,
      scoutPrice: Math.round(scoutPrice(index) * this.scoutFx(season, user.id).price),
      licence: {
        made,
        nextPrice: licencePrice(made, index),
        /** A talent's licence (decision 267): half the price. */
        talentPrice: Math.round((licencePrice(made, index) * TALENT_LICENCE) / 10) * 10,
      },
      rosterFull: !this.udt.rosterHasRoom(user.id, season, true, roster),
      /** The scouting office's level (decision 266; 0: none). */
      scoutLevel: this.udt.clubLevels(season, user.id).scouting ?? 0,
      report: s ? (JSON.parse(s.reportJson) as TalentReport[]) : null,
      mentors: roster.map((r) => {
        const mentorTrait = r.udtTraits.some((t) => t.code === 'mentor');
        return {
          botId: r.botId,
          name: r.name,
          skill: r.skill,
          level: r.level,
          own: !!r.own,
          mentorTrait,
          ready:
            Math.round(r.skill) >= MENTOR_SKILL && r.level >= MENTOR_LEVEL && !used.has(r.botId),
          used: used.has(r.botId),
          /** Why it cannot teach now (null: it can). */
          why: used.has(r.botId)
            ? ('used' as const)
            : Math.round(r.skill) < MENTOR_SKILL
              ? ('skill' as const)
              : r.level < MENTOR_LEVEL
                ? ('level' as const)
                : null,
          /** Traits that can be passed on and the chance that one is. */
          traits: r.udtTraits.filter((x) => x.code !== 'mentor').map((x) => x.code),
          inheritChance: apprenticeTraitChance(mentorTrait),
          /** Its signature passes on with `SIGNATURE_INHERIT` instead of a trait (decision 273). */
          signature: r.signature,
          /** Its apprentice of this season (also one in another team now). */
          apprentice: mentorships.find((x) => x.mentor.botId === r.botId)?.apprentice ?? null,
          /** The other roster bots and why they cannot learn from it. */
          notPupils: roster
            .filter((p) => p.botId !== r.botId && (!canLearn(p, r, own) || playing.has(p.botId)))
            .map((p) => ({
              botId: p.botId,
              why: canLearn(p, r, own) ? ('playing' as const) : whyNotPupil(p, r, own),
            })),
          /** Bots the team made that could learn from it, with their values before and after. */
          pupils: roster
            .filter((p) => canLearn(p, r, own) && !playing.has(p.botId))
            .map((p) => ({
              botId: p.botId,
              name: p.name,
              skill: p.skill,
              level: p.level,
              before: pick(p.traits),
              after: mentorLesson(r.traits, p.traits, mentorTrait),
            })),
        };
      }),
      own: roster.filter((r) => r.own),
      /** The whole roster (cards in the mentor panel). */
      roster,
      /** Mentor and apprentice pairs of the season in this team; `active`: both in the roster. */
      mentorships,
      blueprints: this.blueprintsOf(season, user.id).map((b) => ({
        id: b.id,
        rarity: b.rarity,
        rule: BLUEPRINTS[b.rarity as Rarity],
      })),
      /** Models for blueprints of rare and better. */
      botClasses: this.bots.assets().botClasses,
      developCost: DEVELOP_COST,
      mentorLevel: MENTOR_LEVEL,
      mentorSkill: MENTOR_SKILL,
      /** XP factor of an apprentice while its mentor is in the roster. */
      apprenticeXp: APPRENTICE_XP,
    };
  }

  /**
   * The season's mentor and apprentice pairs of a team: its apprentices (mentor here or not) and
   * its mentors whose apprentice went to another team.
   */
  private mentorships(season: number, userId: string, roster: readonly RosterBot[]) {
    const here = new Set(roster.map((r) => r.botId));
    const names = new Map(this.bots.list().map((b) => [b.id, b.name]));
    const side = (id: string) => ({ botId: id, name: names.get(id) ?? '?', here: here.has(id) });
    return [...this.udt.ownBots(season).values()]
      .filter(
        (b) =>
          b.mentorId && b.mentorSeason === season && (b.userId === userId || here.has(b.mentorId)),
      )
      .map((b) => {
        const mentor = side(b.mentorId!);
        const apprentice = side(b.botId);
        return { mentor, apprentice, active: mentor.here && apprentice.here };
      });
  }

  /** Talent scout in the roster (decision 242): reports cheaper, one talent more. */
  private scoutFx(
    season: number,
    userId: string,
  ): { price: number; extra: number; spread: number; anlage: number } {
    const scout = this.udt
      .roster(userId, season)
      .some((r) => r.udtTraits.some((t) => t.code === 'talent-scout'));
    // The scouting office (decision 264): cheaper, narrower value ranges.
    const club = this.udt.clubFx(season, userId);
    return {
      price: (scout ? 0.75 : 1) * club.scout,
      extra: (scout ? 1 : 0) + club.extraTalent,
      spread: club.spread,
      anlage: club.anlage,
    };
  }

  /** A new scout report: three talents (replaces the last report). */
  scoutNow(user: User) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    if (!this.udt.team(user.id, season)) throw conflict('found your team first');
    const fx = this.scoutFx(season, user.id);
    const price = Math.round(scoutPrice(this.udt.index(season)) * fx.price);
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_scout',
      amount: price,
      ref: `scout:${season}:${user.id}:${randomId(8)}`,
    });
    const taken = this.bots.list().map((b) => b.name);
    // Rough diamonds with a hidden trait now and then (decision 267; the office: more often).
    const talents = scoutTalents(rng, taken, 3 + fx.extra, {
      chance: fx.anlage,
      draw: drawAnlage,
    });
    const report = talents.map((t) => talentReport(t, rng, fx.spread));
    this.db
      .insert(udtScouts)
      .values({
        season,
        userId: user.id,
        talentsJson: JSON.stringify(talents),
        reportJson: JSON.stringify(report),
        createdAt: this.now(),
      })
      .onConflictDoUpdate({
        target: [udtScouts.season, udtScouts.userId],
        set: {
          talentsJson: JSON.stringify(talents),
          reportJson: JSON.stringify(report),
          createdAt: this.now(),
        },
      })
      .run();
    return this.view(user);
  }

  /** Checks room, the game name and the licence; charges it (a talent's at half the price). */
  private licence(user: User, season: number, name: string, share = 1): void {
    const team = this.udt.team(user.id, season);
    if (!team) throw conflict('found your team first');
    // The boarding school (decision 266): an 8th place for a new own bot.
    if (!this.udt.rosterHasRoom(user.id, season, true))
      throw conflict('at most {max} bots: make room first', { max: ROSTER_MAX });
    if (gameName(team.tag, name).length < `${team.tag}${name}`.length)
      throw badRequest('{tag}{name} is too long for the game', { tag: team.tag, name });
    const made = this.made(season, user.id);
    // As many licences as the manager pays for, each twice the one before (owner, 25.10.).
    const price = Math.round((licencePrice(made, this.udt.index(season)) * share) / 10) * 10;
    if (price > 0)
      this.ledger.charge({
        userId: user.id,
        kind: 'udt_licence',
        amount: price,
        ref: `licence:${season}:${user.id}:${made}`,
        meta: { name },
      });
  }

  /** Model, skin, face and voice must fit (checked before the licence is paid). */
  private checkLook(botClass: string | undefined, look: BotLook | undefined): void {
    if (!botClass && !look) return;
    this.bots.assertLook({
      botClass: modelOf(botClass, look),
      skin: look?.skin,
      face: look?.face,
      voice: look?.voice,
    });
  }

  /** Makes the bot in the library (the manager's, inactive) and puts it into the roster. */
  private create(
    user: User,
    season: number,
    t: Talent,
    name: string,
    origin: 'academy' | 'apprentice' | 'blueprint',
    mentorId: string | null,
    window: [number, number],
    botClass?: string,
    look?: BotLook,
  ): string {
    const cls = modelOf(botClass, look);
    const bot = this.bots.create({
      name,
      skill: t.skill,
      ...lookFields(look),
      ...(cls ? { botClass: cls } : {}),
      traits: {
        accuracy: t.values.accuracy,
        alertness: t.values.alertness,
        strafing: t.values.strafing,
        combatStyle: t.values.combatStyle,
        camping: t.values.camping,
        ...(look?.voice ? { voice: look.voice } : {}),
      },
      active: false,
    });
    this.db
      .update(bots)
      .set({ udtOwner: user.id, udtOrigin: origin })
      .where(eq(bots.id, bot.id))
      .run();
    const now = this.now();
    this.db
      .insert(udtRoster)
      .values({ season, botId: bot.id, userId: user.id, price: 0, acquiredAt: now })
      .run();
    this.db
      .insert(udtBots)
      .values({
        botId: bot.id,
        season,
        userId: user.id,
        madeBy: user.id,
        origin,
        potential: t.potential,
        ...windowOf(window),
        mentorId,
        ...(mentorId ? { mentorSeason: season } : {}),
        // A rough diamond's hidden trait (decision 267), free at level 10.
        ...(t.anlage ? { anlage: t.anlage } : {}),
        createdAt: now,
      })
      .run();
    return bot.id;
  }

  /** Signs a talent of the report (needs a licence); the report is used up. */
  sign(user: User, body: z.infer<typeof SignBody>) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const s = this.scout(season, user.id);
    if (!s) throw conflict('scout first');
    const talent = (JSON.parse(s.talentsJson) as Talent[])[body.pick];
    if (!talent) throw notFound('talent');
    // The roster keeps the window the report showed (no second window to cross with it).
    const shown = (JSON.parse(s.reportJson) as TalentReport[])[body.pick]?.potential;
    if (this.bots.list().some((b) => b.name.toLowerCase() === body.name.toLowerCase()))
      throw conflict('a bot is called {name} already', { name: body.name });
    this.checkLook(undefined, body.look);
    this.licence(user, season, body.name, TALENT_LICENCE);
    this.create(
      user,
      season,
      talent,
      body.name,
      'academy',
      null,
      shown ?? drawPotentialWindow(talent.potential, talent.skill, [talent.skill, 7], Math.random),
      undefined,
      body.look,
    );
    this.db
      .delete(udtScouts)
      .where(and(eq(udtScouts.season, season), eq(udtScouts.userId, user.id)))
      .run();
    return this.view(user);
  }

  /**
   * A mentor (any roster bot of level 3+, one apprentice per season) takes a bot the team made
   * as its apprentice (owner, 25.10.): the apprentice's values rise towards the mentor's, its
   * play style moves towards it, a trait may be passed on. Each bot is an apprentice once.
   */
  mentor(user: User, body: z.infer<typeof MentorBody>) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const roster = this.udt.roster(user.id, season);
    const m = roster.find((r) => r.botId === body.mentorId);
    if (!m) throw notFound('mentor in your roster');
    if (Math.round(m.skill) < MENTOR_SKILL)
      throw conflict('a mentor needs skill {skill}', { skill: MENTOR_SKILL });
    if (m.level < MENTOR_LEVEL)
      throw conflict('a mentor needs level {level}', { level: MENTOR_LEVEL });
    if (this.mentorsUsed(season, this.udt.clubFx(season, user.id).mentorLessons).has(m.botId))
      throw conflict('{name} has an apprentice this season', { name: m.name });
    const p = roster.find((r) => r.botId === body.apprenticeId);
    if (!p) throw notFound('apprentice in your roster');
    this.udt.assertNotPlaying(user.id, p.botId);
    const own = this.udt.ownBots(season, user.id);
    const row = own.get(p.botId);
    if (p.botId === m.botId) throw badRequest('mentor and apprentice are two bots');
    if (!row || row.status !== 'own') throw conflict('an apprentice is a bot your team made');
    if (row.mentorId) throw conflict('{name} had a mentor already', { name: p.name });
    if (p.skill >= m.skill) throw conflict('the apprentice needs a lower skill than its mentor');
    const mentorTrait = m.udtTraits.some((x) => x.code === 'mentor');
    const lesson = mentorLesson(m.traits, p.traits, mentorTrait);
    // A mentor's signature passes on with 25 % (level 1, this season), instead of a trait
    // (plan P4, decision 273).
    const signature: Signature | null =
      m.signature && rng() < SIGNATURE_INHERIT ? { ...m.signature, level: 1, since: season } : null;
    const inherited = signature
      ? null
      : inheritedTrait(
          m.udtTraits.map((x) => x.code),
          p.udtTraits.map((x) => x.code),
          mentorTrait,
          rng,
        );
    this.db.transaction(() => {
      this.bots.update(p.botId, { traits: { ...p.traits, ...lesson } });
      this.db
        .update(udtBots)
        .set({
          mentorId: m.botId,
          mentorSeason: season,
          ...(signature ? { signatureJson: JSON.stringify(signature) } : {}),
        })
        .where(eq(udtBots.botId, p.botId))
        .run();
      if (inherited)
        this.db
          .insert(udtTraits)
          .values({
            id: `t${randomId(12)}`,
            season,
            userId: user.id,
            code: inherited,
            botId: p.botId,
            source: 'mentor',
            createdAt: this.now(),
            assignedAt: this.now(),
          })
          .run();
    });
    return { ...this.view(user), apprentice: { botId: p.botId, inherited, signature } };
  }

  private blueprintsOf(season: number, userId: string) {
    return this.db
      .select()
      .from(udtBlueprints)
      .where(
        and(
          eq(udtBlueprints.season, season),
          eq(udtBlueprints.userId, userId),
          isNull(udtBlueprints.usedAt),
        ),
      )
      .all();
  }

  /**
   * Builds an own bot from a blueprint (needs a licence): skill and values within the
   * blueprint's points, the model from rare on, a start trait from signature blueprints.
   */
  build(user: User, body: BuildInput) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const bp = this.blueprintsOf(season, user.id).find((b) => b.id === body.blueprintId);
    if (!bp) throw notFound('blueprint');
    const rarity = bp.rarity as Rarity;
    const rule = BLUEPRINTS[rarity];
    const skill = body.skill ?? rule.skill;
    const why = cannotBuild(rarity, skill, body.traits);
    if (why === 'skill') throw badRequest('blueprints build skill {skill}', { skill: rule.skill });
    if (why === 'budget')
      throw badRequest('the build costs {cost} of {budget} points: lower the values', {
        cost: buildCost(skill, body.traits),
        budget: rule.budget,
      });
    if (this.bots.list().some((b) => b.name.toLowerCase() === body.name.toLowerCase()))
      throw conflict('a bot is called {name} already', { name: body.name });
    this.checkLook(body.botClass, body.look);
    this.licence(user, season, body.name);
    const potential = blueprintPotential(rarity, rng);
    const id = this.create(
      user,
      season,
      {
        name: body.name,
        skill,
        values: { ...body.traits, combatStyle: 0, camping: 0 },
        potential,
      },
      body.name,
      'blueprint',
      null,
      // Inside the rarity's public range: the window never tells more than the blueprint.
      drawPotentialWindow(potential, skill, BLUEPRINTS[rarity].potential, rng),
      body.botClass,
      body.look,
    );
    let startTrait: string | null = null;
    if (rule.startTrait) {
      startTrait = traitOfRarity(rule.startTrait, rng).code;
      this.db
        .insert(udtTraits)
        .values({
          id: `t${randomId(12)}`,
          season,
          userId: user.id,
          code: startTrait,
          botId: id,
          source: 'blueprint',
          createdAt: this.now(),
          assignedAt: this.now(),
        })
        .run();
    }
    this.db
      .update(udtBlueprints)
      .set({ usedAt: this.now(), botId: id })
      .where(eq(udtBlueprints.id, bp.id))
      .run();
    return { ...this.view(user), built: { botId: id, startTrait } };
  }

  /** Spends development points of an own bot: +5 on a value, or a skill step up to the potential. */
  develop(user: User, botId: string, stat: DevelopStat) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const own = this.udt.ownBots(season, user.id).get(botId);
    const r = this.udt.roster(user.id, season).find((x) => x.botId === botId);
    if (!own || !r) throw notFound('own bot in your roster');
    const level = levelOf(r.xp);
    const points = developPoints(level, own.pointsSpent);
    const why = cannotDevelop(
      stat,
      { skill: r.skill, potential: own.potential, values: r.traits },
      points,
    );
    if (why === 'points') throw conflict('not enough development points (one per level)');
    // Before level 5 the potential is a range: the refusal must not tell the exact step.
    if (why === 'potential' && level < 5) throw conflict('the potential is reached');
    if (why === 'potential')
      throw conflict('the potential is skill {potential}', { potential: own.potential });
    if (why === 'max') throw conflict('the value is at its maximum');
    // A bot in a seeded or running Dream Team tournament stays as it is until that one is over
    // (decisions 430, 431): a cup with a skill cap must not be finished by a stronger bot, and
    // its card would show what the game does not play.
    this.udt.assertNotPlaying(user.id, botId);
    if (stat === 'skill') this.bots.update(botId, { skill: Math.round(r.skill) + 1 });
    else this.bots.update(botId, { traits: { ...r.traits, [stat]: developValue(r.traits[stat]) } });
    this.db
      .update(udtBots)
      .set({ pointsSpent: own.pointsSpent + DEVELOP_COST[stat] })
      .where(eq(udtBots.botId, botId))
      .run();
    return this.udt.view(user);
  }

  /**
   * The one breakthrough of a fully developed own bot (level 10, skill at the potential, every
   * value at 100): potential and skill +1, the values lose the step's share, for points.
   */
  breakthrough(user: User, botId: string) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const own = this.udt.ownBots(season, user.id).get(botId);
    const r = this.udt.roster(user.id, season).find((x) => x.botId === botId);
    if (!own || !r) throw notFound('own bot in your roster');
    this.udt.assertNotPlaying(user.id, botId);
    const level = levelOf(r.xp);
    const points = developPoints(level, own.pointsSpent);
    const step = breakthroughStep(r.skill);
    const why = cannotBreakthrough(
      {
        skill: r.skill,
        potential: own.potential,
        level,
        done: own.breakthrough,
        values: r.traits,
      },
      points,
    );
    if (why === 'done') throw conflict('a bot has one breakthrough');
    if (why === 'godlike') throw conflict('the bot is Godlike already');
    // Before level 10 the potential may still be hidden: the level comes first then.
    if (level < BREAKTHROUGH_LEVEL)
      throw conflict('a breakthrough needs level {level}', { level: BREAKTHROUGH_LEVEL });
    if (why === 'potential') throw conflict('a breakthrough needs the potential reached');
    if (why === 'values')
      throw conflict('a breakthrough needs every value at {value} or more', {
        value: BREAKTHROUGH_VALUE,
      });
    if (why === 'points')
      throw conflict('the breakthrough costs {cost} points', { cost: step.cost });
    this.db.transaction(() => {
      this.bots.update(botId, {
        skill: Math.round(r.skill) + 1,
        traits: { ...r.traits, ...breakthroughValues(r.skill, r.traits) },
      });
      this.db
        .update(udtBots)
        .set({
          potential: Math.max(own.potential, Math.round(r.skill)) + 1,
          pointsSpent: own.pointsSpent + step.cost,
          breakthrough: true,
        })
        .where(eq(udtBots.botId, botId))
        .run();
    });
    return this.udt.view(user);
  }

  // ---------- prestige (plan Season 3 P3, decision 262) ----------

  /** An own bot of the manager's roster with its prestige (refused while it is still developing). */
  private prestigeBot(user: User, botId: string) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const own = this.udt.ownBots(season, user.id).get(botId);
    const r = this.udt.roster(user.id, season).find((x) => x.botId === botId);
    if (!own || !r) throw notFound('own bot in your roster');
    this.udt.assertNotPlaying(user.id, botId);
    const p = r.own?.prestige;
    if (!p) throw conflict('prestige starts when the bot reached its potential (level 5)');
    return { season, own, r, p };
  }

  /**
   * A roster bot whose prestige points can be set: an own bot at its stage or a settled bought
   * bot (decision 269); `save` writes its menu where it lives.
   */
  private prestigeTarget(user: User, botId: string) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    const r = this.udt.roster(user.id, season).find((x) => x.botId === botId);
    if (!r) throw notFound('bot in your roster');
    this.udt.assertNotPlaying(user.id, botId);
    if (r.own) {
      const { p } = this.prestigeBot(user, botId);
      const save = (alloc: PrestigeAlloc) =>
        this.db
          .update(udtBots)
          .set({ prestigeJson: JSON.stringify(alloc) })
          .where(eq(udtBots.botId, botId))
          .run();
      return { season, p, save };
    }
    const p = r.settle?.prestige;
    if (!p)
      throw conflict('a bought bot gets prestige points after {n} Dream Team games for your team', {
        n: SETTLE_GAMES,
      });
    const save = (alloc: PrestigeAlloc) =>
      this.db
        .update(udtRoster)
        .set({ prestigeJson: JSON.stringify(alloc) })
        .where(and(eq(udtRoster.season, season), eq(udtRoster.botId, botId)))
        .run();
    return { season, p, save };
  }

  /** A free prestige point on a stat of the menu (at most 3 each). */
  prestigeAllocate(user: User, botId: string, stat: PrestigeStat) {
    const { p, save } = this.prestigeTarget(user, botId);
    const why = cannotAllocate(stat, p.alloc, p.points);
    if (why === 'max') throw conflict('a prestige stat takes at most {n} points', { n: 3 });
    if (why === 'free') throw conflict('no free prestige point');
    save({ ...p.alloc, [stat]: (p.alloc[stat] ?? 0) + 1 });
    return this.udt.view(user);
  }

  /** A prestige point for Neuro (progressive by the team's points), never above the cap. */
  prestigeBuy(user: User, botId: string) {
    const { season, own, p } = this.prestigeBot(user, botId);
    if (p.prices.point === null) throw conflict('the bot holds all the prestige points it can');
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_prestige',
      amount: p.prices.point,
      ref: `prestige:${season}:${botId}:${own.prestigeBought + 1}`,
      meta: { botId, what: 'point' },
    });
    this.db
      .update(udtBots)
      .set({ prestigeBought: own.prestigeBought + 1 })
      .where(eq(udtBots.botId, own.botId))
      .run();
    return this.udt.view(user);
  }

  /** All prestige points of the bot free again, for Neuro per point set. */
  prestigeReset(user: User, botId: string) {
    const { season, p, save } = this.prestigeTarget(user, botId);
    if (p.prices.respec === null) throw conflict('no prestige points are set');
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_prestige',
      amount: p.prices.respec,
      ref: `prestige-reset:${season}:${botId}:${this.clock.now()}`,
      meta: { botId, what: 'reset', points: p.spent },
    });
    save({});
    return this.udt.view(user);
  }

  /** The ascension of a fully developed Godlike of level 30 (once per bot and season). */
  ascend(user: User, botId: string) {
    const { season, own, p } = this.prestigeBot(user, botId);
    if (p.ascend === 'done') throw conflict('the bot ascended already');
    if (p.ascend === 'godlike') throw conflict('only a Godlike bot can ascend');
    if (p.ascend === 'level') throw conflict('an ascension needs level {level}', { level: 30 });
    if (p.ascend === 'values') throw conflict('an ascension needs every value at 100');
    if (p.prices.ascend === null) throw conflict('the bot cannot ascend now');
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_prestige',
      amount: p.prices.ascend,
      ref: `ascend:${season}:${botId}`,
      meta: { botId, what: 'ascend' },
    });
    this.db.update(udtBots).set({ ascended: true }).where(eq(udtBots.botId, own.botId)).run();
    return this.udt.view(user);
  }

  /** A star of an ascended bot (one prestige point more room), for Neuro. */
  buyStar(user: User, botId: string) {
    const { season, own, p } = this.prestigeBot(user, botId);
    if (p.stage !== 'ascended') throw conflict('stars are for ascended bots');
    if (p.prices.star === null) throw conflict('the bot has all its stars');
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_prestige',
      amount: p.prices.star,
      ref: `star:${season}:${botId}:${own.stars + 1}`,
      meta: { botId, what: 'star' },
    });
    this.db
      .update(udtBots)
      .set({ stars: own.stars + 1 })
      .where(eq(udtBots.botId, own.botId))
      .run();
    return this.udt.view(user);
  }
}

/** The values a mentor teaches (the rest of a bot's play style stays). */
function pick(t: RosterBot['traits']) {
  return {
    accuracy: t.accuracy ?? 0,
    alertness: t.alertness ?? 0,
    strafing: t.strafing ?? 0,
    combatStyle: t.combatStyle ?? 0,
    camping: t.camping ?? 0,
  };
}

/** Whether a roster bot can be the apprentice of `mentor` (made by the team, never taught). */
function canLearn(
  p: RosterBot,
  mentor: RosterBot,
  own: ReadonlyMap<string, { status: string; mentorId: string | null }>,
): boolean {
  const row = own.get(p.botId);
  return (
    p.botId !== mentor.botId &&
    !!row &&
    row.status === 'own' &&
    !row.mentorId &&
    p.skill < mentor.skill
  );
}

/** Why a roster bot cannot be the apprentice of `mentor`. */
function whyNotPupil(
  p: RosterBot,
  mentor: RosterBot,
  own: ReadonlyMap<string, { status: string; mentorId: string | null }>,
): 'bought' | 'mentored' | 'skill' | 'nominated' {
  const row = own.get(p.botId);
  if (!row) return 'bought';
  if (row.mentorId) return 'mentored';
  if (row.status !== 'own') return 'nominated';
  return p.skill >= mentor.skill ? 'skill' : 'bought';
}
