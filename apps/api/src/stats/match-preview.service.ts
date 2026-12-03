import { Inject, Injectable } from '@nestjs/common';
import { udtManagerOf, type Entrant } from '@tourney/protocol';
import type { Crest } from '@tourney/udt';
import { UsersService } from '../auth/users.service.js';
import { notFound } from '../common/http.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { TournamentsService } from '../tournaments/tournaments.service.js';
import { UdtLeagueService } from '../udt/udt-league.service.js';
import { UdtRewardsService } from '../udt/udt-rewards.service.js';
import { UdtService } from '../udt/udt.service.js';
import { playerTable } from './aggregate.js';
import { botKey, statMode, userKey, type StatMode } from './facts.js';
import { entrantHeadToHead, previewNumbers, type PreviewNumbers } from './match-preview.js';
import { StatsService } from './stats.service.js';
import { teamStats } from './udt-stats.js';

/** A Dream Team side: the manager's team in the season (decision 424). */
export interface PreviewTeam {
  userId: string;
  manager: string;
  ai: boolean;
  tag: string;
  crest: Crest | null;
  /** League place (tier 0 = Pro Series), cup table points and titles, roster value today. */
  league: { tier: number; place: number } | null;
  cups: { points: number; titles: number } | null;
  value: number | null;
}

export interface PreviewSide extends PreviewNumbers {
  entrantId: string;
  /** Rating of the mode in the season (a team: the members' average); null without one. */
  rating: number | null;
  provisional: boolean;
  /** Rating change in the last 7 days (decision 423). */
  delta7d: number;
  /** The last five results, oldest first (players: rated games; Dream Team teams: matches). */
  form: boolean[];
  /** Bots of the library or the server: the difficulty they play with. */
  skill?: number;
  team?: PreviewTeam;
}

export interface MatchPreview {
  season: number | null;
  mode: StatMode;
  sides: PreviewSide[];
  /** Matches of the two entrants against each other (every tournament, Dream Team: its own). */
  h2h: { matches: number; wins: Record<string, number> } | null;
}

/**
 * The match page's numbers about the two sides (decision 424): rating, form and season numbers
 * of players and bots, the Dream Team team's league place, cup points and value, and the head to
 * head - before, during and after the match.
 */
@Injectable()
export class MatchPreviewService {
  constructor(
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
    @Inject(EventLogService) private readonly log: EventLogService,
    @Inject(StatsService) private readonly stats: StatsService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(UdtLeagueService) private readonly league: UdtLeagueService,
    @Inject(UdtRewardsService) private readonly rewards: UdtRewardsService,
  ) {}

  preview(id: string, matchId: string): MatchPreview {
    const t = this.tournaments.require(id);
    const proj = this.log.projection(t.id);
    const match = proj?.bracket?.byId[matchId];
    if (!proj || !match) throw notFound('match {matchId}', { matchId });
    const mode = statMode(proj.settings);
    const season =
      this.stats.seasonOfTournament(t.id) ??
      (this.seasons.current() ?? this.seasons.latestStarted())?.number ??
      null;
    const ids = match.entrants.filter((x): x is string => !!x);
    const entrants = ids.map((x) => proj.entrants[x]).filter((e): e is Entrant => !!e);
    const dt = t.kind === 'udt';
    const sides = dt ? this.teamSides(entrants, season) : this.playerSides(entrants, season, mode);
    const [a, b] = ids;
    const h2h =
      a && b
        ? entrantHeadToHead(
            dt
              ? this.stats.udtScoped('lifetime').map((x) => x.facts)
              : this.stats.facts('lifetime'),
            a,
            b,
          )
        : null;
    return { season, mode, sides, h2h };
  }

  /** Players, bots and teams of website users: from the season's statistics and ratings. */
  private playerSides(
    entrants: readonly Entrant[],
    season: number | null,
    mode: StatMode,
  ): PreviewSide[] {
    const rows =
      season === null
        ? new Map()
        : new Map(
            playerTable(this.stats.facts(season), { mode, bots: true }).map((r) => [r.key, r]),
          );
    const ratings =
      season === null
        ? new Map()
        : new Map(this.stats.ratingList(season, mode, true).map((r) => [r.key, r]));
    return entrants.map((e) => {
      const keys =
        e.kind === 'human'
          ? [userKey(e.userId)]
          : e.kind === 'bot'
            ? [botKey(e.bot.id ?? e.bot.name)]
            : [
                ...e.members.filter((m) => !m.sub).map((m) => userKey(m.userId)),
                ...e.bots.map((x) => botKey(x.id ?? x.name)),
              ];
      const rated = keys.map((k) => ratings.get(k)).filter((r) => !!r);
      const one = keys.length === 1 ? rated[0] : undefined;
      return {
        entrantId: e.id,
        ...previewNumbers(keys.map((k) => rows.get(k)).filter((r) => !!r)),
        rating: rated.length
          ? Math.round(rated.reduce((s, r) => s + r.rating, 0) / rated.length)
          : null,
        provisional: rated.length ? rated.every((r) => r.provisional) : false,
        delta7d: one?.delta7d ?? 0,
        form: one?.form ?? [],
        ...(e.kind === 'bot' ? { skill: e.bot.skill } : {}),
      };
    });
  }

  /** Dream Team teams: the season's matches of the team, its league place, cups and value. */
  private teamSides(entrants: readonly Entrant[], season: number | null): PreviewSide[] {
    const scoped = season === null ? [] : this.stats.udtScoped(season);
    const teams = new Map(teamStats(scoped).map((r) => [r.userId, r]));
    const rows = new Map(
      playerTable(
        scoped.map((x) => x.facts),
        { bots: true },
      ).map((r) => [r.key, r]),
    );
    const places = season === null ? new Map() : this.league.placesOf(season);
    const cups =
      season === null ? new Map() : new Map(this.rewards.table(season).map((r) => [r.userId, r]));
    const ai = this.udt.aiIds();
    const now =
      season === null ? new Map() : new Map(this.udt.teams(season).map((x) => [x.userId, x]));
    return entrants.map((e) => {
      const userId = udtManagerOf(e.id);
      const s = userId ? teams.get(userId) : undefined;
      const bots = e.kind === 'team' ? e.bots : e.kind === 'bot' ? [e.bot] : [];
      const numbers = previewNumbers(
        bots.map((x) => rows.get(botKey(x.id ?? x.name))).filter((r) => !!r),
      );
      const cup = userId ? cups.get(userId) : undefined;
      return {
        entrantId: e.id,
        ...numbers,
        // A team's matches and games are its own, not its bots' average.
        ...(s
          ? { matches: s.matches, matchesWon: s.matchesWon, games: s.games, gamesWon: s.gamesWon }
          : {}),
        rating: null,
        provisional: false,
        delta7d: 0,
        form: s?.form ?? [],
        ...(userId && season !== null
          ? {
              team: {
                userId,
                manager: this.users.byId(userId)?.displayName ?? '?',
                ai: ai.has(userId),
                tag: now.get(userId)?.tag ?? '',
                crest: this.udt.crestOf(season, userId),
                league: places.get(userId) ?? null,
                cups: cup ? { points: cup.points, titles: cup.titles } : null,
                value: now.has(userId)
                  ? this.udt.roster(userId, season).reduce((n, x) => n + x.value, 0)
                  : null,
              },
            }
          : {}),
      };
    });
  }
}
