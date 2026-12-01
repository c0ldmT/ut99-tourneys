import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { BOT_TEAM_NAMES } from '@tourney/protocol';
import { z } from 'zod';
import { invalidInput } from '../common/http.js';
import { CLOCK, type ApiClock } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { settings } from '../db/schema.js';
import { SpectateSettingsSchema, type SpectateSettings } from '../spectate/spectate.js';

/**
 * Website settings (admin page "Settings"), one JSON value per key. Unknown or broken values fall
 * back to the defaults, so a setting added later never breaks an existing database.
 */

export const RatingSettingsSchema = z.object({
  /** Games with bots count for the ratings. Off: only games between humans. */
  botGames: z.boolean().default(true),
  /** Rating points per bot difficulty step above or below Adept. */
  levelPoints: z.number().int().min(0).max(300).default(200),
});
export type RatingSettings = z.infer<typeof RatingSettingsSchema>;

/** Betting with Neuro: start balance of a season and the floor rescues top up to. */
export const BettingFieldsSchema = z.object({
  startBalance: z.number().int().min(10).max(1_000_000).default(1000),
  floor: z.number().int().min(0).max(1_000_000).default(100),
  /** The control center's active bots bet too. */
  botsBet: z.boolean().default(true),
  /** At most this many bots bet on one match. */
  botsPerMatch: z.number().int().min(0).max(50).default(6),
  /** Betting phase: a match takes bets at least this many seconds before its first game. */
  windowSec: z.number().int().min(0).max(600).default(20),
  /** Bets in the tournament's Discord channel: open, closed (pools), payout, tournament summary. */
  discord: z.boolean().default(true),
});
export const BettingSettingsSchema = BettingFieldsSchema.refine(
  (b) => b.floor <= b.startBalance,
  'the floor must not exceed the start balance',
);
export type BettingSettings = z.infer<typeof BettingSettingsSchema>;
export const DEFAULT_BETTING: BettingSettings = {
  startBalance: 1000,
  floor: 100,
  botsBet: true,
  botsPerMatch: 6,
  windowSec: 20,
  discord: true,
};

/** Rating settings are the defaults for new seasons; each season keeps a copy (seasons table). */
/** Names for teams made of bots only (bot control center), in the order they are used. */
export const TeamNamesSchema = z
  .array(z.string().trim().min(1).max(40))
  .min(1)
  .max(200)
  .refine((l) => new Set(l.map((n) => n.toLowerCase())).size === l.length, 'names must differ');

/** Neuro shop: on/off, prices and items taken out (by item id). */
export const ShopSettingsSchema = z.object({
  enabled: z.boolean().default(true),
  prices: z.record(z.string().max(64), z.number().int().min(1).max(1_000_000)).default({}),
  hidden: z.array(z.string().max(64)).max(200).default([]),
});
export type ShopSettings = z.infer<typeof ShopSettingsSchema>;

/**
 * Help for the game's bot AI in deathmatch games (mod 0.8.0): 0 off, 1 failsafe (bots that stand
 * still or find no enemy for long get moving), 2 also the duel mode (one on one: a bot without an
 * enemy hunts its opponent). Monster Hunt keeps its own bot help.
 */
export const BotAiSettingsSchema = z.object({
  level: z.number().int().min(0).max(2).default(2),
  /**
   * Skill curve (mod 0.13.0, all game types): bots of all levels use the full AI, the level sets
   * speed, view, dodging and aim; off = UT's own levels (novice switch below Adept).
   */
  skillCurve: z.boolean().default(true),
  /**
   * SmartStockBots (bot mod as a server actor) in every game: auto = when the server has
   * SmartStockBots.u (its scanned packages), on, off. Applied when a tournament is seeded.
   */
  smartStockBots: z.enum(['auto', 'on', 'off']).default('auto'),
});
export type BotAiSettings = z.infer<typeof BotAiSettingsSchema>;

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const Ints = (n: number, max: number) => z.array(z.number().int().min(0).max(max)).min(1).max(n);
const Factors = (n: number) => z.array(z.number().min(0).max(5)).min(1).max(n);

/**
 * The Dream Team league: tiers of `size` clubs (managers' teams and AI clubs), a double round
 * robin of 5v5 games on the league evenings (`slotDays` at `slotTime`; `length`: matchdays per
 * evening), relegation and the Pro Series final four at the end of the season.
 */
export const LeagueSettingsSchema = z.object({
  /** On: a league starts in every season on `startDay` (changes count from the next season). */
  enabled: z.boolean().default(false),
  tiers: z.number().int().min(1).max(4).default(2),
  size: z
    .number()
    .int()
    .refine((n) => [8, 10, 12, 14, 16].includes(n), 'clubs per tier: 8, 10, 12, 14 or 16')
    .default(16),
  /** Day of the season the league starts on (1 = its first day). */
  startDay: z.number().int().min(1).max(30).default(4),
  /** League weekdays, 0 = Monday. */
  slotDays: z.array(z.number().int().min(0).max(6)).min(1).max(7).default([0, 1, 2, 3, 4, 5]),
  slotTime: HHMM.default('18:00'),
  length: z.enum(['short', 'medium', 'long']).default('long'),
  /** AI against AI: simulated, one top game a matchday played, or all played (L-E13). */
  aiGames: z.enum(['simulate', 'topGame', 'all']).default('simulate'),
  /** The server of the league games (null: the server of the newest Dream Team tournament). */
  agentId: z.string().max(64).nullable().default(null),
  profileId: z.string().max(64).nullable().default(null),
  /**
   * Server pool (decision 282): the games take any free server of the pool, so the games of an
   * evening run side by side (a club still plays its games one after another).
   */
  serverAuto: z.boolean().default(true),
  /** Maps of the league (empty: the pool of the newest Dream Team deathmatch tournament). */
  mapPool: z.array(z.string().min(1).max(64)).max(40).default([]),
  /** League rules (L-E16): team frag limit and time limit. */
  fragLimit: z.number().int().min(5).max(200).default(50),
  timeLimitMin: z.number().int().min(5).max(60).default(15),
  /** AI clubs' strength × the median of the tier's managers; floor per tier (lineup sum). */
  factors: Factors(4).default([1, 1, 1, 1]),
  aiFloor: z.array(z.number().min(0).max(60)).min(1).max(4).default([8, 7, 5, 5]),
  /** Weekly table money (index 1) for places 1-4 / 5-8 / 9-12 / 13-16, factor per tier. */
  tableMoney: Ints(4, 100_000).default([1200, 700, 400, 200]),
  tierMult: Factors(4).default([1.4, 1, 0.7, 0.5]),
  /** Betting bots per league game (instead of the season's bots per match). */
  betBots: z.number().int().min(0).max(50).default(10),
  /** A manager who founds a team later takes over an AI club until this matchday (L-E18). */
  joinUntil: z.number().int().min(0).max(30).default(20),
  /** After a test league: promotion and relegation count for the next season. */
  keepTestTiers: z.boolean().default(false),
});
export type LeagueSettings = z.infer<typeof LeagueSettingsSchema>;

/**
 * Challenges (decision 334): managers challenge each other's teams to a match at a fixed start in
 * the window (`days`, `from`-`to`, season time zone) on up to `servers` servers of the pool, with
 * a stake both pay into a pot (at most `stakeMax` × index^0.2, `feePct` of the pot as fee). The
 * window never runs into the league evening (checked on saving either block). Monster Hunt is the
 * showcase: no fee, a record bonus, difficulties.
 */
const ChallengeFields = z.object({
  enabled: z.boolean().default(false),
  /** Weekdays, 0 = Monday. */
  days: z.array(z.number().int().min(0).max(6)).max(7).default([0, 1, 2, 3, 4, 5, 6]),
  from: HHMM.default('19:00'),
  to: HHMM.default('22:00'),
  /** Servers of the pool challenges may use at once. */
  servers: z.number().int().min(1).max(8).default(2),
  modes: z
    .array(z.enum(['dm', 'mh']))
    .min(1)
    .default(['dm', 'mh']),
  teamSizes: z
    .array(z.union([z.literal(1), z.literal(3), z.literal(5)]))
    .min(1)
    .default([1, 3, 5]),
  bestOf: z
    .array(z.union([z.literal(1), z.literal(3), z.literal(5)]))
    .min(1)
    .default([1, 3, 5]),
  /** Highest stake per team at index 1 (× index^0.2). */
  stakeMax: z.number().int().min(0).max(1_000_000).default(2000),
  feePct: z.number().int().min(0).max(50).default(5),
  /**
   * Challenges between the same two managers on one day (their start's day, 0 = no limit;
   * decision 387, before: 2 per 7 days).
   */
  pairPerDay: z.number().int().min(0).max(10).default(4),
  /** Challenges a team plays per day at most. */
  perDay: z.number().int().min(1).max(10).default(4),
  /** Challenges a manager has sent and waiting at once. */
  maxOpen: z.number().int().min(1).max(20).default(3),
  expiryHours: z.number().int().min(1).max(336).default(48),
  /** Minutes before the start: lineups are fixed and the bets open; answers close. */
  lockMin: z.number().int().min(15).max(240).default(60),
  /**
   * Spontaneous challenges (decision 348): a start closer than `lockMin` can still be booked
   * until this many minutes before it; such a challenge is answered and locks then (0 = off).
   */
  spontaneousMin: z.union([z.literal(0), z.number().int().min(5).max(60)]).default(10),
  betBots: z.number().int().min(0).max(50).default(10),
  /** AI managers answer challenges and challenge humans. */
  ai: z.boolean().default(true),
  mh: z
    .object({
      feePct: z.number().int().min(0).max(50).default(0),
      /** Neuro at index 1 (× index^0.2) for a new season record of the map. */
      recordBonus: z.number().int().min(0).max(100_000).default(300),
      hardness: z
        .array(z.enum(['normal', 'hard', 'nightmare']))
        .min(1)
        .default(['normal', 'hard', 'nightmare']),
    })
    .default({ feePct: 0, recordBonus: 300, hardness: ['normal', 'hard', 'nightmare'] }),
});
/**
 * Settings saved before decision 387 carry `pairPerWeek` (2 per pair and week) and usually
 * `perDay` 2: the pair limit is per day now, and a team may play as many a day as a pair may.
 */
export const ChallengeSettingsSchema = z.preprocess((v) => {
  if (!v || typeof v !== 'object' || !('pairPerWeek' in v)) return v;
  const { pairPerWeek: _old, ...rest } = v as Record<string, unknown>;
  const perDay = typeof rest['perDay'] === 'number' ? rest['perDay'] : 2;
  return { ...rest, perDay: Math.max(perDay, 4) };
}, ChallengeFields);
export type ChallengeSettings = z.infer<typeof ChallengeFields>;

/**
 * Neuro Brawl (decisions 395-398): once a week a free for all of every manager's bot at a random
 * time of the window (empty days / times: the challenge window). Size drawn in sizeMin..sizeMax,
 * mode drawn by lmsWeight unless fixed, limits for about targetMin minutes, prizes in percent of
 * the reference net worth (index × indexRef) for places 1-3.
 */
export const BrawlSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  /** Weekdays (0 = Monday) and window; empty: the challenge window's. */
  days: z.array(z.number().int().min(0).max(6)).max(7).default([]),
  from: z.union([HHMM, z.literal('')]).default(''),
  to: z.union([HHMM, z.literal('')]).default(''),
  sizeMin: z.number().int().min(4).max(32).default(8),
  sizeMax: z.number().int().min(4).max(32).default(16),
  lmsWeight: z.number().min(0).max(1).default(0.5),
  mode: z.enum(['random', 'dm', 'lms']).default('random'),
  targetMin: z.number().int().min(10).max(120).default(40),
  limitMin: z.number().int().min(15).max(180).default(60),
  prizes: z.array(z.number().min(0).max(200)).length(3).default([40, 15, 8]),
  /** Maps of the brawl (empty: the Dream Team's deathmatch pool). */
  mapPool: z.array(z.string().min(1).max(64)).max(60).default([]),
  /** Minutes before the start: the field is drawn, the tournament made. */
  lockMin: z.number().int().min(15).max(240).default(60),
});
export type BrawlSettings = z.infer<typeof BrawlSettingsSchema>;

/**
 * Unreal Dream Team (add-on): off by default. The market day runs once a day at `marketTime`
 * (SEASON_TZ); `offersPerDay` bots are on offer; the starter bot may cost up to `starterBudget`
 * (reference value at index 1.0, about skill 3 with average values).
 */
export const UdtSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  marketTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .default('04:00'),
  offersPerDay: z.number().int().min(1).max(40).default(8),
  starterBudget: z.number().int().min(100).max(100_000).default(1500),
  /** Free points on top of the starter budget: the default starter (skill 3, average values)
   * costs the budget, these are left to allocate. */
  starterExtra: z.number().int().min(0).max(100_000).default(50),
  /** Trading between managers (phase 3) and its brakes against moving Neuro to a friend. */
  tradeEnabled: z.boolean().default(true),
  /** Fee in percent of what each side receives (bots' market value + Neuro). */
  tradeFeePct: z.number().int().min(0).max(50).default(5),
  /** The smaller side must be worth at least this percent of the bigger side. */
  tradeBalancePct: z.number().int().min(0).max(100).default(50),
  /** A bot can be traded this many days after it was bought or traded. */
  tradeLockDays: z.number().int().min(0).max(30).default(3),
  tradeExpiryHours: z.number().int().min(1).max(336).default(48),
  /** Trades between the same two managers per 7 days (0 = no limit). */
  tradePairPerWeek: z.number().int().min(0).max(50).default(2),
  /**
   * Places in a cup with more entries than room (decision 392): given at the draw, furthest
   * behind the fair share first (on), or first come, first served as before 392 (off).
   */
  fairDraw: z.boolean().default(true),
  /** AI managers: teams of the website that play like managers (off: they do nothing). */
  aiEnabled: z.boolean().default(false),
  aiCount: z.number().int().min(0).max(8).default(4),
  aiStrength: z.enum(['calm', 'normal', 'ambitious']).default('normal'),
  /**
   * Keepers (league plan L-E7): at the end of a season a manager keeps up to `max` own bots
   * (never bought or nominated ones) for the next season; they lose `skillLoss` skill steps (not
   * below Skilled), their traits, experience and points, and draw no salary. The choice is open
   * on the season's last `days` days and between two seasons.
   */
  keepers: z
    .object({
      max: z.number().int().min(0).max(5).default(2),
      skillLoss: z.number().int().min(0).max(3).default(1),
      days: z.number().int().min(1).max(14).default(2),
    })
    .default({ max: 2, skillLoss: 1, days: 2 }),
  /** The Dream Team league (league plan, decisions L-E1-L-E18); blocks are sent whole. */
  league: LeagueSettingsSchema.default(LeagueSettingsSchema.parse({})),
  /** Weekly cup bonus (index 1) for places 1-3 of the cup ranking while a league runs (L-E10). */
  cupBonus: z.array(z.number().int().min(0).max(100_000)).max(3).default([1000, 600, 300]),
  /** Challenges between managers (decision 334); the block is sent whole. */
  challenge: ChallengeSettingsSchema.default(ChallengeSettingsSchema.parse({})),
  /** Neuro Brawl (decision 398); the block is sent whole. */
  brawl: BrawlSettingsSchema.default(BrawlSettingsSchema.parse({})),
});
export type UdtSettings = z.infer<typeof UdtSettingsSchema>;

/**
 * Live data of games (mod 0.16.0): how long replays (feed and timeline of each game) are kept,
 * and the delay of health, items and bot thoughts while a human plays (kills stay live).
 */
export const LiveSettingsSchema = z.object({
  /** Days a replay is kept; 0 = for good. */
  replayDays: z.number().int().min(0).max(3650).default(60),
  /** Seconds the state, items and thoughts are held back while a human plays; 0 = live. */
  delaySec: z.number().int().min(0).max(120).default(20),
});
export type LiveSettings = z.infer<typeof LiveSettingsSchema>;

/** Word filter (decision 283): own entries and the allow list; the built-in lists on or off. */
export const ModerationSettingsSchema = z.object({
  builtin: z.boolean().default(true),
  block: z.array(z.string().trim().min(1).max(40)).max(500).default([]),
  flag: z.array(z.string().trim().min(1).max(40)).max(500).default([]),
  allow: z.array(z.string().trim().min(1).max(40)).max(500).default([]),
});
export type ModerationSettings = z.infer<typeof ModerationSettingsSchema>;

export const WebsiteSettingsSchema = z.object({
  rating: RatingSettingsSchema.default(RatingSettingsSchema.parse({})),
  teamNames: TeamNamesSchema.default([...BOT_TEAM_NAMES]),
  betting: BettingSettingsSchema.default(DEFAULT_BETTING),
  shop: ShopSettingsSchema.default(ShopSettingsSchema.parse({})),
  botAi: BotAiSettingsSchema.default(BotAiSettingsSchema.parse({})),
  udt: UdtSettingsSchema.default(UdtSettingsSchema.parse({})),
  live: LiveSettingsSchema.default(LiveSettingsSchema.parse({})),
  moderation: ModerationSettingsSchema.default(ModerationSettingsSchema.parse({})),
  /** Live map (experimental, decision 341). */
  spectate: SpectateSettingsSchema.default(SpectateSettingsSchema.parse({})),
});
export type WebsiteSettings = z.infer<typeof WebsiteSettingsSchema>;

@Injectable()
export class SettingsService {
  /** Bumped on every change: caches built from the settings (ratings) compare it. */
  version = 0;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
  ) {}

  /** The settings as last read (asked for many times per tick: reading and checking is slow). */
  private cached?: { version: number; value: WebsiteSettings };

  /** The website settings (a copy: callers may change it). */
  get(): WebsiteSettings {
    if (this.cached?.version !== this.version)
      this.cached = { version: this.version, value: this.read() };
    return structuredClone(this.cached.value);
  }

  private read(): WebsiteSettings {
    const rows = this.db.select().from(settings).all();
    const raw: Record<string, unknown> = {};
    for (const r of rows) {
      try {
        raw[r.key] = JSON.parse(r.valueJson);
      } catch {
        // broken value: default
      }
    }
    const rating = RatingSettingsSchema.safeParse(raw['rating'] ?? {});
    const teamNames = TeamNamesSchema.safeParse(raw['teamNames']);
    const betting = BettingSettingsSchema.safeParse(raw['betting'] ?? {});
    const shop = ShopSettingsSchema.safeParse(raw['shop'] ?? {});
    const botAi = BotAiSettingsSchema.safeParse(raw['botAi'] ?? {});
    const udt = UdtSettingsSchema.safeParse(raw['udt'] ?? {});
    const live = LiveSettingsSchema.safeParse(raw['live'] ?? {});
    const moderation = ModerationSettingsSchema.safeParse(raw['moderation'] ?? {});
    const spectate = SpectateSettingsSchema.safeParse(raw['spectate'] ?? {});
    return {
      spectate: spectate.success ? spectate.data : SpectateSettingsSchema.parse({}),
      moderation: moderation.success ? moderation.data : ModerationSettingsSchema.parse({}),
      live: live.success ? live.data : LiveSettingsSchema.parse({}),
      udt: udt.success ? udt.data : UdtSettingsSchema.parse({}),
      botAi: botAi.success ? botAi.data : BotAiSettingsSchema.parse({}),
      shop: shop.success ? shop.data : ShopSettingsSchema.parse({}),
      betting: betting.success ? betting.data : { ...DEFAULT_BETTING },
      rating: rating.success ? rating.data : RatingSettingsSchema.parse({}),
      teamNames: teamNames.success ? teamNames.data : [...BOT_TEAM_NAMES],
    };
  }

  setRating(value: Partial<RatingSettings>): WebsiteSettings {
    this.put('rating', RatingSettingsSchema.parse({ ...this.get().rating, ...value }));
    return this.get();
  }

  setBetting(value: Partial<BettingSettings>): WebsiteSettings {
    const next = BettingSettingsSchema.safeParse({ ...this.get().betting, ...value });
    if (!next.success) throw invalidInput(next.error);
    this.put('betting', next.data);
    return this.get();
  }

  setShop(value: Partial<ShopSettings>): WebsiteSettings {
    const next = ShopSettingsSchema.safeParse({ ...this.get().shop, ...value });
    if (!next.success) throw invalidInput(next.error);
    this.put('shop', next.data);
    return this.get();
  }

  setModeration(value: Partial<ModerationSettings>): WebsiteSettings {
    const next = ModerationSettingsSchema.safeParse({ ...this.get().moderation, ...value });
    if (!next.success) throw invalidInput(next.error);
    this.put('moderation', next.data);
    return this.get();
  }

  setBotAi(value: Partial<BotAiSettings>): WebsiteSettings {
    const next = BotAiSettingsSchema.safeParse({ ...this.get().botAi, ...value });
    if (!next.success) throw invalidInput(next.error);
    this.put('botAi', next.data);
    return this.get();
  }

  /** Checks of other services before Dream Team settings are saved (the league must fit). */
  checkUdt(fn: (next: UdtSettings, sent: Partial<UdtSettings>) => void): void {
    this.udtChecks.push(fn);
  }
  private readonly udtChecks: ((next: UdtSettings, sent: Partial<UdtSettings>) => void)[] = [];

  setUdt(value: Partial<UdtSettings>): WebsiteSettings {
    const now = this.get().udt as Record<string, unknown>;
    const merged: Record<string, unknown> = { ...now };
    // Blocks (keepers, league) merge field by field: what is left out stays as it is.
    for (const [k, v] of Object.entries(value))
      merged[k] = isBlock(v) && isBlock(now[k]) ? { ...now[k], ...v } : v;
    const next = UdtSettingsSchema.safeParse(merged);
    if (!next.success) throw invalidInput(next.error);
    for (const fn of this.udtChecks) fn(next.data, value);
    this.put('udt', next.data);
    return this.get();
  }

  setLive(value: Partial<LiveSettings>): WebsiteSettings {
    const next = LiveSettingsSchema.safeParse({ ...this.get().live, ...value });
    if (!next.success) throw invalidInput(next.error);
    this.put('live', next.data);
    return this.get();
  }

  /** Live map (decision 341); the spectate controller tells the running servers. */
  setSpectate(value: Partial<SpectateSettings>): WebsiteSettings {
    const next = SpectateSettingsSchema.safeParse({ ...this.get().spectate, ...value });
    if (!next.success) throw invalidInput(next.error);
    this.put('spectate', next.data);
    return this.get();
  }

  setTeamNames(names: string[]): WebsiteSettings {
    this.put('teamNames', TeamNamesSchema.parse(names));
    return this.get();
  }

  private put(key: string, value: unknown) {
    const row = { key, valueJson: JSON.stringify(value), updatedAt: this.now() };
    const exists = this.db.select().from(settings).where(eq(settings.key, key)).get();
    if (exists) this.db.update(settings).set(row).where(eq(settings.key, key)).run();
    else this.db.insert(settings).values(row).run();
    this.version++;
    return this.get();
  }

  private now(): string {
    return new Date(this.clock.now()).toISOString();
  }
}

const isBlock = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
