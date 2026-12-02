import { Inject, Injectable } from '@nestjs/common';
import { TournamentSettingsSchema } from '@tourney/protocol';
import { UsersService } from '../auth/users.service.js';
import { CLOCK, type ApiClock } from '../config.js';
import { BotsService } from '../bots/bots.service.js';
import { DB, type Db } from '../db/database.js';
import { tournaments } from '../db/schema.js';
import { seasonAt } from '../seasons/season-time.js';
import { SeasonsService, type Season } from '../seasons/seasons.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import {
  headToHead,
  mapRecords,
  playerDetail,
  playerTable,
  records,
  type MapRecord,
  type PlayerDetail,
  type PlayerRow,
  type RecordEntry,
} from './aggregate.js';
import { botKey, extractFacts, userKey, type StatMode, type TournamentFacts } from './facts.js';
import {
  computeRatings,
  levelBonusMu,
  shownRating,
  type PlayerRating,
  type RatedGame,
  type Ratings,
} from './ratings.js';

export interface RatingRow extends PlayerRating {
  /** Place in the list of non-provisional ratings (undefined while provisional). */
  rank?: number;
  /** Rating change in the last `TREND_DAYS` days (decision 423). */
  delta7d: number;
  /** The last five rated games of the mode, oldest first: won or not (decision 423). */
  form: boolean[];
}

/** Days of the trend in the rating list (decision 423). */
export const TREND_DAYS = 7;
/** Games of the form in the rating list. */
export const FORM_GAMES = 5;

/**
 * A Dream Team tournament's competition (decision 423): a league matchday (`fixtures`), a
 * challenge (decision 335) or a cup (every other one; brawls do not count at all).
 */
export type UdtComp = 'league' | 'cup' | 'challenge';

/** Lifetime (every tournament) or one season (its season tournaments). */
export type StatScope = 'lifetime' | number;

interface Loaded {
  facts: TournamentFacts;
  seasonal: boolean;
  head: number;
  /** Season of a season tournament: the one in which its first game was played. */
  season?: number;
  /** A Dream Team challenge (decision 335): no wins for the careers. */
  challenge: boolean;
  /** Dream Team tournaments: league, cup or challenge (decision 423). */
  comp?: UdtComp;
}

/**
 * A Neuro Brawl (decision 398): its own statistics (the brawl's standing), not in the season's
 * statistics, ratings or records - a free for all of up to 32 bots would distort them.
 */
function isBrawl(udtJson: string | null): boolean {
  if (!udtJson) return false;
  try {
    return !!(JSON.parse(udtJson) as { brawl?: unknown }).brawl;
  } catch {
    return false;
  }
}

/** Whether Dream Team rules name a challenge (decision 335). */
function isChallenge(udtJson: string | null): boolean {
  if (!udtJson) return false;
  try {
    return !!(JSON.parse(udtJson) as { challenge?: unknown }).challenge;
  } catch {
    return false;
  }
}

/**
 * Statistics and ratings: read models of the event logs.
 *
 * - Lifetime statistics count every tournament; they have no records.
 * - A season counts the season tournaments whose first game was played in it: season
 *   statistics, records and ratings (ratings exist per season only). An ended season is the
 *   archive; it keeps the rating settings it ran with.
 *
 * Facts per tournament are cached by the head of its log, ratings per season until a log of the
 * season, the seasons or the settings change.
 */
@Injectable()
export class StatsService {
  private cache = new Map<string, { sig: string; facts: TournamentFacts }>();
  private ratingCache = new Map<number, { sig: string; ratings: Ratings }>();
  private udtWinsCache: { sig: string; wins: Map<string, number> } | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(EventLogService) private readonly log: EventLogService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(CLOCK) private readonly clock: ApiClock,
  ) {}

  /** Forgets the cached facts and ratings (after the tournaments were cleared). */
  clearCache(): void {
    this.cache.clear();
    this.ratingCache.clear();
    this.udtWinsCache = null;
  }

  /** Facts of the tournaments in a scope, oldest first. */
  facts(scope: StatScope = 'lifetime'): TournamentFacts[] {
    return this.scoped(scope).map((x) => x.facts);
  }

  private scoped(scope: StatScope, udt = false): Loaded[] {
    const all = this.load(udt);
    return scope === 'lifetime' ? all : all.filter((x) => x.season === scope);
  }

  /**
   * Facts of the Dream Team tournaments (managers' bots with traits), kept apart from the
   * website's statistics; their season is the one of their first game.
   */
  udtFacts(scope: StatScope = 'lifetime', comp?: UdtComp): TournamentFacts[] {
    return this.scoped(scope, true)
      .filter((x) => !comp || x.comp === comp)
      .map((x) => x.facts);
  }

  /** Dream Team tournaments of a scope with their competition (decision 423), oldest first. */
  udtScoped(scope: StatScope): { facts: TournamentFacts; comp: UdtComp }[] {
    return this.scoped(scope, true).map((x) => ({ facts: x.facts, comp: x.comp ?? 'cup' }));
  }

  /** Players of the Dream Team tournaments in a scope (bots included). */
  udtPlayers(scope: StatScope): PlayerRow[] {
    return playerTable(this.udtFacts(scope), { bots: true, names: this.names() });
  }

  /**
   * Games won in Dream Team tournaments per season and player (`<season>|<key>`), for the
   * careers (cached until a Dream Team log or the seasons change).
   */
  udtWins(): Map<string, number> {
    // Challenges do not count for the careers (decision 335: like their games, which the rosters
    // do not count either).
    const all = this.load(true).filter((x) => !x.challenge);
    const sig = `${JSON.stringify(this.seasons.list())}|${all.map((x) => `${x.facts.tournamentId}:${x.head}`).join(',')}`;
    if (this.udtWinsCache?.sig === sig) return this.udtWinsCache.wins;
    const wins = new Map<string, number>();
    const seasons = [...new Set(all.map((x) => x.season).filter((s) => s !== undefined))];
    for (const s of seasons)
      for (const p of playerTable(
        all.filter((x) => x.season === s).map((x) => x.facts),
        { bots: true },
      ))
        wins.set(`${s}|${p.key}`, p.gamesWon);
    this.udtWinsCache = { sig, wins };
    return wins;
  }

  /** A player's Dream Team statistics (no records: those belong to the website's statistics). */
  udtPlayer(key: string, scope: StatScope): PlayerDetail | undefined {
    const d = playerDetail(this.udtFacts(scope), key, this.names());
    return d && { ...d, records: [], mapRecords: [] };
  }

  private load(udt = false): Loaded[] {
    const rows = this.db
      .select({
        id: tournaments.id,
        name: tournaments.name,
        settingsJson: tournaments.settingsJson,
        botPoolJson: tournaments.botPoolJson,
        headSeq: tournaments.headSeq,
        createdAt: tournaments.createdAt,
        seasonal: tournaments.seasonal,
        kind: tournaments.kind,
        udtSeason: tournaments.udtSeason,
        udtJson: tournaments.udtJson,
      })
      .from(tournaments)
      .all()
      // Dream Team tournaments (managers' bots with traits) count apart (`udtFacts`).
      .filter((r) => r.headSeq > 0 && (r.kind === 'udt') === udt && !isBrawl(r.udtJson))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const seasons = this.seasons.list();
    const out: Loaded[] = [];
    for (const r of rows) {
      const sig = `${r.headSeq}|${r.name}|${r.botPoolJson}`;
      let facts = this.cache.get(r.id)?.sig === sig ? this.cache.get(r.id)!.facts : undefined;
      if (!facts) {
        const parsed = TournamentSettingsSchema.safeParse(JSON.parse(r.settingsJson));
        if (!parsed.success) continue;
        let botPool: { name: string; skill: number }[] = [];
        try {
          botPool = JSON.parse(r.botPoolJson) as { name: string; skill: number }[];
        } catch {
          // no pool: bots without an entrant play as Adept
        }
        facts = extractFacts(
          { id: r.id, name: r.name, settings: parsed.data, botPool },
          this.log.load(r.id),
        );
        this.cache.set(r.id, { sig, facts });
      }
      const first = firstGameAt(facts);
      // Dream Team tournaments count for the season they belong to (decision 186; older ones:
      // the season of their first game).
      const season =
        udt && r.udtSeason !== null
          ? r.udtSeason
          : (r.seasonal || udt) && first !== undefined
            ? this.seasonOf(seasons, first)
            : undefined;
      const challenge = isChallenge(r.udtJson);
      out.push({
        facts,
        seasonal: r.seasonal,
        head: r.headSeq,
        challenge,
        ...(udt ? { comp: udtComp(r.settingsJson, challenge) } : {}),
        ...(season !== undefined ? { season } : {}),
      });
    }
    return out;
  }

  private seasonOf(seasons: readonly Season[], instant: number): number | undefined {
    return seasonAt(seasons, instant, this.seasons.timeZone)?.number;
  }

  /** Season of a tournament (undefined: no season tournament, not played yet, or no season). */
  seasonOfTournament(tournamentId: string): number | undefined {
    return this.load().find((x) => x.facts.tournamentId === tournamentId)?.season;
  }

  /** Ratings of a season (cached until a log of the season, the seasons or the settings change). */
  ratings(season: number): Ratings {
    const s = this.seasons.list().find((x) => x.number === season);
    const ts = this.scoped(season);
    if (!s) return computeRatings([]);
    const sig = `${JSON.stringify(s.rating)}|${ts.map((x) => `${x.facts.tournamentId}:${x.head}`).join(',')}`;
    const cached = this.ratingCache.get(season);
    if (cached?.sig === sig) return cached.ratings;
    const ratings = computeRatings(
      ts.map((x) => x.facts),
      { botGames: s.rating.botGames, levelPoints: s.rating.levelPoints },
    );
    this.ratingCache.set(season, { sig, ratings });
    return ratings;
  }

  /**
   * Rating list of a mode in a season: best first, current names, each with its change in the
   * last days and its last results (decision 423).
   */
  ratingList(season: number, mode: StatMode, bots: boolean): RatingRow[] {
    const names = this.names();
    const ratings = this.ratings(season);
    const trend = ratingTrend(ratings.games, mode, this.clock.now() - TREND_DAYS * DAY_MS);
    const rows = [...ratings.players[mode].values()]
      .filter((r) => bots || !r.bot)
      .map((r) => ({
        ...r,
        name: names.get(r.key) ?? r.name,
        delta7d: trend.get(r.key)?.delta ?? 0,
        form: trend.get(r.key)?.form ?? [],
      }))
      .sort((a, b) => b.rating - a.rating || b.games - a.games);
    let place = 0;
    return rows.map((r) => (r.provisional ? r : { ...r, rank: ++place }));
  }

  /** A player's rating per mode in a season and the changes of the last games. */
  playerRatings(
    key: string,
    season: number,
  ): {
    modes: Partial<Record<StatMode, PlayerRating>>;
    recent: (RatedGame & {
      delta: number;
      before: number;
      after: number;
      tournamentName: string;
    })[];
  } {
    const r = this.ratings(season);
    const modes: Partial<Record<StatMode, PlayerRating>> = {};
    for (const m of ['dm', 'tdm', 'mh'] as const) {
      const p = r.players[m].get(key);
      if (p) modes[m] = p;
    }
    const names = new Map(this.facts(season).map((f) => [f.tournamentId, f.name]));
    const recent = r.games
      .flatMap((g) => {
        const c = g.changes.find((x) => x.key === key);
        return c
          ? [
              {
                ...g,
                delta: c.delta,
                before: c.before,
                after: c.after,
                tournamentName: names.get(g.tournamentId) ?? g.tournamentId,
              },
            ]
          : [];
      })
      // The whole season (rating chart); a season has a few hundred games at most.
      .slice(-1000);
    return { modes, recent };
  }

  /** Rated games of one tournament (its season's rating changes). */
  tournamentRatings(tournamentId: string): RatedGame[] {
    const season = this.seasonOfTournament(tournamentId);
    if (season === undefined) return [];
    return this.ratings(season).games.filter((g) => g.tournamentId === tournamentId);
  }

  /**
   * Strength for seeding and balancing: the shown rating in the running season; a player
   * without games in it keeps the rating of the last season they played. Bots get the bonus of
   * the difficulty they will play with.
   */
  strength(mode: StatMode, key: string, skill?: number): number {
    const current = this.seasons.current() ?? this.seasons.latestStarted();
    const levelPoints = (current?.rating ?? this.settings.get().rating).levelPoints;
    const started = this.seasons
      .list()
      .filter((s) => !current || s.number <= current.number)
      .reverse();
    let mu: number | undefined;
    for (const s of started) {
      const r = this.ratings(s.number).players[mode].get(key);
      if (r) {
        mu = r.mu;
        break;
      }
    }
    return shownRating((mu ?? 25) + levelBonusMu(skill, levelPoints));
  }

  /**
   * Head to head (lifetime): games in which `key` and each of `others` played on opposite sides,
   * and how many of them `key` won.
   */
  headToHead(
    key: string,
    others: readonly string[],
  ): Record<string, { games: number; wins: number }> {
    return headToHead(this.facts('lifetime'), key, others);
  }

  /**
   * Current names: website users (they can rename themselves) and the bots of the control
   * center (`b:<id>`, renamed or moved to another clan there).
   */
  names(): Map<string, string> {
    const m = new Map(this.users.list().map((u) => [userKey(u.id), u.displayName]));
    for (const [id, name] of this.bots.gameNames()) m.set(botKey(id), name);
    return m;
  }

  players(scope: StatScope, mode: StatMode | undefined, bots: boolean): PlayerRow[] {
    return playerTable(this.facts(scope), {
      ...(mode ? { mode } : {}),
      bots,
      names: this.names(),
    });
  }

  /** A player's statistics; lifetime without records (records belong to seasons). */
  player(key: string, scope: StatScope): PlayerDetail | undefined {
    const d = playerDetail(this.facts(scope), key, this.names());
    return d && scope === 'lifetime' ? { ...d, records: [], mapRecords: [] } : d;
  }

  /** Records of a season (lifetime has none); map records include the Dream Team runs. */
  records(
    season: number,
    mode: StatMode | undefined,
  ): { records: RecordEntry[]; maps: MapRecord[] } {
    const r = records(this.facts(season), { ...(mode ? { mode } : {}), names: this.names() });
    return mode && mode !== 'mh' ? r : { ...r, maps: this.mapRecords(season) };
  }

  /**
   * Monster Hunt map records of a season (per map and monster skill), for the in-game HUD and
   * the records page: every season game counts, Dream Team games too (Mario 31.10.).
   */
  mapRecords(season: number, except?: string): MapRecord[] {
    return mapRecords(
      [...this.facts(season), ...this.udtFacts(season)].filter((t) => t.tournamentId !== except),
      this.names(),
    );
  }
}

const DAY_MS = 86_400_000;

/**
 * Per player of a mode: the sum of the rating changes since `since` (epoch ms) and the last
 * `FORM_GAMES` results, oldest first (pure, decision 423).
 */
export function ratingTrend(
  games: readonly RatedGame[],
  mode: StatMode,
  since: number,
): Map<string, { delta: number; form: boolean[] }> {
  const out = new Map<string, { delta: number; form: boolean[] }>();
  for (const g of games) {
    if (g.mode !== mode) continue;
    const recent = Date.parse(g.at) >= since;
    for (const c of g.changes) {
      const t = out.get(c.key) ?? { delta: 0, form: [] };
      if (recent) t.delta += c.delta;
      t.form.push(c.entrantId === g.winnerEntrantId);
      if (t.form.length > FORM_GAMES) t.form.shift();
      out.set(c.key, t);
    }
  }
  return out;
}

/** The competition of a Dream Team tournament from its settings and rules (decision 423). */
function udtComp(settingsJson: string, challenge: boolean): UdtComp {
  if (challenge) return 'challenge';
  try {
    return (JSON.parse(settingsJson) as { format?: string }).format === 'fixtures'
      ? 'league'
      : 'cup';
  } catch {
    return 'cup';
  }
}

/** Time of the first game of a tournament (epoch ms). */
function firstGameAt(f: TournamentFacts): number | undefined {
  let first: number | undefined;
  for (const g of f.games) {
    const t = Date.parse(g.at);
    if (first === undefined || t < first) first = t;
  }
  for (const r of f.runs) {
    const t = Date.parse(r.at);
    if (first === undefined || t < first) first = t;
  }
  return first;
}
