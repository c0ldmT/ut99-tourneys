import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import { BotTraitsSchema } from '@tourney/protocol';
import {
  baseValue,
  botRarity,
  botStrength,
  keeperSkill,
  campPrice,
  DEFAULT_ECONOMY,
  economyIndex,
  effectiveValues,
  levelOf,
  managerEffects,
  developPoints,
  fullyDeveloped,
  marketValue,
  potentialWindow,
  shownWindow,
  drawPotentialWindow,
  SCRAP,
  STARTER_SKILL,
  starterPotential,
  traitDef,
  traitSlots,
  traitValueFactor,
  valueScore,
  ascendPrice,
  cannotAscend,
  cleanAlloc,
  maxStars,
  prestigePointPrice,
  prestigePoints,
  prestigeSpent,
  prestigeStage,
  respecPrice,
  starPrice,
  CLUB_UPGRADES,
  clubEffects,
  clubMaxLevel,
  clubUpgradePrice,
  BOARDING_BELOW_LEVEL,
  ANLAGE_LEVEL,
  TALENT_XP,
  FANSHOP_PAYS,
  ROSTER_PLACES,
  PRESTIGE_CAP,
  buyPrice,
  parseSignature,
  prestigeCapValue,
  SETTLE_GAMES,
  CREST_COLORS,
  CREST_SHAPES,
  type ClubEffects,
  type ClubLevels,
  type ClubUpgrade,
  type Crest,
  type PrestigeAlloc,
  type PrestigeStage,
  type Signature,
  type TraitCode,
  type TraitOnBot,
} from '@tourney/udt';
import { z } from 'zod';
import { BotsService, PersonalitySchema, type LibraryBot } from '../bots/bots.service.js';
import { badRequest, conflict, forbidden, notFound } from '../common/http.js';
import { randomId } from '../common/ids.js';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { logStamina } from './udt-stamina-log.js';
import {
  bots,
  tournaments,
  udtSignatures,
  udtAi,
  udtBids,
  udtBlueprints,
  udtBotDays,
  udtBots,
  udtDays,
  udtDrawLog,
  udtEntries,
  neuroLedger,
  udtHall,
  udtKeepers,
  udtClub,
  udtOffers,
  udtPity,
  udtRoster,
  udtScouts,
  udtTeamDays,
  udtTeams,
  udtTrades,
  udtTraits,
  udtValues,
  userNotices,
  users,
} from '../db/schema.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { today } from '../seasons/season-time.js';
import { SeasonsService, type Season } from '../seasons/seasons.service.js';
import { SettingsService } from '../settings/settings.service.js';
import type { User } from '../auth/users.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { playingBots } from './udt-playing.js';

/** The longest name in the game (UT cuts there): tag + bot name. */
const GAME_NAME_CHARS = 24;
const ASCII = /^[\x20-\x7e]+$/;

const LookRef = z.string().trim().max(48);
/** Chat chance and lines (no defaults: what is left out stays as it is). */
const BotLines = z.object({
  talk: z.number().int().min(0).max(100).optional(),
  lines: PersonalitySchema.shape.lines.unwrap().optional(),
});
/** What a manager sets on an own bot: skin, face, voice and chat lines (not the values). */
export const BotLookBody = z.object({
  /** The model (bot class): cosmetic, free for own bots. */
  botClass: LookRef.optional(),
  skin: LookRef.optional(),
  face: LookRef.optional(),
  voice: LookRef.optional(),
  personality: BotLines.optional(),
});
export type BotLook = z.infer<typeof BotLookBody>;

/** The look and the lines for BotsService.create/update (empty strings: the default). */
export function lookFields(look: BotLook | undefined) {
  if (!look) return {};
  return {
    ...(look.botClass !== undefined ? { botClass: look.botClass } : {}),
    ...(look.skin !== undefined ? { skin: look.skin } : {}),
    ...(look.face !== undefined ? { face: look.face } : {}),
    ...(look.personality ? { personality: look.personality } : {}),
  };
}

export const TeamBody = z.object({
  name: z.string().trim().min(2).max(32).regex(ASCII, 'ASCII letters, digits and signs only'),
  /** In front of the bots' names as it is (brackets only if the manager types them). */
  tag: z.string().trim().min(1).max(8).regex(ASCII, 'ASCII letters, digits and signs only'),
  starter: z.object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(17)
      .regex(ASCII, 'ASCII letters, digits and signs only (UT99 names)'),
    /** Always skill 3 (`STARTER_SKILL`); another skill is refused (older clients sent their choice). */
    skill: z.number().int().min(0).max(7).optional(),
    botClass: z.string().trim().max(48).optional(),
    skin: z.string().trim().max(48).optional(),
    face: z.string().trim().max(48).optional(),
    traits: BotTraitsSchema.optional(),
    personality: BotLines.optional(),
  }),
});
export type TeamInput = z.infer<typeof TeamBody>;

const Slots = (n: number) => z.array(z.string().max(40).nullable()).max(n);
export const LineupBody = z.object({
  dm: Slots(5).optional(),
  mh: Slots(5).optional(),
  bench: Slots(2).optional(),
});
export type LineupInput = z.infer<typeof LineupBody>;

export interface RosterBot {
  botId: string;
  name: string;
  /** Name in Dream Team games: [TAG] + bot name, cut to 24 characters. */
  gameName: string;
  skill: number;
  rarity: ReturnType<typeof botRarity>;
  botClass: string | null;
  skin: string | null;
  face: string | null;
  traits: LibraryBot['traits'];
  price: number;
  value: number;
  /**
   * What the bot counts against a team value cap: the market value; own bots at their skill and
   * values now (they develop between market days); the starter only above a default starter.
   */
  capValue: number;
  starter: boolean;
  dmSlot: number | null;
  mhSlot: number | null;
  bench: number | null;
  stamina: number;
  xp: number;
  level: number;
  /** Trait slots at the bot's level. */
  slots: number;
  /** Trait cards on the bot (oldest first). */
  udtTraits: (TraitOnBot & { id: string; rarity: string })[];
  /** Skill and play-style values with the traits (what the game gets). */
  effective: { skill: number; traits: LibraryBot['traits']; overflow: boolean };
  striking: boolean;
  /** Salary owed (on strike until a market day collects it). */
  salaryDue: number;
  /** Dream Team games this season. */
  games: number;
  /** Monster Hunt focus: -2 hunter, -1 thorough, 0 standard, 1 brisk, 2 sprinter (decision 239). */
  mhFocus: number;
  /** Neuro per stamina point for this bot (thrifty: less, decision 242). */
  restPrice: number;
  /** A bot the manager made: origin, potential (exact from level 5, else a range), points. */
  own: {
    origin: string;
    potential: [number, number];
    points: number;
    spent: number;
    /** The one free renaming is still open. */
    canRename: boolean;
    /** The one breakthrough happened. */
    breakthrough: boolean;
    /** Fully developed for good (from level 5): points have nothing left to buy. */
    maxed: boolean;
    /** A keeper: the season it came from (no salary, no graduation in its first keeper season). */
    keptFrom: number | null;
    /** Prestige (plan P3, decision 262): null while still developing. */
    prestige: OwnPrestige | null;
  } | null;
  /**
   * A bought library bot settling in (decision 269): its games for this team, the games it needs
   * and, once settled, its prestige (2 points, never bought ones or stars). Null for own bots.
   */
  settle: { games: number; need: number; prestige: OwnPrestige | null } | null;
  /** The prestige that plays: an own bot's or a settled bought bot's. */
  prestige: OwnPrestige | null;
  /** A loan (decision 270): the market day it goes back, the fee paid, what buying it costs. */
  loan: { until: string; fee: number; price: number } | null;
  /** Its signature (decision 273): a library bot's for good, an apprentice's for the season. */
  signature: Signature | null;
}

/** An own bot's prestige as the roster shows it (decision 262). */
export interface OwnPrestige {
  stage: PrestigeStage;
  /** Points it can hold (stage cap + stars), points it has (levels + bought), from levels. */
  cap: number;
  points: number;
  fromLevels: number;
  bought: number;
  alloc: PrestigeAlloc;
  spent: number;
  free: number;
  stars: number;
  maxStars: number;
  ascended: boolean;
  /** Why it cannot ascend now (null: it can). */
  ascend: ReturnType<typeof cannotAscend>;
  /** Neuro: the next bought point, resetting its menu, the ascension, the next star (null: not now). */
  prices: {
    point: number | null;
    respec: number | null;
    ascend: number | null;
    star: number | null;
  };
}

/** The prestige points a team holds, its stars and its ascended bots (progressive prices). */
export interface TeamPrestige {
  points: number;
  stars: number;
  ascended: number;
}

/** A bot's stages of past seasons (yearbook marks). */
export interface PrestigeMark {
  season: number;
  stage: PrestigeStage;
  stars: number;
}

export function marksOf(json: string | null | undefined): PrestigeMark[] {
  try {
    const v: unknown = JSON.parse(json ?? '[]');
    return Array.isArray(v) ? (v as PrestigeMark[]) : [];
  } catch {
    return [];
  }
}

/** A stored menu (JSON) as an allocation; anything broken is no point. */
export function parseAlloc(json: string | null | undefined): PrestigeAlloc {
  try {
    return cleanAlloc(JSON.parse(json ?? '{}'), 99);
  } catch {
    return {};
  }
}

/** An own bot at a season's end: can it be kept, and its skill in the next season. */
export interface KeeperCandidate {
  botId: string;
  name: string;
  /** null: a bought bot. */
  origin: string | null;
  skill: number;
  nextSkill: number;
  rarity: ReturnType<typeof botRarity>;
  traits: LibraryBot['traits'];
  level: number;
  potential: [number, number] | null;
  keptFrom: number | null;
  ok: boolean;
  /** Why not: "bought", "nominated", "graduated", "rejected". */
  why: string | null;
}

export interface UdtTeam {
  userId: string;
  name: string;
  tag: string;
  createdAt: string;
  /** Enters open Dream Team tournaments automatically when possible. */
  autoEnter: boolean;
}

/** Neuro per stamina point bought (rest with Neuro, not indexed). */
export const REST_PRICE = DEFAULT_ECONOMY.restPrice;

/** The booking of a bot's training camp session of a day (once per bot and day). */
const campRef = (season: number, day: string, botId: string) => `camp:${season}:${day}:${botId}`;

/**
 * Unreal Dream Team (add-on, settings "udt.enabled"): managers' teams and rosters of a season.
 * The market lives in UdtMarketService, events and rewards come later.
 */
@Injectable()
export class UdtService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(CONFIG) private readonly config: ApiConfig,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(EventLogService) private readonly events: EventLogService,
  ) {}

  /**
   * Website reset: every Dream Team season is gone. Teams, rosters, market, packs, trades,
   * academy, yearbook and hall of fame go; so do the bots the managers made and still own and
   * the AI managers (they come back with new teams while they are switched on). Graduated bots
   * are library bots and stay. The ledger is emptied by the reset itself.
   */
  wipeAll(): { teams: number; bots: number; ai: number } {
    return this.db.transaction((tx) => {
      const teams = tx.select({ u: udtTeams.userId }).from(udtTeams).all().length;
      const own = tx
        .select({ id: bots.id })
        .from(bots)
        .where(isNotNull(bots.udtOwner))
        .all()
        .map((b) => b.id);
      const ai = tx
        .select({ id: udtAi.userId })
        .from(udtAi)
        .all()
        .map((a) => a.id);
      for (const t of [
        udtRoster,
        udtDays,
        udtValues,
        udtTeamDays,
        udtBotDays,
        udtOffers,
        udtBids,
        udtEntries,
        udtDrawLog,
        udtTraits,
        udtPity,
        udtTrades,
        udtBots,
        udtScouts,
        udtBlueprints,
        udtHall,
        udtKeepers,
        udtClub,
        udtAi,
        udtTeams,
      ])
        tx.delete(t).run();
      // The apology notice points to a gift blueprint that is gone now (decision 232).
      tx.delete(userNotices).where(eq(userNotices.kind, 'blueprint-apology')).run();
      if (own.length) tx.delete(bots).where(inArray(bots.id, own)).run();
      tx.update(bots).set({ udtOrigin: null }).run();
      if (ai.length) tx.delete(users).where(inArray(users.id, ai)).run();
      return { teams, bots: own.length, ai: ai.length };
    });
  }

  enabled(): boolean {
    return this.settings.get().udt.enabled;
  }

  /** Throws 403 while the Dream Team is switched off. */
  assertOn(): void {
    if (!this.enabled()) throw forbidden('the Dream Team is switched off');
  }

  /**
   * Throws 409 for a bot of the manager that plays in a seeded or running Dream Team tournament
   * (decision 431): no upgrade of any kind until that one is over - only rest stays open.
   */
  assertNotPlaying(userId: string, botId: string): void {
    if (!playingBots(this.db, this.events, userId).has(botId)) return;
    const name =
      this.db.select({ name: bots.name }).from(bots).where(eq(bots.id, botId)).get()?.name ?? botId;
    throw conflict('{name} plays in a running Dream Team tournament: upgrades after it', { name });
  }

  /** The manager's bots that play in a seeded or running Dream Team tournament. */
  playingBots(userId: string): Set<string> {
    return playingBots(this.db, this.events, userId);
  }

  /** The running season, or 409. */
  /** The running season's number, null out of season. */
  seasonNumber(): number | null {
    return this.seasons.current()?.number ?? null;
  }

  season(): Season {
    const s = this.seasons.current();
    if (!s) throw conflict('no season is running');
    return s;
  }

  /** Today's date in the season time zone. */
  today(): string {
    return today(this.clock.now(), this.config.seasonTimeZone);
  }

  /** Economy index of the latest market day of the season (0.3 before the first). */
  index(season: number): number {
    const d = this.db
      .select()
      .from(udtDays)
      .where(eq(udtDays.season, season))
      .orderBy(desc(udtDays.day))
      .get();
    return d?.economyIndex ?? economyIndex([], undefined);
  }

  /**
   * Market value of a bot: the latest market day's value (else computed at the index), raised by
   * the traits on it.
   */
  value(
    bot: Pick<LibraryBot, 'id' | 'skill' | 'traits'>,
    season: number,
    traits: readonly TraitOnBot[] = this.botTraits(season, bot.id),
  ): number {
    const v = this.db
      .select()
      .from(udtValues)
      .where(eq(udtValues.botId, bot.id))
      .orderBy(desc(udtValues.day))
      .get();
    const plain =
      v?.value ??
      marketValue(baseValue(bot.skill, valueScore(bot.traits)), 1, 1, this.index(season));
    return withTraits(plain, bot, traits);
  }

  /** Traits on the bots of a season: bot id -> trait cards, oldest first. */
  traitsOnBots(season: number): Map<string, (TraitOnBot & { id: string })[]> {
    const out = new Map<string, (TraitOnBot & { id: string })[]>();
    for (const t of this.db
      .select()
      .from(udtTraits)
      .where(and(eq(udtTraits.season, season), isNotNull(udtTraits.botId)))
      .orderBy(asc(udtTraits.assignedAt), asc(udtTraits.id))
      .all())
      out.set(t.botId!, [
        ...(out.get(t.botId!) ?? []),
        { id: t.id, code: t.code as TraitCode, weapon: t.weapon },
      ]);
    return out;
  }

  botTraits(season: number, botId: string): (TraitOnBot & { id: string })[] {
    return this.traitsOnBots(season).get(botId) ?? [];
  }

  /** How many bots a manager made this season (they may have been traded since). */
  madeCount(season: number, userId: string): number {
    return this.db
      .select({ id: udtBots.botId })
      .from(udtBots)
      .where(
        and(
          eq(udtBots.season, season),
          // Keepers were made in an earlier season (they cost no licence now).
          isNull(udtBots.keptFrom),
          or(eq(udtBots.madeBy, userId), and(isNull(udtBots.madeBy), eq(udtBots.userId, userId))),
        ),
      )
      .all().length;
  }

  /** The own bots a manager has this season (starter, talents, apprentices, also traded ones). */
  ownBots(season: number, userId?: string): Map<string, typeof udtBots.$inferSelect> {
    return new Map(
      this.db
        .select()
        .from(udtBots)
        .where(
          userId
            ? and(eq(udtBots.season, season), eq(udtBots.userId, userId))
            : eq(udtBots.season, season),
        )
        .all()
        .map((b) => [b.botId, b]),
    );
  }

  /** User ids of the AI managers (whether they act or not). */
  aiIds(): Set<string> {
    return new Set(
      this.db
        .select({ id: udtAi.userId })
        .from(udtAi)
        .all()
        .map((a) => a.id),
    );
  }

  /** AI managers act (setting). */
  aiOn(): boolean {
    return this.settings.get().udt.aiEnabled;
  }

  /** A bot a manager made (also after a trade): not sold to the market, no salary. */
  isOwnBot(season: number, botId: string): boolean {
    return !!this.db
      .select({ id: udtBots.botId })
      .from(udtBots)
      .where(and(eq(udtBots.season, season), eq(udtBots.botId, botId)))
      .get();
  }

  /** Adds (or with a negative amount spends) scrap; false when there is not enough. */
  addScrap(season: number, userId: string, amount: number): boolean {
    const t = this.db
      .select()
      .from(udtTeams)
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, userId)))
      .get();
    if (!t || t.scrap + amount < 0) return false;
    this.db
      .update(udtTeams)
      .set({ scrap: t.scrap + amount })
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, userId)))
      .run();
    return true;
  }

  /** Destroys the traits on a bot (it leaves the roster): their scrap goes to the manager. */
  scrapBotTraits(season: number, userId: string, botId: string): number {
    const cards = this.db
      .select()
      .from(udtTraits)
      .where(and(eq(udtTraits.season, season), eq(udtTraits.botId, botId)))
      .all();
    if (!cards.length) return 0;
    const scrap = cards.reduce((n, c) => n + SCRAP[traitDef(c.code)?.rarity ?? 'common'], 0);
    this.db
      .delete(udtTraits)
      .where(and(eq(udtTraits.season, season), eq(udtTraits.botId, botId)))
      .run();
    this.addScrap(season, userId, scrap);
    return scrap;
  }

  /**
   * My team for the Dream Team hub: roster and lineup size, tired or striking bots, development
   * points to give (own bots). Null without a team this season.
   */
  hubTeam(userId: string, season: number) {
    const team = this.team(userId, season);
    if (!team) return null;
    const roster = this.db
      .select()
      .from(udtRoster)
      .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
      .all();
    const own = new Map(
      this.db
        .select()
        .from(udtBots)
        .where(and(eq(udtBots.season, season), eq(udtBots.userId, userId)))
        .all()
        .map((b) => [b.botId, b]),
    );
    // Points to give: not those of fully developed bots (decision 256).
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    let points = 0;
    // Prestige points to place (decision 265): free ones of every own bot at its stage.
    let prestige = 0;
    const tiredBelow = this.clubFx(season, userId).tiredBelow;
    for (const r of roster) {
      const b = own.get(r.botId);
      const bot = lib.get(r.botId);
      // A settled bought bot's free points count too (decision 274).
      if (!b && !r.loanUntil)
        prestige += settleView(r.settleGames, r.prestigeJson)?.prestige?.free ?? 0;
      if (!b || !bot) continue;
      const level = levelOf(r.xp);
      const values = bot.traits ?? {};
      const maxed = fullyDeveloped({
        level,
        skill: bot.skill,
        potential: b.potential,
        breakthrough: b.breakthrough,
        values,
      });
      const left = Math.max(0, developPoints(level, b.pointsSpent));
      prestige += ownPrestige(b, level, bot.skill, maxed, left)?.free ?? 0;
      if (!maxed) points += left;
    }
    return {
      name: team.name,
      tag: team.tag,
      bots: roster.length,
      lineup: roster.filter((r) => r.dmSlot !== null).length,
      tired: roster.filter((r) => r.stamina < tiredBelow).length,
      striking: roster.filter((r) => r.striking).length,
      points,
      prestige,
      /** The trophy room's crest (decision 268: next to the name in the hub). */
      crest: this.crestOf(season, userId),
    };
  }

  /**
   * The first steps of a manager new this season (decision 312): a cup entered (not a league
   * game), a bot bought or loaned on the market, a box opened. Null for managers who had a team
   * in an earlier season - they know the way.
   */
  hubOnboarding(userId: string, season: number) {
    const earlier = this.db
      .select({ season: udtTeams.season })
      .from(udtTeams)
      .where(and(eq(udtTeams.userId, userId), sql`${udtTeams.season} < ${season}`))
      .get();
    if (earlier) return null;
    const cup = this.db
      .select({ json: tournaments.udtJson })
      .from(udtEntries)
      .innerJoin(tournaments, eq(tournaments.id, udtEntries.tournamentId))
      .where(and(eq(udtEntries.userId, userId), eq(tournaments.udtSeason, season)))
      .all()
      .some((r) => !r.json?.includes('"league":{'));
    const market = !!this.db
      .select({ id: neuroLedger.id })
      .from(neuroLedger)
      .where(
        and(
          eq(neuroLedger.season, season),
          eq(neuroLedger.userId, userId),
          inArray(neuroLedger.kind, ['udt_purchase', 'udt_loan']),
        ),
      )
      .get();
    const opened =
      this.db
        .select({ n: sql<number>`coalesce(sum(${udtPity.opened}), 0)` })
        .from(udtPity)
        .where(and(eq(udtPity.season, season), eq(udtPity.userId, userId)))
        .get()?.n ?? 0;
    return { cup, market, pack: opened > 0 };
  }

  /** The server's time (test mode: with its offset), for "soon" in the hub. */
  nowIso(): string {
    return new Date(this.clock.now()).toISOString();
  }

  /** Library ids of a manager's own bots (starter, academy, blueprints; moderation, 283). */
  ownBotIds(userId: string): string[] {
    return this.bots
      .list()
      .filter((b) => b.udtOwner === userId)
      .map((b) => b.id);
  }

  team(userId: string, season: number): UdtTeam | null {
    const t = this.db
      .select()
      .from(udtTeams)
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, userId)))
      .get();
    return t
      ? {
          userId: t.userId,
          name: t.name,
          tag: t.tag,
          createdAt: t.createdAt,
          autoEnter: t.autoEnter,
        }
      : null;
  }

  /** The managers (humans) whose switch "enter automatically" is on this season. */
  autoEntrants(season: number): string[] {
    const ai = this.aiIds();
    return this.db
      .select({ u: udtTeams.userId })
      .from(udtTeams)
      .where(and(eq(udtTeams.season, season), eq(udtTeams.autoEnter, true)))
      .all()
      .map((r) => r.u)
      .filter((u) => !ai.has(u));
  }

  setAutoEnter(user: User, on: boolean): UdtTeam {
    this.assertOn();
    const season = this.season().number;
    if (!this.team(user.id, season)) throw conflict('found your team first');
    this.db
      .update(udtTeams)
      .set({ autoEnter: on })
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, user.id)))
      .run();
    return this.team(user.id, season)!;
  }

  /** A roster bot's Monster Hunt focus (decision 239); counts from the next draw. */
  setMhFocus(user: User, botId: string, focus: number) {
    this.assertOn();
    const season = this.season().number;
    const where = and(
      eq(udtRoster.season, season),
      eq(udtRoster.botId, botId),
      eq(udtRoster.userId, user.id),
    );
    if (!this.db.select().from(udtRoster).where(where).get()) throw notFound('bot in your roster');
    this.db
      .update(udtRoster)
      .set({ mhFocus: Math.max(-2, Math.min(2, Math.round(focus))) })
      .where(where)
      .run();
    return this.view(user);
  }

  /** Buys stamina for a bot of the roster: REST_PRICE Neuro per point, up to 100. */
  rest(user: User, botId: string, points: number) {
    this.assertOn();
    const season = this.season().number;
    const r = this.db
      .select()
      .from(udtRoster)
      .where(
        and(
          eq(udtRoster.season, season),
          eq(udtRoster.botId, botId),
          eq(udtRoster.userId, user.id),
        ),
      )
      .get();
    if (!r) throw notFound('bot in your roster');
    const n = Math.min(Math.round(points), 100 - r.stamina);
    if (n <= 0) throw conflict('the bot is fully rested');
    // Thrifty (decision 242): this bot rests for less.
    // Thrifty and the physio (decision 264).
    const price =
      REST_PRICE *
      managerEffects(this.botTraits(season, botId)).restPrice *
      this.clubFx(season, user.id).rest;
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_rest',
      amount: Math.round(n * price),
      ref: `rest:${season}:${botId}:${this.clock.now()}`,
      meta: { botId, points: n },
    });
    this.db
      .update(udtRoster)
      .set({ stamina: r.stamina + n })
      .where(and(eq(udtRoster.season, season), eq(udtRoster.botId, botId)))
      .run();
    logStamina(this.db, [
      {
        season,
        userId: user.id,
        botId,
        at: new Date(this.clock.now()).toISOString(),
        delta: n,
        after: r.stamina + n,
        reason: 'rest',
      },
    ]);
    return this.view(user);
  }

  /**
   * Training camp (decision 254): experience for a roster bot (a training champion learns
   * more) for Neuro at the damped index, once per bot and day.
   */
  camp(user: User, botId: string) {
    this.assertOn();
    const season = this.season().number;
    const r = this.db
      .select()
      .from(udtRoster)
      .where(
        and(
          eq(udtRoster.season, season),
          eq(udtRoster.botId, botId),
          eq(udtRoster.userId, user.id),
        ),
      )
      .get();
    if (!r) throw notFound('bot in your roster');
    this.assertNotPlaying(user.id, botId);
    const ref = campRef(season, this.today(), botId);
    if (this.ledger.has(ref)) throw conflict('the bot was in the training camp today');
    const xp = Math.round(
      DEFAULT_ECONOMY.camp.xp *
        managerEffects(this.botTraits(season, botId)).xp *
        this.clubFx(season, user.id).xp *
        (this.talentLearners(season, user.id).has(botId) ? TALENT_XP : 1),
    );
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_camp',
      amount: campPrice(this.index(season)),
      ref,
      meta: { botId, xp },
    });
    this.db
      .update(udtRoster)
      .set({ xp: r.xp + xp })
      .where(and(eq(udtRoster.season, season), eq(udtRoster.botId, botId)))
      .run();
    this.grantAnlagen(season, user.id);
    return this.view(user);
  }

  /** The roster bots that were in the training camp today. */
  private campedToday(season: number, botIds: readonly string[]): string[] {
    const day = this.today();
    return botIds.filter((id) => this.ledger.has(campRef(season, day, id)));
  }

  teams(season: number): UdtTeam[] {
    return this.db
      .select()
      .from(udtTeams)
      .where(eq(udtTeams.season, season))
      .all()
      .map((t) => ({
        userId: t.userId,
        name: t.name,
        tag: t.tag,
        createdAt: t.createdAt,
        autoEnter: t.autoEnter,
      }));
  }

  /** Bots owned this season: bot id -> manager. */
  owners(season: number): Map<string, string> {
    return new Map(
      this.db
        .select({ botId: udtRoster.botId, userId: udtRoster.userId })
        .from(udtRoster)
        .where(eq(udtRoster.season, season))
        .all()
        .map((r) => [r.botId, r.userId]),
    );
  }

  roster(userId: string, season: number): RosterBot[] {
    const team = this.team(userId, season);
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    const onBots = this.traitsOnBots(season);
    const own = this.ownBots(season, userId);
    const sigs = this.signatures();
    const index = this.index(season);
    const club = this.clubFx(season, userId);
    const plainValue = (skill: number, traits: LibraryBot['traits'] = {}) =>
      marketValue(baseValue(skill, valueScore(traits)), 1, 1, index);
    const starterBase = plainValue(STARTER_SKILL);
    const rows = this.db
      .select()
      .from(udtRoster)
      .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
      .all();
    const here = new Set(rows.map((r) => r.botId));
    /** An apprentice's mentor: its name and whether it is in this roster (faster XP). */
    const mentorOf = (id: string | null | undefined) =>
      id ? { botId: id, name: lib.get(id)?.name ?? '?', here: here.has(id) } : null;
    const list: RosterBot[] = rows
      .flatMap((r) => {
        const b = lib.get(r.botId);
        if (!b) return [];
        const level = levelOf(r.xp);
        const slots = traitSlots(level);
        const cards = (onBots.get(b.id) ?? []).slice(0, slots);
        const eff = effectiveValues(b.skill, b.traits ?? {}, cards);
        const ov = ownView(
          own.get(b.id),
          level,
          b.skill,
          b.traits ?? {},
          mentorOf,
          cards.some((c) => c.code === 'claudius'),
        );
        // A bought bot settles in (decision 269); its prestige then counts like an own bot's.
        // A loaned bot does not settle in (decision 270).
        const settle =
          own.has(b.id) || r.loanUntil ? null : settleView(r.settleGames, r.prestigeJson);
        const prestige = ov?.prestige ?? settle?.prestige ?? null;
        // A library bot's signature, or an apprentice's inherited one (decision 273).
        const signature = own.has(b.id)
          ? parseSignature(own.get(b.id)!.signatureJson)
          : (sigs.get(b.id) ?? null);
        return [
          {
            botId: b.id,
            name: b.name,
            gameName: gameName(team?.tag ?? '', b.name),
            skill: b.skill,
            rarity: botRarity(b.skill),
            botClass: b.botClass,
            skin: b.skin,
            face: b.face,
            traits: b.traits,
            price: r.price,
            value: r.starter ? 0 : this.value(b, season, cards),
            // Prestige points set count too (decision 269: +4 % each).
            capValue: prestigeCapValue(
              !own.has(b.id)
                ? this.value(b, season, cards)
                : r.starter
                  ? Math.max(0, withTraits(plainValue(b.skill, b.traits), b, cards) - starterBase)
                  : withTraits(plainValue(b.skill, b.traits), b, cards),
              prestige?.spent ?? 0,
            ),
            starter: r.starter,
            dmSlot: r.dmSlot,
            mhSlot: r.mhSlot,
            bench: r.bench,
            stamina: r.stamina,
            xp: r.xp,
            level,
            slots,
            udtTraits: cards.map((c) => ({ ...c, rarity: traitDef(c.code)?.rarity ?? 'common' })),
            effective: { skill: eff.skill, traits: eff.values, overflow: eff.overflow },
            striking: r.striking,
            salaryDue: r.salaryDue,
            games: r.games,
            mhFocus: r.mhFocus,
            restPrice: REST_PRICE * managerEffects(cards).restPrice * club.rest,
            own: ov,
            settle,
            prestige,
            loan: r.loanUntil
              ? {
                  until: r.loanUntil,
                  fee: r.loanFee,
                  // Buying it now: today's buy price less the fee paid (as the market charges).
                  price: Math.max(0, buyPrice(this.value(b, season, []), b.skill) - r.loanFee),
                }
              : null,
            signature,
          },
        ];
      })
      .sort((a, b) => (a.dmSlot ?? 9) - (b.dmSlot ?? 9) || b.skill - a.skill);
    // Prices of prestige follow what the whole team holds.
    const tp = teamPrestige(list.map((x) => x.own?.prestige));
    for (const x of list)
      if (x.prestige) {
        x.prestige = withPrestigePrices(x.prestige, tp, index);
        if (x.own?.prestige) x.own.prestige = x.prestige;
        if (x.settle?.prestige) x.settle.prestige = x.prestige;
      }
    return list;
  }

  /** The Dream Team page of a manager. */
  /** The models, skins, faces and voices a manager can choose (stock and the synced servers). */
  looks() {
    this.assertOn();
    const a = this.bots.assets();
    return {
      botClasses: a.botClasses,
      skins: a.skins,
      faces: a.faces,
      voices: a.voices,
      packages: a.packages,
      /** Per model its skins, faces and voices (UT's setup rules, decision 172). */
      models: a.models,
    };
  }

  /** The manager changes model, skin, face, voice and chat lines of an own bot (never its values). */
  editBot(user: User, botId: string, body: BotLook): LibraryBot {
    this.assertOn();
    const b = this.bots.get(botId);
    if (!b || b.udtOwner !== user.id)
      throw forbidden('only your own bots (starter, academy, blueprint) can be changed');
    // What changes must fit the model; an older look that does not fit stays until it is changed.
    this.bots.assertLook(
      {
        botClass: body.botClass ?? b.botClass,
        skin: body.skin ?? b.skin,
        face: body.face ?? b.face,
        voice: body.voice ?? b.traits.voice,
      },
      { botClass: b.botClass, skin: b.skin, face: b.face, voice: b.traits.voice },
    );
    const traits = body.voice !== undefined ? { traits: { ...b.traits, voice: body.voice } } : {};
    return this.bots.update(b.id, { ...lookFields(body), ...traits });
  }

  /**
   * Renames an own bot of the season once, free (the look and lines can change any time, the
   * name only this once). Its game name keeps the team's tag in front.
   */
  rename(user: User, botId: string, name: string): LibraryBot {
    this.assertOn();
    const season = this.season().number;
    const own = this.db
      .select()
      .from(udtBots)
      .where(and(eq(udtBots.botId, botId), eq(udtBots.season, season)))
      .get();
    const b = this.bots.get(botId);
    if (!own || !b || own.userId !== user.id || b.udtOwner !== user.id)
      throw forbidden('only your own bots (starter, academy, blueprint) can be changed');
    if (own.renamed) throw conflict('the bot was renamed already (once per bot)');
    if (own.status !== 'own') throw conflict('the bot is {status}', { status: own.status });
    if (b.name === name) throw badRequest('that is its name already');
    if (this.bots.list().some((x) => x.id !== botId && x.name.toLowerCase() === name.toLowerCase()))
      throw conflict('a bot is called {name} already', { name });
    const tag = this.team(user.id, season)?.tag ?? '';
    if (gameName(tag, name).length < `${tag}${name}`.length)
      throw badRequest('{tag}{name} is too long for the game', { tag, name });
    const updated = this.bots.update(botId, { name });
    this.db.update(udtBots).set({ renamed: true }).where(eq(udtBots.botId, botId)).run();
    return updated;
  }

  view(user: User) {
    const enabled = this.enabled();
    const season = this.seasons.current();
    if (!enabled || !season)
      return { enabled, season: season?.number ?? null, team: null, roster: [], index: 0.3 };
    const team = this.team(user.id, season.number);
    // First: a talent's hidden trait that came free shows in this very view (decision 267).
    if (team) this.grantAnlagen(season.number, user.id);
    // Bots in a seeded or running Dream Team tournament: no upgrade until it ends (430, 431).
    const playing = team ? playingBots(this.db, this.events, user.id) : new Set<string>();
    const roster = team
      ? this.roster(user.id, season.number).map((r) => ({ ...r, playing: playing.has(r.botId) }))
      : [];
    return {
      enabled,
      // Founding again: last season's name and tag, and the keepers that come along.
      lastTeam: team ? null : this.team(user.id, season.number - 1),
      keepers: team
        ? []
        : this.keepersFor(user.id, season.number).map((c) => ({
            botId: c.botId,
            name: c.name,
            skill: c.skill,
            nextSkill: c.nextSkill,
          })),
      season: season.number,
      today: this.today(),
      index: this.index(season.number),
      team,
      roster,
      /** Training camp (decision 254): price, experience and the bots trained today. */
      camp: {
        price: campPrice(this.index(season.number)),
        xp: DEFAULT_ECONOMY.camp.xp,
        done: this.campedToday(
          season.number,
          roster.map((r) => r.botId),
        ),
      },
      /** Club upgrades of this season (decision 264): bought or their price. */
      club: this.clubView(user.id, season.number),
      /** The trophy room's crest (decision 266; null without the room). */
      crest: team ? this.crestOf(season.number, user.id) : null,
      /** Neuro put into the club house this season (decision 268). */
      clubSpent: team ? this.clubSpent(season.number, user.id) : 0,
      /** The roster's places, the boarding school's 8th among them (decision 442). */
      places: team ? this.rosterPlaces(user.id, season.number, roster) : null,
      wallet: this.ledger.spendable(user.id),
      starterBudget: this.settings.get().udt.starterBudget,
      starterExtra: this.settings.get().udt.starterExtra,
    };
  }

  /** Library bots' signatures for good (decision 273). */
  signatures(): Map<string, Signature> {
    const out = new Map<string, Signature>();
    for (const r of this.db.select().from(udtSignatures).all()) {
      const s = parseSignature(r.signatureJson);
      if (s) out.set(r.botId, s);
    }
    return out;
  }

  /** Neuro a manager paid for club buildings in a season. */
  private clubSpent(season: number, userId: string): number {
    const r = this.db
      .select({ n: sql<number>`coalesce(-sum(${neuroLedger.amount}), 0)` })
      .from(neuroLedger)
      .where(
        and(
          eq(neuroLedger.season, season),
          eq(neuroLedger.userId, userId),
          eq(neuroLedger.kind, 'udt_club'),
        ),
      )
      .get();
    return Number(r?.n ?? 0);
  }

  /** A manager's club buildings of a season and their levels (decisions 264, 266). */
  clubLevels(season: number, userId: string): ClubLevels {
    return Object.fromEntries(
      this.db
        .select({ kind: udtClub.kind, level: udtClub.level })
        .from(udtClub)
        .where(and(eq(udtClub.season, season), eq(udtClub.userId, userId)))
        .all()
        .map((r) => [r.kind, r.level]),
    ) as ClubLevels;
  }

  /** The effects of a manager's club buildings this season. */
  clubFx(season: number, userId: string): ClubEffects {
    return clubEffects(this.clubLevels(season, userId));
  }

  private clubView(userId: string, season: number) {
    const rows = new Map(
      this.db
        .select()
        .from(udtClub)
        .where(and(eq(udtClub.season, season), eq(udtClub.userId, userId)))
        .all()
        .map((r) => [r.kind, r]),
    );
    const index = this.index(season);
    return CLUB_UPGRADES.map((kind) => {
      const level = rows.get(kind)?.level ?? 0;
      return {
        kind,
        level,
        max: clubMaxLevel(kind),
        /** The next level's price (null: at the top). */
        price: clubUpgradePrice(kind, level, index),
        /** The fan shop: Neuro it brought in this season. */
        earned: rows.get(kind)?.earned ?? 0,
      };
    });
  }

  /** Builds the next level of a club building for the rest of the season. */
  buyClubUpgrade(user: User, kind: ClubUpgrade) {
    this.assertOn();
    const season = this.season().number;
    if (!this.team(user.id, season)) throw conflict('found your team first');
    const level = this.clubLevels(season, user.id)[kind] ?? 0;
    const price = clubUpgradePrice(kind, level, this.index(season));
    if (price === null) throw conflict('the club has this upgrade at its top level');
    this.ledger.charge({
      userId: user.id,
      kind: 'udt_club',
      amount: price,
      ref: `club:${season}:${user.id}:${kind}:${level + 1}`,
      meta: { kind, level: level + 1 },
    });
    const now = new Date(this.clock.now()).toISOString();
    this.db
      .insert(udtClub)
      .values({ season, userId: user.id, kind, boughtAt: now, level: level + 1 })
      .onConflictDoUpdate({
        target: [udtClub.season, udtClub.userId, udtClub.kind],
        set: { level: level + 1, boughtAt: now },
      })
      .run();
    return this.view(user);
  }

  /**
   * Whether one more bot fits the roster: 7 places, the boarding school (decision 266) an 8th
   * for own bots below level 10 - `young`: the new bot is one (a talent, a blueprint build).
   */
  rosterHasRoom(
    userId: string,
    season: number,
    young: boolean,
    roster: readonly RosterBot[] = this.roster(userId, season),
  ): boolean {
    if (roster.length < ROSTER_PLACES) return true;
    if (roster.length > ROSTER_PLACES || !this.clubFx(season, userId).boarding) return false;
    return young || roster.some((r) => r.own && r.level < BOARDING_BELOW_LEVEL);
  }

  /**
   * The roster's places for My team (decision 442): 7, with the boarding school 8. While the 8th
   * is free, `eighth` says who may take it: any bot once an own bot below level 10 is in the
   * roster, else only such a bot (a talent, a blueprint build). Null without the school or with
   * the place taken.
   */
  rosterPlaces(
    userId: string,
    season: number,
    roster: readonly RosterBot[] = this.roster(userId, season),
  ): { max: number; eighth: 'any' | 'young' | null } {
    if (!this.clubFx(season, userId).boarding) return { max: ROSTER_PLACES, eighth: null };
    const young = roster.some((r) => r.own && r.level < BOARDING_BELOW_LEVEL);
    return {
      max: ROSTER_PLACES + 1,
      eighth: roster.length > ROSTER_PLACES ? null : young ? 'any' : 'young',
    };
  }

  /** The roster's places now: 7, an 8th with the boarding school while a young own bot is in it. */
  rosterMax(userId: string, season: number, roster = this.roster(userId, season)): number {
    return this.clubFx(season, userId).boarding &&
      roster.some((r) => r.own && r.level < BOARDING_BELOW_LEVEL)
      ? ROSTER_PLACES + 1
      : ROSTER_PLACES;
  }

  /**
   * The roster's places after a trade (`out` leaves, `inIds` come from the partner): 7, an 8th
   * with the boarding school while an own bot below level 10 is in it afterwards.
   */
  rosterCap(
    userId: string,
    season: number,
    out: readonly string[],
    inIds: readonly string[],
  ): number {
    if (!this.clubFx(season, userId).boarding) return ROSTER_PLACES;
    const young = (r: RosterBot) => !!r.own && r.level < BOARDING_BELOW_LEVEL;
    const mine = this.roster(userId, season).filter((r) => !out.includes(r.botId));
    const owner = this.owners(season);
    const theirs = inIds.flatMap((id) => {
      const u = owner.get(id);
      return u ? this.roster(u, season).filter((r) => r.botId === id) : [];
    });
    return [...mine, ...theirs].some(young) ? ROSTER_PLACES + 1 : ROSTER_PLACES;
  }

  /**
   * The fan shop (decision 266): pays a share × index for a home league game or a cup win while
   * the club has it; books it once per `ref` and counts it in the shop's takings.
   */
  fanshopPay(season: number, userId: string, what: 'home' | 'cupWin', ref: string): void {
    if (!this.clubFx(season, userId).fanshop) return;
    const amount = Math.round((FANSHOP_PAYS[what] * this.index(season)) / 10) * 10;
    this.db.transaction(() => {
      if (!this.ledger.book({ season, userId, kind: 'udt_fanshop', amount, ref, meta: { what } }))
        return;
      this.db
        .update(udtClub)
        .set({ earned: sql`${udtClub.earned} + ${amount}` })
        .where(
          and(eq(udtClub.season, season), eq(udtClub.userId, userId), eq(udtClub.kind, 'fanshop')),
        )
        .run();
    });
  }

  /**
   * Talents still below their potential (decision 267): they learn `TALENT_XP` faster - bots the
   * team scouted (origin "academy").
   */
  talentLearners(season: number, userId: string): Set<string> {
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    return new Set(
      [...this.ownBots(season, userId).values()]
        .filter(
          (b) =>
            b.origin === 'academy' &&
            b.status === 'own' &&
            Math.round(lib.get(b.botId)?.skill ?? 7) < b.potential,
        )
        .map((b) => b.botId),
    );
  }

  /**
   * A talent's hidden trait comes free at level 10 (decision 267): into the inventory, once.
   * Returns the codes that came free.
   */
  grantAnlagen(season: number, userId: string): string[] {
    const out: string[] = [];
    const xp = new Map(
      this.db
        .select({ botId: udtRoster.botId, xp: udtRoster.xp })
        .from(udtRoster)
        .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
        .all()
        .map((r) => [r.botId, r.xp]),
    );
    const now = new Date(this.clock.now()).toISOString();
    for (const b of this.ownBots(season, userId).values()) {
      if (!b.anlage || b.anlageAt || levelOf(xp.get(b.botId) ?? 0) < ANLAGE_LEVEL) continue;
      const code = b.anlage;
      // A trait already in the inventory becomes scrap, as from a pack (no twice).
      const held = this.db
        .select({ id: udtTraits.id })
        .from(udtTraits)
        .where(
          and(
            eq(udtTraits.season, season),
            eq(udtTraits.userId, userId),
            eq(udtTraits.code, code),
            isNull(udtTraits.botId),
          ),
        )
        .get();
      const done = this.db.transaction((tx) => {
        const r = tx
          .update(udtBots)
          .set({ anlageAt: now, anlageNews: held ? 2 : 1 })
          .where(and(eq(udtBots.botId, b.botId), isNull(udtBots.anlageAt)))
          .run();
        if (r.changes !== 1) return false;
        if (held) return true;
        tx.insert(udtTraits)
          .values({
            id: `t${randomId(12)}`,
            season,
            userId,
            code,
            botId: null,
            source: 'talent',
            createdAt: now,
          })
          .run();
        return true;
      });
      if (!done) continue;
      if (held) this.addScrap(season, userId, SCRAP[traitDef(code)?.rarity ?? 'common']);
      out.push(code);
    }
    return out;
  }

  /**
   * Hidden traits that came free since the manager last looked (decision 268; after games, the
   * camp or on a page): told once, on the Dream Team page.
   */
  takeAnlageNews(season: number, userId: string): { code: string; scrap: boolean }[] {
    const news = [...this.ownBots(season, userId).values()].filter(
      (b) => b.anlage && b.anlageNews > 0,
    );
    if (!news.length) return [];
    this.db
      .update(udtBots)
      .set({ anlageNews: 0 })
      .where(
        and(
          eq(udtBots.season, season),
          eq(udtBots.userId, userId),
          inArray(
            udtBots.botId,
            news.map((b) => b.botId),
          ),
        ),
      )
      .run();
    return news.map((b) => ({ code: b.anlage!, scrap: b.anlageNews === 2 }));
  }

  /** The trophy room's crest (shape and colour; decision 266). */
  setCrest(user: User, crest: Crest) {
    this.assertOn();
    const season = this.season().number;
    if (!this.team(user.id, season)) throw conflict('found your team first');
    if (!this.clubFx(season, user.id).trophy) throw conflict('the crest needs the trophy room');
    this.db
      .update(udtTeams)
      .set({ crestJson: JSON.stringify(crest) })
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, user.id)))
      .run();
    return this.view(user);
  }

  /**
   * The trophy wall (decision 266): cup wins per season (first places of Dream Team cups), the
   * stages of the team's own bots this season and the marks of past ones (keepers). League
   * titles come from the league history (the page adds them).
   */
  trophies(userId: string) {
    const season = this.season().number;
    const cups = new Map<number, number>();
    for (const e of this.db
      .select()
      .from(neuroLedger)
      .where(and(eq(neuroLedger.userId, userId), eq(neuroLedger.kind, 'udt_place')))
      .all()) {
      const meta = e.metaJson ? (JSON.parse(e.metaJson) as { place?: number }) : {};
      if (meta.place === 1) cups.set(e.season, (cups.get(e.season) ?? 0) + 1);
    }
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    const stages: { season: number; botId: string; name: string; stage: string; stars: number }[] =
      [];
    for (const r of this.roster(userId, season))
      if (r.own?.prestige)
        stages.push({
          season,
          botId: r.botId,
          name: r.name,
          stage: r.own.prestige.stage,
          stars: r.own.prestige.stars,
        });
    for (const b of this.db.select().from(udtBots).where(eq(udtBots.userId, userId)).all())
      for (const m of marksOf(b.marksJson))
        stages.push({
          season: m.season,
          botId: b.botId,
          name: lib.get(b.botId)?.name ?? '?',
          stage: m.stage,
          stars: m.stars,
        });
    return {
      crest: this.crestOf(season, userId),
      trophyRoom: this.clubFx(season, userId).trophy,
      cups: [...cups].map(([s, n]) => ({ season: s, wins: n })).sort((a, b) => b.season - a.season),
      stages: stages.sort((a, b) => b.season - a.season || b.stars - a.stars),
    };
  }

  /** A team's crest while its trophy room stands (null otherwise). */
  crestOf(season: number, userId: string): Crest | null {
    if (!this.clubFx(season, userId).trophy) return null;
    const t = this.db
      .select({ c: udtTeams.crestJson })
      .from(udtTeams)
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, userId)))
      .get();
    // Until the manager picks one: the first shape and colour (decision 268).
    const first: Crest = { shape: CREST_SHAPES[0], color: CREST_COLORS[0] };
    try {
      return t?.c ? (JSON.parse(t.c) as Crest) : first;
    } catch {
      return first;
    }
  }

  /** The manager's bookings of the running season. */
  ledgerOf(userId: string) {
    return this.ledger.entries(userId, this.season().number, 50);
  }

  /** Founds the manager's team of the season with its starter bot (made by the manager). */
  createTeam(user: User, body: TeamInput): UdtTeam {
    this.assertOn();
    const season = this.season();
    if (this.team(user.id, season.number)) throw conflict('you have a team this season');
    const nameKey = body.name.toLowerCase();
    const tagKey = body.tag.toLowerCase();
    const others = this.teams(season.number);
    if (others.some((t) => t.name.toLowerCase() === nameKey))
      throw conflict('the team name {name} is taken', { name: body.name });
    if (others.some((t) => t.tag.toLowerCase() === tagKey))
      throw conflict('the tag {tag} is taken', { tag: body.tag });
    if (gameName(body.tag, body.starter.name).length < `${body.tag}${body.starter.name}`.length)
      throw badRequest(
        'tag and bot name are too long for the game: {tag}{name} (at most {chars})',
        { tag: body.tag, name: body.starter.name, chars: GAME_NAME_CHARS },
      );
    const cfg = this.settings.get().udt;
    const budget = cfg.starterBudget + cfg.starterExtra;
    const skill = body.starter.skill ?? STARTER_SKILL;
    if (skill !== STARTER_SKILL)
      throw badRequest('the starter bot has skill {skill}', { skill: STARTER_SKILL });
    const cost = Math.round(baseValue(skill, valueScore(body.starter.traits)));
    if (cost > budget)
      throw badRequest('the starter bot costs {cost} of {budget} points: lower the values', {
        cost,
        budget,
      });
    this.bots.assertLook({
      botClass: body.starter.botClass,
      skin: body.starter.skin,
      face: body.starter.face,
      voice: body.starter.traits?.voice,
    });
    // One transaction: a team without its starter or keepers could not be founded again.
    this.db.transaction(() => {
      const bot = this.bots.create({
        name: body.starter.name,
        skill,
        ...(body.starter.botClass ? { botClass: body.starter.botClass } : {}),
        ...(body.starter.skin ? { skin: body.starter.skin } : {}),
        ...(body.starter.face ? { face: body.starter.face } : {}),
        ...(body.starter.traits ? { traits: body.starter.traits } : {}),
        ...(body.starter.personality ? { personality: body.starter.personality } : {}),
        active: false,
      });
      this.db
        .update(bots)
        .set({ udtOwner: user.id, udtOrigin: 'starter' })
        .where(eq(bots.id, bot.id))
        .run();
      const now = new Date(this.clock.now()).toISOString();
      this.db
        .insert(udtTeams)
        .values({
          season: season.number,
          userId: user.id,
          name: body.name,
          nameKey,
          tag: body.tag,
          tagKey,
          createdAt: now,
        })
        .run();
      this.db
        .insert(udtRoster)
        .values({
          season: season.number,
          botId: bot.id,
          userId: user.id,
          price: 0,
          acquiredAt: now,
          starter: true,
          dmSlot: 1,
          mhSlot: 1,
        })
        .run();
      this.db
        .insert(udtBots)
        .values({
          botId: bot.id,
          season: season.number,
          userId: user.id,
          madeBy: user.id,
          origin: 'starter',
          potential: starterPotential(skill),
          ...windowOf(drawPotentialWindow(starterPotential(skill), skill, [skill, 7], Math.random)),
          createdAt: now,
        })
        .run();
      this.takeKeepers(user.id, season.number, this.aiIds().has(user.id), now);
    });
    for (const fn of this.foundedHooks)
      try {
        fn(user.id, season.number);
      } catch {
        // the league logs its own problems
      }
    return this.team(user.id, season.number)!;
  }

  /** Called after a team was founded (the league lets a late manager take over an AI club). */
  onFounded(fn: (userId: string, season: number) => void): void {
    this.foundedHooks.push(fn);
  }
  private readonly foundedHooks: ((userId: string, season: number) => void)[] = [];

  /**
   * The roster bots of a manager's season that could be kept for the next one (L-E7): own bots
   * (starter, talents, apprentices, blueprint bots, also traded ones) that are not nominated;
   * bought bots go back to the market. With their skill in the next season.
   */
  keeperCandidates(userId: string, season: number): KeeperCandidate[] {
    const own = this.ownBots(season, userId);
    const loss = this.settings.get().udt.keepers.skillLoss;
    return this.roster(userId, season).map((r) => {
      const o = own.get(r.botId);
      const why = !o ? 'bought' : o.status !== 'own' ? o.status : null;
      return {
        botId: r.botId,
        name: r.name,
        origin: o?.origin ?? null,
        skill: r.skill,
        // Dynasty (decision 242) and a scouted talent (youth keeper, decision 267): no loss.
        nextSkill:
          managerEffects(r.udtTraits).keepsSkill || o?.origin === 'academy'
            ? r.skill
            : keeperSkill(r.skill, loss),
        rarity: r.rarity,
        traits: r.traits,
        level: r.level,
        potential: r.own?.potential ?? null,
        keptFrom: o?.keptFrom ?? null,
        ok: !why,
        why,
      };
    });
  }

  /** The keepers chosen at the end of the season before `season` that still wait to come over. */
  keepersFor(userId: string, season: number): KeeperCandidate[] {
    const picked = new Set(
      this.db
        .select({ id: udtKeepers.botId })
        .from(udtKeepers)
        .where(
          and(
            eq(udtKeepers.season, season - 1),
            eq(udtKeepers.userId, userId),
            isNull(udtKeepers.appliedAt),
          ),
        )
        .all()
        .map((k) => k.id),
    );
    if (!picked.size) return [];
    return this.keeperCandidates(userId, season - 1).filter((c) => c.ok && picked.has(c.botId));
  }

  /**
   * Founding a team in `season`: the keepers chosen at the end of the season before come over
   * (AI managers keep their strongest own bots by themselves). Skill down by the setting (not
   * below Skilled), potential, values, look and name stay; traits (cards of the old season),
   * experience and spent points start anew; they play for free (no salary) but count against
   * the team value caps like every own bot. Returns the bot ids.
   */
  private takeKeepers(userId: string, season: number, auto: boolean, now: string): string[] {
    const cfg = this.settings.get().udt.keepers;
    const from = season - 1;
    if (from < 1 || cfg.max <= 0) return [];
    let picks = this.keepersFor(userId, season);
    if (!picks.length && auto) {
      picks = this.keeperCandidates(userId, from)
        .filter((c) => c.ok)
        .sort(
          (a, b) =>
            botStrength(b.skill, valueScore(b.traits)) - botStrength(a.skill, valueScore(a.traits)),
        )
        .slice(0, cfg.max);
      for (const c of picks)
        this.db
          .insert(udtKeepers)
          .values({ season: from, userId, botId: c.botId, chosenAt: now })
          .onConflictDoNothing()
          .run();
    }
    const kept: string[] = [];
    this.db.transaction((tx) => {
      for (const c of picks.slice(0, cfg.max)) {
        const b = tx.select().from(udtBots).where(eq(udtBots.botId, c.botId)).get();
        if (!b || b.season !== from || b.userId !== userId || b.status !== 'own') continue;
        // A potential the roster showed exactly (level 5) stays known.
        const known = c.level >= 5;
        tx.update(bots).set({ skill: c.nextSkill }).where(eq(bots.id, c.botId)).run();
        // Prestige ends with the season (decision 262); its stage stays as a mark.
        const stage = prestigeStage({
          skill: c.skill,
          potential: b.potential,
          ascended: b.ascended,
          level: c.level,
        });
        tx.update(udtBots)
          .set({
            season,
            keptFrom: from,
            pointsSpent: 0,
            ...(known ? windowOf([b.potential, b.potential]) : {}),
            prestigeJson: '{}',
            prestigeBought: 0,
            stars: 0,
            ascended: false,
            ...(stage
              ? {
                  marksJson: JSON.stringify([
                    ...marksOf(b.marksJson),
                    { season: from, stage, stars: b.stars },
                  ]),
                }
              : {}),
          })
          .where(eq(udtBots.botId, c.botId))
          .run();
        const slot = kept.length + 2 <= 5 ? kept.length + 2 : null;
        tx.insert(udtRoster)
          .values({
            season,
            botId: c.botId,
            userId,
            price: 0,
            acquiredAt: now,
            dmSlot: slot,
            mhSlot: slot,
          })
          .run();
        tx.update(udtKeepers)
          .set({ appliedAt: now })
          .where(and(eq(udtKeepers.season, from), eq(udtKeepers.botId, c.botId)))
          .run();
        kept.push(c.botId);
      }
    });
    return kept;
  }

  /** How often a bot came over as a keeper (its first keeper season cannot graduate). */
  keeperSeasons(botId: string): number {
    return this.db
      .select({ s: udtKeepers.season })
      .from(udtKeepers)
      .where(and(eq(udtKeepers.botId, botId), isNotNull(udtKeepers.appliedAt)))
      .all().length;
  }

  /** Lineups for deathmatch and Monster Hunt (slots 1..5) and the bench order (1..2). */
  setLineup(user: User, body: LineupInput): RosterBot[] {
    this.assertOn();
    const season = this.season();
    if (!this.team(user.id, season.number)) throw notFound('team');
    const owned = new Set(this.roster(user.id, season.number).map((r) => r.botId));
    const check = (list: (string | null)[] | undefined, twice: Error) => {
      if (!list) return;
      const ids = list.filter((x): x is string => x !== null);
      if (new Set(ids).size !== ids.length) throw twice;
      for (const id of ids) if (!owned.has(id)) throw badRequest('bot {id} is not yours', { id });
    };
    check(body.dm, badRequest('a bot twice in the deathmatch lineup'));
    check(body.mh, badRequest('a bot twice in the Monster Hunt lineup'));
    check(body.bench, badRequest('a bot twice on the bench'));
    const where = (botId: string) =>
      and(eq(udtRoster.season, season.number), eq(udtRoster.botId, botId));
    this.db.transaction((tx) => {
      for (const id of owned) {
        const set: Partial<typeof udtRoster.$inferInsert> = {};
        if (body.dm) set.dmSlot = slotOf(body.dm, id);
        if (body.mh) set.mhSlot = slotOf(body.mh, id);
        if (body.bench) set.bench = slotOf(body.bench, id);
        if (Object.keys(set).length) tx.update(udtRoster).set(set).where(where(id)).run();
      }
    });
    return this.roster(user.id, season.number);
  }
}

/** "[TAG]Name", cut to what UT shows. */
export function gameName(tag: string, name: string): string {
  return `${tag}${name}`.slice(0, GAME_NAME_CHARS);
}

function slotOf(list: (string | null)[], id: string): number | null {
  const i = list.indexOf(id);
  return i < 0 ? null : i + 1;
}

/** A plain market value raised by the bot's traits. */
export function withTraits(
  plain: number,
  bot: Pick<LibraryBot, 'skill' | 'traits'>,
  traits: readonly TraitOnBot[],
): number {
  if (!traits.length) return plain;
  return Math.round((plain * traitValueFactor(bot.skill, bot.traits ?? {}, traits)) / 10) * 10;
}

/** The window columns of `udt_bots`. */
export const windowOf = (w: [number, number]) => ({ windowLo: w[0], windowHi: w[1] });

/** What the roster shows of an own bot: the potential is a range until level 5. */
function ownView(
  b: typeof udtBots.$inferSelect | undefined,
  level: number,
  skill: number,
  values: LibraryBot['traits'],
  mentorOf: (id: string | null) => { botId: string; name: string; here: boolean } | null = () =>
    null,
  claudius = false,
) {
  if (!b) return null;
  const p = b.potential;
  const maxed = fullyDeveloped({
    level,
    skill,
    potential: p,
    breakthrough: b.breakthrough,
    values,
  });
  const points = developPoints(level, b.pointsSpent);
  return {
    origin: b.origin,
    potential: (level >= 5
      ? [p, p]
      : b.windowLo !== null && b.windowHi !== null
        ? shownWindow([b.windowLo, b.windowHi], skill)
        : potentialWindow(p, skill, b.botId)) as [number, number],
    // Points to give: none once fully developed (decision 256); those wait for prestige (P3).
    points: maxed ? 0 : points,
    /** Level points of a fully developed bot: kept for the prestige points (plan P3). */
    banked: maxed ? points : 0,
    spent: b.pointsSpent,
    canRename: !b.renamed && b.status === 'own',
    /** The mentor it learned from (it gains XP faster while the mentor is in the roster). */
    mentor: b.mentorSeason === b.season ? mentorOf(b.mentorId) : null,
    breakthrough: b.breakthrough,
    keptFrom: b.keptFrom,
    maxed,
    prestige: ownPrestige(b, level, skill, maxed, points, claudius),
    /** A talent's hidden trait still waits for level 10 (decision 267; which one stays hidden). */
    anlage: !!b.anlage && !b.anlageAt,
  };
}

/**
 * An own bot's prestige without prices (those need the team, `withPrestigePrices`): its stage
 * (from level 5), points from left-over level points (a fully developed bot's) and bought ones.
 */
export function ownPrestige(
  b: typeof udtBots.$inferSelect,
  level: number,
  skill: number,
  maxed: boolean,
  levelPoints: number,
  claudius = false,
): OwnPrestige | null {
  const stage = prestigeStage({ skill, potential: b.potential, ascended: b.ascended, level });
  if (!stage) return null;
  const p = prestigePoints({
    stage,
    stars: b.stars,
    banked: maxed ? levelPoints : 0,
    bought: b.prestigeBought,
  });
  const alloc = cleanAlloc(parseAlloc(b.prestigeJson), p.points);
  const spent = prestigeSpent(alloc);
  return {
    stage,
    cap: p.cap,
    points: p.points,
    fromLevels: p.fromLevels,
    bought: p.points - p.fromLevels,
    alloc,
    spent,
    free: p.points - spent,
    stars: b.stars,
    maxStars: maxStars(claudius),
    ascended: b.ascended,
    ascend: cannotAscend({ stage, level, fullyDeveloped: maxed }),
    prices: { point: null, respec: null, ascend: null, star: null },
  };
}

/** A bought bot's settling in (decision 269): games, the games it needs, its prestige once settled. */
export function settleView(games: number, prestigeJson: string): RosterBot['settle'] {
  if (games < SETTLE_GAMES) return { games, need: SETTLE_GAMES, prestige: null };
  const cap = PRESTIGE_CAP.settled;
  const alloc = cleanAlloc(parseAlloc(prestigeJson), cap);
  const spent = prestigeSpent(alloc);
  return {
    games,
    need: SETTLE_GAMES,
    prestige: {
      stage: 'settled',
      cap,
      points: cap,
      fromLevels: 0,
      bought: 0,
      alloc,
      spent,
      free: cap - spent,
      stars: 0,
      maxStars: 0,
      ascended: false,
      ascend: 'godlike',
      prices: { point: null, respec: null, ascend: null, star: null },
    },
  };
}

/** The team's prestige from its roster bots' (bots it holds, also bought points of traded ones). */
export function teamPrestige(list: readonly (OwnPrestige | null | undefined)[]): TeamPrestige {
  return list.reduce<TeamPrestige>(
    (t, p) =>
      p
        ? {
            points: t.points + p.points,
            stars: t.stars + p.stars,
            ascended: t.ascended + (p.ascended ? 1 : 0),
          }
        : t,
    { points: 0, stars: 0, ascended: 0 },
  );
}

/** The prices of what a bot can buy now (progressive by the team, at the full index). */
export function withPrestigePrices(p: OwnPrestige, team: TeamPrestige, index: number): OwnPrestige {
  return {
    ...p,
    prices: {
      // A settled bought bot never buys points (decision 269).
      point:
        p.stage !== 'settled' && p.fromLevels + p.bought < p.cap
          ? prestigePointPrice(team.points, index)
          : null,
      respec: p.spent > 0 ? respecPrice(p.spent, index) : null,
      // Shown while it is Godlike (what the ascension will cost); `ascend` says whether it can.
      ascend: p.stage === 'godlike' ? ascendPrice(team.ascended, index) : null,
      star: p.stage === 'ascended' && p.stars < p.maxStars ? starPrice(team.stars, index) : null,
    },
  };
}
