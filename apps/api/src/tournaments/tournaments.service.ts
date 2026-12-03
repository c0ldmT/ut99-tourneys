import { Inject, Injectable } from '@nestjs/common';
import { and, asc, desc, eq, inArray, notInArray, sql } from 'drizzle-orm';
import {
  buildSlots,
  createRng,
  fillEmptySlots,
  playableMatches,
  shuffle,
  type Rng,
} from '@tourney/bracket';
import {
  BotSpecSchema,
  MAX_SUBS,
  TournamentSettingsSchema,
  botEntrant,
  botTeamName,
  isBotEntrant,
  entrantUserIds,
  settingsProblems,
  teamStarters,
  userEntrantId,
  type AccessEntry,
  type BotSpec,
  type Entrant,
  udtManagerOf,
  type MapRecords,
  type NewTournamentEvent,
  type TeamEntrant,
  type TournamentProjection,
  type TournamentSettings,
} from '@tourney/protocol';
import { gameProblems } from '@tourney/adapter-ut99';
import { z } from 'zod';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { DB, type Db } from '../db/database.js';
import {
  neuroLedger,
  registrations,
  shopPurchases,
  tournaments,
  users,
  watchers,
} from '../db/schema.js';
import { badRequest, conflict, forbidden, notFound } from '../common/http.js';
import { randomId, slugify, TOURNAMENT_ID } from '../common/ids.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { AgentConnections } from '../agents/connections.js';
import { AgentsService } from '../agents/agents.service.js';
import type { User } from '../auth/users.service.js';
import { avatarPath } from '../auth/avatars.js';
import { isWebhookUrl } from '../notify/discord-out.js';
import { NotificationsService } from '../notify/notifications.service.js';
import { botKey, statMode, userKey } from '../stats/facts.js';
import type { RatedGame } from '../stats/ratings.js';
import { StatsService } from '../stats/stats.service.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { BotsService } from '../bots/bots.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { ShopService } from '../shop/shop.service.js';
import { BetsService } from '../bets/bets.service.js';
import { EventLogService } from './event-log.service.js';
import { matchDetail, type MatchDetail } from './match-detail.js';
import { LiveHub } from './hub.js';
import { finalOf, myEntrantIds, myMatch, roundTag, type FinalView } from './list-view.js';
import {
  ServerCalendar,
  estimateMs,
  localTime,
  type CalendarTournament,
  type Reservation,
} from './server-calendar.js';
import {
  balanceBots,
  pickBotsNear,
  ratingSlots,
  teamStrength,
  type RatedBot,
} from './rating-seed.js';
import { assignBots, fits, formTeams, joinRole, type TeamShape } from './teams.js';
import { shapeOf, TeamsService, type TeamView } from './teams.service.js';
import { pickTeamNames } from '../common/names.js';
import { spectateHz } from '../spectate/spectate.js';

export type TournamentRow = typeof tournaments.$inferSelect;

/** Bots of a tournament when the control center has no active bot and the server none. */
const STOCK_BOTS: BotSpec[] = [
  'Xan',
  'Loque',
  'Malcolm',
  'Brock',
  'Lauren',
  'Visse',
  'Tamika',
  'Dominator',
].map((name, i) => ({ name, skill: [6, 5, 5, 4, 4, 3, 3, 2][i] ?? 3 }));

/** Phases in which the bridge runs the tournament. */
export const ACTIVE_PHASES = ['checkIn', 'running', 'paused'];
/** The mod's access list holds 64 entries. */
export const MAX_ACCESS = 64;
/** Parallel matches: servers a tournament may use at once (decision 291). */
export const MAX_PARALLEL = 8;

/** Phases of a tournament that is over (the archive). */
export const DONE_PHASES = ['finished', 'aborted'];

/** Filters and page of the archive (`GET /tournaments?scope=done`). */
export const ArchiveQuerySchema = z.object({
  q: z.string().max(80).optional(),
  /**
   * classic: not Dream Team; season: counts for the season; udt: Dream Team cups (not the
   * league); league: the Dream Team league's games.
   */
  kind: z.enum(['classic', 'udt', 'league', 'season', 'event', 'dt']).optional(),
  mode: z.enum(['1v1', 'team', 'mh']).optional(),
  status: z.enum(['finished', 'aborted']).optional(),
  series: z.string().max(64).optional(),
  mine: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  before: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type ArchiveQuery = z.infer<typeof ArchiveQuerySchema>;

function kindMatches(
  t: TournamentRow,
  kind: NonNullable<ArchiveQuery['kind']>,
  league: boolean,
  challenge = false,
  brawl = false,
): boolean {
  // Dream Team cups: neither league games, challenges nor events (decisions 338, 404).
  if (kind === 'udt') return t.kind === 'udt' && !league && !challenge && !brawl;
  if (kind === 'league') return league;
  // Events: the Neuro Brawl (decision 404).
  if (kind === 'event') return brawl;
  if (kind === 'season') return t.seasonal;
  // The Dream Team world of the start page (decision 426): cups, league, challenges, events.
  if (kind === 'dt') return t.kind === 'udt';
  return t.kind !== 'udt';
}

function modeMatches(s: TournamentSettings, mode: NonNullable<ArchiveQuery['mode']>): boolean {
  const mh = s.game.adapter === 'ut99-mh';
  if (mode === 'mh') return mh;
  return !mh && (mode === 'team' ? s.teamSize > 1 : s.teamSize === 1);
}

/**
 * Rules of a Dream Team tournament: the lineup's market value at most `valueCap` reference
 * Neuro (× the economy index), at most `starLimit` bots of skill 6-7, every bot at most skill
 * `skillCap` (the skill on its card) and at most rating `ratingCap` (its strength as the match
 * shows it, decision 405). Null = no limit. All of them count at the draw, with the bots as
 * they are then.
 */
export const UdtEventRulesSchema = z.object({
  valueCap: z.number().int().min(100).max(10_000_000).nullable().default(null),
  starLimit: z.number().int().min(0).max(5).nullable().default(null),
  skillCap: z.number().int().min(0).max(7).nullable().default(null),
  ratingCap: z.number().int().min(100).max(9999).nullable().default(null),
  /** High stakes: the entry ticket in Neuro (null: none), at the economy index or fixed. */
  ticket: z.number().int().min(10).max(10_000_000).nullable().default(null),
  ticketIndexed: z.boolean().default(true),
  /** High stakes: fewer human teams at the seeding and the tickets go back. */
  minTeams: z.number().int().min(2).max(16).default(4),
  /** Season finale: the top of the season table plays (no sign-up). */
  finale: z.boolean().default(false),
  /**
   * A league game (made by the league, one per fixture): its season, fixture and kind. No
   * sign-up, the two clubs play; no game money, place reward or cup ranking points.
   */
  league: z
    .object({
      season: z.number().int().min(1),
      fixture: z.string().min(1).max(64),
      kind: z.enum(['league', 'relegation', 'semi', 'final', 'third']),
    })
    .nullable()
    .default(null),
  /**
   * A challenge between two managers (made by the challenges at the lock, decision 335): the two
   * lineups play, no sign-up; no game money, experience, place reward or cup ranking points.
   */
  challenge: z
    .object({ id: z.string().min(1).max(40) })
    .nullable()
    .default(null),
  /**
   * A Neuro Brawl (made by the brawl at the lock, decision 398): a free for all of the managers'
   * bots (and filler bots), no sign-up here; it settles itself (prizes, stamina, experience).
   */
  brawl: z
    .object({ id: z.string().min(1).max(40) })
    .nullable()
    .default(null),
});
export type UdtEventRules = z.infer<typeof UdtEventRulesSchema>;

/** Kinds of tournaments: managers' Dream Team lineups play in "udt" ones. */
export const TOURNAMENT_KINDS = ['standard', 'udt'] as const;
export type TournamentKind = (typeof TOURNAMENT_KINDS)[number];

/**
 * Who plays in a tournament of another kind than "standard" (Dream Team): all entrants of the
 * bracket, filled up to the bracket size; the seeding draws them into the slots.
 */
export type LineupProvider = (
  t: TournamentRow,
  settings: TournamentSettings,
  rng: () => number,
) => {
  entrants: Entrant[];
  fill: Entrant[];
  dropped?: DrawDrop[];
  /**
   * Fixed slots (a league matchday: the pairings in order, `settings.size` ids of `entrants`);
   * without: the entrants and the fill are drawn at random.
   */
  slots?: string[];
};

/**
 * A team that signed up but is not in the drawn bracket, and why: its bots play in other
 * tournaments (`busyIn`), its lineup cannot play, or the bracket was full.
 */
export interface DrawDrop {
  name: string;
  reason: 'busy' | 'lineup' | 'full';
  busyIn?: string[];
}

/** A Neuro Brawl's tournament in the lists (decision 403, see `TournamentsService.brawlOf`). */
export interface BrawlTag {
  id: string;
  season: number;
  /** ISO week (YYYY-Www). */
  week: string;
  mode: 'dm' | 'lms';
  size: number;
  map: string | null;
  /** The user's bot plays (drawn into the field). */
  mine: boolean;
}

/** A league game in the tournament lists (see `TournamentsService.leagueOf`). */
export interface LeagueTag {
  season: number;
  kind: 'league' | 'relegation' | 'semi' | 'final' | 'third';
  /** The league evening (the server's day, YYYY-MM-DD). */
  day: string;
  /** Regular games only. */
  matchday: number | null;
  home: string;
  away: string;
  /** The user's club plays. */
  mine: boolean;
}

/**
 * A Dream Team challenge's tournament (decision 340): the two teams, the format and stake, its
 * evening (the day) and whether it is the evening's main fight.
 */
export interface ChallengeTag {
  id: string;
  season: number;
  /** The challenge evening (the season's day, YYYY-MM-DD). */
  day: string;
  at: string;
  mode: 'dm' | 'mh';
  teamSize: number;
  bestOf: number;
  /** Monster Hunt only. */
  hardness: string | null;
  /** null: map vote. */
  map: string | null;
  stake: number;
  pot: number;
  prize: number;
  /** The challenger's team. */
  home: string;
  away: string;
  /** The user's team plays. */
  mine: boolean;
  /** The main fight of an evening with several challenges. */
  main: boolean;
}

/**
 * Who signs up for an add-on's kind of tournament (Dream Team: managers enter their teams).
 * The tournament page's register and withdraw go through it, and its entries are the
 * registrations everybody sees (with a label, e.g. the team name).
 */
export interface SignupProvider {
  enter(t: TournamentRow, user: User): void;
  leave(t: TournamentRow, userId: string): void;
  /**
   * The entries; before the draw in the order a draw now takes them, `inNow` whether a player
   * has a place then (Dream Team cups, decision 392).
   */
  entries(tournamentId: string): { userId: string; label: string; ai?: boolean; inNow?: boolean }[];
  /**
   * Extra facts for the tournament page (Dream Team: whether AI managers play; for the viewer:
   * the tournaments its bots play in, which would leave its team out of this draw).
   */
  info?(t: TournamentRow, user?: User): Record<string, unknown>;
  /** The viewer's own players of the tournament (Dream Team cups: the bots, decision 383). */
  mine?(
    t: TournamentRow,
    userId: string,
  ): {
    names: string[];
    ids: string[];
    picked: boolean;
    tired: string[];
    /** Decision 393: the standing in a cup with more players than places. */
    standing?: { rank: number; inNow: boolean; size: number };
  } | null;
}

const TournamentFields = z.object({
  name: z.string().trim().min(1).max(100),
  agentId: z.string().min(1).max(64),
  profileId: z.string().min(1).max(64),
  connectAddress: z.string().trim().max(128).nullable().optional(),
  /**
   * Server pool (decision 282): the tournament takes a free server of the pool when it starts
   * (`agentId`/`profileId` are the preferred one until then).
   */
  serverAuto: z.boolean().optional(),
  /**
   * Parallel matches (decision 291): servers the tournament may use at once. Extra servers come
   * from the pool at the start and play the matches without players.
   */
  parallel: z.number().int().min(1).max(MAX_PARALLEL).optional(),
  settings: TournamentSettingsSchema,
  /** Missing or empty: the active bots of the control center (fixed at the seeding). */
  botPool: z.array(BotSpecSchema).max(64).optional(),
  registrationOpen: z.boolean().optional(),
  scheduledAt: z.iso.datetime().nullable().optional(),
  /** Discord channel for this tournament: the default webhook, its own, or none. */
  notifyMode: z.enum(['default', 'custom', 'off']).optional(),
  /**
   * Season tournament: counts for the ratings and the season statistics and records (lifetime
   * statistics count every tournament). Can only be switched on while a season runs.
   */
  seasonal: z.boolean().optional(),
  /** Seeded and started by itself at the start time (needs `scheduledAt`). */
  autoStart: z.boolean().optional(),
  /** "udt": the Dream Team managers' lineups play (draft only). */
  kind: z.enum(TOURNAMENT_KINDS).optional(),
  udt: UdtEventRulesSchema.optional(),
  webhookUrl: z
    .string()
    .trim()
    .max(300)
    .refine((v) => v === '' || isWebhookUrl(v), 'not a Discord webhook URL')
    .nullable()
    .optional(),
});
export const CreateTournamentBody = TournamentFields.extend({
  id: z.string().regex(TOURNAMENT_ID).optional(),
});
export const UpdateTournamentBody = TournamentFields.partial();
export type CreateTournament = z.infer<typeof CreateTournamentBody>;
export type UpdateTournament = z.infer<typeof UpdateTournamentBody>;

export const SeedBody = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('auto'),
    /** random; seeded = registration order; rating = strongest meet late, bots balanced. */
    humanOrder: z.enum(['random', 'seeded', 'rating']).default('random'),
    rngSeed: z.string().max(100).optional(),
  }),
  z.object({
    mode: z.literal('manual'),
    /** Entrant ids per bracket slot; null = random bot from the pool. */
    slots: z.array(z.string().max(64).nullable()),
    rngSeed: z.string().max(100).optional(),
  }),
]);
export type Seed = z.infer<typeof SeedBody>;

export const CommandBody = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('forceStart') }),
  z.object({ kind: z.literal('pause'), reason: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal('resume') }),
  z.object({ kind: z.literal('abort'), reason: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal('announce'), message: z.string().trim().min(1).max(200) }),
  /**
   * Plays the current game (Monster Hunt: run) of a match being played again: `matchId` (parallel
   * matches, decision 291), else the match on the tournament's own server.
   */
  z.object({ kind: z.literal('restart'), matchId: z.string().max(64).optional() }),
  /** Monster Hunt: the running team gives up its run, the other team runs next. */
  z.object({ kind: z.literal('forfeitRun'), matchId: z.string().max(64).optional() }),
]);
export type Command = z.infer<typeof CommandBody>;

/** Admin: sets the winner of a match (the current one, a coming one, or a correction). */
export const OverrideBody = z.object({
  matchId: z.string().min(1).max(16),
  winnerId: z.string().min(1).max(64),
});
export type Override = z.infer<typeof OverrideBody>;

export const CreateTeamBody = z.object({
  name: z.string().trim().min(1).max(40),
  tag: z.string().trim().max(20).nullable().optional(),
});
export const JoinTeamBody = z.object({ code: z.string().regex(/^[A-Za-z0-9]{8,32}$/) });
export const UpdateTeamBody = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  tag: z.string().trim().max(20).nullable().optional(),
  captainId: z.string().min(1).max(64).optional(),
});
export const LineupBody = z.object({ starters: z.array(z.string().min(1).max(64)).max(5) });
export const MoveMemberBody = z.object({
  teamId: z.string().min(1).max(64).nullable(),
  sub: z.boolean().default(false),
});
export type CreateTeam = z.infer<typeof CreateTeamBody>;
export type UpdateTeam = z.infer<typeof UpdateTeamBody>;
export type MoveMember = z.infer<typeof MoveMemberBody>;

/** Bracket entrant ids of teams made of bots only (the team table uses "t-…"). */
const botTeamId = (n: number) => `botteam-${n}`;

/** Live telemetry of a match as the bridge sends it (`match.live`). */
type LiveTelemetry = { matchId: string; phase?: string; scores?: Record<string, number> };

@Injectable()
export class TournamentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(EventLogService) private readonly log: EventLogService,
    @Inject(LiveHub) private readonly hub: LiveHub,
    @Inject(AgentsService) private readonly agents: AgentsService,
    @Inject(AgentConnections) private readonly connections: AgentConnections,
    @Inject(LOGGER) private readonly logger: ApiLogger,
    @Inject(TeamsService) private readonly teams: TeamsService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
    @Inject(StatsService) private readonly stats: StatsService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(SettingsService) private readonly settingsSvc: SettingsService,
    @Inject(BetsService) private readonly bets: BetsService,
    @Inject(ShopService) private readonly shop: ShopService,
    @Inject(ServerCalendar) readonly calendar: ServerCalendar,
    @Inject(CONFIG) private readonly config: ApiConfig,
  ) {}

  /** What the server calendar needs of a tournament (also of one being made). */
  calendarView(t: {
    id?: string;
    agentId: string;
    kind?: string | null;
    udtJson?: string | null;
    settings: TournamentSettings;
  }): CalendarTournament {
    return {
      id: t.id ?? '',
      agentId: t.agentId,
      kind: t.kind ?? 'standard',
      udtJson: t.udtJson ?? null,
      settings: t.settings,
    };
  }

  /**
   * The servers a tournament may run on (decision 282): the pool for an automatic one (its own
   * server while the pool is empty), else its own.
   */
  private serversFor(agentId: string, auto: boolean): string[] {
    if (!auto) return [agentId];
    const pool = this.agents.pool().map((p) => p.agentId);
    return pool.length ? pool : [agentId];
  }

  /**
   * The reservation a start at `at` runs into on every server the tournament may take (the one
   * that ends first); null: a server is free then.
   */
  blockingAt(t: CalendarTournament, auto: boolean, at: number): Reservation | null {
    let first: Reservation | null = null;
    for (const agentId of this.serversFor(t.agentId, auto)) {
      const r = this.calendar.blocking({ ...t, agentId }, at);
      if (!r) return null;
      if (!first || r.to < first.to) first = r;
    }
    return first;
  }

  /** The earliest start from `start` on with a free server (a few tries). */
  nextFreeAt(t: CalendarTournament, auto: boolean, start: number): number {
    let at = start;
    for (let i = 0; i < 20; i++) {
      const r = this.blockingAt(t, auto, at);
      if (!r) return at;
      at = r.to;
    }
    return at;
  }

  /** A start that runs into a reservation of its server (the league evening) is refused. */
  private assertFree(
    t: CalendarTournament,
    scheduledAt: string | null | undefined,
    auto = false,
  ): void {
    if (!scheduledAt) return;
    const r = this.blockingAt(t, auto, Date.parse(scheduledAt));
    if (r)
      throw conflict('the server is reserved for {label} from {from} to {to}', {
        label: r.label,
        from: localTime(r.from, this.config.seasonTimeZone),
        to: localTime(r.to, this.config.seasonTimeZone),
      });
  }

  private now() {
    return new Date(this.clock.now()).toISOString();
  }

  get(id: string): TournamentRow | undefined {
    return this.db.select().from(tournaments).where(eq(tournaments.id, id)).get();
  }

  require(id: string): TournamentRow {
    const t = this.get(id);
    if (!t) throw notFound('tournament {id}', { id });
    return t;
  }

  byAgent(agentId: string): TournamentRow[] {
    return this.db.select().from(tournaments).where(eq(tournaments.agentId, agentId)).all();
  }

  settings(t: TournamentRow): TournamentSettings {
    return TournamentSettingsSchema.parse(JSON.parse(t.settingsJson));
  }

  /**
   * The bot pool; website bots with their current name, look and play style. Until the seeding
   * a control-center tournament takes the active bots as they are now.
   */
  botPool(t: TournamentRow): BotSpec[] {
    if (t.botsFromLibrary && t.phase === 'draft') return this.libraryPool(t.agentId, t.profileId);
    return this.bots.resolveSpecs(z.array(BotSpecSchema).parse(JSON.parse(t.botPoolJson)));
  }

  /**
   * The active bots of the control center with their skill (at most 64). Without any: the
   * bots of the server's configuration, else the stock bots.
   */
  libraryPool(agentId?: string, profileId?: string): BotSpec[] {
    const all = this.bots.list();
    const library = new Map(all.map((b) => [b.id, b]));
    const active = all
      .filter((b) => b.active)
      .slice(0, 64)
      .map((b) => this.bots.resolveSpec({ id: b.id, name: b.gameName, skill: b.skill }, library));
    if (active.length) return active;
    const inv = z
      .object({ bots: z.array(BotSpecSchema).max(64) })
      .safeParse(agentId && profileId ? this.agents.inventory(agentId, profileId) : undefined);
    if (inv.success && inv.data.bots.length) return inv.data.bots;
    return STOCK_BOTS.map((b) => ({ ...b }));
  }

  /**
   * The settings a tournament starts with (its first event, which the bridge plays by): the
   * website's SmartStockBots setting for every tournament - auto: on when the server has
   * SmartStockBots.u (unknown packages: off).
   */
  private launchSettings(t: TournamentRow, settings: TournamentSettings): TournamentSettings {
    const mode = this.settingsSvc.get().botAi.smartStockBots;
    const inv = z
      .object({ packages: z.array(z.string()) })
      .safeParse(this.agents.inventory(t.agentId, t.profileId));
    const has = inv.success
      ? inv.data.packages.some((p) => p.toLowerCase() === 'smartstockbots')
      : null;
    // On: also where the server was not scanned; a server known to lack it plays without (the
    // bridge would refuse the game).
    let on = mode === 'on' ? has !== false : mode === 'auto' && has === true;
    if (mode === 'on' && has === false) {
      this.logger.warn(`SmartStockBots is on, but server ${t.agentId}/${t.profileId} lacks it`);
      on = false;
    }
    return {
      ...settings,
      game: { ...settings.game, rules: { ...settings.game.rules, smartStockBots: on } },
    };
  }

  /** Checks a series template (as a tournament would be checked when it is created). */
  checkTemplate(t: Omit<CreateTournament, 'name'>): void {
    this.checkFields({
      settings: t.settings,
      botPool: t.botPool?.length
        ? this.bots.resolveSpecs(t.botPool)
        : this.libraryPool(t.agentId, t.profileId),
      agentId: t.agentId,
      profileId: t.profileId,
    });
    if (t.kind === 'udt') this.checkUdtSettings(t.settings);
  }

  /**
   * Clan teams (team tournaments with `clanTeams`): every clan with enough bots in the pool
   * plays as a bot team of its own (clan name, a random line-up of its bots).
   */
  private clanTeams(
    pool: BotSpec[],
    teamSize: number,
    rng: Rng,
  ): { name: string; tag: string; bots: BotSpec[] }[] {
    const byClan = new Map<string, { name: string; tag: string; bots: BotSpec[] }>();
    for (const b of pool) {
      const clan = this.bots.clanOf(b.id);
      if (!clan) continue;
      const entry = byClan.get(clan.id) ?? { name: clan.name, tag: clan.tag, bots: [] };
      if (!entry.bots.some((x) => x.id === b.id)) entry.bots.push(b);
      byClan.set(clan.id, entry);
    }
    return shuffle([...byClan.values()], rng)
      .filter((c) => c.bots.length >= teamSize)
      .map((c) => ({ ...c, bots: shuffle(c.bots, rng).slice(0, teamSize) }));
  }

  /** The pool without the bots that already play in a clan team (if enough bots are left). */
  private fillPool(pool: BotSpec[], teams: TeamEntrant[], need: number): BotSpec[] {
    const used = new Set(teams.flatMap((e) => e.bots.map((b) => b.name.toLowerCase())));
    const rest = pool.filter((b) => !used.has(b.name.toLowerCase()));
    const distinct = new Set(rest.map((b) => b.name.toLowerCase())).size;
    return distinct >= need ? rest : pool;
  }

  // ------------------------------------------------------------------------------------------
  // Drafts
  // ------------------------------------------------------------------------------------------

  private checkFields(f: {
    settings?: TournamentSettings;
    botPool?: BotSpec[];
    agentId?: string;
    profileId?: string;
  }) {
    if (f.settings) {
      const problems = [...settingsProblems(f.settings), ...gameProblems(f.settings)];
      if (problems.length) throw badRequest(problems.join('; '));
      const distinctBots = new Set((f.botPool ?? []).map((b) => b.name.toLowerCase())).size;
      if (f.settings.teamSize > 1 && f.botPool && distinctBots < 2 * f.settings.teamSize) {
        // Two full bot teams must be able to play each other.
        throw badRequest(
          'team tournaments of {teamSize} need at least {teamSize2} different bots in the pool',
          { teamSize: f.settings.teamSize, teamSize2: 2 * f.settings.teamSize },
        );
      }
    }
    if (f.agentId) {
      const agent = this.agents.require(f.agentId);
      const profiles = this.agents.info(agent).profiles;
      if (f.profileId && profiles && !profiles.some((p) => p.id === f.profileId)) {
        throw badRequest('agent {agentId} has no server profile {profileId}', {
          agentId: f.agentId,
          profileId: f.profileId,
        });
      }
    }
  }

  create(input: CreateTournament, by: User, opts: { seriesId?: string } = {}): TournamentRow {
    // Website bots get their current name (with clan tag) for the checks and the stored pool.
    const fromLibrary = !input.botPool?.length;
    const body = {
      ...input,
      botPool: fromLibrary
        ? this.libraryPool(input.agentId, input.profileId)
        : this.bots.resolveSpecs(input.botPool!),
    };
    this.checkFields(body);
    const season = this.seasons.current();
    const inSeason = !!season;
    // Dream Team tournaments belong to the running season, always (no switch of their own), also
    // from a series (it skips them out of season).
    if (body.kind === 'udt') {
      body.seasonal = true;
      if (!season) throw conflict('no season is running');
      this.checkUdtRules(UdtEventRulesSchema.parse(body.udt ?? {}), body.settings.size);
      this.checkUdtSettings(body.settings);
    }
    if (body.seasonal && !inSeason && !opts.seriesId) throw conflict('no season is running');
    this.assertFree(
      this.calendarView({
        ...(body.id ? { id: body.id } : {}),
        agentId: body.agentId,
        kind: body.kind ?? 'standard',
        udtJson:
          body.kind === 'udt' ? JSON.stringify(UdtEventRulesSchema.parse(body.udt ?? {})) : null,
        settings: body.settings,
      }),
      body.scheduledAt,
      body.serverAuto ?? false,
    );
    let id = body.id ?? slugify(body.name);
    if (this.get(id)) {
      if (body.id) throw conflict('tournament {id} exists', { id });
      id = `${id.slice(0, 50)}-${randomId(6).toLowerCase()}`;
    }
    this.db
      .insert(tournaments)
      .values({
        id,
        name: body.name,
        agentId: body.agentId,
        profileId: body.profileId,
        connectAddress: body.connectAddress || null,
        serverAuto: body.serverAuto ?? false,
        parallel: body.parallel ?? 1,
        settingsJson: JSON.stringify(body.settings),
        botPoolJson: JSON.stringify(body.botPool),
        botsFromLibrary: fromLibrary,
        autoStart: body.autoStart ?? false,
        registrationOpen: body.registrationOpen ?? true,
        scheduledAt: body.scheduledAt ?? null,
        notifyMode: body.notifyMode ?? 'default',
        webhookUrl: body.webhookUrl || null,
        seasonal: (body.seasonal ?? inSeason) && inSeason,
        seriesId: opts.seriesId ?? null,
        kind: body.kind ?? 'standard',
        udtJson:
          body.kind === 'udt' ? JSON.stringify(UdtEventRulesSchema.parse(body.udt ?? {})) : null,
        udtSeason: body.kind === 'udt' ? season!.number : null,
        createdBy: by.id,
        createdAt: this.now(),
      })
      .run();
    this.logger.info(`tournament ${id} created by ${by.displayName}`);
    this.notify.announceIfOpen(id);
    this.saved(id);
    return this.require(id);
  }

  update(id: string, input: UpdateTournament): TournamentRow {
    const t = this.require(id);
    // An empty pool switches to the control center's bots.
    const fromLibrary = input.botPool ? !input.botPool.length : undefined;
    const body = input.botPool
      ? {
          ...input,
          botPool: fromLibrary
            ? this.libraryPool(input.agentId ?? t.agentId, input.profileId ?? t.profileId)
            : this.bots.resolveSpecs(input.botPool),
        }
      : input;
    const structural =
      body.settings !== undefined ||
      body.agentId !== undefined ||
      body.profileId !== undefined ||
      (body.serverAuto !== undefined && body.serverAuto !== t.serverAuto);
    if (structural && t.phase !== 'draft') {
      throw conflict(
        'settings, agent and profile can only be changed in draft (reset the seeding first)',
      );
    }
    if (body.botPool && ACTIVE_PHASES.includes(t.phase)) {
      throw conflict('the bot pool cannot change while the tournament runs');
    }
    this.checkFields({
      settings: body.settings ?? (body.botPool ? this.settings(t) : undefined),
      botPool: body.botPool ?? this.botPool(t),
      agentId: body.agentId ?? (body.profileId ? t.agentId : undefined),
      profileId: body.profileId ?? t.profileId,
    });
    const set: Partial<TournamentRow> = {};
    if (body.name !== undefined) set.name = body.name;
    if (body.agentId !== undefined) set.agentId = body.agentId;
    if (body.profileId !== undefined) set.profileId = body.profileId;
    if (body.connectAddress !== undefined) set.connectAddress = body.connectAddress || null;
    if (body.serverAuto !== undefined) set.serverAuto = body.serverAuto;
    // Applies at the start: extra servers are taken then (decision 291).
    if (body.parallel !== undefined && body.parallel !== t.parallel) {
      if (ACTIVE_PHASES.includes(t.phase) || DONE_PHASES.includes(t.phase))
        throw conflict('parallel matches can only be changed before the start');
      set.parallel = body.parallel;
    }
    if (body.settings !== undefined) set.settingsJson = JSON.stringify(body.settings);
    if (body.botPool !== undefined) set.botPoolJson = JSON.stringify(body.botPool);
    if (fromLibrary !== undefined) set.botsFromLibrary = fromLibrary;
    if (body.registrationOpen !== undefined) set.registrationOpen = body.registrationOpen;
    if (body.scheduledAt !== undefined && body.scheduledAt !== t.scheduledAt) {
      set.scheduledAt = body.scheduledAt;
      set.remindedAt = null; // a new start gets a new reminder
    }
    if (body.notifyMode !== undefined) set.notifyMode = body.notifyMode;
    if (body.autoStart !== undefined) set.autoStart = body.autoStart;
    if (body.kind !== undefined || body.udt !== undefined) {
      if (t.phase !== 'draft') throw conflict('the kind of a tournament changes in draft only');
      const kind = body.kind ?? (t.kind as TournamentKind);
      set.kind = kind;
      const rules =
        kind === 'udt' ? UdtEventRulesSchema.parse(body.udt ?? this.udtRules(t) ?? {}) : null;
      if (rules) {
        const season = this.seasons.current();
        if (!season) throw conflict('no season is running');
        set.seasonal = true;
        // Turned into a Dream Team tournament now: it belongs to the running season.
        if (t.kind !== 'udt') set.udtSeason = season.number;
        this.checkUdtRules(rules, (body.settings ?? this.settings(t)).size);
        this.checkUdtSettings(body.settings ?? this.settings(t));
      } else set.udtSeason = null;
      // Entered teams paid by the old rules (ticket) and signed up for that kind: they leave first.
      const old = this.udtRules(t);
      const entered = t.kind === 'udt' ? (this.signupProviders.get('udt')?.entries(id) ?? []) : [];
      if (
        entered.length &&
        (!rules ||
          rules.ticket !== old?.ticket ||
          rules.ticketIndexed !== old?.ticketIndexed ||
          rules.finale !== old?.finale)
      )
        throw conflict(
          'teams have entered: the kind, the ticket and the finale change only without entries',
        );
      set.udtJson = rules ? JSON.stringify(rules) : null;
    } else if (t.kind === 'udt' && body.settings) {
      this.checkUdtRules(this.udtRules(t)!, body.settings.size);
      this.checkUdtSettings(body.settings);
    }
    if (body.webhookUrl !== undefined) set.webhookUrl = body.webhookUrl || null;
    // A new start, server or size must not run into a reservation (draft only, see above).
    if (
      t.phase === 'draft' &&
      (set.scheduledAt !== undefined ||
        body.agentId !== undefined ||
        body.settings !== undefined ||
        set.serverAuto !== undefined)
    )
      this.assertFree(
        this.calendarView({
          id,
          agentId: body.agentId ?? t.agentId,
          kind: set.kind ?? t.kind,
          udtJson: set.udtJson !== undefined ? set.udtJson : t.udtJson,
          settings: body.settings ?? this.settings(t),
        }),
        set.scheduledAt !== undefined ? set.scheduledAt : t.scheduledAt,
        set.serverAuto ?? t.serverAuto,
      );
    const udtNow = (body.kind ?? t.kind) === 'udt';
    if (!udtNow && body.seasonal !== undefined && body.seasonal !== t.seasonal) {
      if (body.seasonal && !this.seasons.current()) throw conflict('no season is running');
      set.seasonal = body.seasonal;
    }
    const oldTeamSize = this.settings(t).teamSize;
    if (Object.keys(set).length) {
      this.db.update(tournaments).set(set).where(eq(tournaments.id, id)).run();
      if (body.settings && body.settings.teamSize !== oldTeamSize) {
        if (body.settings.teamSize === 1) this.teams.dissolveAll(id);
        else this.teams.normalize(id, body.settings.teamSize, MAX_SUBS);
      }
      this.notifyDraft(id);
      this.notify.announceIfOpen(id);
      this.saved(id);
    }
    return this.require(id);
  }

  /** Called after a tournament was created or changed (the Dream Team lets AI managers enter). */
  private readonly saveHooks: ((t: TournamentRow) => void)[] = [];
  onSaved(fn: (t: TournamentRow) => void): void {
    this.saveHooks.push(fn);
  }

  private saved(id: string): void {
    const t = this.get(id);
    if (!t) return;
    for (const fn of this.saveHooks) {
      try {
        fn(t);
      } catch (err) {
        this.logger.warn(`after saving ${id}: ${String(err)}`);
      }
    }
  }

  /** Called before a tournament is deleted (the Dream Team gives entry tickets back). */
  private readonly removeHooks: ((t: TournamentRow) => void)[] = [];
  onRemove(fn: (t: TournamentRow) => void): void {
    this.removeHooks.push(fn);
  }

  /** Called by the website reset after the tournaments are gone (the Dream Team wipes its data). */
  private readonly resetHooks: (() => void)[] = [];
  onResetAll(fn: () => void): void {
    this.resetHooks.push(fn);
  }

  remove(id: string): void {
    const t = this.require(id);
    if (ACTIVE_PHASES.includes(t.phase)) throw conflict('abort the tournament before deleting it');
    for (const fn of this.removeHooks) fn(t);
    this.db.delete(tournaments).where(eq(tournaments.id, id)).run();
    this.log.forget(id);
    this.drawDrops.delete(id);
    this.hub.clearLive(id);
  }

  /**
   * Website reset (settings page): deletes every tournament with its log, registrations and
   * teams, and every season; statistics, ratings and records are gone with them, and the data of
   * add-ons (Dream Team) through their reset hooks. Users, bots, clans, servers and settings
   * stay. Not while a tournament is checking in or running.
   */
  resetAll(): { tournaments: number; seasons: number } {
    const all = this.db.select().from(tournaments).all();
    const active = all.filter((t) => ACTIVE_PHASES.includes(t.phase));
    if (active.length)
      throw conflict('abort the running tournaments first: {list}', {
        list: active.map((t) => t.name).join(', '),
      });
    for (const t of all) this.remove(t.id);
    for (const fn of this.resetHooks) fn();
    // Shop purchases were paid with the seasons' Neuro: they go with them (looks too).
    this.db.delete(shopPurchases).run();
    // So do the ledger's bookings (Dream Team rewards, purchases, salaries).
    this.db.delete(neuroLedger).run();
    this.db.update(users).set({ lookJson: null }).run();
    const seasons = this.seasons.clearAll();
    this.stats.clearCache();
    this.logger.warn(`website reset: ${all.length} tournaments and ${seasons} seasons deleted`);
    return { tournaments: all.length, seasons };
  }

  /**
   * The projection with the current names of the control center's bots (renamed or moved to
   * another clan after the seeding); the event log keeps the names of the time.
   */
  private withCurrentBotNames<T extends { entrants: Record<string, Entrant> }>(proj: T): T {
    const names = this.bots.gameNames();
    if (!names.size) return proj;
    const entrants: Record<string, Entrant> = {};
    for (const [id, e] of Object.entries(proj.entrants)) {
      // Dream Team lineups play under their manager's tag and team name.
      if (udtManagerOf(id)) entrants[id] = e;
      else if (e.kind === 'bot' && e.bot.id && names.has(e.bot.id)) {
        const name = names.get(e.bot.id)!;
        entrants[id] = { ...e, displayName: name, bot: { ...e.bot, name } };
      } else if (e.kind === 'team' && e.bots.some((b) => b.id && names.has(b.id))) {
        entrants[id] = {
          ...e,
          bots: e.bots.map((b) => (b.id && names.has(b.id) ? { ...b, name: names.get(b.id)! } : b)),
        };
      } else entrants[id] = e;
    }
    return { ...proj, entrants };
  }

  private notifyDraft(id: string) {
    const t = this.require(id);
    this.hub.publish(id, { type: 'change', headSeq: t.headSeq, phase: t.phase });
  }

  // ------------------------------------------------------------------------------------------
  // Players and spectators
  // ------------------------------------------------------------------------------------------

  registered(id: string): User[] {
    const provider = this.signupProviders.get(this.get(id)?.kind ?? 'standard');
    if (provider) {
      const ids = provider.entries(id).map((e) => e.userId);
      if (!ids.length) return [];
      const byId = new Map(
        this.db
          .select()
          .from(users)
          .where(inArray(users.id, ids))
          .all()
          .map((u) => [u.id, u]),
      );
      return ids.flatMap((u) => (byId.has(u) ? [byId.get(u)!] : []));
    }
    return this.db
      .select({ user: users })
      .from(registrations)
      .innerJoin(users, eq(users.id, registrations.userId))
      .where(eq(registrations.tournamentId, id))
      .orderBy(asc(registrations.createdAt), asc(users.displayKey))
      .all()
      .map((r) => r.user);
  }

  private watching(id: string): User[] {
    return this.db
      .select({ user: users })
      .from(watchers)
      .innerJoin(users, eq(users.id, watchers.userId))
      .where(eq(watchers.tournamentId, id))
      .orderBy(asc(watchers.createdAt))
      .all()
      .map((r) => r.user);
  }

  private readonly signupProviders = new Map<string, SignupProvider>();

  /**
   * A game of the Dream Team league (set by UdtLeagueService): its evening, matchday, clubs and
   * whether the user's club plays. Null for every other tournament.
   */
  leagueOf: (t: TournamentRow, userId: string) => LeagueTag | null = () => null;
  /** A challenge of the Dream Team (set by UdtChallengesService, decision 340). */
  challengeOf: (t: TournamentRow, userId: string) => ChallengeTag | null = () => null;
  /** A Neuro Brawl of the Dream Team (set by UdtBrawlService, decision 403). */
  brawlOf: (t: TournamentRow, userId: string) => BrawlTag | null = () => null;
  /** The Neuro Brawl's block of the tournament page (decision 406): rules, field, places. */
  brawlDetailOf: (t: TournamentRow, userId: string) => unknown = () => null;
  /**
   * Finished tournaments by log head (the list and the archive search): the winner, the final
   * and every entrant's place (decision 426: the start page's results).
   */
  private readonly champions = new Map<
    string,
    {
      head: number;
      id: string | undefined;
      entrant: Entrant | undefined;
      final: FinalView | null;
      places: Map<string, number>;
      entrants: Record<string, Entrant>;
    }
  >();
  registerSignupProvider(kind: TournamentKind, provider: SignupProvider): void {
    this.signupProviders.set(kind, provider);
  }

  /** The tournament's page and list change (an add-on took a sign-up). */
  changed(id: string): void {
    if (this.get(id)) this.notifyDraft(id);
  }

  register(id: string, user: User): void {
    const t = this.require(id);
    const provider = this.signupProviders.get(t.kind);
    if (provider) {
      provider.enter(t, user);
      this.notifyDraft(id);
      return;
    }
    if (t.phase !== 'draft')
      throw conflict('registration is closed: the bracket is already seeded');
    if (!t.registrationOpen) throw conflict('registration is closed');
    if (this.teams.registration(id, user.id)) return;
    this.assertNoOverlap(t, user.id);
    const settings = this.settings(t);
    const teams = this.teams.list(id);
    const solos = this.teams.solos(id).length + 1;
    if (
      !fits({ size: settings.size, teamSize: settings.teamSize, teams: teams.map(shapeOf), solos })
    )
      throw conflict('the tournament is full');
    this.teams.setMembership(id, user.id, null, false);
    this.notifyDraft(id);
  }

  /**
   * Nobody signs up for two tournaments that overlap in time (decision 282): with several
   * servers both could start at once. Tournaments without a start time do not count.
   */
  private assertNoOverlap(t: TournamentRow, userId: string): void {
    if (!t.scheduledAt) return;
    const from = Date.parse(t.scheduledAt);
    const to = from + estimateMs(this.settings(t));
    const others = this.db
      .select({ t: tournaments })
      .from(registrations)
      .innerJoin(tournaments, eq(tournaments.id, registrations.tournamentId))
      .where(and(eq(registrations.userId, userId), notInArray(tournaments.phase, DONE_PHASES)))
      .all()
      .map((r) => r.t)
      .filter((x) => x.id !== t.id && x.scheduledAt);
    for (const o of others) {
      const f2 = Date.parse(o.scheduledAt!);
      if (f2 < to && f2 + estimateMs(this.settings(o)) > from)
        throw conflict('you are signed up for {name} at the same time', { name: o.name });
    }
  }

  unregister(id: string, userId: string): void {
    const t = this.require(id);
    if (t.phase !== 'draft') throw conflict('the bracket is already seeded');
    const provider = this.signupProviders.get(t.kind);
    if (provider) {
      provider.leave(t, userId);
      this.notifyDraft(id);
      return;
    }
    const teamId = this.teams.registration(id, userId)?.teamId;
    this.db
      .delete(registrations)
      .where(and(eq(registrations.tournamentId, id), eq(registrations.userId, userId)))
      .run();
    if (teamId) this.teams.repair(id, teamId);
    this.notifyDraft(id);
  }

  // ------------------------------------------------------------------------------------------
  // Teams (team deathmatch)
  // ------------------------------------------------------------------------------------------

  private requireTeamDraft(id: string, opts: { open?: boolean } = {}) {
    const t = this.require(id);
    const settings = this.settings(t);
    if (settings.teamSize < 2) throw conflict('this is not a team tournament');
    if (this.signupProviders.has(t.kind))
      throw conflict('teams sign up on their own page here (Dream Team: the manager enters)');
    if (t.phase !== 'draft') throw conflict('teams are fixed: the bracket is already seeded');
    if (opts.open && !t.registrationOpen) throw conflict('registration is closed');
    return { t, settings };
  }

  private requireManager(team: { captainId: string }, user: User) {
    if (!user.isAdmin && team.captainId !== user.id)
      throw forbidden('only the captain can do this');
  }

  /** Throws unless every solo player still finds a starter place after a change. */
  private ensureFits(settings: TournamentSettings, teams: TeamShape[], solos: number) {
    if (!fits({ size: settings.size, teamSize: settings.teamSize, teams, solos })) {
      throw conflict('the tournament is full');
    }
  }

  createTeam(id: string, user: User, body: CreateTeam) {
    const { settings } = this.requireTeamDraft(id, { open: true });
    const reg = this.teams.registration(id, user.id);
    if (reg?.teamId) throw conflict('leave your team first');
    if (!reg) this.assertNoOverlap(this.require(id), user.id);
    const teams = this.teams.list(id).map(shapeOf);
    const solos = this.teams.solos(id).length - (reg ? 1 : 0);
    this.ensureFits(
      settings,
      [...teams, { id: 'new', members: [{ userId: user.id, sub: false }] }],
      solos,
    );
    const row = this.teams.create(id, user, body);
    this.notifyDraft(id);
    return row;
  }

  /** What an invite link points to (shown before joining). */
  invitePreview(id: string, code: string) {
    this.require(id);
    const team = this.teams.byInvite(id, code);
    return {
      teamId: team.id,
      name: team.name,
      tag: team.tag,
      members: team.members.map((m) => ({ displayName: m.user.displayName, sub: m.sub })),
    };
  }

  joinTeam(id: string, user: User, code: string) {
    const { settings } = this.requireTeamDraft(id, { open: true });
    const team = this.teams.byInvite(id, code);
    const reg = this.teams.registration(id, user.id);
    if (reg?.teamId === team.id) return;
    if (reg?.teamId) throw conflict('leave your team first');
    if (!reg) this.assertNoOverlap(this.require(id), user.id);
    const role = joinRole(shapeOf(team), settings.teamSize);
    if (!role) throw conflict('the team is full');
    const teams = this.teams.list(id).map((t) =>
      t.id === team.id
        ? {
            ...shapeOf(t),
            members: [...shapeOf(t).members, { userId: user.id, sub: role === 'sub' }],
          }
        : shapeOf(t),
    );
    this.ensureFits(settings, teams, this.teams.solos(id).length - (reg ? 1 : 0));
    this.teams.setMembership(id, user.id, team.id, role === 'sub');
    this.notifyDraft(id);
    this.notify.teamJoined(id, { name: team.name, captainId: team.captainId }, user);
  }

  updateTeam(id: string, teamId: string, user: User, body: UpdateTeam) {
    this.requireTeamDraft(id);
    this.requireManager(this.teams.get(id, teamId), user);
    this.teams.update(id, teamId, body);
    this.notifyDraft(id);
  }

  newInvite(id: string, teamId: string, user: User): string {
    this.requireTeamDraft(id);
    this.requireManager(this.teams.get(id, teamId), user);
    return this.teams.newInvite(id, teamId);
  }

  /** Deletes a team; its members stay registered without a team. */
  removeTeam(id: string, teamId: string, user: User) {
    const { settings } = this.requireTeamDraft(id);
    const team = this.teams.get(id, teamId);
    this.requireManager(team, user);
    const teams = this.teams
      .list(id)
      .filter((t) => t.id !== teamId)
      .map(shapeOf);
    this.ensureFits(settings, teams, this.teams.solos(id).length + team.members.length);
    this.teams.remove(id, teamId);
    this.notifyDraft(id);
  }

  /** A member leaves the team (or the captain/an admin removes them); they stay registered solo. */
  removeMember(id: string, teamId: string, userId: string, user: User) {
    const { settings } = this.requireTeamDraft(id);
    const team = this.teams.get(id, teamId);
    if (userId !== user.id) this.requireManager(team, user);
    if (!team.members.some((m) => m.user.id === userId))
      throw notFound('member {userId}', { userId });
    const teams = this.teams
      .list(id)
      .map((t) =>
        t.id === teamId
          ? { ...shapeOf(t), members: shapeOf(t).members.filter((m) => m.userId !== userId) }
          : shapeOf(t),
      );
    this.ensureFits(settings, teams, this.teams.solos(id).length + 1);
    this.teams.setMembership(id, userId, null, false);
    this.teams.repair(id, teamId);
    this.notifyDraft(id);
  }

  /** Admin: puts a registered player into a team (or makes them solo). */
  moveMember(id: string, userId: string, body: MoveMember) {
    const { settings } = this.requireTeamDraft(id);
    const reg = this.teams.registration(id, userId);
    if (!reg) throw notFound('registration of {userId}', { userId });
    if (body.teamId) {
      const target = this.teams.get(id, body.teamId);
      const others = target.members.filter((m) => m.user.id !== userId);
      if (others.length >= settings.teamSize + MAX_SUBS) throw conflict('the team is full');
      if (!body.sub && others.filter((m) => !m.sub).length >= settings.teamSize)
        throw conflict('the team has all its starters');
    }
    this.teams.setMembership(id, userId, body.teamId, body.teamId ? body.sub : false);
    if (reg.teamId && reg.teamId !== body.teamId) this.teams.repair(id, reg.teamId);
    this.notifyDraft(id);
  }

  /**
   * Who starts. Before seeding the database changes; afterwards a `team.lineupSet` event goes into
   * the log (the bridge applies it from the next game on).
   */
  setLineup(id: string, teamId: string, user: User, starters: string[]) {
    const t = this.require(id);
    const settings = this.settings(t);
    if (settings.teamSize < 2) throw conflict('this is not a team tournament');
    const unique = [...new Set(starters)];
    if (unique.length > settings.teamSize)
      throw badRequest('at most {teamSize} starters', { teamSize: settings.teamSize });
    if (t.phase === 'draft') {
      const team = this.teams.get(id, teamId);
      this.requireManager(team, user);
      const unknown = unique.filter((u) => !team.members.some((m) => m.user.id === u));
      if (unknown.length) throw badRequest('not in the team: {list}', { list: unknown.join(', ') });
      this.teams.setStarters(id, teamId, unique);
      this.notifyDraft(id);
      return;
    }
    if (t.phase === 'finished' || t.phase === 'aborted')
      throw conflict('the tournament is {phase}', { phase: t.phase });
    const entrant = this.log.projection(id)?.entrants[teamId];
    if (entrant?.kind !== 'team') throw notFound('team {teamId}', { teamId });
    this.requireManager({ captainId: entrant.captainUserId ?? '' }, user);
    const unknown = unique.filter((u) => !entrant.members.some((m) => m.userId === u));
    if (unknown.length) throw badRequest('not in the team: {list}', { list: unknown.join(', ') });
    const head = t.headSeq;
    const res = this.log.append(id, head, [
      {
        type: 'team.lineupSet',
        actor: { kind: user.isAdmin ? 'admin' : 'player', id: user.id },
        data: { entrantId: teamId, starters: unique },
      },
    ]);
    if (!res.accepted) throw conflict(res.reason);
    this.syncServers(this.require(id), head);
  }

  /** Admin: puts every solo player into a team (see formTeams). */
  buildTeams(id: string) {
    const { t, settings } = this.requireTeamDraft(id);
    this.applyFormTeams(t, settings, createRng(`${id}-teams-${this.clock.now()}`));
    this.notifyDraft(id);
  }

  private applyFormTeams(t: TournamentRow, settings: TournamentSettings, rng: Rng) {
    const solos = this.teams.solos(t.id);
    if (!solos.length) return;
    let formed;
    try {
      formed = formTeams({
        size: settings.size,
        teamSize: settings.teamSize,
        teams: this.teams.list(t.id).map(shapeOf),
        solos: solos.map((u) => u.id),
        rng,
      });
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    for (const f of formed.fills) this.teams.setMembership(t.id, f.userId, f.teamId, false);
    for (const group of formed.created) {
      const [captain, ...rest] = group.map((uid) => solos.find((u) => u.id === uid) as User);
      const row = this.teams.create(
        t.id,
        captain as User,
        { name: `Team ${(captain as User).displayName}` },
        { uniqueSuffix: true },
      );
      for (const u of rest) this.teams.setMembership(t.id, u.id, row.id, false);
    }
  }

  async watch(id: string, user: User): Promise<void> {
    const t = this.require(id);
    if (t.phase === 'finished' || t.phase === 'aborted') throw conflict('the tournament is over');
    this.db
      .insert(watchers)
      .values({ tournamentId: id, userId: user.id, createdAt: this.now() })
      .onConflictDoNothing()
      .run();
    await this.pushAccess(t);
    this.notifyDraft(id);
  }

  async unwatch(id: string, userId: string): Promise<void> {
    const t = this.require(id);
    this.db
      .delete(watchers)
      .where(and(eq(watchers.tournamentId, id), eq(watchers.userId, userId)))
      .run();
    if (ACTIVE_PHASES.includes(t.phase) && this.connections.isOnline(t.agentId)) {
      if (!this.access(t).some((a) => a.userId === userId)) {
        await this.connections
          .command(t.agentId, { kind: 'access.revoke', tournamentId: id, userIds: [userId] })
          .catch((e: Error) => this.logger.warn(`access.revoke: ${e.message}`));
      }
    }
    this.notifyDraft(id);
  }

  /** Entrant per website user (the player in 1v1, the team in team tournaments). */
  private entrantByUser(proj: TournamentProjection | undefined): Map<string, Entrant> {
    const out = new Map<string, Entrant>();
    for (const e of Object.values(proj?.entrants ?? {})) {
      for (const userId of entrantUserIds(e)) out.set(userId, e);
    }
    return out;
  }

  /**
   * Who may join the game server: the players first (those of the current match before everyone
   * else, so they always fit into the mod's 64 entries), then spectators who clicked "watch".
   */
  access(t: TournamentRow): AccessEntry[] {
    const proj = this.log.projection(t.id);
    const byUser = this.entrantByUser(proj);
    const out: AccessEntry[] = [];
    const seen = new Set<string>();
    const add = (e: AccessEntry) => {
      if (seen.has(e.userId) || out.length >= MAX_ACCESS) return;
      seen.add(e.userId);
      out.push(e);
    };
    const playing = new Set(Object.values(proj?.liveMatches ?? {}).flatMap((m) => m.entrants));
    const players = this.registered(t.id);
    const inMatch = (u: User) => playing.has(byUser.get(u.id)?.id ?? '');
    for (const u of [...players.filter(inMatch), ...players.filter((u) => !inMatch(u))]) {
      const entrant = byUser.get(u.id);
      const member =
        entrant?.kind === 'team' ? entrant.members.find((m) => m.userId === u.id) : undefined;
      add({
        userId: u.id,
        displayName:
          entrant?.kind === 'human' ? entrant.displayName : (member?.displayName ?? u.displayName),
        token: u.joinToken,
        ...(entrant && entrant.kind !== 'bot' ? { entrantId: entrant.id } : {}),
      });
    }
    for (const u of this.watching(t.id)) {
      add({ userId: u.id, displayName: u.displayName, token: u.joinToken });
    }
    return out;
  }

  /** Re-sends the access list to the bridge while the tournament runs (token changes, watchers). */
  async pushAccess(t: TournamentRow): Promise<void> {
    if (!ACTIVE_PHASES.includes(t.phase)) return;
    const entries = this.access(t);
    // Every server of the tournament (parallel matches: spectators join the extra ones too).
    for (const agentId of this.serversOf(t)) {
      if (!this.connections.isOnline(agentId)) continue;
      await this.connections
        .command(agentId, { kind: 'access.upsert', tournamentId: t.id, entries })
        .catch((e: Error) => this.logger.warn(`access.upsert for ${t.id}: ${e.message}`));
    }
  }

  /**
   * A new match was called: when more people have access than the mod's list holds, the list
   * changes with the match (its players come first), so the bridge gets it again.
   */
  async refreshAccessForMatch(id: string): Promise<void> {
    const t = this.get(id);
    if (!t) return;
    if (this.registered(id).length + this.watching(id).length <= MAX_ACCESS) return;
    await this.pushAccess(t);
  }

  /** A user changed their token or name: refresh running tournaments they belong to. */
  async userChanged(userId: string): Promise<void> {
    const active = this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ACTIVE_PHASES))
      .all();
    for (const t of active) {
      if (this.access(t).some((a) => a.userId === userId)) await this.pushAccess(t);
    }
  }

  // ------------------------------------------------------------------------------------------
  // Seeding
  // ------------------------------------------------------------------------------------------

  private readonly lineupProviders = new Map<string, LineupProvider>();

  /** Add-ons (Dream Team) say who plays in their kind of tournament. */
  registerLineupProvider(kind: TournamentKind, provider: LineupProvider): void {
    this.lineupProviders.set(kind, provider);
  }

  /** The rules of a Dream Team tournament (null for other kinds). */
  /**
   * The season a Dream Team tournament belongs to (null: not one, or made out of season): the
   * stored one, for older tournaments the season of their creation.
   */
  udtSeason(t: TournamentRow): number | null {
    if (t.kind !== 'udt') return null;
    return t.udtSeason ?? this.seasons.at(Date.parse(t.createdAt))?.number ?? null;
  }

  /**
   * Whether a tournament of this kind can be made now (Dream Team: switched on, in season; with a
   * start: one in the running season, so a series makes the next season's cups once it runs).
   */
  canMake(kind: TournamentKind | undefined, start?: number): boolean {
    if (kind !== 'udt') return true;
    const season = this.seasons.current();
    if (!this.settingsSvc.get().udt.enabled || !season) return false;
    return start === undefined || this.seasons.at(start)?.number === season.number;
  }

  /** Dream Team matches are played, never simulated (owner, 23.10.). */
  private checkUdtSettings(settings: TournamentSettings): void {
    if (settings.botMatchMode === 'simulate')
      throw badRequest('Dream Team matches are played, not simulated (bot matches: watch)');
  }

  /** High stakes needs at least `minTeams` human teams: they must fit into the bracket. */
  private checkUdtRules(rules: UdtEventRules, size: number): void {
    if (rules.ticket && rules.minTeams > size)
      throw badRequest('high stakes needs {minTeams} teams, the bracket has {size} places', {
        minTeams: rules.minTeams,
        size,
      });
  }

  udtRules(t: TournamentRow): UdtEventRules | null {
    if (t.kind !== 'udt') return null;
    try {
      return UdtEventRulesSchema.parse(t.udtJson ? JSON.parse(t.udtJson) : {});
    } catch {
      return UdtEventRulesSchema.parse({});
    }
  }

  seed(id: string, body: Seed, by: User): TournamentProjection {
    const t = this.require(id);
    if (t.phase !== 'draft' && t.phase !== 'seeded') {
      throw conflict('cannot seed in phase {phase}', { phase: t.phase });
    }
    if (t.kind !== 'standard') return this.seedByProvider(t, body, by);
    if (t.botsFromLibrary) {
      // The control center's bots as they are now: fixed for this bracket.
      t.botPoolJson = JSON.stringify(this.libraryPool(t.agentId, t.profileId));
      this.db
        .update(tournaments)
        .set({ botPoolJson: t.botPoolJson })
        .where(eq(tournaments.id, id))
        .run();
    }
    const settings = this.settings(t);
    const teamMode = settings.teamSize > 1;
    const rngSeed = body.rngSeed ?? `${id}-${this.clock.now()}`;
    const rng = createRng(rngSeed);
    let humans: Entrant[];
    const bots: Entrant[] = [];
    if (teamMode) {
      if (this.teams.solos(id).length) {
        if (body.mode === 'manual')
          throw badRequest('form the teams first: some players have no team');
        if (t.phase !== 'draft') throw badRequest('reset the seeding to change the teams');
        this.applyFormTeams(t, settings, rng);
      }
      humans = this.teams.list(id).map((v) => this.teamEntrant(v, settings.teamSize));
      const needed = Math.max(0, settings.size - humans.length);
      const clans = settings.clanTeams
        ? this.clanTeams(this.botPool(t), settings.teamSize, rng).slice(0, needed)
        : [];
      for (let n = 1; n <= settings.size; n++) {
        const clan = clans[n - 1];
        bots.push({
          id: botTeamId(n),
          kind: 'team',
          displayName: clan?.name ?? 'Bots',
          ...(clan ? { tag: clan.tag } : {}),
          members: [],
          bots: clan?.bots ?? [],
        });
      }
    } else {
      humans = this.registered(id).map((u) => ({
        id: userEntrantId(u.id),
        kind: 'human',
        displayName: u.displayName,
        userId: u.id,
      }));
      for (const spec of this.botPool(t)) {
        const e = botEntrant(spec);
        if (!bots.some((b) => b.id === e.id)) bots.push(e);
      }
    }
    // Nobody registered: a tournament of bots only (everybody can watch).
    if (humans.length > settings.size) {
      const params = { n: humans.length, size: settings.size };
      throw teamMode
        ? badRequest('{n} teams do not fit into a bracket of {size}', params)
        : badRequest('{n} players do not fit into a bracket of {size}', params);
    }
    const humanIds = humans.map((h) => h.id);
    const botIds = bots.map((b) => b.id);
    const byRating = body.mode === 'auto' && body.humanOrder === 'rating';
    let slots: string[];
    let entrants: Entrant[] = [];
    try {
      if (byRating) {
        ({ slots, entrants } = this.seedByRating(t, settings, humans, bots, rng));
      } else if (body.mode === 'auto') {
        slots = buildSlots({
          size: settings.size,
          humans: humanIds,
          // Teams: bot teams are interchangeable, the clan teams (first) always play.
          botPool: teamMode ? botIds.slice(0, settings.size - humanIds.length) : botIds,
          humanOrder: body.humanOrder === 'seeded' ? 'seeded' : 'random',
          // "Draw at random" mixes everybody: players are not placed on top for being human.
          // The bot placement setting applies to registration order (and rating).
          botPlacement: body.humanOrder === 'seeded' ? settings.botPlacement : 'random',
          rng,
        });
      } else {
        if (body.slots.length !== settings.size) {
          throw new Error(`expected ${settings.size} slots, got ${body.slots.length}`);
        }
        const known = new Set([...humanIds, ...botIds]);
        const placed = body.slots.filter((s): s is string => s !== null);
        const unknown = placed.filter((s) => !known.has(s));
        if (unknown.length) throw new Error(`unknown entrants: ${unknown.join(', ')}`);
        if (new Set(placed).size !== placed.length) throw new Error('an entrant is placed twice');
        const missing = humanIds.filter((h) => !placed.includes(h));
        if (missing.length) throw new Error(`not placed: ${missing.join(', ')}`);
        slots = fillEmptySlots(body.slots, botIds, rng);
      }
      if (!byRating) {
        const used = new Set(slots);
        entrants = [...humans, ...bots].filter((e) => used.has(e.id));
        if (teamMode)
          entrants = this.fillTeamsWithBots(
            t,
            slots,
            entrants as TeamEntrant[],
            settings.teamSize,
            rng,
          );
      }
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    const ratings = this.entrantRatings(settings, entrants);
    const actor = { kind: 'admin' as const, id: by.id };
    const batch: NewTournamentEvent[] = [];
    const head = this.log.load(id).length;
    if (head === 0) {
      batch.push({
        type: 'tournament.created',
        actor,
        data: { tournamentId: id, name: t.name, settings: this.launchSettings(t, settings) },
      });
    }
    batch.push({
      type: 'seeding.set',
      actor,
      data: {
        entrants,
        rngSeed,
        bracket: {
          format: settings.format,
          size: settings.size,
          slots,
          grandFinalReset: settings.grandFinalReset,
          bestOf: settings.bestOf,
        },
        ...(ratings ? { ratings } : {}),
      },
    });
    const res = this.log.append(id, head, batch);
    if (!res.accepted) throw conflict(res.reason);
    this.syncServers(t, head);
    return res.projection;
  }

  /**
   * Seeding of a Dream Team (or other add-on) tournament: the provider's entrants, filled up with
   * its fill entrants, drawn at random into the slots.
   */
  private seedByProvider(t: TournamentRow, body: Seed, by: User): TournamentProjection {
    const provider = this.lineupProviders.get(t.kind);
    if (!provider)
      throw conflict('tournaments of kind {kind} cannot be seeded now', { kind: t.kind });
    const settings = this.settings(t);
    const rngSeed = body.rngSeed ?? `${t.id}-${this.clock.now()}`;
    const rng = createRng(rngSeed);
    const { entrants: main, fill, dropped = [], slots: fixed } = provider(t, settings, rng);
    if (main.length > settings.size)
      throw badRequest('{n} teams do not fit into a bracket of {size}', {
        n: main.length,
        size: settings.size,
      });
    let slots: string[];
    try {
      slots = fixed
        ? fixedSlots(fixed, settings.size, [...main, ...fill])
        : buildSlots({
            size: settings.size,
            humans: main.map((e) => e.id),
            botPool: fill.map((e) => e.id).slice(0, settings.size - main.length),
            humanOrder: 'random',
            botPlacement: 'random',
            rng,
          });
    } catch (e) {
      throw badRequest((e as Error).message);
    }
    const used = new Set(slots);
    const entrants = [...main, ...fill].filter((e) => used.has(e.id));
    // Ratings for the bracket and the betting bots' tips (Dream Team: the bots' own ratings at
    // their skill in the game; without them every side looked the same).
    const ratings = this.entrantRatings(settings, entrants);
    const actor = { kind: 'admin' as const, id: by.id };
    const batch: NewTournamentEvent[] = [];
    const head = this.log.load(t.id).length;
    if (head === 0)
      batch.push({
        type: 'tournament.created',
        actor,
        data: { tournamentId: t.id, name: t.name, settings: this.launchSettings(t, settings) },
      });
    batch.push({
      type: 'seeding.set',
      actor,
      data: {
        entrants,
        rngSeed,
        bracket: {
          format: settings.format,
          size: settings.size,
          slots,
          grandFinalReset: settings.grandFinalReset,
          bestOf: settings.bestOf,
        },
        ...(ratings ? { ratings } : {}),
      },
    });
    const res = this.log.append(t.id, head, batch);
    if (!res.accepted) throw conflict(res.reason);
    this.drawDrops.set(t.id, dropped);
    this.syncServers(t, head);
    return res.projection;
  }

  /** Teams left out of the last draw of a tournament (for the answer to the organizer). */
  private readonly drawDrops = new Map<string, DrawDrop[]>();

  takeDrawDrops(id: string): DrawDrop[] {
    const out = this.drawDrops.get(id) ?? [];
    this.drawDrops.delete(id);
    return out;
  }

  private teamEntrant(v: TeamView, teamSize: number): TeamEntrant {
    return {
      id: v.id,
      kind: 'team',
      displayName: v.name,
      ...(v.tag ? { tag: v.tag } : {}),
      captainUserId: v.captainId,
      // Starters first; substitutes move up when the team has fewer starters than places.
      members: v.members.map((m, i) => ({
        userId: m.user.id,
        displayName: m.user.displayName,
        sub: i >= teamSize,
      })),
      bots: [],
    };
  }

  /** Bots for the starter places nobody fills, and names for the teams made of bots only. */
  private fillTeamsWithBots(
    t: TournamentRow,
    slots: string[],
    entrants: TeamEntrant[],
    teamSize: number,
    rng: Rng,
  ): TeamEntrant[] {
    const ordered = slots.map((id) => entrants.find((e) => e.id === id) as TeamEntrant);
    const need = ordered.map((e) => Math.max(0, teamSize - e.members.length - e.bots.length));
    const pool = this.fillPool(this.botPool(t), ordered, Math.max(0, ...need));
    return this.nameBotTeams(ordered, assignBots(need, pool, rng), rng);
  }

  /** Adds the bots to the teams and names the teams made of bots only. */
  private nameBotTeams(teams: TeamEntrant[], fills: BotSpec[][], rng: Rng): TeamEntrant[] {
    const taken = new Set(
      teams.filter((e) => e.members.length).map((e) => e.displayName.toLowerCase()),
    );
    for (const e of teams) if (e.bots.length) taken.add(e.displayName.toLowerCase());
    // Clan teams keep their name; other teams of bots get one from the list, in random order.
    const unnamed = teams.filter((e) => !e.members.length && !e.bots.length);
    const names = pickTeamNames(
      this.settingsSvc.get().teamNames,
      unnamed.length,
      taken,
      rng,
      botTeamName,
    );
    return teams.map((e, i) => ({
      ...e,
      ...(unnamed.includes(e) ? { displayName: names[unnamed.indexOf(e)]! } : {}),
      bots: [...e.bots, ...(fills[i] ?? [])],
    }));
  }

  /** Strength (rating) of a player or bot in this tournament's mode. */
  private strengthOf(settings: TournamentSettings, ref: { userId?: string; bot?: BotSpec }) {
    const mode = statMode(settings);
    if (ref.userId) return this.stats.strength(mode, userKey(ref.userId));
    // Ratings are kept under the bot's id (`botKey(id ?? name)`, decision 181), not its name.
    return this.stats.strength(mode, botKey(ref.bot!.id ?? ref.bot!.name), ref.bot!.skill);
  }

  /**
   * A bot's rating as the bracket and the match show it (decision 405: the cups' rating cap):
   * its rating in the tournament's mode, its skill as the game gets it on top.
   */
  botRating(settings: TournamentSettings, botId: string, skill: number): number {
    return this.strengthOf(settings, { bot: { id: botId, name: botId, skill } });
  }

  /** Strength of an entrant: the player, the bot, or the average of a team's starters and bots. */
  private entrantStrength(settings: TournamentSettings, e: Entrant): number {
    if (e.kind === 'human') return this.strengthOf(settings, { userId: e.userId });
    if (e.kind === 'bot') return this.strengthOf(settings, { bot: e.bot });
    return teamStrength([
      ...teamStarters(e, settings.teamSize).map((m) =>
        this.strengthOf(settings, { userId: m.userId }),
      ),
      ...e.bots.map((b) => this.strengthOf(settings, { bot: b })),
    ]);
  }

  /** Ratings of the seeded entrants (shown in the bracket); undefined if they cannot be read. */
  private entrantRatings(
    settings: TournamentSettings,
    entrants: Entrant[],
  ): Record<string, number> | undefined {
    try {
      return Object.fromEntries(entrants.map((e) => [e.id, this.entrantStrength(settings, e)]));
    } catch (err) {
      // A nicety: a broken log elsewhere must not stop the seeding.
      this.logger.warn(`ratings for the seeding: ${String(err)}`);
      return undefined;
    }
  }

  /**
   * Seeding by rating: bots chosen and spread so that the teams come out about equally strong
   * (1v1: bots close to the players' level), then the strongest meet late.
   */
  private seedByRating(
    t: TournamentRow,
    settings: TournamentSettings,
    humans: Entrant[],
    bots: Entrant[],
    rng: Rng,
  ): { slots: string[]; entrants: Entrant[] } {
    const pool: RatedBot[] = this.botPool(t).map((spec) => ({
      spec,
      strength: this.strengthOf(settings, { bot: spec }),
    }));
    const missing = settings.size - humans.length;
    const strengths = new Map<string, number>();
    let entrants: Entrant[];
    let botIds: string[];
    if (settings.teamSize > 1) {
      const teams = [...humans, ...bots.slice(0, missing)] as TeamEntrant[];
      const need = teams.map((e) =>
        Math.max(0, settings.teamSize - e.members.length - e.bots.length),
      );
      const free = this.fillPool(
        pool.map((p) => p.spec),
        teams,
        Math.max(0, ...need),
      );
      const fills = balanceBots(
        teams.map((e, i) => ({
          // Players and the clan bots already in the team.
          humans: [
            ...teamStarters(e, settings.teamSize).map((m) =>
              this.strengthOf(settings, { userId: m.userId }),
            ),
            ...e.bots.map((b) => this.strengthOf(settings, { bot: b })),
          ],
          need: need[i]!,
        })),
        pool.filter((p) => free.includes(p.spec)),
        settings.teamSize,
        rng,
      );
      entrants = this.nameBotTeams(teams, fills, rng);
      botIds = entrants.slice(humans.length).map((e) => e.id);
    } else {
      const picked = pickBotsNear(
        pool,
        missing,
        humans.map((h) => this.entrantStrength(settings, h)),
        rng,
      );
      if (picked.length < missing)
        throw new Error(`the bot pool has ${picked.length} bots, ${missing} are needed`);
      const chosen = picked.map((b) =>
        bots.find((e) => e.kind === 'bot' && e.bot.name === b.spec.name)!,
      );
      entrants = [...humans, ...chosen];
      botIds = chosen.map((e) => e.id);
    }
    for (const e of entrants) strengths.set(e.id, this.entrantStrength(settings, e));
    const slots = ratingSlots({
      humans: humans.map((h) => h.id),
      bots: botIds,
      strength: (id) => strengths.get(id) ?? 0,
      botPlacement: settings.botPlacement,
      rng,
    });
    return { slots, entrants };
  }

  /** Rating changes per game of a season tournament. */
  /** Match page: entrants, games with the players' statistics (current bot names). */
  matchDetail(id: string, matchId: string): MatchDetail {
    const t = this.require(id);
    const proj = this.log.projection(t.id);
    const d = proj ? matchDetail(this.log.load(t.id), proj, matchId) : undefined;
    if (!d) throw notFound('match {matchId}', { matchId });
    const names = this.bots.gameNames();
    const current = this.withCurrentBotNames(proj!);
    for (const s of d.entrants) {
      s.name = current.entrants[s.id]?.displayName ?? s.name;
      if (udtManagerOf(s.id)) continue; // Dream Team: the names with the team tag
      for (const b of s.bots) if (b.id && names.has(b.id)) b.name = names.get(b.id)!;
    }
    for (const g of d.games)
      for (const p of g.players) if (p.botId && names.has(p.botId)) p.name = names.get(p.botId)!;
    const records = this.raceRecords(t);
    if (records.length) d.records = records;
    return d;
  }

  /** Monster Hunt: the season's map records at its monster skill, without its own runs. */
  private raceRecords(t: TournamentRow): NonNullable<MatchDetail['records']> {
    const s = this.settings(t);
    if (s.game.adapter !== 'ut99-mh') return [];
    try {
      const season = this.seasonOf(t);
      if (season === undefined) return [];
      const skill = Number((s.game.rules as { monsterSkill?: number }).monsterSkill ?? 5);
      return this.stats
        .mapRecords(season, t.id)
        .filter((r) => r.monsterSkill === skill)
        .map((r) => ({ map: r.map, finalMs: r.finalMs, team: r.team }));
    } catch (err) {
      this.logger.warn(`records of ${t.id}: ${String(err)}`);
      return [];
    }
  }

  ratings(id: string): RatedGame[] {
    const t = this.require(id);
    return t.seasonal ? this.stats.tournamentRatings(id) : [];
  }

  /**
   * The season a tournament counts for: the season of its first game; before the first game the
   * running season (where it would count if it started now). Undefined: no season tournament.
   */
  seasonOf(t: TournamentRow): number | undefined {
    // Dream Team tournaments: the season they belong to (they count for no season statistics).
    if (t.kind === 'udt') return this.udtSeason(t) ?? undefined;
    if (!t.seasonal) return undefined;
    try {
      const played = this.stats.seasonOfTournament(t.id);
      if (played !== undefined) return played;
      if (this.stats.facts().some((f) => f.tournamentId === t.id && f.games.length + f.runs.length))
        return undefined; // played outside every season
    } catch (err) {
      this.logger.warn(`season of ${t.id}: ${String(err)}`);
    }
    return this.seasons.current()?.number;
  }

  /** Throws away the seeding (allowed until check-in opens). */
  resetToDraft(id: string): void {
    const t = this.require(id);
    if (t.phase !== 'seeded') throw conflict('cannot reset in phase {phase}', { phase: t.phase });
    this.log.clear(id);
    this.syncToAgent(this.require(id), 0);
  }

  // ------------------------------------------------------------------------------------------
  // Running (through the bridge agent)
  // ------------------------------------------------------------------------------------------

  /**
   * Sends the log (from `fromSeq`) and the access list to a server of the tournament (its own by
   * default) if it is connected. `eventsOnly`: only the new events (parallel matches: what another
   * server wrote, decision 291), the rest is unchanged.
   */
  syncToAgent(
    t: TournamentRow,
    fromSeq: number,
    agentId = t.agentId,
    opts: { eventsOnly?: boolean } = {},
  ): void {
    if (!this.connections.isOnline(agentId)) return;
    const log = this.log.load(t.id);
    const key = `${t.id} ${agentId}`;
    let from = fromSeq > log.length ? 0 : fromSeq;
    // A server that missed a sync gets what it is missing too.
    const known = this.synced.get(key);
    if (known !== undefined && known < from) from = known;
    const lanes = this.lanesOf(t).length;
    this.connections.send(agentId, {
      type: 'tournament.sync',
      payload: opts.eventsOnly
        ? {
            tournamentId: t.id,
            fromSeq: from,
            events: log.slice(from),
            access: [],
            eventsOnly: true,
            lanes,
          }
        : {
            tournamentId: t.id,
            fromSeq: from,
            events: log.slice(from),
            access: this.access(t),
            records: this.mapRecordsFor(t),
            bots: this.botPersonalities(t),
            dedications: this.dedications(t),
            betWindowSec: this.betWindowSec(t),
            antiIdle: this.settingsSvc.get().botAi.level,
            skillCurve: this.settingsSvc.get().botAi.skillCurve,
            lanes,
            spectateHz: spectateHz(this.settingsSvc.get()),
          },
    });
    this.synced.set(key, log.length);
  }

  /**
   * Sends every server of the running tournaments its settings again (a setting they apply at
   * once changed, e.g. the live map, decision 341); no new events.
   */
  resyncActive(): void {
    const active = this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ACTIVE_PHASES))
      .all();
    for (const t of active) {
      const head = this.log.load(t.id).length;
      for (const agentId of this.serversOf(t)) this.syncToAgent(t, head, agentId);
    }
  }

  /** How far each server's copy of a log is known to reach (`tournamentId agentId`). */
  private readonly synced = new Map<string, number>();

  /** A server stored events itself (its copy reaches `seq`). */
  markSynced(tournamentId: string, agentId: string, seq: number): void {
    this.synced.set(`${tournamentId} ${agentId}`, seq);
  }

  /** A server connected: what it has comes with its hello. */
  forgetSynced(agentId: string): void {
    for (const k of [...this.synced.keys()]) if (k.endsWith(` ${agentId}`)) this.synced.delete(k);
  }

  /**
   * The log changed: every server of the tournament gets it (parallel matches, decision 291),
   * except the one that wrote the events (it has them with the answer).
   */
  syncServers(t: TournamentRow, fromSeq: number, except?: string): void {
    for (const agentId of this.serversOf(t)) {
      if (agentId === except) continue;
      // The others only need the events; the main server gets everything it always got.
      this.syncToAgent(t, fromSeq, agentId, { eventsOnly: agentId !== t.agentId || !!except });
    }
  }

  // ------------------------------------------------------------------------------------------
  // Parallel matches (decision 291): extra servers (lanes) play matches without players
  // ------------------------------------------------------------------------------------------

  /** The extra servers a tournament plays on now. */
  lanesOf(t: TournamentRow): { agentId: string; profileId: string }[] {
    try {
      return z
        .array(z.object({ agentId: z.string(), profileId: z.string() }))
        .parse(JSON.parse(t.lanesJson));
    } catch {
      return [];
    }
  }

  /** Every server of a tournament: its own first, then the extra ones. */
  serversOf(t: TournamentRow): string[] {
    return [t.agentId, ...this.lanesOf(t).map((l) => l.agentId)];
  }

  /** Whether a server takes part in a tournament (its own or an extra one). */
  servesTournament(t: TournamentRow, agentId: string): boolean {
    return this.serversOf(t).includes(agentId);
  }

  /** The server playing a match (an extra server, or the tournament's own). */
  serverOfMatch(t: TournamentRow, matchId: string): string {
    return this.log.projection(t.id)?.liveMatches[matchId]?.server ?? t.agentId;
  }

  /** Started or running tournaments that use a server as an extra server. */
  laneTournaments(agentId: string): TournamentRow[] {
    return this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ['seeded', ...ACTIVE_PHASES]))
      .all()
      .filter((t) => t.lanesJson !== '[]' && this.lanesOf(t).some((l) => l.agentId === agentId));
  }

  private setLanes(id: string, lanes: { agentId: string; profileId: string }[]): TournamentRow {
    this.db
      .update(tournaments)
      .set({ lanesJson: JSON.stringify(lanes) })
      .where(eq(tournaments.id, id))
      .run();
    return this.require(id);
  }

  /** Bridges from 0.4.0 on know extra servers (both the tournament's own and the extra ones). */
  private lanesCapable(agentId: string): boolean {
    const v = this.agents.get(agentId)
      ? this.agents.info(this.agents.get(agentId)!).agentVersion
      : undefined;
    const [maj = 0, min = 0] = (v ?? '0.0').split('.').map((x) => Number(x) || 0);
    return maj > 0 || min >= 4;
  }

  /** A pairing an extra server may play: bots against bots, not simulated. */
  private laneCanPlay(p: TournamentProjection, entrants: readonly (string | null)[]): boolean {
    if (p.settings.botMatchMode === 'simulate') return false;
    return entrants.every((e) => e !== null && isBotEntrant(p.entrants[e]));
  }

  /**
   * At the start: free servers of the pool for the matches without players, up to `parallel`
   * servers in all and no more than there are bot pairings (they start after the main server).
   */
  private pickLanes(t: TournamentRow): TournamentRow {
    const p = this.log.projection(t.id);
    if (t.parallel <= 1 || !p || p.settings.botMatchMode === 'simulate') return t;
    if (!this.lanesCapable(t.agentId)) {
      this.logger.warn(`tournament ${t.id}: its server's bridge is too old for parallel matches`);
      return t;
    }
    const bots = Object.values(p.entrants).filter((e) => isBotEntrant(e)).length;
    const want = Math.min(t.parallel - 1, Math.floor(bots / 2));
    if (want <= 0) return t;
    const picked = this.freeServers(t, new Set([t.agentId]))
      .filter((c) => this.lanesCapable(c.agentId))
      .slice(0, want);
    if (!picked.length) {
      this.logger.info(`tournament ${t.id}: no free extra server, it plays on one server`);
      return t;
    }
    for (const l of picked) this.claims.set(l.agentId, { id: t.id, at: this.clock.now() });
    this.logger.info(`tournament ${t.id} also plays on ${picked.map((l) => l.agentId).join(', ')}`);
    return this.setLanes(t.id, picked);
  }

  /** Starts (or resumes) an extra server; one that fails is dropped. */
  private async runLane(t: TournamentRow, lane: { agentId: string; profileId: string }) {
    try {
      this.syncToAgent(t, 0, lane.agentId);
      await this.connections.command(lane.agentId, {
        kind: 'tournament.run',
        tournamentId: t.id,
        profileId: lane.profileId,
        botPool: this.botPool(t),
        lane: true,
      });
    } catch (err) {
      this.logger.warn(`extra server ${lane.agentId} of ${t.id} failed: ${String(err)}`);
      this.dropLanes(t.id, [lane.agentId], false);
    }
  }

  /** An extra server connected again: it goes on with its tournament. */
  resumeLanesOn(agentId: string, knownSeq: Record<string, number>): void {
    for (const t of this.laneTournaments(agentId)) {
      if (!ACTIVE_PHASES.includes(t.phase)) continue;
      const lane = this.lanesOf(t).find((l) => l.agentId === agentId)!;
      this.syncToAgent(t, knownSeq[t.id] ?? 0, agentId);
      void this.connections
        .command(agentId, {
          kind: 'tournament.run',
          tournamentId: t.id,
          profileId: lane.profileId,
          botPool: this.botPool(t),
          lane: true,
        })
        .catch((e: Error) => this.logger.warn(`resume ${t.id} on ${agentId}: ${e.message}`));
    }
  }

  /** Removes extra servers from a tournament; `leave`: tell them (their game server stops). */
  private dropLanes(id: string, agentIds: string[], leave = true): void {
    const t = this.get(id);
    if (!t || !agentIds.length) return;
    const row = this.setLanes(
      id,
      this.lanesOf(t).filter((l) => !agentIds.includes(l.agentId)),
    );
    for (const a of agentIds) {
      if (this.claims.get(a)?.id === id) this.claims.delete(a);
      if (leave && this.connections.isOnline(a))
        void this.connections
          .command(a, { kind: 'tournament.leave', tournamentId: id })
          .catch((e: Error) => this.logger.warn(`release ${a} from ${id}: ${e.message}`));
    }
    this.logger.info(`tournament ${id}: extra servers ${agentIds.join(', ')} released`);
    if (ACTIVE_PHASES.includes(row.phase)) this.syncToAgent(row, row.headSeq);
  }

  /**
   * After every change of the log: extra servers that are no longer needed are released. All of
   * them when the tournament is over; an idle one when no match without players is ready for it
   * and there are more servers than matches without players left to play.
   */
  releaseLanes(id: string): void {
    const t = this.get(id);
    if (!t || t.lanesJson === '[]') return;
    const lanes = this.lanesOf(t);
    if (!ACTIVE_PHASES.includes(t.phase)) {
      this.dropLanes(
        id,
        lanes.map((l) => l.agentId),
      );
      return;
    }
    const p = this.log.projection(id);
    const bracket = p?.bracket;
    if (!p || !bracket || p.phase === 'checkIn') return;
    const live = Object.values(p.liveMatches);
    const open = playableMatches(bracket).filter(
      (m) => !p.liveMatches[m.id] && this.laneCanPlay(p, m.entrants),
    );
    if (open.length) return;
    // Matches still to come that an extra server could play (players' matches stay on the main).
    const left = bracket.matches.filter(
      (m) =>
        (m.status === 'waiting' || m.status === 'ready') &&
        !p.liveMatches[m.id] &&
        m.entrants.every((e) => e === null || isBotEntrant(p.entrants[e])),
    ).length;
    const idle = lanes.filter((l) => !live.some((m) => m.server === l.agentId));
    const release: string[] = [];
    let servers = 1 + lanes.length;
    for (const l of idle) {
      if (servers <= left) break;
      release.push(l.agentId);
      servers--;
    }
    if (release.length) this.dropLanes(id, release);
  }

  /** Free servers of the pool for a tournament: its own first (online, not busy, not reserved, with its maps). */
  private freeServers(
    t: TournamentRow,
    exclude: Set<string> = new Set(),
  ): { agentId: string; profileId: string }[] {
    const settings = this.settings(t);
    const view = this.calendarView({ ...t, settings });
    const now = this.clock.now();
    const maps = (settings.game.rules as { mapPool?: string[] }).mapPool ?? [];
    const pool = this.agents.pool();
    const candidates = [
      ...pool.filter((p) => p.agentId === t.agentId),
      ...pool.filter((p) => p.agentId !== t.agentId),
    ].filter((c) => !exclude.has(c.agentId));
    const hasMaps = (agentId: string, profileId: string) => {
      const inv = z
        .object({ maps: z.array(z.object({ id: z.string() })) })
        .safeParse(this.agents.inventory(agentId, profileId));
      if (!inv.success) return true;
      const ids = new Set(inv.data.maps.map((m) => m.id.toLowerCase()));
      return maps.every((m) => ids.has(m.toLowerCase()));
    };
    return candidates.filter(
      (c) =>
        this.connections.isOnline(c.agentId) &&
        !this.busyWith(c.agentId, t.id) &&
        !this.calendar.blocking({ ...view, agentId: c.agentId }, now) &&
        hasMaps(c.agentId, c.profileId),
    );
  }

  /** Betting phase length for the bridge: only season tournaments in season take bets. */
  private betWindowSec(t: TournamentRow): number {
    const season = this.seasons.current();
    return t.seasonal && season ? season.betting.windowSec : 0;
  }

  /** Neuro shop: the approved dedications of the tournament's players. */
  private dedications(t: TournamentRow) {
    try {
      const names = new Map<string, string>();
      for (const e of Object.values(this.log.projection(t.id)?.entrants ?? {})) {
        if (e.kind === 'human') names.set(e.userId, e.displayName);
        if (e.kind === 'team') for (const m of e.members) names.set(m.userId, m.displayName);
      }
      return this.shop.dedications(names).slice(0, 64);
    } catch (err) {
      this.logger.warn(`dedications for ${t.id}: ${String(err)}`);
      return [];
    }
  }

  /** Personalities (chat lines, rivals) of the website bots of the pool and the entrants. */
  private botPersonalities(t: TournamentRow) {
    try {
      const ids = this.botPool(t).flatMap((b) => (b.id ? [b.id] : []));
      // The names in the game (Dream Team bots play under their manager's tag).
      const names = new Map<string, string>();
      for (const e of Object.values(this.log.projection(t.id)?.entrants ?? {})) {
        if (e.kind === 'bot' && e.bot.id) {
          ids.push(e.bot.id);
          names.set(e.bot.id, e.bot.name);
        }
        if (e.kind === 'team')
          for (const b of e.bots)
            if (b.id) {
              ids.push(b.id);
              names.set(b.id, b.name);
            }
      }
      return this.bots.personalities(ids, this.bets.botBetNews([...new Set(ids)]), names);
    } catch (err) {
      this.logger.warn(`bot personalities for ${t.id}: ${String(err)}`);
      return [];
    }
  }

  /**
   * Monster Hunt: the map records for the HUD (season records for the tournament's monster
   * skill); undefined for other games. A tournament that counts for no season shows the records
   * of the running or last season, but cannot set new ones.
   */
  private mapRecordsFor(t: TournamentRow): MapRecords | undefined {
    const settings = this.settings(t);
    if (settings.game.adapter !== 'ut99-mh') return undefined;
    // Every season game can set a map record, Dream Team games too (Mario 31.10.).
    const counts = this.seasonOf(t) !== undefined;
    try {
      const season =
        this.seasonOf(t) ?? (this.seasons.current() ?? this.seasons.latestStarted())?.number;
      const skillRule = (settings.game.rules as { monsterSkill?: unknown }).monsterSkill;
      const skill = typeof skillRule === 'number' ? skillRule : 5;
      const maps = season === undefined ? [] : this.stats.mapRecords(season);
      return {
        counts,
        maps: maps
          .filter((r) => r.monsterSkill === skill)
          .map((r) => ({
            map: r.map.slice(0, 64),
            finalMs: Math.max(0, Math.round(r.finalMs)),
            by: (r.team || r.members.map((m) => m.name).join(', ')).slice(0, 64),
          })),
      };
    } catch (err) {
      // The HUD line is a nicety: a broken log elsewhere must not stop the sync.
      this.logger.warn(`map records for ${t.id}: ${String(err)}`);
      return { counts, maps: [] };
    }
  }

  async run(id: string): Promise<void> {
    let t = this.require(id);
    if (t.phase !== 'seeded' && !ACTIVE_PHASES.includes(t.phase)) {
      throw conflict('cannot run a tournament in phase {phase}', { phase: t.phase });
    }
    if (t.phase === 'seeded') {
      // Several servers (decision 282): nobody plays in two tournaments at once.
      this.assertPlayersFree(t);
      if (t.serverAuto) t = this.assignServer(t);
    }
    if (!this.connections.isOnline(t.agentId))
      throw conflict('agent {agentId} is offline', { agentId: t.agentId });
    const other = this.busyWith(t.agentId, id);
    if (other)
      throw conflict('agent {agentId} is busy with {name}', {
        agentId: t.agentId,
        name: other.name,
      });
    const starting = t.phase === 'seeded';
    if (starting) this.claims.set(t.agentId, { id, at: this.clock.now() });
    // Parallel matches (decision 291): extra servers are picked first, so the tournament's own
    // server knows about them before its first match (it leaves bot matches to them).
    if (starting) t = this.pickLanes(t);
    try {
      this.syncToAgent(t, 0);
      await this.connections.command(t.agentId, {
        kind: 'tournament.run',
        tournamentId: id,
        profileId: t.profileId,
        botPool: this.botPool(t),
      });
    } catch (err) {
      if (this.claims.get(t.agentId)?.id === id) this.claims.delete(t.agentId);
      if (starting)
        this.dropLanes(
          id,
          this.lanesOf(t).map((l) => l.agentId),
          false,
        );
      throw err;
    }
    if (starting) for (const l of this.lanesOf(t)) await this.runLane(this.require(id), l);
  }

  /**
   * Servers a tournament was just sent to (decision 282): until the bridge opens the check-in
   * the tournament is still "seeded", so a second start in the same moment would pick the
   * same server. A claim counts for two minutes.
   */
  private readonly claims = new Map<string, { id: string; at: number }>();

  /** The tournament a server is busy with (running, or just sent to it), if any. */
  private busyWith(agentId: string, exceptId: string): TournamentRow | undefined {
    const running = this.byAgent(agentId).find(
      (x) => x.id !== exceptId && ACTIVE_PHASES.includes(x.phase),
    );
    if (running) return running;
    // An extra server of another tournament (decision 291).
    const lane = this.laneTournaments(agentId).find((x) => x.id !== exceptId);
    if (lane) return lane;
    const claim = this.claims.get(agentId);
    if (!claim || claim.id === exceptId || this.clock.now() - claim.at > 120_000) return undefined;
    const t = this.get(claim.id);
    return t?.phase === 'seeded' && t.agentId === agentId ? t : undefined;
  }

  /**
   * An automatic tournament takes a free server of the pool (decision 282): online, not busy,
   * not reserved for something else now, with the tournament's maps (if it was scanned). Its
   * preferred server first, then the pool in order.
   */
  private assignServer(t: TournamentRow): TournamentRow {
    if (!this.agents.pool().length) return t; // no pool: its own server, as before
    const free = this.freeServers(t)[0];
    if (!free) throw conflict('no free server in the pool');
    if (free.agentId !== t.agentId || free.profileId !== t.profileId) {
      this.db
        .update(tournaments)
        .set({ agentId: free.agentId, profileId: free.profileId })
        .where(eq(tournaments.id, t.id))
        .run();
      this.logger.info(`tournament ${t.id} plays on server ${free.agentId}`);
    }
    return this.require(t.id);
  }

  /**
   * Who plays in a tournament (decision 282): its players (user ids), Dream Team managers and
   * league clubs. Bots of the control center may play on two servers at once.
   */
  private participants(id: string): Set<string> {
    const p = this.log.projection(id);
    const out = new Set<string>();
    for (const e of Object.values(p?.entrants ?? {})) {
      for (const u of entrantUserIds(e)) out.add(`u:${u}`);
      const manager = udtManagerOf(e.id);
      if (manager) out.add(`m:${manager}`);
      if (e.id.startsWith('lg-')) out.add(`c:${e.id}`);
    }
    return out;
  }

  /** A start waits while one of its players, managers or clubs plays in another tournament. */
  private assertPlayersFree(t: TournamentRow): void {
    const mine = this.participants(t.id);
    if (!mine.size) return;
    const active = this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ACTIVE_PHASES))
      .all()
      .filter((x) => x.id !== t.id);
    for (const other of active) {
      if ([...this.participants(other.id)].some((k) => mine.has(k)))
        throw conflict('players of this tournament still play in {name}', { name: other.name });
    }
  }

  /** Calls off a seeded tournament that never ran (autostart: no free server). */
  cancelSeeded(id: string, reason: string, by: User): void {
    const t = this.require(id);
    if (t.phase !== 'seeded') throw conflict('cannot cancel in phase {phase}', { phase: t.phase });
    const res = this.log.append(id, t.headSeq, [
      { type: 'tournament.aborted', actor: { kind: 'admin', id: by.id }, data: { reason } },
    ]);
    if (!res.accepted) throw conflict(res.reason);
  }

  /** Tournaments that start by themselves and whose start time has come (oldest first). */
  dueAutoStarts(now: number): TournamentRow[] {
    return this.db
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.autoStart, true), inArray(tournaments.phase, ['draft', 'seeded'])))
      .orderBy(asc(tournaments.scheduledAt))
      .all()
      .filter((t) => t.scheduledAt && Date.parse(t.scheduledAt) <= now);
  }

  /** Autostart gave up (seeding failed for an hour): the tournament waits for an admin. */
  stopAutoStart(id: string): void {
    this.db.update(tournaments).set({ autoStart: false }).where(eq(tournaments.id, id)).run();
  }

  async command(id: string, cmd: Command, by: User): Promise<void> {
    const t = this.require(id);
    const online = this.connections.isOnline(t.agentId);
    if (cmd.kind === 'abort' && !online) {
      // The bridge is gone: the website closes the tournament on its own.
      if (t.phase === 'finished' || t.phase === 'aborted' || t.phase === 'draft') {
        throw conflict('cannot abort in phase {phase}', { phase: t.phase });
      }
      const res = this.log.append(id, t.headSeq, [
        {
          type: 'tournament.aborted',
          actor: { kind: 'admin', id: by.id },
          data: { reason: cmd.reason },
        },
      ]);
      if (!res.accepted) throw conflict(res.reason);
      this.releaseLanes(id);
      return;
    }
    if (!online) throw conflict('agent {agentId} is offline', { agentId: t.agentId });
    if (!ACTIVE_PHASES.includes(t.phase))
      throw conflict('the tournament is not running ({phase})', { phase: t.phase });
    switch (cmd.kind) {
      case 'forceStart':
        return this.connections.command(t.agentId, {
          kind: 'tournament.forceStart',
          tournamentId: id,
        });
      case 'pause':
        return this.connections.command(t.agentId, {
          kind: 'tournament.pause',
          tournamentId: id,
          reason: cmd.reason,
        });
      case 'resume':
        return this.connections.command(t.agentId, { kind: 'tournament.resume', tournamentId: id });
      case 'abort':
        return this.connections.command(t.agentId, {
          kind: 'tournament.abort',
          tournamentId: id,
          reason: cmd.reason,
        });
      case 'announce':
        return this.connections.command(t.agentId, { kind: 'announce', message: cmd.message });
      case 'restart': {
        const cm = this.playedMatch(id, cmd.matchId);
        if (!cm) throw conflict('no match is being played right now');
        if (!cm.map) throw conflict('{matchId} has no map yet (map vote)', { matchId: cm.matchId });
        return this.connections.command(cm.server ?? t.agentId, {
          kind: 'match.restart',
          tournamentId: id,
          matchId: cm.matchId,
        });
      }
      case 'forfeitRun': {
        const cm = this.playedMatch(id, cmd.matchId);
        if (!cm?.runOrder) throw conflict('no Monster Hunt run is being played right now');
        return this.connections.command(cm.server ?? t.agentId, {
          kind: 'match.forfeitRun',
          tournamentId: id,
          matchId: cm.matchId,
        });
      }
    }
  }

  /** A match being played: the given one (parallel matches), else the main server's. */
  private playedMatch(id: string, matchId?: string) {
    const p = this.log.projection(id);
    return matchId ? p?.liveMatches[matchId] : p?.currentMatch;
  }

  /**
   * Admin: sets the winner of a match whose two entrants are known. For the current match the
   * bridge ends the game on the server; a corrected earlier result makes later results that
   * depended on it void (those matches are played again). Works while the bridge is offline too:
   * it gets the event when it reconnects.
   */
  override(id: string, body: Override, by: User): void {
    const t = this.require(id);
    if (t.phase !== 'running' && t.phase !== 'paused')
      throw conflict('results can only be set while the tournament runs ({phase})', {
        phase: t.phase,
      });
    const p = this.log.projection(id);
    const node = p?.bracket?.byId[body.matchId];
    if (!p || !node) throw notFound('match {matchId}', { matchId: body.matchId });
    const [a, b] = node.entrants;
    if (!a || !b || (node.status !== 'ready' && node.status !== 'completed'))
      throw conflict('{matchId} cannot be decided yet (entrants not known)', {
        matchId: body.matchId,
      });
    if (body.winnerId !== a && body.winnerId !== b)
      throw badRequest('{winnerId} does not play in {matchId}', {
        winnerId: body.winnerId,
        matchId: body.matchId,
      });
    const head = t.headSeq;
    const res = this.log.append(id, head, [
      {
        type: 'match.result',
        actor: { kind: 'admin', id: by.id },
        data: {
          result: {
            matchId: body.matchId,
            entrants: [a, b],
            winnerId: body.winnerId,
            outcome: 'override',
          },
        },
      },
    ]);
    if (!res.accepted) throw conflict(res.reason);
    this.syncServers(this.require(id), head);
    this.releaseLanes(id);
  }

  // ------------------------------------------------------------------------------------------
  // Views
  // ------------------------------------------------------------------------------------------

  /** The rows of the list with their registration counts (and the user's own registration). */
  private listRows(user: User, where?: ReturnType<typeof inArray>) {
    const q = this.db
      .select({
        t: tournaments,
        registered: sql<number>`(select count(*) from registrations r where r.tournament_id = ${tournaments.id})`,
        mine: sql<number>`(select count(*) from registrations r where r.tournament_id = ${tournaments.id} and r.user_id = ${user.id})`,
        // Unqualified "id" would bind to teams.id inside the subquery, so name the outer table.
        teamCount: sql<number>`(select count(*) from teams x where x.tournament_id = "tournaments"."id")`,
      })
      .from(tournaments);
    return (where ? q.where(where) : q).orderBy(desc(tournaments.createdAt)).all();
  }

  /**
   * The tournaments (newest first); `active`: only those not finished or aborted (the overview;
   * the rest is in the archive).
   */
  list(user: User, scope?: 'active') {
    const rows = this.listRows(
      user,
      scope === 'active' ? notInArray(tournaments.phase, DONE_PHASES) : undefined,
    );
    return rows.map((r) => this.summary(r, user));
  }

  /**
   * Finished and aborted tournaments, newest first (by start, else creation), filtered and in
   * pages: `before` is the `next` of the previous page.
   */
  archive(user: User, f: ArchiveQuery) {
    const rows = this.listRows(user, inArray(tournaments.phase, DONE_PHASES));
    const at = (t: TournamentRow) => t.scheduledAt ?? t.createdAt;
    const key = (t: TournamentRow) => `${at(t)}|${t.id}`;
    const q = f.q?.trim().toLowerCase();
    const names = q ? this.bots.gameNames() : undefined;
    const hit = rows
      .filter((r) => {
        const t = r.t;
        if (f.status && t.phase !== f.status) return false;
        if (f.series && t.seriesId !== f.series) return false;
        if (
          f.kind &&
          !kindMatches(
            t,
            f.kind,
            !!this.udtRules(t)?.league,
            !!this.udtRules(t)?.challenge,
            !!this.udtRules(t)?.brawl,
          )
        )
          return false;
        if (f.mode && !modeMatches(this.settings(t), f.mode)) return false;
        if (f.mine && !this.isMine(r, user)) return false;
        if (q && !t.name.toLowerCase().includes(q)) {
          const champ = this.championName(t, names);
          if (!champ?.toLowerCase().includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (key(a.t) < key(b.t) ? 1 : key(a.t) > key(b.t) ? -1 : 0));
    const from = f.before ? hit.findIndex((r) => key(r.t) < f.before!) : 0;
    const page = from < 0 ? [] : hit.slice(from, from + f.limit);
    const more = from >= 0 && from + f.limit < hit.length;
    return {
      items: page.map((r) => this.summary(r, user)),
      total: hit.length,
      aborted: hit.filter((r) => r.t.phase === 'aborted').length,
      next: more ? key(page[page.length - 1]!.t) : null,
    };
  }

  /** Whether the user plays in the tournament (registration, Dream Team entry, league club). */
  private isMine(r: { t: TournamentRow; mine: number }, user: User): boolean {
    if (this.leagueOf(r.t, user.id)?.mine) return true;
    if (this.challengeOf(r.t, user.id)?.mine) return true;
    if (this.brawlOf(r.t, user.id)?.mine) return true;
    const provider = this.signupProviders.get(r.t.kind);
    return provider ? provider.entries(r.t.id).some((e) => e.userId === user.id) : r.mine > 0;
  }

  /** The current in-game names of the website bots (for `championName`). */
  botNames(): Map<string, string> {
    return this.bots.gameNames();
  }

  /**
   * The winner's name, with the current names of website bots (a rename shows at once). The
   * winner is cached until the tournament's log grows; `names`: `BotsService.gameNames()`, passed
   * in when asking for many tournaments.
   */
  championName(t: TournamentRow, names?: Map<string, string>): string | undefined {
    const hit = this.finished(t);
    const e = hit.entrant;
    if (!e || !hit.id) return undefined;
    // Dream Team lineups play under their manager's tag and team name.
    if (e.kind !== 'bot' || !e.bot.id || udtManagerOf(hit.id)) return e.displayName;
    return (names ?? this.bots.gameNames()).get(e.bot.id) ?? e.displayName;
  }

  /** A finished tournament's winner, final and places (cached by log head). */
  private finished(t: TournamentRow) {
    let hit = this.champions.get(t.id);
    if (!hit || hit.head !== t.headSeq) {
      const loaded = t.phase === 'finished' ? this.log.projection(t.id) : undefined;
      const proj = loaded ? this.withCurrentBotNames(loaded) : undefined;
      const id = proj?.championId;
      hit = {
        head: t.headSeq,
        id,
        entrant: id ? proj.entrants[id] : undefined,
        final: proj ? finalOf(proj) : null,
        places: new Map(
          (proj?.bracket?.standings ?? [])
            .filter((x) => x.placement !== null)
            .map((x) => [x.entrantId, x.placement!]),
        ),
        entrants: proj?.entrants ?? {},
      };
      this.champions.set(t.id, hit);
    }
    return hit;
  }

  /**
   * The start page's results (decision 426): the final with the viewer's side, and the viewer's
   * place. Nothing for tournaments not finished.
   */
  private resultView(t: TournamentRow, user: User) {
    if (t.phase !== 'finished') return {};
    const hit = this.finished(t);
    const mine = myEntrantIds(hit.entrants, user.id);
    const places = mine.map((id) => hit.places.get(id)).filter((x): x is number => !!x);
    const f = hit.final;
    const side = f ? f.ids.findIndex((id) => mine.includes(id)) : -1;
    return {
      ...(f
        ? {
            final: {
              matchId: f.matchId,
              names: f.names,
              score: f.score,
              ...(side >= 0 ? { mine: side } : {}),
            },
          }
        : {}),
      ...(places.length ? { myPlace: Math.min(...places) } : {}),
    };
  }

  /**
   * The viewer's own match in a tournament on now (decision 426, "for you"): the one being
   * played or next, and during check-in until when and whether they are in.
   */
  private myView(t: TournamentRow, user: User, mine: boolean) {
    if (!mine || !['seeded', 'checkIn', 'running', 'paused'].includes(t.phase)) return {};
    const loaded = this.log.projection(t.id);
    if (!loaded) return {};
    const proj = this.withCurrentBotNames(loaded);
    const match = t.phase === 'running' || t.phase === 'paused' ? myMatch(proj, user.id) : null;
    const ci = this.checkInOf(t, proj, user);
    const checkIn = ci?.plays ? { until: ci.until, done: ci.done } : undefined;
    return { ...(match ? { myMatch: match } : {}), ...(checkIn ? { checkIn } : {}) };
  }

  /**
   * The check-in that is on: until when, whether the viewer plays (players check in on the
   * server; Dream Team lineups, bots, do not) and whether they are in.
   */
  private checkInOf(t: TournamentRow, proj: TournamentProjection, user: User) {
    if (t.phase !== 'checkIn') return null;
    const opened = [...this.log.load(t.id)].reverse().find((e) => e.type === 'checkin.opened');
    if (!opened) return null;
    const own = myEntrantIds(proj.entrants, user.id);
    return {
      until: new Date(
        Date.parse(opened.at) + proj.settings.checkInWindowMin * 60_000,
      ).toISOString(),
      plays: own.some((id) => !udtManagerOf(id)),
      done: proj.checkedInUsers.includes(user.id) || own.some((id) => proj.checkedIn.includes(id)),
    };
  }

  /** A tournament in the list (with the match being played, for running ones). */
  private summary(
    {
      t,
      registered,
      mine,
      teamCount,
    }: {
      t: TournamentRow;
      registered: number;
      mine: number;
      teamCount: number;
    },
    user: User,
  ) {
    const s = this.settings(t);
    const provider = this.signupProviders.get(t.kind);
    if (provider) {
      const entries = provider.entries(t.id);
      registered = entries.length;
      mine = entries.some((e) => e.userId === user.id) ? 1 : 0;
      // a Dream Team entry is a team (the list showed "0 / 8" for team cups before 384)
      teamCount = entries.length;
    }
    // Dream Team cups: the viewer's bots (decision 383)
    const myBots = provider?.mine && mine > 0 ? provider.mine(t, user.id) : null;
    const league = this.leagueOf(t, user.id);
    if (league?.mine) mine = 1;
    const challenge = league ? null : this.challengeOf(t, user.id);
    if (challenge?.mine) mine = 1;
    const brawl = league || challenge ? null : this.brawlOf(t, user.id);
    if (brawl?.mine) mine = 1;
    const live = t.phase === 'running' || t.phase === 'paused';
    // The main server's match first, then the extra servers' (parallel matches, decision 291).
    const [now, ...alsoNow] = live ? this.playingNow(t) : [];
    return {
      id: t.id,
      name: t.name,
      phase: t.phase,
      format: s.format,
      size: s.size,
      teamSize: s.teamSize,
      game: s.game.adapter === 'ut99-mh' ? ('mh' as const) : ('dm' as const),
      teams: teamCount,
      registered,
      registeredMe: mine > 0,
      registrationOpen: t.registrationOpen,
      autoStart: t.autoStart,
      scheduledAt: t.scheduledAt,
      createdAt: t.createdAt,
      /** The server it runs on (live tiles, decision 282). */
      ...(live || t.phase === 'checkIn' ? { server: this.serverName(t) } : {}),
      champion: t.phase === 'finished' ? this.championName(t) : undefined,
      seriesId: t.seriesId,
      seasonal: t.seasonal,
      kind: t.kind,
      /** A game of the Dream Team league: its evening, matchday and clubs. */
      ...(league ? { league } : {}),
      /** A challenge of the Dream Team: its teams, format, stake and evening (decision 340). */
      ...(challenge ? { challenge } : {}),
      /** A Neuro Brawl: its week, mode and field size (decision 403). */
      ...(brawl ? { brawl } : {}),
      /** Dream Team cups the viewer's team plays: its bots (decision 383). */
      ...(myBots ? { myBots } : {}),
      /** The match being played now (running tournaments): names and series score. */
      ...(now ? { now } : {}),
      /** Parallel matches (decision 291): the other matches being played at the same time. */
      ...(alsoNow.length ? { alsoNow } : {}),
      /** The viewer's match and check-in (decision 426). */
      ...this.myView(t, user, mine > 0),
      /** The final and the viewer's place (decision 426). */
      ...this.resultView(t, user),
    };
  }

  /**
   * The standing of a free for all being played (decision 407, the list's live tile): how many
   * are still in (last man standing) and the three best - lives left, else kills - with their
   * place in the field (the colour of the live map). Nothing for a match of two.
   */
  private ffaNow(
    t: TournamentRow,
    proj: TournamentProjection,
    matchId: string,
  ): {
    ffa?: {
      mode: 'dm' | 'lms';
      limit: number;
      size: number;
      alive: number;
      top: { id: string; name: string; value: number; slot: number }[];
    };
  } {
    const field = proj.bracket?.byId[matchId]?.field;
    if (!field?.length) return {};
    const rules = (this.settings(t).game.rules ?? {}) as {
      lastManStanding?: boolean;
      fragLimit?: number;
    };
    const lms = !!rules.lastManStanding;
    const limit = Math.max(1, rules.fragLimit ?? 1);
    const state = this.hub.latestState(t.id, matchId);
    const bySide = new Map((state?.players ?? []).map((p) => [p.side ?? '', p]));
    const rows = field.map((id, slot) => {
      const p = bySide.get(id);
      const out = !!p?.out;
      const value = lms ? (out ? 0 : Math.max(0, limit - (p?.deaths ?? 0))) : (p?.kills ?? 0);
      const e = proj.entrants[id];
      const name = e?.kind === 'bot' ? e.bot.name : (e?.displayName ?? id);
      return { id, name, value, slot, out };
    });
    const top = [...rows]
      .sort((a, b) => Number(a.out) - Number(b.out) || b.value - a.value || a.slot - b.slot)
      .slice(0, 3)
      .map(({ id, name, value, slot }) => ({ id, name, value, slot }));
    return {
      ffa: {
        mode: lms ? 'lms' : 'dm',
        limit,
        size: field.length,
        alive: rows.filter((r) => !r.out).length,
        top,
      },
    };
  }

  /**
   * The matches being played: names, series score, telemetry and server, the main server's
   * first (overview tiles, the league's live list, decision 294).
   */
  playingNow(t: TournamentRow) {
    const loaded = this.log.projection(t.id);
    if (!loaded) return [];
    const proj = this.withCurrentBotNames(loaded);
    const name = (id: string) => proj.entrants[id]?.displayName ?? id;
    return Object.values(proj.liveMatches)
      .sort((a, b) => Number(!!a.server) - Number(!!b.server) || a.matchId.localeCompare(b.matchId))
      .map((m) => {
        const tele = this.hub.latestLive(t.id, m.matchId) as LiveTelemetry | undefined;
        const wins = (id: string) =>
          (proj.games[m.matchId] ?? []).filter((g) => g.winnerId === id).length;
        return {
          matchId: m.matchId,
          game: m.game,
          ...(m.map ? { map: m.map } : {}),
          status: m.status,
          entrants: m.entrants,
          names: [name(m.entrants[0]), name(m.entrants[1])] as [string, string],
          wins: [wins(m.entrants[0]), wins(m.entrants[1])] as [number, number],
          bestOf: proj.bracket?.byId[m.matchId]?.bestOf ?? 1,
          /** Its round (the kicker of a live tile, decision 426); none for fixtures. */
          ...(() => {
            const round = roundTag(proj.bracket, m.matchId);
            return round ? { round } : {};
          })(),
          /** Monster Hunt: finished runs of the game. */
          ...(m.runs?.length ? { runs: m.runs } : {}),
          /** Telemetry of the game in progress (frags, run clock), if any. */
          ...(tele ? { live: tele } : {}),
          /** A free for all (Neuro Brawl, decision 407): its standing instead of a pairing. */
          ...this.ffaNow(t, proj, m.matchId),
          /** The server playing it (parallel matches). */
          server: m.server ? (this.agents.get(m.server)?.name ?? m.server) : this.serverName(t),
        };
      });
  }

  /**
   * A league game: every game of its evening that is on now (check-in, running), itself
   * included, with what is being played (decision 294: the live list of the game's page).
   */
  private eveningNow(t: TournamentRow, user: User) {
    const tag = this.leagueOf(t, user.id);
    if (!tag) return this.challengeEveningNow(t, user);
    return this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ACTIVE_PHASES))
      .all()
      .flatMap((x) => {
        const l = x.id === t.id ? tag : this.leagueOf(x, user.id);
        if (!l || l.day !== tag.day) return [];
        const live = x.phase === 'running' || x.phase === 'paused';
        return [
          {
            id: x.id,
            phase: x.phase,
            league: l,
            server: this.serverName(x),
            now: live ? this.playingNow(x)[0] : undefined,
          },
        ];
      })
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * A challenge: every challenge of its evening that is on now (check-in, running), itself
   * included (the live list of its page, decision 340).
   */
  private challengeEveningNow(t: TournamentRow, user: User) {
    const tag = this.challengeOf(t, user.id);
    if (!tag) return undefined;
    return this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ACTIVE_PHASES))
      .all()
      .flatMap((x) => {
        const c = x.id === t.id ? tag : this.challengeOf(x, user.id);
        if (!c || c.day !== tag.day) return [];
        const live = x.phase === 'running' || x.phase === 'paused';
        return [
          {
            id: x.id,
            phase: x.phase,
            challenge: c,
            server: this.serverName(x),
            now: live ? this.playingNow(x)[0] : undefined,
          },
        ];
      })
      .sort((a, b) => a.challenge.at.localeCompare(b.challenge.at) || a.id.localeCompare(b.id));
  }

  /** The name of the server a tournament runs on (the agent's name). */
  private serverName(t: TournamentRow): string {
    return this.agents.get(t.agentId)?.name ?? t.agentId;
  }

  connectAddress(t: TournamentRow): string | null {
    if (t.connectAddress) return t.connectAddress;
    const p = this.agents.profile(t.agentId, t.profileId);
    return p?.publicAddress ?? null;
  }

  detail(id: string, user: User) {
    const t = this.require(id);
    const regs = this.registered(id);
    const provided = new Map(
      (this.signupProviders.get(t.kind)?.entries(id) ?? []).map((e) => [e.userId, e]),
    );
    const watching = this.watching(id);
    const proj = this.log.projection(id);
    const myEntrant = this.entrantByUser(proj).get(user.id);
    const teamViews = this.teams.list(id);
    const myTeam = teamViews.find((v) => v.members.some((m) => m.user.id === user.id));
    const membership = new Map(
      teamViews.flatMap((v) =>
        v.members.map((m) => [m.user.id, { teamId: v.id, sub: m.sub }] as const),
      ),
    );
    const inAccess =
      ACTIVE_PHASES.includes(t.phase) || t.phase === 'seeded'
        ? this.access(t).some((a) => a.userId === user.id)
        : false;
    const league = this.leagueOf(t, user.id);
    const challenge = league ? null : this.challengeOf(t, user.id);
    const shown = proj ? this.withCurrentBotNames(proj) : null;
    const on = t.phase === 'running' || t.phase === 'paused';
    // The viewer's match: the first one once drawn, then the one being played or next.
    const mine =
      shown && (on || t.phase === 'seeded' || t.phase === 'checkIn')
        ? myMatch(shown, user.id)
        : null;
    const checkIn = shown ? this.checkInOf(t, shown, user) : null;
    return {
      id: t.id,
      name: t.name,
      phase: t.phase,
      headSeq: t.headSeq,
      agentId: t.agentId,
      profileId: t.profileId,
      serverAuto: t.serverAuto,
      parallel: t.parallel,
      serverName: this.serverName(t),
      /** Parallel matches (decision 291): the extra servers it plays on now. */
      lanes: this.lanesOf(t).map((l) => ({
        agentId: l.agentId,
        name: this.agents.get(l.agentId)?.name ?? l.agentId,
        connectAddress: this.agents.profile(l.agentId, l.profileId)?.publicAddress ?? null,
        online: this.connections.isOnline(l.agentId),
      })),
      connectAddress: this.connectAddress(t),
      connectAddressOverride: t.connectAddress,
      // Once seeded, as the game plays them (SmartStockBots is set then, decision 225).
      settings: proj?.settings ?? this.settings(t),
      botPool: this.botPool(t),
      botsFromLibrary: t.botsFromLibrary,
      seriesId: t.seriesId,
      autoStart: t.autoStart,
      registrationOpen: t.registrationOpen,
      seasonal: t.seasonal,
      season: this.seasonOf(t) ?? null,
      kind: t.kind,
      udt: this.udtRules(t),
      // A league game: the league sets both clubs, draws and starts it (no sign-up, decision 234).
      ...(league ? { league } : {}),
      ...(this.signupProviders.get(t.kind)?.info
        ? { signup: this.signupProviders.get(t.kind)!.info!(t, user) }
        : {}),
      scheduledAt: t.scheduledAt,
      createdAt: t.createdAt,
      registrations: regs.map((u) => ({
        ...(provided.has(u.id)
          ? { label: provided.get(u.id)!.label, ai: !!provided.get(u.id)!.ai }
          : {}),
        ...(provided.get(u.id)?.inNow !== undefined ? { inNow: provided.get(u.id)!.inNow } : {}),
        userId: u.id,
        displayName: u.displayName,
        avatar: avatarPath(u),
        teamId: membership.get(u.id)?.teamId ?? null,
        sub: membership.get(u.id)?.sub ?? false,
      })),
      teams: teamViews.map((v) => ({
        id: v.id,
        name: v.name,
        tag: v.tag,
        captainId: v.captainId,
        members: v.members.map((m) => ({
          userId: m.user.id,
          displayName: m.user.displayName,
          avatar: avatarPath(m.user),
          sub: m.sub,
        })),
        // Only the team itself (and admins) see the invite code.
        inviteCode: user.isAdmin || v.id === myTeam?.id ? v.inviteCode : null,
      })),
      watchers: watching.length,
      // Admins only: the webhook URL is a secret of the channel.
      notify: user.isAdmin
        ? { mode: t.notifyMode, webhookUrl: t.webhookUrl, ...this.notify.status() }
        : null,
      me: {
        registered: regs.some((u) => u.id === user.id),
        watching: watching.some((u) => u.id === user.id),
        entrantId: myEntrant && myEntrant.kind !== 'bot' ? myEntrant.id : null,
        teamId: myTeam?.id ?? null,
        captain: myTeam
          ? myTeam.captainId === user.id
          : myEntrant?.kind === 'team' && myEntrant.captainUserId === user.id,
        hasAccess: inAccess,
      },
      projection: shown,
      /**
       * What the page shows as on the start page (decision 436): the matches being played as
       * tiles, the viewer's own match and the check-in that is on.
       */
      ...(on ? { playing: this.playingNow(t) } : {}),
      ...(mine ? { myMatch: mine } : {}),
      ...(checkIn ? { checkIn } : {}),
      /** A challenge: its teams, format, stake and evening (decision 340). */
      ...(challenge ? { challenge } : {}),
      /** A Neuro Brawl (decision 406): its rules, field and places; the page is the event's. */
      ...(() => {
        const brawl = this.brawlDetailOf(t, user.id);
        return brawl ? { brawl } : {};
      })(),
      /** A league game or a challenge: the games of its evening that are on now (294, 340). */
      ...((league || challenge) && ACTIVE_PHASES.includes(t.phase)
        ? { evening: this.eveningNow(t, user) ?? [] }
        : {}),
      live: this.hub.latestLive(id, proj?.currentMatch?.matchId) ?? this.hub.latestLive(id) ?? null,
      /** Telemetry of every match being played (parallel matches). */
      lives: this.hub.allLive(id),
      agent: { online: this.connections.isOnline(t.agentId) },
    };
  }

  events(id: string) {
    this.require(id);
    return this.log.load(id);
  }
}

/** A provider's fixed slots (league matchday): every slot an entrant, nobody twice. */
function fixedSlots(slots: string[], size: number, entrants: readonly Entrant[]): string[] {
  if (slots.length !== size) throw new Error(`expected ${size} slots, got ${slots.length}`);
  const known = new Set(entrants.map((e) => e.id));
  const unknown = slots.filter((s) => !known.has(s));
  if (unknown.length) throw new Error(`unknown entrants: ${unknown.join(', ')}`);
  if (new Set(slots).size !== slots.length) throw new Error('an entrant is placed twice');
  return [...slots];
}
