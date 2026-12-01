import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { ADAPTER_ID } from '@tourney/adapter-ut99';
import {
  botEntrant,
  udtEntrantId,
  udtManagerOf,
  type Entrant,
  type TournamentEvent,
  type TournamentSettings,
} from '@tourney/protocol';
import {
  BRAWL_MAX,
  DEFAULT_BRAWL,
  DEFAULT_ECONOMY,
  basePrizes,
  brawlLimits,
  brawlPrizes,
  drawMode,
  drawOrder,
  drawSize,
  isoWeek,
  lotOf as lotOfCup,
  managerEffects,
  measuredRate,
  pickMap,
  pickStart,
  plannedRate,
  shareOf,
  wealthBrake,
  weekdayOf,
  type BrawlConfig,
  type BrawlMode,
} from '@tourney/udt';
import { z } from 'zod';
import { AgentsService } from '../agents/agents.service.js';
import { UsersService, type User } from '../auth/users.service.js';
import { BetsService } from '../bets/bets.service.js';
import { BotsService } from '../bots/bots.service.js';
import { ServerActivity } from '../common/activity.js';
import { badRequest, conflict, forbidden, notFound } from '../common/http.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { tournaments, udtBrawlEntries, udtBrawlPrefs, udtBrawls, udtRoster } from '../db/schema.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { NotificationsService } from '../notify/notifications.service.js';
import { nextDay, today, zonedMs } from '../seasons/season-time.js';
import { SettingsService, type BrawlSettings } from '../settings/settings.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import type { CalendarTournament, Reservation } from '../tournaments/server-calendar.js';
import { estimateMs } from '../tournaments/server-calendar.js';
import {
  TournamentsService,
  type BrawlTag,
  type TournamentRow,
} from '../tournaments/tournaments.service.js';
import { UdtEventsService } from './udt-events.service.js';
import { UdtLeagueService } from './udt-league.service.js';
import { UdtService } from './udt.service.js';
import { logStamina } from './udt-stamina-log.js';

const MIN = 60_000;
/** Starts of the window every quarter of an hour. */
const STEP_MIN = 15;
/** After the time limit the server stays reserved this long (travel, end, statistics). */
const AFTER_MIN = 15;
/** Experience of a bot that played the brawl (one game), the winner more. */
const XP_GAME = 10;
const XP_WIN = 15;
/** Discord reminds the managers this long before the lock (decision 401). */
const REMIND_MIN = 30;

type Row = typeof udtBrawls.$inferSelect;
type EntryRow = typeof udtBrawlEntries.$inferSelect;

const Inventory = z.object({
  maps: z.array(z.object({ id: z.string(), idealPlayerCount: z.string().optional() })),
});

/** What the standing of a played brawl keeps (result_json). */
export interface BrawlPlaceView {
  place: number;
  entrantId: string;
  userId: string | null;
  /** The bot's id (managers' bots and library fillers; decision 402). */
  botId?: string | null;
  name: string;
  team: string | null;
  score: number;
  kills: number;
  deaths: number;
  prize: number;
}

/** Brawl id of a Dream Team tournament's rules (null: not a brawl). */
export function brawlIdOf(udtJson: string | null): string | null {
  if (!udtJson) return null;
  try {
    return (JSON.parse(udtJson) as { brawl?: { id?: string } | null }).brawl?.id ?? null;
  } catch {
    return null;
  }
}

const decides = (e: TournamentEvent) =>
  e.type === 'tournament.finished' || e.type === 'tournament.aborted';

/**
 * Neuro Brawl (decision 398): once a week a free for all of every manager's bot. The week's
 * brawl is planned as soon as the event is on (also in the middle of a week) at a random time
 * of the window on a free server of the pool; managers enter (or are entered automatically) with
 * one bot; at the lock (start − lockMin) the field is drawn - players by the fair share of the
 * brawls before, then AI managers, then filler bots up to the week's size - and the tournament
 * (format ffa) is made and seeded. Its result pays the three best managers (wealth brake, less
 * for moving up past filler bots), costs stamina and gives experience, and measures how bloody
 * the game was for the next week's limits.
 */
@Injectable()
export class UdtBrawlService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  /** Brawls whose managers were reminded of the lock (decision 401; once per run). */
  private readonly reminded = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(CONFIG) private readonly config: ApiConfig,
    @Inject(LOGGER) private readonly log: ApiLogger,
    @Inject(ServerActivity) private readonly activity: ServerActivity,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(AgentsService) private readonly agents: AgentsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(UdtEventsService) private readonly events: UdtEventsService,
    @Inject(UdtLeagueService) private readonly league: UdtLeagueService,
    @Inject(EventLogService) private readonly eventLog: EventLogService,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(BetsService) private readonly bets: BetsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.tournaments.calendar.registerSource((agentId, from, to) =>
      this.reservations(agentId, from, to),
    );
    this.events.brawlLineup = (t, settings) => this.lineup(t, settings);
    this.tournaments.brawlOf = (t, userId) => this.tagOf(t, userId);
    this.tournaments.brawlDetailOf = (t, userId) => this.detailOf(t, userId);
    this.eventLog.onAppend((id, stored) => {
      if (stored.some(decides))
        try {
          this.settle(id);
        } catch (e) {
          this.log.error(`brawl result ${id}: ${(e as Error).message}`);
        }
    }, 'udt brawl');
    this.tournaments.onRemove((t) => {
      const b = this.find(brawlIdOf(t.udtJson));
      if (b && (b.status === 'locked' || b.status === 'open')) this.voidBrawl(b, 'removed');
    });
    this.settings.checkUdt((next, sent) => {
      if (!sent.brawl) return;
      const c = next.brawl;
      if (c.limitMin < c.targetMin)
        throw badRequest('the time limit of the Neuro Brawl must not be shorter than its target');
      if (c.sizeMin > c.sizeMax)
        throw badRequest('the smallest Neuro Brawl must not be bigger than the biggest');
    });
    this.timer = setInterval(() => void this.activity.task('brawl', () => this.tick()), 30_000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  // ------------------------------------------------------------------------------------------
  // Settings
  // ------------------------------------------------------------------------------------------

  private cfg(): BrawlSettings {
    return this.settings.get().udt.brawl;
  }

  /** The rules of the brawl package from the settings (prizes in percent there). */
  private rules(c = this.cfg()): BrawlConfig {
    return {
      ...DEFAULT_BRAWL,
      sizeMin: c.sizeMin,
      sizeMax: c.sizeMax,
      lmsWeight: c.lmsWeight,
      targetMin: c.targetMin,
      limitMin: c.limitMin,
      prizes: [c.prizes[0]! / 100, c.prizes[1]! / 100, c.prizes[2]! / 100],
    };
  }

  /** The window: its own, else the challenge window's days and times. */
  window(c = this.cfg()): { days: number[]; from: string; to: string } {
    const ch = this.settings.get().udt.challenge;
    return {
      days: c.days.length ? c.days : ch.days,
      from: c.from || ch.from,
      to: c.to || ch.to,
    };
  }

  private get tz() {
    return this.config.seasonTimeZone;
  }

  private now() {
    return this.clock.now();
  }

  private nowIso() {
    return new Date(this.now()).toISOString();
  }

  private udtOn(): boolean {
    try {
      this.udt.assertOn();
      return true;
    } catch {
      return false;
    }
  }

  private assertOn() {
    this.udt.assertOn();
    if (!this.cfg().enabled) throw forbidden('the Neuro Brawl is switched off');
  }

  // ------------------------------------------------------------------------------------------
  // Servers and the week's time
  // ------------------------------------------------------------------------------------------

  private reservations(agentId: string, from: number, to: number): Reservation[] {
    const season = this.udt.seasonNumber();
    if (season === null) return [];
    return this.db
      .select()
      .from(udtBrawls)
      .where(and(eq(udtBrawls.season, season), inArray(udtBrawls.status, ['open', 'locked'])))
      .all()
      .filter(
        (b) =>
          b.agentId === agentId && Date.parse(b.scheduledAt) < to && from < Date.parse(b.endsAt),
      )
      .map((b) => ({
        from: Date.parse(b.scheduledAt),
        to: Date.parse(b.endsAt),
        label: 'brawl',
        allows: (t: CalendarTournament) => brawlIdOf(t.udtJson) === b.id,
      }));
  }

  private probe(agentId: string): CalendarTournament {
    return {
      id: 'brawl-probe',
      agentId,
      kind: 'udt',
      udtJson: JSON.stringify({ brawl: { id: 'probe' } }),
      settings: {} as TournamentSettings,
    };
  }

  /** Scheduled tournaments (start and estimate) that are not brawls. */
  private scheduled(): { from: number; to: number; agentId: string | null }[] {
    return this.db
      .select()
      .from(tournaments)
      .where(inArray(tournaments.phase, ['draft', 'seeded', 'running']))
      .all()
      .filter((t) => t.scheduledAt && !brawlIdOf(t.udtJson))
      .flatMap((t) => {
        const from = Date.parse(t.scheduledAt ?? '');
        try {
          const to = from + estimateMs(this.tournaments.settings(t));
          return Number.isFinite(from)
            ? [{ from, to, agentId: t.serverAuto ? null : t.agentId }]
            : [];
        } catch {
          return [];
        }
      });
  }

  /** A server of the pool free for [from, to), null: none. */
  private freeServer(
    from: number,
    to: number,
    tours = this.scheduled(),
  ): { agentId: string; profileId: string } | null {
    const then = tours.filter((t) => t.from < to && from < t.to);
    const fixed = new Set(then.flatMap((t) => (t.agentId ? [t.agentId] : [])));
    const pool = then.filter((t) => !t.agentId).length;
    const free = this.agents
      .pool()
      .filter(
        (p) =>
          !fixed.has(p.agentId) &&
          !this.tournaments.calendar.conflicts(this.probe(p.agentId), from, to).length,
      );
    // Cups on the pool take free servers first.
    return free[pool] ?? null;
  }

  /** Days of this ISO week from `day` on (YYYY-MM-DD). */
  private restOfWeek(day: string): string[] {
    const week = isoWeek(day);
    const out: string[] = [];
    for (let d = day; isoWeek(d) === week; d = nextDay(d)) out.push(d);
    return out;
  }

  /** Starts of the window left this week (with room for the sign-up and the lock). */
  private candidates(day: string): string[] {
    const c = this.cfg();
    const w = this.window(c);
    const earliest = this.now() + (c.lockMin + 30) * MIN;
    const out: string[] = [];
    for (const d of this.restOfWeek(day)) {
      if (!w.days.includes(weekdayOf(d))) continue;
      const from = zonedMs(d, w.from, this.tz);
      const last = zonedMs(d, w.to, this.tz) - c.targetMin * MIN;
      for (let t = from; t <= last; t += STEP_MIN * MIN)
        if (t >= earliest) out.push(new Date(t).toISOString());
    }
    return out;
  }

  /** The maps of the brawl with their ideal player counts (the pool's inventories). */
  private maps(): { id: string; ideal?: string | null }[] {
    const pool = this.cfg().mapPool.length ? this.cfg().mapPool : this.league.mapPool();
    const ideal = new Map<string, string | undefined>();
    for (const p of this.agents.pool()) {
      const inv = Inventory.safeParse(this.agents.inventory(p.agentId, p.profileId));
      if (inv.success)
        for (const m of inv.data.maps) ideal.set(m.id.toLowerCase(), m.idealPlayerCount);
    }
    return pool
      .filter((m) => !m.toUpperCase().startsWith('MH-'))
      .map((id) => ({ id, ideal: ideal.get(id.toLowerCase()) ?? null }));
  }

  /** Deathmatch maps on the pool's servers, with their recommended player count (decision 404). */
  private mapChoices(): { id: string; ideal: string | null }[] {
    const out = new Map<string, { id: string; ideal: string | null }>();
    for (const p of this.agents.pool()) {
      const inv = Inventory.safeParse(this.agents.inventory(p.agentId, p.profileId));
      if (inv.success)
        for (const m of inv.data.maps)
          if (/^DM-/i.test(m.id) && !out.has(m.id.toLowerCase()))
            out.set(m.id.toLowerCase(), { id: m.id, ideal: m.idealPlayerCount ?? null });
    }
    return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Measured rates of the last brawls (any season, newest last). */
  private played(): { n: number; rate: number }[] {
    return this.db
      .select()
      .from(udtBrawls)
      .where(eq(udtBrawls.status, 'played'))
      .orderBy(desc(udtBrawls.scheduledAt))
      .limit(4)
      .all()
      .filter((b) => (b.measured ?? 0) > 0)
      .map((b) => ({ n: b.size, rate: b.measured! }))
      .reverse();
  }

  private recentMaps(): string[] {
    return this.db
      .select({ map: udtBrawls.map })
      .from(udtBrawls)
      .orderBy(desc(udtBrawls.scheduledAt))
      .limit(3)
      .all()
      .flatMap((b) => (b.map ? [b.map] : []));
  }

  /**
   * The week's brawl: planned once per season and week, as soon as the event is on (the rest
   * of the current week when it is switched on in its middle, Mario 01.12.). No start left this
   * week: the next week plans its own.
   */
  plan(at?: { start: string; agentId: string; profileId: string }): Row | null {
    const season = this.udt.seasonNumber();
    if (season === null) return null;
    const day = today(this.now(), this.tz);
    const week = isoWeek(day);
    const have = this.db
      .select()
      .from(udtBrawls)
      .where(and(eq(udtBrawls.season, season), eq(udtBrawls.week, week)))
      .get();
    if (have) return have;
    const c = this.cfg();
    const r = this.rules(c);
    let start: string | null = at?.start ?? null;
    let server: { agentId: string; profileId: string } | null = at ?? null;
    if (!start) {
      const tours = this.scheduled();
      const span = (c.limitMin + AFTER_MIN) * MIN;
      const ok = this.candidates(day).filter((s) => {
        const from = Date.parse(s);
        return !!this.freeServer(from, from + span, tours);
      });
      start = pickStart(week, ok);
      if (!start) return null;
      server = this.freeServer(Date.parse(start), Date.parse(start) + span, tours);
    }
    if (!server) return null;
    const size = drawSize(week, r);
    const mode: BrawlMode = drawMode(week, c.mode === 'random' ? null : c.mode, r);
    const rate = plannedRate(size, this.played());
    const lim = brawlLimits(mode, size, rate, r);
    const map = pickMap(week, size, this.maps(), this.recentMaps());
    const row: Row = {
      id: `brawl-${season}-${week}`.toLowerCase(),
      season,
      week,
      status: 'open',
      scheduledAt: start,
      endsAt: new Date(Date.parse(start) + (c.limitMin + AFTER_MIN) * MIN).toISOString(),
      agentId: server.agentId,
      profileId: server.profileId,
      size,
      mode,
      map,
      lives: lim.lives,
      fragLimit: lim.fragLimit,
      timeLimit: lim.timeLimitMin,
      rate,
      reference: 0,
      tournamentId: null,
      resultJson: null,
      measured: null,
      reason: null,
      createdAt: this.nowIso(),
      decidedAt: null,
    };
    this.db.insert(udtBrawls).values(row).run();
    this.log.info(`Neuro Brawl ${week}: ${start}, ${size} bots, ${mode}, ${map ?? 'no map'}`);
    this.planned(row);
    return row;
  }

  /** Discord (decision 400): the week's brawl is planned. */
  private planned(b: Row): void {
    const c = this.cfg();
    const reference = Math.round(this.udt.index(b.season) * DEFAULT_ECONOMY.indexRef);
    this.notify.brawlPlanned({
      week: Number(b.week.split('-W')[1] ?? 0),
      mode: b.mode === 'lms' ? 'Last Man Standing' : 'Deathmatch',
      size: b.size,
      at: b.scheduledAt,
      lock: new Date(Date.parse(b.scheduledAt) - c.lockMin * MIN).toISOString(),
      map: b.map,
      prize: basePrizes(reference, this.rules(c))[0] ?? 0,
      path: '/udt/brawl',
    });
  }

  tick(): void {
    if (!this.cfg().enabled || !this.udtOn()) return;
    try {
      this.plan();
    } catch (e) {
      this.log.error(`brawl plan: ${(e as Error).message}`);
    }
    const season = this.udt.seasonNumber();
    if (season === null) return;
    const now = this.now();
    for (const b of this.active(season))
      try {
        if (b.status === 'open' && Date.parse(b.scheduledAt) - this.cfg().lockMin * MIN <= now)
          this.lock(b);
        else if (b.status === 'open') this.remind(b, now);
        else if (b.status === 'locked') this.watch(b, now);
      } catch (e) {
        this.log.error(`brawl ${b.id}: ${(e as Error).message}`);
      }
  }

  private active(season: number): Row[] {
    return this.db
      .select()
      .from(udtBrawls)
      .where(and(eq(udtBrawls.season, season), inArray(udtBrawls.status, ['open', 'locked'])))
      .all();
  }

  private find(id: string | null): Row | undefined {
    if (!id) return undefined;
    return this.db.select().from(udtBrawls).where(eq(udtBrawls.id, id)).get();
  }

  /** The brawl of this week (or the last one of the season when none is planned). */
  current(season: number): Row | undefined {
    return this.db
      .select()
      .from(udtBrawls)
      .where(eq(udtBrawls.season, season))
      .orderBy(desc(udtBrawls.scheduledAt))
      .get();
  }

  // ------------------------------------------------------------------------------------------
  // Entries
  // ------------------------------------------------------------------------------------------

  private entries(brawlId: string): EntryRow[] {
    return this.db.select().from(udtBrawlEntries).where(eq(udtBrawlEntries.brawlId, brawlId)).all();
  }

  private prefs(userId: string): { auto: boolean; botId: string | null } {
    const p = this.db.select().from(udtBrawlPrefs).where(eq(udtBrawlPrefs.userId, userId)).get();
    // "Enter automatically" is on unless the manager switched it off (decision 398).
    return { auto: p?.auto ?? true, botId: p?.botId ?? null };
  }

  /** Managers (players) entered in a brawl: by hand, or automatically and not left by hand. */
  private entered(b: Row): { userId: string; botId: string | null }[] {
    const season = b.season;
    const ai = this.udt.aiIds();
    const rows = new Map(this.entries(b.id).map((e) => [e.userId, e]));
    const out: { userId: string; botId: string | null }[] = [];
    for (const t of this.udt.teams(season)) {
      if (ai.has(t.userId)) continue;
      const e = rows.get(t.userId);
      const pref = this.prefs(t.userId);
      if (e ? !e.leftHand : pref.auto)
        out.push({ userId: t.userId, botId: e?.botId ?? pref.botId });
    }
    return out;
  }

  private playable(userId: string, season: number): boolean {
    return this.udt.roster(userId, season).length > 0;
  }

  private openBrawl(): Row {
    this.assertOn();
    const season = this.udt.seasonNumber();
    if (season === null) throw conflict('no season is running');
    const b = this.current(season);
    if (!b || b.status !== 'open') throw conflict('there is no Neuro Brawl open for entries');
    return b;
  }

  enter(user: User, botId: string | null) {
    const b = this.openBrawl();
    if (!this.udt.team(user.id, b.season)) throw conflict('found a Dream Team first');
    if (!this.playable(user.id, b.season)) throw conflict('your team has no bot');
    if (botId && !this.udt.roster(user.id, b.season).some((r) => r.botId === botId))
      throw notFound('bot');
    this.db
      .insert(udtBrawlEntries)
      .values({ brawlId: b.id, userId: user.id, botId, leftHand: false, createdAt: this.nowIso() })
      .onConflictDoUpdate({
        target: [udtBrawlEntries.brawlId, udtBrawlEntries.userId],
        set: { botId, leftHand: false },
      })
      .run();
    return this.view(user);
  }

  leave(user: User) {
    const b = this.openBrawl();
    this.db
      .insert(udtBrawlEntries)
      .values({
        brawlId: b.id,
        userId: user.id,
        botId: null,
        leftHand: true,
        createdAt: this.nowIso(),
      })
      .onConflictDoUpdate({
        target: [udtBrawlEntries.brawlId, udtBrawlEntries.userId],
        set: { leftHand: true },
      })
      .run();
    return this.view(user);
  }

  setAuto(user: User, auto: boolean, botId: string | null) {
    this.assertOn();
    this.db
      .insert(udtBrawlPrefs)
      .values({ userId: user.id, auto, botId, updatedAt: this.nowIso() })
      .onConflictDoUpdate({
        target: udtBrawlPrefs.userId,
        set: { auto, botId, updatedAt: this.nowIso() },
      })
      .run();
    return this.view(user);
  }

  /** The fair standing of the players over the season's brawls (decision 392's rule). */
  private standing(season: number): Map<string, { played: number; fair: number }> {
    const out = new Map<string, { played: number; fair: number }>();
    for (const e of this.db
      .select({ e: udtBrawlEntries })
      .from(udtBrawlEntries)
      .innerJoin(udtBrawls, eq(udtBrawls.id, udtBrawlEntries.brawlId))
      .where(and(eq(udtBrawls.season, season), eq(udtBrawls.status, 'played')))
      .all()
      .map((r) => r.e)) {
      if (e.share === null) continue;
      const s = out.get(e.userId) ?? { played: 0, fair: 0 };
      s.played += e.drawn ? 1 : 0;
      s.fair += e.share;
      out.set(e.userId, s);
    }
    return out;
  }

  /** The order of the players a draw now takes (furthest behind the fair share first). */
  private queue(b: Row, players: readonly string[]): string[] {
    if (players.length <= b.size) return [...players];
    const st = this.standing(b.season);
    return drawOrder(
      players.map((u) => ({ userId: u, ...(st.get(u) ?? { played: 0, fair: 0 }) })),
      b.id,
    ).map((e) => e.userId);
  }

  // ------------------------------------------------------------------------------------------
  // The lock: draw the field, make the tournament
  // ------------------------------------------------------------------------------------------

  /** The game settings of a brawl: one free for all of `size` (format ffa). */
  private gameSettings(b: Row): TournamentSettings {
    const lms = b.mode === 'lms';
    return {
      format: 'ffa',
      size: b.size,
      teamSize: 1,
      grandFinalReset: false,
      bestOf: { default: 1 },
      checkInWindowMin: 10,
      noShowSec: 180,
      reconnectGraceSec: 180,
      maxReconnects: 2,
      botMatchMode: 'watch',
      botPlacement: 'random',
      clanTeams: false,
      postTournamentShutdownSec: 30,
      game: {
        adapter: ADAPTER_ID,
        rules: {
          fragLimit: lms ? b.lives : b.fragLimit,
          timeLimitMin: b.timeLimit,
          mapMode: 'random',
          mapPool: b.map
            ? [b.map]
            : this.maps()
                .map((m) => m.id)
                .slice(0, 1),
          avoidRecentMaps: 0,
          lastManStanding: lms,
          weaponStay: true,
          hardcore: true,
        },
      },
    } as TournamentSettings;
  }

  /** Who made it: an admin (the tournament needs a maker). */
  private maker(): User | undefined {
    return this.users.list().find((u) => u.isAdmin);
  }

  /**
   * The lock: players by the fair share (decision 392), then every AI manager (they can win),
   * filler bots for the rest; the tournament is made on the brawl's server and seeded, the
   * autostart runs it at the start.
   */
  lock(b: Row): void {
    const season = b.season;
    const ai = this.udt.aiIds();
    const players = this.entered(b)
      .filter((e) => this.playable(e.userId, season))
      .map((e) => e.userId);
    const order = this.queue(b, players);
    const share = shareOf(b.size, players.length);
    const inPlayers = order.slice(0, b.size);
    const aiTeams = this.udt
      .teams(season)
      .filter((t) => ai.has(t.userId) && this.playable(t.userId, season))
      .map((t) => t.userId)
      .sort((x, y) => lotOfCup(b.id, x) - lotOfCup(b.id, y));
    const inAi = aiTeams.slice(0, Math.max(0, b.size - inPlayers.length));
    if (!inPlayers.length && !inAi.length) {
      this.voidBrawl(b, 'empty');
      return;
    }
    const pref = new Map(this.entered(b).map((e) => [e.userId, e.botId]));
    const at = this.nowIso();
    this.db.transaction((tx) => {
      for (const u of players)
        tx.insert(udtBrawlEntries)
          .values({
            brawlId: b.id,
            userId: u,
            botId: pref.get(u) ?? null,
            leftHand: false,
            share,
            drawn: inPlayers.includes(u),
            createdAt: at,
          })
          .onConflictDoUpdate({
            target: [udtBrawlEntries.brawlId, udtBrawlEntries.userId],
            set: { share, drawn: inPlayers.includes(u), botId: pref.get(u) ?? null },
          })
          .run();
      for (const u of inAi)
        tx.insert(udtBrawlEntries)
          .values({
            brawlId: b.id,
            userId: u,
            botId: null,
            leftHand: false,
            drawn: true,
            createdAt: at,
          })
          .onConflictDoUpdate({
            target: [udtBrawlEntries.brawlId, udtBrawlEntries.userId],
            set: { drawn: true },
          })
          .run();
    });
    const by = this.maker();
    const server = this.agents.pool().find((p) => p.agentId === b.agentId);
    if (!by || !server) {
      this.voidBrawl(b, 'server');
      return;
    }
    const reference = Math.round(this.udt.index(season) * DEFAULT_ECONOMY.indexRef);
    let t: TournamentRow;
    try {
      t = this.tournaments.create(
        {
          name: `Neuro Brawl · ${b.week.replace(/^\d+-W/, 'KW ')}`,
          agentId: server.agentId,
          profileId: server.profileId,
          serverAuto: false,
          settings: this.gameSettings(b),
          botPool: Array.from({ length: 2 }, (_, i) => ({ name: `Brawler${i + 1}`, skill: 3 })),
          registrationOpen: false,
          scheduledAt: b.scheduledAt,
          autoStart: true,
          kind: 'udt',
          udt: {
            valueCap: null,
            starLimit: null,
            skillCap: null,
            ratingCap: null,
            ticket: null,
            ticketIndexed: true,
            minTeams: 2,
            finale: false,
            league: null,
            challenge: null,
            brawl: { id: b.id },
          },
        },
        by,
      );
    } catch (e) {
      this.log.warn(`brawl ${b.id}: no tournament (${(e as Error).message})`);
      this.voidBrawl(b, 'server');
      return;
    }
    const locked = this.db
      .update(udtBrawls)
      .set({ status: 'locked', tournamentId: t.id, reference })
      .where(and(eq(udtBrawls.id, b.id), eq(udtBrawls.status, 'open')))
      .run();
    if (!locked.changes) {
      this.tournaments.remove(t.id);
      return;
    }
    try {
      this.tournaments.seed(t.id, { mode: 'auto', humanOrder: 'random' }, by);
    } catch (e) {
      this.log.warn(`brawl ${b.id}: not seeded (${(e as Error).message})`);
      this.tournaments.remove(t.id); // voids it (onRemove)
      return;
    }
    this.locked({ ...b, status: 'locked', tournamentId: t.id, reference });
  }

  /**
   * Decision 401: half an hour before the lock every manager who is in hears it with the bot it
   * sends (once per brawl and run; entered later than that: no reminder).
   */
  private remind(b: Row, now: number): void {
    const lock = Date.parse(b.scheduledAt) - this.cfg().lockMin * MIN;
    if (now < lock - REMIND_MIN * MIN || now >= lock || this.reminded.has(b.id)) return;
    this.reminded.add(b.id);
    const entries = this.entered(b).flatMap((e) => {
      const item = this.fieldItem(b, e.userId, e.botId, false, true);
      return item.bot ? [{ userId: e.userId, bot: item.bot.name }] : [];
    });
    if (entries.length)
      this.notify.brawlReminder(entries, {
        at: b.scheduledAt,
        lock: new Date(lock).toISOString(),
      });
  }

  /** Decision 401: the field is set - the channel, and a direct message to the players left out. */
  private locked(b: Row): void {
    const ai = this.udt.aiIds();
    const entries = this.entries(b.id);
    const field = entries
      .filter((e) => e.drawn)
      .map((e) => {
        const item = this.fieldItem(b, e.userId, e.botId, ai.has(e.userId), true);
        return {
          name: item.bot?.name ?? '?',
          team: item.team ? `${item.team.tag} ${item.team.name}` : null,
        };
      });
    const players = entries.filter((e) => e.share !== null);
    this.notify.brawlLocked(
      {
        week: Number(b.week.split('-W')[1] ?? 0),
        mode: b.mode === 'lms' ? 'Last Man Standing' : 'Deathmatch',
        size: b.size,
        at: b.scheduledAt,
        path: b.tournamentId ? `/t/${b.tournamentId}/m/W1-1` : '/udt/brawl',
        entries: players.length,
      },
      field,
      players.filter((e) => e.drawn === false).map((e) => e.userId),
    );
  }

  /**
   * The field of a brawl's tournament: the drawn managers' bots (their pick, else the first of
   * their deathmatch lineup; one that cannot play is replaced by a filler), filler bots of the
   * library close to the field's middle skill for the rest, in an order fixed by the brawl.
   */
  private lineup(t: TournamentRow, settings: TournamentSettings) {
    const b = this.find(brawlIdOf(t.udtJson));
    if (!b) throw notFound('Neuro Brawl');
    const drawn = this.entries(b.id).filter((e) => e.drawn);
    const entrants: Entrant[] = [];
    const skills: number[] = [];
    for (const e of drawn.sort((x, y) => lotOfCup(b.id, x.userId) - lotOfCup(b.id, y.userId))) {
      if (entrants.length >= b.size) break;
      const team = this.events.challengeTeam(
        e.userId,
        settings,
        udtEntrantId(e.userId),
        t.id,
        e.botId ? [e.botId] : null,
      );
      if (!team || team.problems.length) continue;
      entrants.push(team.entrant);
      if (team.entrant.kind === 'bot') skills.push(team.entrant.bot.skill);
    }
    const mid = skills.length ? [...skills].sort((a, c) => a - c)[skills.length >> 1]! : 4;
    const taken = new Set(
      entrants.flatMap((e) => (e.kind === 'bot' ? [e.bot.name.toLowerCase()] : [])),
    );
    // Free library bots only: never a manager's bot (also not one of a team in the field) - the
    // same bot would play twice (decision 402, found with the bots' records).
    const owners = this.udt.owners(b.season);
    const fill: Entrant[] = this.bots
      .list()
      .filter(
        (x) => x.active && !x.udtOwner && !owners.has(x.id) && !taken.has(x.name.toLowerCase()),
      )
      .sort(
        (x, y) =>
          Math.abs(x.skill - mid) - Math.abs(y.skill - mid) ||
          lotOfCup(b.id, x.id) - lotOfCup(b.id, y.id),
      )
      .slice(0, Math.max(0, b.size - entrants.length))
      .map((x) =>
        botEntrant({
          id: x.id,
          name: x.name,
          skill: x.skill,
          ...(x.botClass ? { botClass: x.botClass } : {}),
        }),
      );
    if (entrants.length + fill.length < 2) throw conflict('not enough bots for a Neuro Brawl');
    const slots = [...entrants, ...fill]
      .map((e) => e.id)
      .sort((x, y) => lotOfCup(b.id, x) - lotOfCup(b.id, y));
    return { entrants, fill, slots };
  }

  /** A locked brawl: its tournament is gone or decided. */
  private watch(b: Row, now: number): void {
    const t = b.tournamentId ? this.tournaments.get(b.tournamentId) : undefined;
    if (!t) {
      this.voidBrawl(b, 'removed');
      return;
    }
    if (t.phase === 'finished' || t.phase === 'aborted') this.settle(t.id);
    else if (t.phase === 'seeded' && now > Date.parse(b.endsAt)) {
      const by = this.maker();
      if (by) this.tournaments.cancelSeeded(t.id, 'the Neuro Brawl could not start in time', by);
    }
  }

  private voidBrawl(b: Row, reason: string): void {
    this.db
      .update(udtBrawls)
      .set({ status: 'void', reason, decidedAt: this.nowIso() })
      .where(and(eq(udtBrawls.id, b.id), inArray(udtBrawls.status, ['open', 'locked'])))
      .run();
  }

  // ------------------------------------------------------------------------------------------
  // The result
  // ------------------------------------------------------------------------------------------

  /** A manager's net worth as the index counts it: balance + what the roster cost. */
  private worth(userId: string, season: number): number {
    const balance = this.bets.wallet(userId, this.udt.season()).balance;
    const book = this.db
      .select()
      .from(udtRoster)
      .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
      .all()
      .reduce((n, r) => n + r.price, 0);
    return balance + book;
  }

  /**
   * The brawl's tournament is over: the standing (its ranking), the prizes of the three best
   * managers, stamina and experience for the managers' bots, the measured rate. Aborted: void.
   */
  settle(tournamentId: string): void {
    const t = this.tournaments.get(tournamentId);
    const b = this.find(brawlIdOf(t?.udtJson ?? null));
    if (!b || b.status !== 'locked') return;
    const p = this.eventLog.projection(tournamentId);
    if (!p) return;
    if (p.phase === 'aborted') {
      this.voidBrawl(b, 'aborted');
      return;
    }
    if (p.phase !== 'finished') return;
    const r = p.results[0];
    if (!r) {
      this.voidBrawl(b, 'aborted');
      return;
    }
    const ranking = r.ranking ?? [r.winnerId];
    const game = (p.games[r.matchId] ?? []).at(-1);
    const stats = this.eventLog
      .load(tournamentId)
      .flatMap((e) => (e.type === 'match.playerStats' ? e.data.players : []));
    const statOf = (id: string) => stats.find((x) => x.entrantId === id);
    const standing = ranking.map((id, i) => ({ place: i + 1, userId: udtManagerOf(id) ?? null }));
    const reference =
      b.reference || Math.round(this.udt.index(b.season) * DEFAULT_ECONOMY.indexRef);
    const prizes = brawlPrizes(standing, reference, (u) => this.worth(u, b.season), this.rules());
    const deaths = stats.reduce((n, x) => n + x.deaths, 0);
    const sec = Math.max(0, ...stats.map((x) => x.timeSec));
    const measured = sec > 0 ? measuredRate(ranking.length, deaths, sec / 60) : null;
    const places: BrawlPlaceView[] = ranking.map((id, i) => {
      const e = p.entrants[id];
      const u = udtManagerOf(id) ?? null;
      const team = u ? this.udt.team(u, b.season) : null;
      const st = statOf(id);
      return {
        place: i + 1,
        entrantId: id,
        userId: u,
        botId: e?.kind === 'bot' ? (e.bot.id ?? null) : null,
        name: e?.kind === 'bot' ? e.bot.name : (e?.displayName ?? id),
        team: team ? `${team.tag} ${team.name}` : null,
        score: game?.scores[id] ?? 0,
        kills: st?.kills ?? 0,
        deaths: st?.deaths ?? 0,
        prize: prizes.find((x) => x.userId === u)?.amount ?? 0,
      };
    });
    const done = this.db.transaction((tx) => {
      const ok = tx
        .update(udtBrawls)
        .set({
          status: 'played',
          decidedAt: this.nowIso(),
          measured,
          resultJson: JSON.stringify({
            places,
            endReason: game?.endReason ?? null,
            map: game?.map ?? b.map,
          }),
        })
        .where(and(eq(udtBrawls.id, b.id), eq(udtBrawls.status, 'locked')))
        .run();
      if (!ok.changes) return false;
      for (const x of prizes)
        if (x.amount > 0)
          this.ledger.book({
            season: b.season,
            userId: x.userId,
            kind: 'udt_brawl',
            amount: x.amount,
            ref: `brawl-prize:${b.id}:${x.rank}`,
            meta: { brawlId: b.id, place: x.place, rank: x.rank, brake: x.brake, steps: x.steps },
          });
      this.wearAndLearn(b, ranking, p.entrants);
      return true;
    });
    if (done) this.decided({ ...b, status: 'played' }, places);
  }

  /** Discord (decision 400): the result. */
  private decided(b: Row, places: BrawlPlaceView[]): void {
    this.notify.brawlResult(
      {
        week: Number(b.week.split('-W')[1] ?? 0),
        path: b.tournamentId ? `/t/${b.tournamentId}/m/W1-1` : '/udt/brawl',
      },
      places,
    );
  }

  /** Stamina (one game) and experience (one game, the winner more) of the managers' bots. */
  private wearAndLearn(
    b: Row,
    ranking: readonly string[],
    entrants: Record<string, Entrant>,
  ): void {
    const onBots = this.udt.traitsOnBots(b.season);
    ranking.forEach((id, i) => {
      const userId = udtManagerOf(id);
      const e = entrants[id];
      const botId = e?.kind === 'bot' ? e.bot.id : undefined;
      if (!userId || !botId) return;
      const row = this.db
        .select()
        .from(udtRoster)
        .where(
          and(
            eq(udtRoster.season, b.season),
            eq(udtRoster.userId, userId),
            eq(udtRoster.botId, botId),
          ),
        )
        .get();
      if (!row) return;
      const fx = managerEffects(onBots.get(botId) ?? []);
      const lost = Math.round(DEFAULT_ECONOMY.stamina.perGame * fx.fatigue);
      const after = Math.max(0, row.stamina - lost);
      logStamina(this.db, [
        {
          season: b.season,
          userId,
          botId,
          at: this.nowIso(),
          delta: after - row.stamina,
          after,
          reason: 'brawl',
          ref: b.tournamentId,
          games: 1,
        },
      ]);
      this.db
        .update(udtRoster)
        .set({
          stamina: after,
          xp: row.xp + Math.round((XP_GAME + (i === 0 ? XP_WIN : 0)) * fx.xp),
        })
        .where(and(eq(udtRoster.season, b.season), eq(udtRoster.botId, botId)))
        .run();
    });
  }

  // ------------------------------------------------------------------------------------------
  // Views
  // ------------------------------------------------------------------------------------------

  private placesOf(b: Row): BrawlPlaceView[] | null {
    if (!b.resultJson) return null;
    try {
      return (JSON.parse(b.resultJson) as { places: BrawlPlaceView[] }).places;
    } catch {
      return null;
    }
  }

  /** The week's brawl for a manager: time, rules, field, own entry and standing, prizes, hall. */
  view(user: User) {
    this.udt.assertOn();
    const c = this.cfg();
    const season = this.udt.seasonNumber();
    const base = {
      enabled: c.enabled,
      now: this.nowIso(),
      window: this.window(c),
      targetMin: c.targetMin,
      /** The prizes of places 1-3 in percent of the reference net worth. */
      shares: c.prizes,
    };
    if (!c.enabled || season === null) return { ...base, brawl: null, hall: [], me: null };
    const b = this.current(season);
    const hall = this.hall();
    const reference = Math.round(this.udt.index(season) * DEFAULT_ECONOMY.indexRef);
    const team = this.udt.team(user.id, season);
    const pref = this.prefs(user.id);
    const roster = team ? this.udt.roster(user.id, season) : [];
    const myWorth = team ? this.worth(user.id, season) : 0;
    const me = team
      ? {
          auto: pref.auto,
          bots: roster.map((r) => ({
            botId: r.botId,
            name: r.name,
            skill: r.effective.skill,
            stamina: r.stamina,
            rarity: r.rarity,
            dmSlot: r.dmSlot,
          })),
          brake: wealthBrake(reference, myWorth, this.rules(c)),
        }
      : null;
    if (!b) return { ...base, brawl: null, hall, me, prizes: basePrizes(reference, this.rules(c)) };
    const ai = this.udt.aiIds();
    const field =
      b.status === 'open'
        ? this.fieldNow(b)
        : this.entries(b.id)
            .filter((e) => e.drawn)
            .map((e) => this.fieldItem(b, e.userId, e.botId, ai.has(e.userId), true));
    const mine = field.find((f) => f.userId === user.id) ?? null;
    const entry = this.entries(b.id).find((e) => e.userId === user.id);
    const players = field.filter((f) => !f.ai).length;
    return {
      ...base,
      brawl: {
        id: b.id,
        week: b.week,
        status: b.status,
        scheduledAt: b.scheduledAt,
        lockAt: new Date(Date.parse(b.scheduledAt) - c.lockMin * MIN).toISOString(),
        size: b.size,
        mode: b.mode as BrawlMode,
        map: b.map,
        lives: b.lives,
        fragLimit: b.fragLimit,
        timeLimit: b.timeLimit,
        tournamentId: b.tournamentId,
        reason: b.reason,
        players,
        aiTeams: field.filter((f) => f.ai).length,
        fillers: Math.max(0, b.size - Math.min(b.size, field.filter((f) => f.inNow).length)),
        field,
        entered: !!mine,
        leftHand: !!entry?.leftHand,
        botId: mine?.botId ?? entry?.botId ?? pref.botId,
        missed: b.status !== 'open' && entry?.drawn === false,
        places: this.placesOf(b),
      },
      prizes: basePrizes(b.reference || reference, this.rules(c)),
      hall,
      me,
    };
  }

  /** The field if it were drawn now: players in draw order, then AI managers (all can win). */
  private fieldNow(b: Row) {
    const ai = this.udt.aiIds();
    const entered = this.entered(b).filter((e) => this.playable(e.userId, b.season));
    const order = this.queue(
      b,
      entered.map((e) => e.userId),
    );
    const bot = new Map(entered.map((e) => [e.userId, e.botId]));
    const players = order.map((u, i) =>
      this.fieldItem(b, u, bot.get(u) ?? null, false, i < b.size, i + 1),
    );
    const room = Math.max(0, b.size - players.length);
    const aiTeams = this.udt
      .teams(b.season)
      .filter((t) => ai.has(t.userId) && this.playable(t.userId, b.season))
      .sort((x, y) => lotOfCup(b.id, x.userId) - lotOfCup(b.id, y.userId))
      .map((t, i) => this.fieldItem(b, t.userId, null, true, i < room));
    return [...players, ...aiTeams];
  }

  private fieldItem(
    b: Row,
    userId: string,
    botId: string | null,
    ai: boolean,
    inNow: boolean,
    rank?: number,
  ) {
    const team = this.udt.team(userId, b.season);
    const roster = this.udt.roster(userId, b.season);
    const bot =
      roster.find((r) => r.botId === botId) ??
      [...roster].sort(
        (x, y) => (x.dmSlot ?? 99) - (y.dmSlot ?? 99) || y.effective.skill - x.effective.skill,
      )[0];
    return {
      userId,
      team: team ? { tag: team.tag, name: team.name } : null,
      ai,
      inNow,
      ...(rank ? { rank } : {}),
      botId: botId ?? null,
      bot: bot
        ? { botId: bot.botId, name: bot.name, skill: bot.effective.skill, rarity: bot.rarity }
        : null,
    };
  }

  /**
   * A bot's Neuro Brawl record (decision 402): brawls played, wins, podiums, best place and the
   * last ones (all seasons, also as a filler of the library). Null: never played one.
   */
  botRecord(botId: string) {
    const list: {
      week: string;
      season: number;
      place: number;
      size: number;
      at: string;
      tournamentId: string | null;
    }[] = [];
    for (const b of this.db
      .select()
      .from(udtBrawls)
      .where(eq(udtBrawls.status, 'played'))
      .orderBy(desc(udtBrawls.scheduledAt))
      .all()) {
      const p = (this.placesOf(b) ?? []).find((x) => x.botId === botId);
      if (p)
        list.push({
          week: b.week,
          season: b.season,
          place: p.place,
          size: b.size,
          at: b.scheduledAt,
          tournamentId: b.tournamentId,
        });
    }
    if (!list.length) return null;
    return {
      played: list.length,
      wins: list.filter((x) => x.place === 1).length,
      podiums: list.filter((x) => x.place <= 3).length,
      best: Math.min(...list.map((x) => x.place)),
      last: list.slice(0, 5),
    };
  }

  /** The season's brawls for the yearbook (decision 402): winner and best manager of each. */
  seasonBrawls(season: number) {
    return this.hall(season);
  }

  /** The winners of the played brawls, newest first (all seasons). */
  hall(season?: number) {
    return this.db
      .select()
      .from(udtBrawls)
      .where(
        season === undefined
          ? eq(udtBrawls.status, 'played')
          : and(eq(udtBrawls.status, 'played'), eq(udtBrawls.season, season)),
      )
      .orderBy(desc(udtBrawls.scheduledAt))
      .limit(12)
      .all()
      .map((b) => {
        const places = this.placesOf(b) ?? [];
        const top = places.find((x) => x.place === 1) ?? null;
        const best = places.filter((x) => x.userId).slice(0, 1)[0] ?? null;
        return {
          id: b.id,
          season: b.season,
          week: b.week,
          at: b.scheduledAt,
          mode: b.mode as BrawlMode,
          size: b.size,
          map: b.map,
          tournamentId: b.tournamentId,
          winner: top,
          bestManager: best,
        };
      });
  }

  /** The tag of a brawl's tournament in the lists (decision 403); null for every other one. */
  private tagOf(t: { udtJson: string | null }, userId: string): BrawlTag | null {
    const id = brawlIdOf(t.udtJson);
    const b = id ? this.find(id) : undefined;
    if (!b) return null;
    return {
      id: b.id,
      season: b.season,
      week: b.week,
      mode: b.mode as BrawlMode,
      size: b.size,
      map: b.map,
      mine: !!this.entries(b.id).find((e) => e.userId === userId && e.drawn),
    };
  }

  /**
   * The tournament page of a brawl (decision 406): its rules, the prizes, which entrants are
   * managers' (AI ones marked) and the places once played.
   */
  private detailOf(t: TournamentRow, userId: string) {
    const tag = this.tagOf(t, userId);
    const b = tag ? this.find(tag.id) : undefined;
    if (!tag || !b) return null;
    const ai = this.udt.aiIds();
    const managers = this.entries(b.id)
      .filter((e) => e.drawn)
      .map((e) => e.userId);
    const aiTeams = this.udt
      .teams(b.season)
      .filter((x) => ai.has(x.userId))
      .map((x) => x.userId);
    const reference =
      b.reference || Math.round(this.udt.index(b.season) * DEFAULT_ECONOMY.indexRef);
    return {
      ...tag,
      status: b.status,
      scheduledAt: b.scheduledAt,
      lives: b.lives,
      fragLimit: b.fragLimit,
      timeLimit: b.timeLimit,
      prizes: basePrizes(reference, this.rules()),
      /** Entrant ids of the players' and the AI managers' bots (the rest are filler bots). */
      players: managers.filter((u) => !ai.has(u)).map((u) => `udt-${u}`),
      ai: aiTeams.map((u) => `udt-${u}`),
      places: this.placesOf(b),
    };
  }

  /** The hub's card: the next brawl and whether the manager is in. */
  hub(userId: string) {
    const season = this.udt.seasonNumber();
    if (!this.cfg().enabled || season === null) return null;
    const b = this.current(season);
    if (!b || b.status === 'void') return null;
    const entered =
      b.status === 'open'
        ? this.entered(b).some((e) => e.userId === userId)
        : !!this.entries(b.id).find((e) => e.userId === userId && e.drawn);
    return {
      id: b.id,
      status: b.status,
      scheduledAt: b.scheduledAt,
      mode: b.mode as BrawlMode,
      size: b.size,
      tournamentId: b.tournamentId,
      entered,
    };
  }

  /** The calendar's entries of the brawls in [from, to] (days, decision 398). */
  calendar(from: string, to: string) {
    const season = this.udt.seasonNumber();
    if (!this.cfg().enabled || season === null) return [];
    return this.db
      .select()
      .from(udtBrawls)
      .where(eq(udtBrawls.season, season))
      .all()
      .filter((b) => b.status !== 'void')
      .filter((b) => {
        const d = today(Date.parse(b.scheduledAt), this.tz);
        return d >= from && d <= to;
      })
      .map((b) => ({
        id: b.id,
        at: b.scheduledAt,
        status: b.status,
        mode: b.mode as BrawlMode,
        size: b.size,
        tournamentId: b.tournamentId,
        agentId: b.agentId,
        endsAt: b.endsAt,
      }));
  }

  /** On (the resource plan shows its window in weeks without a brawl yet). */
  enabled(): boolean {
    return this.cfg().enabled && this.udt.seasonNumber() !== null;
  }

  // ------------------------------------------------------------------------------------------
  // Admin
  // ------------------------------------------------------------------------------------------

  /**
   * Test or a planned evening: the week's brawl now - in `minutes` (at least lockMin away? no:
   * the field is drawn at once), on a free server. An open brawl of the week moves; a locked or
   * played one stays.
   */
  startSoon(minutes: number): Row | null {
    this.assertOn();
    const season = this.udt.seasonNumber();
    if (season === null) throw conflict('no season is running');
    const c = this.cfg();
    const start = this.now() + Math.max(2, minutes) * MIN;
    const span = (c.limitMin + AFTER_MIN) * MIN;
    const week = isoWeek(today(this.now(), this.tz));
    const have = this.db
      .select()
      .from(udtBrawls)
      .where(and(eq(udtBrawls.season, season), eq(udtBrawls.week, week)))
      .get();
    if (have && have.status !== 'open' && have.status !== 'void')
      throw conflict('this week has its Neuro Brawl already');
    if (have) this.db.delete(udtBrawls).where(eq(udtBrawls.id, have.id)).run();
    const server = this.freeServer(start, start + span);
    if (!server) throw conflict('no server of the pool is free then');
    const row = this.plan({ start: new Date(start).toISOString(), ...server });
    if (!row) throw conflict('no server of the pool is free then');
    this.lock(row);
    return this.find(row.id) ?? null;
  }

  adminView() {
    const season = this.udt.seasonNumber();
    return {
      window: this.window(),
      max: BRAWL_MAX,
      servers: this.agents.pool().length,
      maps: this.maps(),
      // Admin "Auto" vs "Manual" (decision 404): what Auto uses, and the maps to pick from.
      auto: {
        window: this.window({ ...this.cfg(), days: [], from: '', to: '' }),
        maps: this.league.mapPool(),
      },
      choices: this.mapChoices(),
      current: season === null ? null : (this.current(season) ?? null),
      played: this.played(),
    };
  }
}
