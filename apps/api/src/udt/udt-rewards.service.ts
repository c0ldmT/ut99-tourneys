import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { ADAPTER_MH } from '@tourney/adapter-ut99';
import { udtManagerOf, type TournamentEvent, type TournamentProjection } from '@tourney/protocol';
import {
  APPRENTICE_XP,
  DEFAULT_ECONOMY,
  managerEffects,
  matchReward,
  placeReward,
  rewardFactor,
  teamFactor,
  roundNeuro,
  TALENT_XP,
} from '@tourney/udt';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { CLOCK, type ApiClock } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { tournaments, udtBots, udtRoster } from '../db/schema.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { AWARDS } from '../shop/catalog.js';
import { ShopService } from '../shop/shop.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { TournamentsService, UdtEventRulesSchema } from '../tournaments/tournaments.service.js';
import { UdtEventsService } from './udt-events.service.js';
import { logStamina } from './udt-stamina-log.js';
import { UdtService } from './udt.service.js';

/** Table points per place (1, 2, 3/4, played), times the format's factor. */
const POINTS = { 1: 10, 2: 6, 3: 4, played: 1 } as const;
const FORMAT_POINTS: Record<number, number> = { 1: 1, 2: 1.5, 3: 2, 5: 3 };
const XP_GAME = 10;
const XP_WIN = 15;

export interface TableRow {
  userId: string;
  name: string;
  tag: string;
  points: number;
  titles: number;
  events: number;
  /** An AI manager's team. */
  ai: boolean;
}

/**
 * Dream Team results: every decided match of a manager's lineup pays (game, win, MVP; wins
 * against library bots count half) and tires its bots (stamina) while they gain experience; a
 * finished tournament pays the places. Bookings are idempotent (ledger refs), so a resync or a
 * restart pays nothing twice.
 */
@Injectable()
export class UdtRewardsService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(LOGGER) private readonly log: ApiLogger,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(EventLogService) private readonly events: EventLogService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(UdtEventsService) private readonly udtEvents: UdtEventsService,
    @Inject(ShopService) private readonly shop: ShopService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
  ) {}

  onModuleInit(): void {
    this.events.onAppend((id, stored, after) => this.onAppended(id, stored, after), 'udt rewards');
    this.udtEvents.tableOf = (season) => this.table(season);
    // The season's Dream Team champion gets a frame and a title (shop awards).
    this.shop.registerAwardProvider((season) => {
      const userId = this.champion(season);
      const out = userId
        ? [
            { userId, item: AWARDS.dreamTeam(season) },
            { userId, item: AWARDS.dreamTeamTitle(season) },
          ]
        : [];
      // With a league the cup ranking has its own badge (L-E10), once the season is over.
      const s = this.seasons.list().find((x) => x.number === season);
      const over = !!s && this.seasons.current()?.number !== season;
      if (this.leagueChampion(season) !== undefined && over) {
        const top = this.table(season).find((r) => !r.ai && r.points > 0);
        if (top) out.push({ userId: top.userId, item: AWARDS.cupRanking(season) });
      }
      return out;
    });
  }

  /**
   * The league's champion of a season (set by the league): a user id, null without a human
   * winner, undefined when the season had no league (the cups decide).
   */
  leagueChampion: (season: number) => string | null | undefined = () => undefined;

  private onAppended(
    id: string,
    stored: readonly TournamentEvent[],
    after: TournamentProjection,
  ): void {
    try {
      const t = this.db.select().from(tournaments).where(eq(tournaments.id, id)).get();
      if (!t || t.kind !== 'udt') return;
      // Challenges settle themselves (decision 335): the pot, stamina, no money or experience.
      if (this.tournaments.udtRules(t)?.challenge) return;
      // So does the Neuro Brawl (decision 398): prizes, stamina and experience of its own.
      if (this.tournaments.udtRules(t)?.brawl) return;
      // Everything books into the tournament's season, also when it ends after that season (or
      // the next one runs already): its rosters, index and table.
      const season = this.tournaments.udtSeason(t) ?? this.seasons.current()?.number;
      for (const e of stored) {
        if (e.type === 'tournament.aborted') this.udtEvents.refundTickets(id);
        else if (season === undefined) continue;
        else if (e.type === 'match.result') this.matchDone(id, season, e.data.result, after);
        else if (e.type === 'tournament.finished') this.finished(id, season, after);
      }
    } catch (err) {
      this.log.error(`udt rewards ${id}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /** The player who scored most in the match: side and name (showman, decision 242). */
  private mvp(
    tournamentId: string,
    matchId: string,
    mh: boolean,
  ): { entrantId: string; name: string } | undefined {
    const score = new Map<string, number>();
    for (const e of this.events.load(tournamentId))
      if (e.type === 'match.playerStats' && e.data.matchId === matchId)
        for (const p of e.data.players) {
          if (!p.entrantId) continue;
          const key = `${p.entrantId}|${p.name}`;
          const v = mh ? p.monsterPoints : p.kills - p.suicides - p.teamKills;
          score.set(key, (score.get(key) ?? 0) + v);
        }
    let best: [string, number] | undefined;
    for (const [k, v] of score) if (!best || v > best[1]) best = [k, v];
    if (!best) return undefined;
    const cut = best[0].indexOf('|');
    return { entrantId: best[0].slice(0, cut), name: best[0].slice(cut + 1) };
  }

  private matchDone(
    tournamentId: string,
    season: number,
    result: { matchId: string; entrants: [string, string]; winnerId: string; games?: unknown[] },
    proj: TournamentProjection,
  ): void {
    const teamSize = proj.settings.teamSize;
    const mh = proj.settings.game.adapter === ADAPTER_MH;
    const index = this.udt.index(season);
    const games = Math.max(1, result.games?.length ?? 1);
    // League matchdays (fixtures) pay no game money (L-E8: table money instead); stamina and
    // experience count like in a cup. (An admin's corrected result counts them once more.)
    const league = isLeague(proj);
    const top = this.mvp(tournamentId, result.matchId, mh);
    const mvp = top?.entrantId ?? result.winnerId;
    for (const [me, other] of [
      [result.entrants[0], result.entrants[1]],
      [result.entrants[1], result.entrants[0]],
    ] as const) {
      const userId = udtManagerOf(me);
      if (!userId) continue;
      const won = result.winnerId === me;
      const e = proj.entrants[me];
      const botIds =
        e?.kind === 'bot' ? [e.bot.id] : e?.kind === 'team' ? e.bots.map((b) => b.id) : [];
      const ids = botIds.filter((x): x is string => !!x);
      // Manager traits: crowd favourites in the lineup, Midas anywhere in the roster.
      const onBots = this.udt.traitsOnBots(season);
      const rosterIds = this.db
        .select({ botId: udtRoster.botId })
        .from(udtRoster)
        .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
        .all()
        .map((r) => r.botId);
      // Showman (decision 242): its bot scored most in the match (stats name = game name).
      const lineup = e?.kind === 'bot' ? [e.bot] : e?.kind === 'team' ? e.bots : [];
      const showman =
        top?.entrantId === me &&
        lineup.some(
          (b) =>
            b.id &&
            b.name.toLowerCase().slice(0, 32) === top.name.toLowerCase() &&
            managerEffects(onBots.get(b.id) ?? []).showman > 1,
        );
      const factor =
        rewardFactor(
          ids.map((id) => onBots.get(id) ?? []),
          teamSize,
          rosterIds.map((id) => onBots.get(id) ?? []),
        ) * (showman ? 1.15 : 1);
      const amount = roundNeuro(
        matchReward({ won, mvp: mvp === me, teamSize, vsBaseBots: !udtManagerOf(other) }, index) *
          factor,
      );
      const first =
        league ||
        this.ledger.book({
          season,
          userId,
          kind: 'udt_reward',
          amount,
          ref: `udt-match:${tournamentId}:${result.matchId}:${userId}`,
          meta: { tournamentId, matchId: result.matchId, won, mvp: mvp === me },
        });
      if (!first) continue; // booked before: stamina and experience too
      if (!ids.length) continue;
      // Apprentices learn faster while their mentor is in the same roster (decision 209).
      const mentors = this.mentorsIn(season, userId, ids);
      // The training ground (decisions 264, 266) for every bot of the club; talents learn
      // faster (decision 267).
      const club = this.udt.clubFx(season, userId).xp;
      const talents = this.udt.talentLearners(season, userId);
      // Captain (decision 242): the other bots of the lineup gain more experience.
      const captains = ids.filter((id) => managerEffects(onBots.get(id) ?? []).lineupXp > 1);
      // Only while the bot is still this manager's (never another roster's row of the same bot).
      for (const r of this.db
        .select()
        .from(udtRoster)
        .where(
          and(
            eq(udtRoster.season, season),
            eq(udtRoster.userId, userId),
            inArray(udtRoster.botId, ids),
          ),
        )
        .all()) {
        const fx = managerEffects(onBots.get(r.botId) ?? []);
        const taught =
          (mentors.has(r.botId) ? APPRENTICE_XP : 1) *
          (captains.some((c) => c !== r.botId) ? 1.1 : 1);
        const lost = Math.round(games * DEFAULT_ECONOMY.stamina.perGame * fx.fatigue);
        const after = Math.max(0, r.stamina - lost);
        logStamina(this.db, [
          {
            season,
            userId,
            botId: r.botId,
            at: new Date(this.clock.now()).toISOString(),
            delta: after - r.stamina,
            after,
            reason: 'game',
            ref: tournamentId,
            games,
          },
        ]);
        this.db
          .update(udtRoster)
          .set({
            stamina: after,
            games: r.games + games,
            settleGames: r.settleGames + games,
            xp:
              r.xp +
              Math.round(
                (games * XP_GAME + (won ? XP_WIN : 0)) *
                  fx.xp *
                  taught *
                  club *
                  (talents.has(r.botId) ? TALENT_XP : 1),
              ),
          })
          .where(and(eq(udtRoster.season, season), eq(udtRoster.botId, r.botId)))
          .run();
      }
      // A talent's hidden trait at level 10 (decision 267).
      this.udt.grantAnlagen(season, userId);
    }
  }

  /** The bots among `ids` whose mentor is in the manager's roster now. */
  private mentorsIn(season: number, userId: string, ids: readonly string[]): Set<string> {
    const taught = this.db
      .select({ botId: udtBots.botId, mentorId: udtBots.mentorId, ms: udtBots.mentorSeason })
      .from(udtBots)
      .where(and(eq(udtBots.season, season), inArray(udtBots.botId, [...ids])))
      .all()
      // A keeper's apprenticeship of an earlier season gives no bonus any more.
      .filter((b) => b.mentorId && b.ms === season);
    if (!taught.length) return new Set();
    const roster = new Set(
      this.db
        .select({ botId: udtRoster.botId })
        .from(udtRoster)
        .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
        .all()
        .map((r) => r.botId),
    );
    return new Set(taught.filter((b) => roster.has(b.mentorId!)).map((b) => b.botId));
  }

  private finished(tournamentId: string, season: number, proj: TournamentProjection): void {
    // A league matchday: no place rewards, no pot (risk R5).
    if (isLeague(proj)) return;
    const teamSize = proj.settings.teamSize;
    const index = this.udt.index(season);
    const standings = proj.bracket?.standings ?? [];
    const all = standings.filter((s) => udtManagerOf(s.entrantId));
    const onlyBase = all.length === 1;
    // Place rewards and the high stakes pot go to human managers only (not to AI managers).
    const ai = this.udt.aiIds();
    const managers = all.filter((s) => !ai.has(udtManagerOf(s.entrantId)!));
    const onBots = this.udt.traitsOnBots(season);
    // High stakes (tickets were paid): bigger place rewards, the pot on top.
    const highStakes = this.udtEvents.tickets(tournamentId).some((e) => e.ticket > 0);
    for (const s of managers) {
      const userId = udtManagerOf(s.entrantId)!;
      const place = s.placement ?? 99;
      // Midas (+10 %) and franchise player (+5 %) anywhere in the roster.
      const team = teamFactor(
        this.db
          .select({ botId: udtRoster.botId })
          .from(udtRoster)
          .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, userId)))
          .all()
          .map((r) => onBots.get(r.botId) ?? []),
      );
      const amount = roundNeuro(
        placeReward(place <= 4 ? place : 99, teamSize, index, onlyBase, undefined, highStakes) *
          team,
      );
      this.ledger.book({
        season,
        userId,
        kind: 'udt_place',
        amount,
        ref: `udt-place:${tournamentId}:${userId}`,
        meta: { tournamentId, place },
      });
    }
    // The fan shop (decision 266): a cup won pays, AI managers' shops too.
    for (const s of all) {
      const userId = udtManagerOf(s.entrantId);
      if (userId && s.placement === 1)
        this.udt.fanshopPay(season, userId, 'cupWin', `fanshop:cup:${tournamentId}:${userId}`);
    }
    this.payPot(tournamentId, season, managers);
  }

  /**
   * High stakes: the best human team gets 60 % of the tickets plus one ticket as a bonus (at
   * most a tenth of the tickets), the second best 20 %; the rest leaves the economy.
   */
  private payPot(
    tournamentId: string,
    season: number,
    managers: { entrantId: string; placement?: number | null }[],
  ): void {
    const paid = this.udtEvents.tickets(tournamentId).filter((e) => e.ticket > 0);
    if (!paid.length) return;
    const pot = paid.reduce((n, e) => n + e.ticket, 0);
    // The winner's bonus (one ticket) comes out of the pot: at most a tenth of it, so at least
    // 10 % always leaves the economy (a bonus on top made money with up to five teams, M2).
    const bonus = Math.min(Math.max(...paid.map((e) => e.ticket)), roundNeuro(pot * 0.1));
    const ranked = [...managers]
      .map((m) => ({ userId: udtManagerOf(m.entrantId)!, place: m.placement ?? 99 }))
      .filter((m) => paid.some((e) => e.userId === m.userId))
      .sort((a, b) => a.place - b.place);
    const shares = [roundNeuro(pot * 0.6) + bonus, roundNeuro(pot * 0.2)];
    ranked.slice(0, 2).forEach((m, i) =>
      this.ledger.book({
        season,
        userId: m.userId,
        kind: 'udt_pot',
        amount: shares[i]!,
        ref: `udt-pot:${tournamentId}:${m.userId}`,
        meta: { tournamentId, place: i + 1, pot },
      }),
    );
  }

  /**
   * The Dream Team champion of a season: the winner of its finale, else the top of the table
   * (human managers only; AI managers get no awards).
   */
  champion(season: number): string | null {
    const s = this.seasons.list().find((x) => x.number === season);
    if (!s) return null;
    // A league season: the winner of the Pro Series final four (L-E10).
    const league = this.leagueChampion(season);
    if (league !== undefined) return league;
    const ai = this.udt.aiIds();
    const finales = this.db
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.kind, 'udt'), eq(tournaments.phase, 'finished')))
      .all()
      .filter((t) => this.tournaments.udtSeason(t) === season)
      .filter((t) => {
        try {
          return UdtEventRulesSchema.parse(t.udtJson ? JSON.parse(t.udtJson) : {}).finale;
        } catch {
          return false;
        }
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // The last finale decides (decision 124): an AI winner there leaves it to the table.
    const last = finales[0];
    if (last) {
      const champ = this.events.projection(last.id)?.championId;
      const userId = champ ? udtManagerOf(champ) : undefined;
      if (userId && !ai.has(userId)) return userId;
    }
    const top = this.table(season).find((r) => !r.ai && r.points > 0);
    return top?.userId ?? null;
  }

  /** Season table: points from the places of finished Dream Team tournaments of the season. */
  table(season: number): TableRow[] {
    const s = this.seasons.list().find((x) => x.number === season);
    if (!s) return [];
    const teams = new Map(this.udt.teams(season).map((t) => [t.userId, t]));
    const ai = this.udt.aiIds();
    const aiOn = this.udt.aiOn();
    const rows = new Map<string, TableRow>();
    for (const t of this.db
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.kind, 'udt'), eq(tournaments.phase, 'finished')))
      .all()) {
      // Only the season's own tournaments (not the next season's, decision 110).
      if (this.tournaments.udtSeason(t) !== season) continue;
      // Challenges neither (decision 335).
      if (this.tournaments.udtRules(t)?.challenge) continue;
      if (this.tournaments.udtRules(t)?.brawl) continue;
      const proj = this.events.projection(t.id);
      // League matchdays do not count for the cup ranking (L-E10, risk R5).
      if (!proj || isLeague(proj)) continue;
      const factor = FORMAT_POINTS[proj.settings.teamSize] ?? 1;
      for (const st of proj.bracket?.standings ?? []) {
        const userId = udtManagerOf(st.entrantId);
        const team = userId ? teams.get(userId) : undefined;
        if (!userId || !team) continue;
        if (ai.has(userId) && !aiOn) continue;
        const r = rows.get(userId) ?? {
          userId,
          name: team.name,
          tag: team.tag,
          ai: ai.has(userId),
          points: 0,
          titles: 0,
          events: 0,
        };
        const p = st.placement ?? 99;
        const base = p === 1 ? POINTS[1] : p === 2 ? POINTS[2] : p <= 4 ? POINTS[3] : POINTS.played;
        r.points += Math.round(base * factor);
        r.events++;
        if (p === 1) r.titles++;
        rows.set(userId, r);
      }
    }
    return [...rows.values()].sort(
      (a, b) => b.points - a.points || b.titles - a.titles || a.name.localeCompare(b.name),
    );
  }
}

/** A league matchday (fixtures bracket): the league pays its own money and keeps its own table. */
export const isLeague = (p: TournamentProjection): boolean => p.settings.format === 'fixtures';
