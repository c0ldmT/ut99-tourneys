import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { DEFAULT_ECONOMY, managerEffects } from '@tourney/udt';
import { z } from 'zod';
import type { User } from '../auth/users.service.js';
import { CLOCK, type ApiClock } from '../config.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { conflict } from '../common/http.js';
import { DB, type Db } from '../db/database.js';
import { neuroLedger, tournaments, udtRoster, udtStaminaLog, udtTeams } from '../db/schema.js';
import { logStamina, type StaminaReason } from './udt-stamina-log.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { zonedMs } from '../seasons/season-time.js';
import { CalendarService } from '../calendar/calendar.service.js';
import { UdtEventsService } from './udt-events.service.js';
import { UdtMarketService } from './udt-market.service.js';
import { REST_PRICE, UdtService } from './udt.service.js';

/** The manager's automatic rest (decision 372). `target` 0: just fit (the tired limit). */
export interface AutoRest {
  on: boolean;
  target: number;
  /** Neuro per day at most (0: no limit of its own; the rescue floor always holds). */
  daily: number;
}

export const AUTO_REST_TARGETS = [0, 60, 80, 100] as const;
export const AUTO_REST_DAILY = [150, 300, 600, 0] as const;
export const AUTO_REST_DEFAULT: AutoRest = { on: false, target: 60, daily: 300 };

export const AutoRestBody = z.object({
  on: z.boolean(),
  target: z.union(AUTO_REST_TARGETS.map((n) => z.literal(n))),
  daily: z.union(AUTO_REST_DAILY.map((n) => z.literal(n))),
});

export const RestTiredBody = z.object({ target: AutoRestBody.shape.target });

/** Entries of the log a stamina view returns. */
const LOG_TEAM = 60;
const LOG_BOT = 40;
/** Days ahead to look for the team's next game (calendar). */
const AHEAD_DAYS = 7;

const parseAuto = (json: string | null): AutoRest => {
  if (!json) return { ...AUTO_REST_DEFAULT };
  try {
    const v = AutoRestBody.safeParse(JSON.parse(json));
    return v.success ? v.data : { ...AUTO_REST_DEFAULT };
  } catch {
    return { ...AUTO_REST_DEFAULT };
  }
};

/**
 * Stamina made visible and automatic (decisions 371, 372): the rules with each bot's own numbers
 * (loss per game, gain per market day, price), what it will have at the team's next game, the
 * log of every change, resting the tired bots in one go and the manager's automatic rest - the
 * tired bots of the lineup (and the bench, as far as needed) right before a draw, up to a target,
 * within a daily limit and above the rescue floor. Tiredness only counts at the draw (the specs
 * of a tournament are fixed then), so automatic rest never buys what a market day brings free.
 */
@Injectable()
export class UdtStaminaService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(LOGGER) private readonly log: ApiLogger,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(UdtMarketService) private readonly market: UdtMarketService,
    @Inject(UdtEventsService) events: UdtEventsService,
    @Inject(CalendarService) private readonly calendar: CalendarService,
  ) {
    events.autoRest = (userId, mode, size, busy, ref, picks) =>
      this.autoRest(userId, mode, size, busy, ref, picks);
  }

  private now(): string {
    return new Date(this.clock.now()).toISOString();
  }

  /** The manager's automatic rest settings (defaults without a team or settings). */
  settings(userId: string, season: number): AutoRest {
    const row = this.db
      .select({ json: udtTeams.autoRestJson })
      .from(udtTeams)
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, userId)))
      .get();
    return parseAuto(row?.json ?? null);
  }

  setAuto(user: User, body: AutoRest) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    if (!this.udt.team(user.id, season)) throw conflict('found your team first');
    this.db
      .update(udtTeams)
      .set({ autoRestJson: JSON.stringify(AutoRestBody.parse(body)) })
      .where(and(eq(udtTeams.season, season), eq(udtTeams.userId, user.id)))
      .run();
    return this.view(user);
  }

  /** Neuro the automatic rest spent today (season time zone). */
  spentToday(userId: string, season: number): number {
    const from = new Date(zonedMs(this.udt.today(), '00:00', this.seasons.timeZone)).toISOString();
    const row = this.db
      .select({ n: sql<number>`coalesce(sum(${neuroLedger.amount}), 0)` })
      .from(neuroLedger)
      .where(
        and(
          eq(neuroLedger.season, season),
          eq(neuroLedger.userId, userId),
          eq(neuroLedger.kind, 'udt_rest_auto'),
          gte(neuroLedger.at, from),
        ),
      )
      .get();
    return Math.abs(row?.n ?? 0);
  }

  /** Neuro per stamina point for a bot (thrifty, the physio). */
  private priceOf(season: number, userId: string, botId: string): number {
    return (
      REST_PRICE *
      managerEffects(this.udt.botTraits(season, botId)).restPrice *
      this.udt.clubFx(season, userId).rest
    );
  }

  /** The stamina a target means for a bot (0: just fit). */
  private targetOf(target: number, tiredBelow: number): number {
    return Math.min(100, Math.max(target, tiredBelow));
  }

  /**
   * Rests one bot by `points` (whole points, at most to 100): charges the price, writes the
   * stamina and the log. Returns the points bought (0 when nothing was to buy).
   */
  private buy(
    season: number,
    userId: string,
    botId: string,
    stamina: number,
    points: number,
    reason: 'rest' | 'auto',
    ref: string,
  ): number {
    const n = Math.min(Math.round(points), 100 - stamina);
    if (n <= 0) return 0;
    const at = this.now();
    this.ledger.charge({
      userId,
      kind: reason === 'auto' ? 'udt_rest_auto' : 'udt_rest',
      amount: Math.round(n * this.priceOf(season, userId, botId)),
      ref: `${reason === 'auto' ? 'rest-auto' : 'rest'}:${season}:${botId}:${ref}:${this.clock.now()}`,
      meta: { botId, points: n, ...(reason === 'auto' ? { auto: true } : {}) },
    });
    this.db
      .update(udtRoster)
      .set({ stamina: stamina + n })
      .where(and(eq(udtRoster.season, season), eq(udtRoster.botId, botId)))
      .run();
    logStamina(this.db, [
      { season, userId, botId, at, delta: n, after: stamina + n, reason, ref: ref || null },
    ]);
    return n;
  }

  /**
   * Automatic rest right before a draw: the bots that would play (lineup of the mode, then the
   * bench, strikers and bots playing elsewhere left out, `size` of them) that are tired get up to
   * the target - lineup places first. Money short: a bot gets what makes it fit, or nothing (a
   * bought point that leaves it tired would be lost). Never throws (the draw goes on).
   */
  autoRest(
    userId: string,
    mode: 'dm' | 'mh',
    size: number,
    busy: ReadonlySet<string>,
    ref: string,
    /** Bots picked for the cup or challenge (decision 383): they play first, so rest first. */
    picks: readonly string[] | null = null,
  ): number {
    try {
      const season = this.udt.seasonNumber();
      if (season === null || this.udt.aiIds().has(userId)) return 0;
      const cfg = this.settings(userId, season);
      if (!cfg.on) return 0;
      const rows = this.db
        .select()
        .from(udtRoster)
        .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
        .all();
      const slot = (r: (typeof rows)[number]) => (mode === 'mh' ? r.mhSlot : r.dmSlot);
      const playable = (r: (typeof rows)[number]) => !r.striking && !busy.has(r.botId);
      const picked = (picks ?? []).flatMap((id) => rows.find((r) => r.botId === id) ?? []);
      const order = [
        ...picked,
        ...rows
          .filter((r) => slot(r) !== null && !picks?.includes(r.botId))
          .sort((a, b) => slot(a)! - slot(b)!),
        ...rows
          .filter((r) => r.bench !== null && slot(r) === null && !picks?.includes(r.botId))
          .sort((a, b) => a.bench! - b.bench!),
      ]
        .filter(playable)
        .slice(0, size);
      const tiredBelow = this.udt.clubFx(season, userId).tiredBelow;
      const goal = this.targetOf(cfg.target, tiredBelow);
      let budget = Math.min(
        cfg.daily > 0 ? Math.max(0, cfg.daily - this.spentToday(userId, season)) : Infinity,
        this.ledger.spendable(userId).spendable,
      );
      let total = 0;
      for (const r of order) {
        if (r.stamina >= tiredBelow) continue;
        const price = this.priceOf(season, userId, r.botId);
        const need = tiredBelow - r.stamina;
        const want = goal - r.stamina;
        const afford = Math.floor(budget / price);
        const points = Math.min(want, afford);
        if (points < need) continue;
        const n = this.buy(season, userId, r.botId, r.stamina, points, 'auto', ref);
        budget -= Math.round(n * price);
        total += n;
      }
      return total;
    } catch (e) {
      this.log.warn(`auto rest ${userId}: ${e instanceof Error ? e.message : String(e)}`);
      return 0;
    }
  }

  /** Rests every tired bot of the roster (not striking) up to the target, lineup places first. */
  restTired(user: User, target: number) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    if (!this.udt.team(user.id, season)) throw conflict('found your team first');
    const tiredBelow = this.udt.clubFx(season, user.id).tiredBelow;
    const goal = this.targetOf(target, tiredBelow);
    const rows = this.db
      .select()
      .from(udtRoster)
      .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, user.id)))
      .all()
      .filter((r) => !r.striking && r.stamina < tiredBelow)
      .sort((a, b) => (a.dmSlot ?? a.mhSlot ?? 9) - (b.dmSlot ?? b.mhSlot ?? 9));
    if (!rows.length) throw conflict('no bot is tired');
    const cost = rows.reduce(
      (n, r) => n + Math.round((goal - r.stamina) * this.priceOf(season, user.id, r.botId)),
      0,
    );
    const s = this.ledger.spendable(user.id);
    if (cost > s.spendable)
      throw conflict('not enough Neuro: {spendable} can be spent (rescue floor {floor})', {
        spendable: s.spendable,
        floor: s.floor,
      });
    for (const r of rows)
      this.buy(season, user.id, r.botId, r.stamina, goal - r.stamina, 'rest', '');
    return this.view(user);
  }

  /**
   * The stamina page of a manager: rules, each bot's numbers and forecast, the team's next game,
   * the automatic rest and the log (`botId`: only that bot's).
   */
  view(user: User, botId?: string) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    if (!this.udt.team(user.id, season)) throw conflict('found your team first');
    const eco = DEFAULT_ECONOMY.stamina;
    const club = this.udt.clubFx(season, user.id);
    const nextDayAt = this.market.nextAt();
    const next = this.nextGame(user);
    const drawMs = next?.at ? Date.parse(next.at) : null;
    // Market days before the next game (each brings the day's rest).
    const days =
      drawMs !== null && drawMs > nextDayAt ? 1 + Math.floor((drawMs - nextDayAt) / 86_400_000) : 0;
    const onBots = this.udt.traitsOnBots(season);
    const bots = this.udt.roster(user.id, season).map((r) => {
      const fx = managerEffects(onBots.get(r.botId) ?? []);
      const loss = eco.perGame * fx.fatigue;
      const gain = Math.round(eco.perDay * fx.recovery);
      return {
        botId: r.botId,
        stamina: r.stamina,
        tired: r.stamina < club.tiredBelow,
        striking: r.striking,
        loss: Math.round(loss * 10) / 10,
        gain,
        restPrice: this.priceOf(season, user.id, r.botId),
        gamesLeft:
          r.stamina < club.tiredBelow ? 0 : Math.floor((r.stamina - club.tiredBelow) / loss),
        atNext: drawMs === null ? null : Math.min(100, r.stamina + days * gain),
      };
    });
    const auto = this.settings(user.id, season);
    return {
      rules: { perGame: eco.perGame, perDay: eco.perDay, tiredBelow: club.tiredBelow },
      nextDayAt: new Date(nextDayAt).toISOString(),
      next,
      bots,
      auto: { ...auto, spentToday: this.spentToday(user.id, season) },
      log: this.entries(user.id, season, botId),
    };
  }

  /** The team's next own game within a week: a cup it entered, its league game, a challenge. */
  private nextGame(
    user: User,
  ): { kind: string; title: string | null; at: string; link: string | null } | null {
    try {
      const now = this.clock.now();
      const day = this.udt.today();
      const to = new Date(Date.parse(`${day}T00:00:00Z`) + AHEAD_DAYS * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const items = this.calendar
        .view(user, { from: day, to })
        .items.filter(
          (i) =>
            i.mine &&
            i.at !== null &&
            ['cup', 'leagueEvening', 'challengeEvening', 'relegation', 'finalFour'].includes(
              i.kind,
            ) &&
            (i.state === 'planned' || i.state === 'open' || i.state === 'projected'),
        )
        .map((i) => {
          // League and challenge evenings: the own game's start when the calendar knows it.
          const game = (i.meta.myGame ?? i.meta.myChallenge) as { at?: unknown } | null;
          const own = typeof game?.at === 'string' ? game.at : null;
          return { kind: i.kind, title: i.title, at: own ?? i.at!, link: i.link };
        })
        .filter((i) => Date.parse(i.at) > now)
        .sort((a, b) => a.at.localeCompare(b.at));
      return items[0] ?? null;
    } catch (e) {
      this.log.warn(`stamina next game: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  }

  private entries(userId: string, season: number, botId?: string) {
    const rows = this.db
      .select()
      .from(udtStaminaLog)
      .where(
        and(
          eq(udtStaminaLog.season, season),
          eq(udtStaminaLog.userId, userId),
          ...(botId ? [eq(udtStaminaLog.botId, botId)] : []),
        ),
      )
      .orderBy(desc(udtStaminaLog.at), desc(udtStaminaLog.id))
      .limit(botId ? LOG_BOT : LOG_TEAM)
      .all();
    const ids = [
      ...new Set(
        rows
          .filter(
            (r) =>
              r.ref && (r.reason === 'game' || r.reason === 'challenge' || r.reason === 'auto'),
          )
          .map((r) => r.ref!),
      ),
    ];
    const names = new Map(
      ids.length
        ? this.db
            .select({ id: tournaments.id, name: tournaments.name })
            .from(tournaments)
            .where(inArray(tournaments.id, ids))
            .all()
            .map((t) => [t.id, t.name])
        : [],
    );
    return rows.map((r) => ({
      botId: r.botId,
      at: r.at,
      delta: r.delta,
      after: r.after,
      reason: r.reason as StaminaReason,
      ref: r.ref,
      title: r.ref ? (names.get(r.ref) ?? null) : null,
      games: r.games,
    }));
  }
}
