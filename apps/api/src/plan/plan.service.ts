import { Inject, Injectable } from '@nestjs/common';
import { and, gte, inArray, isNotNull, lt, or } from 'drizzle-orm';
import { z } from 'zod';
import { TournamentSettingsSchema, type TournamentSettings } from '@tourney/protocol';
import { AgentsService } from '../agents/agents.service.js';
import { badRequest } from '../common/http.js';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { events, series, tournaments } from '../db/schema.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { today, zonedMs } from '../seasons/season-time.js';
import { baseName, isoWeekday, nextStarts } from '../series/series-time.js';
import { SeriesService } from '../series/series.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { estimateMs } from '../tournaments/server-calendar.js';
import {
  ACTIVE_PHASES,
  DONE_PHASES,
  TournamentsService,
} from '../tournaments/tournaments.service.js';
import { brawlIdOf, UdtBrawlService } from '../udt/udt-brawl.service.js';
import { challengeIdOf, UdtChallengesService } from '../udt/udt-challenges.service.js';
import { UdtLeagueService } from '../udt/udt-league.service.js';
import { forecastMs, gamesOf, runOf, type Run, type TimedEvent } from './plan-durations.js';
import {
  assign,
  capacity,
  fits,
  gaps,
  lengths,
  MEASURED_MIN,
  regular,
  stats,
  utilization,
  type Assigned,
  type DurationStats,
  type PlanItem,
  type PlanKind,
  type PlanServer,
  type PlanSource,
} from './plan-model.js';

type TournamentRow = typeof tournaments.$inferSelect;

const DAY = 86_400_000;
const MIN = 60_000;
/** Weeks of the outlook (and of "free every week"). */
export const OUTLOOK_WEEKS = 8;
/** Weeks the week view may go back or ahead of the current one. */
const BACK_WEEKS = 8;
const AHEAD_WEEKS = 26;
/** The plan's lengths come from the runs of these last days. */
const PLAN_HISTORY_DAYS = 84;
/** Shorter runs and games were simulated (test mode, bot matches): not measured. */
const MIN_RUN_MS = 2 * MIN;
const MIN_GAME_MS = 20_000;
/** Games of a mode needed before a forecast uses them. */
const MODE_GAMES_MIN = 10;
/** Events the measuring reads. */
const TIMED = [
  'tournament.started',
  'tournament.paused',
  'tournament.resumed',
  'tournament.finished',
  'tournament.aborted',
  'match.started',
  'match.gameFinished',
];

const DATE = z.iso.date();
export const PlanQuery = z.object({ week: DATE.optional() });
export const DurationsQuery = z.object({
  range: z.enum(['season', 'weeks', 'all']).default('season'),
});
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const FitBody = z.object({
  /** ISO weekdays 1-7. */
  days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
  times: z.array(Time).min(1).max(24),
  everyWeeks: z.number().int().min(1).max(8).default(1),
  /** A fixed server, or null: the pool. */
  agentId: z.string().min(1).max(64).nullable(),
  /** Safe length of one tournament. */
  minutes: z
    .number()
    .int()
    .min(5)
    .max(24 * 60),
  /** Extra servers (parallel - 1) it wants. */
  extra: z.number().int().min(0).max(7).default(0),
});

const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const mondayOf = (d: string) => addDays(d, 1 - isoWeekday(d));

/** One measured tournament. */
interface Measured {
  t: TournamentRow;
  run: Run;
  games: { games: number[]; breaks: number[] };
}

export interface DurationGroup {
  key: string;
  source: PlanSource;
  kind: PlanKind;
  /** Series name (series), else null (the web names league, challenge, brawl, formats). */
  title: string | null;
  seriesId: string | null;
  active: boolean;
  format: {
    game: 'dm' | 'mh';
    teamSize: number;
    size: number;
    format: string;
    bestOf: number;
  } | null;
  n: number;
  avgMs: number;
  medianMs: number;
  p10Ms: number;
  p90Ms: number;
  /** Average start after the planned time. */
  lateMs: number;
  /** The website's estimate (series, tournaments) or the time reserved (league, challenge, brawl). */
  estimateMs: number | null;
}

/**
 * The resource plan (decision 408): which game server is planned when, a week at a time and
 * eight weeks ahead, with the free gaps, the windows free every week, the conflicts, and how
 * long everything really takes (measured from the event log). Nothing is stored.
 */
@Injectable()
export class PlanService {
  /** Finished tournaments never change: their measurement is kept. */
  private readonly measured = new Map<string, Measured>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(CONFIG) private readonly config: ApiConfig,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
    @Inject(SeriesService) private readonly seriesSvc: SeriesService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
    @Inject(AgentsService) private readonly agents: AgentsService,
    @Inject(UdtLeagueService) private readonly league: UdtLeagueService,
    @Inject(UdtChallengesService) private readonly challenges: UdtChallengesService,
    @Inject(UdtBrawlService) private readonly brawl: UdtBrawlService,
  ) {}

  private get tz(): string {
    return this.config.seasonTimeZone;
  }

  private dayStart(d: string): number {
    return zonedMs(d, '00:00', this.tz);
  }

  // ------------------------------------------------------------------------------------------
  // Servers
  // ------------------------------------------------------------------------------------------

  /** Every server: the pool first (in its order), then the others. */
  servers(): PlanServer[] {
    const pool = new Set(this.agents.pool().map((p) => p.agentId));
    return this.agents
      .list()
      .map((a) => ({
        id: a.id,
        name: a.name,
        pool: pool.has(a.id),
        online: this.agents.view(a).online,
      }))
      .sort((a, b) => Number(b.pool) - Number(a.pool));
  }

  // ------------------------------------------------------------------------------------------
  // Measuring
  // ------------------------------------------------------------------------------------------

  /** Runs of the tournaments (finished ones are kept, running ones read again). */
  private measure(rows: TournamentRow[]): Measured[] {
    const fresh = new Map<string, Measured>();
    const todo = rows.filter((t) => !this.measured.has(t.id));
    for (let i = 0; i < todo.length; i += 200) {
      const part = todo.slice(i, i + 200);
      const byId = new Map<string, TimedEvent[]>(part.map((t) => [t.id, []]));
      for (const e of this.db
        .select({ id: events.tournamentId, type: events.type, at: events.at, json: events.json })
        .from(events)
        .where(
          and(
            inArray(
              events.tournamentId,
              part.map((t) => t.id),
            ),
            inArray(events.type, TIMED),
          ),
        )
        .all()) {
        const data = e.type.startsWith('match.')
          ? (JSON.parse(e.json) as { data?: { matchId?: string; game?: number } }).data
          : undefined;
        byId.get(e.id)?.push({
          type: e.type,
          at: Date.parse(e.at),
          ...(data?.matchId ? { matchId: data.matchId } : {}),
          ...(data?.game ? { game: data.game } : {}),
        });
      }
      for (const t of part) {
        const list = byId.get(t.id) ?? [];
        const m = { t, run: runOf(list), games: gamesOf(list) };
        if (DONE_PHASES.includes(t.phase)) this.measured.set(t.id, m);
        else fresh.set(t.id, m);
      }
    }
    return rows
      .map((r) => fresh.get(r.id) ?? this.measured.get(r.id))
      .filter((m): m is Measured => m !== undefined);
  }

  /** Done tournaments planned or made since `from` (ms; 0: all). */
  private doneSince(from: number): TournamentRow[] {
    const iso = new Date(from).toISOString();
    return this.db
      .select()
      .from(tournaments)
      .where(
        and(
          inArray(tournaments.phase, DONE_PHASES),
          or(gte(tournaments.scheduledAt, iso), gte(tournaments.createdAt, iso)),
        ),
      )
      .all();
  }

  private settingsOf(t: TournamentRow): TournamentSettings {
    return this.tournaments.settings(t);
  }

  private sourceOf(t: TournamentRow): PlanSource {
    if (this.league.isLeagueTournament(t)) return 'league';
    if (challengeIdOf(t.udtJson)) return 'challenge';
    if (brawlIdOf(t.udtJson)) return 'brawl';
    return t.seriesId ? 'series' : 'single';
  }

  /**
   * Durations of everything done since `from`: per series, league evening (first start to last
   * end of the day's games), challenge, brawl and the single tournaments per format; and the
   * measured game and break per mode (tournaments on one server only).
   */
  private history(from: number) {
    const runs = this.measure(this.doneSince(from)).filter(
      (m) => m.run.finished && m.run.ms !== null && m.run.ms >= MIN_RUN_MS,
    );
    const names = new Map(
      this.db
        .select({ id: series.id, name: series.name, active: series.active })
        .from(series)
        .all()
        .map((s) => [s.id, s]),
    );
    const groups = new Map<
      string,
      {
        g: Omit<DurationGroup, 'n' | 'avgMs' | 'medianMs' | 'p10Ms' | 'p90Ms' | 'lateMs'>;
        ms: number[];
        late: number[];
        est: number[];
        last: number;
      }
    >();
    const add = (
      key: string,
      g: Omit<DurationGroup, 'key' | 'n' | 'avgMs' | 'medianMs' | 'p10Ms' | 'p90Ms' | 'lateMs'>,
      ms: number,
      late: number | null,
      est: number | null,
      at: number,
    ) => {
      let x = groups.get(key);
      if (!x) groups.set(key, (x = { g: { key, ...g }, ms: [], late: [], est: [], last: 0 }));
      x.ms.push(ms);
      if (late !== null) x.late.push(late);
      if (est !== null) x.est.push(est);
      // The newest run names the format.
      if (at > x.last) {
        x.last = at;
        x.g = { ...x.g, format: g.format, title: g.title };
      }
    };
    const evenings = new Map<string, { start: number; end: number; late: number | null }>();
    const challengeRes = new Map(
      this.challenges
        .planned(from, this.clock.now() + DAY)
        .filter((c) => c.tournamentId)
        .map((c) => [c.tournamentId!, c.end - c.start]),
    );
    const modes = new Map<
      string,
      { game: 'dm' | 'mh'; teamSize: number; g: number[]; b: number[] }
    >();
    for (const m of runs) {
      const t = m.t;
      const set = this.settingsOf(t);
      const game = set.game.adapter === 'ut99-mh' ? ('mh' as const) : ('dm' as const);
      const fmt = {
        game,
        teamSize: set.teamSize,
        size: set.size,
        format: set.format,
        bestOf: set.bestOf?.default ?? 1,
      };
      const start = m.run.start!;
      const late = t.scheduledAt ? Math.max(0, start - Date.parse(t.scheduledAt)) : null;
      const src = this.sourceOf(t);
      const kind: PlanKind = t.kind === 'udt' ? 'cup' : 'tournament';
      if (src === 'league') {
        const day = today(start, this.tz);
        const e = evenings.get(day);
        evenings.set(day, {
          start: Math.min(e?.start ?? start, start),
          end: Math.max(e?.end ?? 0, m.run.end!),
          late: e?.late ?? late,
        });
      } else if (src === 'challenge') {
        add(
          'challenge',
          {
            source: 'challenge',
            kind: 'challenge',
            title: null,
            seriesId: null,
            active: true,
            format: null,
            estimateMs: null,
          },
          m.run.ms!,
          late,
          challengeRes.get(t.id) ?? null,
          start,
        );
      } else if (src === 'brawl') {
        add(
          'brawl',
          {
            source: 'brawl',
            kind: 'brawl',
            title: null,
            seriesId: null,
            active: true,
            format: null,
            estimateMs: null,
          },
          m.run.ms!,
          late,
          null,
          start,
        );
      } else if (src === 'series' && names.has(t.seriesId!)) {
        const s = names.get(t.seriesId!)!;
        add(
          `s:${s.id}`,
          {
            source: 'series',
            kind,
            title: baseName(s.name),
            seriesId: s.id,
            active: s.active,
            format: fmt,
            estimateMs: null,
          },
          m.run.ms!,
          late,
          estimateMs(set),
          start,
        );
      } else {
        add(
          `x:${kind}:${game}:${set.teamSize}:${set.size}:${set.format}`,
          {
            source: 'single',
            kind,
            title: null,
            seriesId: null,
            active: false,
            format: fmt,
            estimateMs: null,
          },
          m.run.ms!,
          late,
          estimateMs(set),
          start,
        );
      }
      if (t.parallel <= 1 && set.format !== 'ffa') {
        const k = `${game}:${set.teamSize}`;
        const x = modes.get(k) ?? { game, teamSize: set.teamSize, g: [], b: [] };
        x.g.push(...m.games.games.filter((g) => g >= MIN_GAME_MS));
        x.b.push(...m.games.breaks);
        modes.set(k, x);
      }
    }
    const reserved = new Map(
      evenings.size
        ? this.league
            .calendar(
              today(Math.min(...[...evenings.values()].map((e) => e.start)), this.tz),
              today(this.clock.now(), this.tz),
              '',
            )
            .filter((l) => l.until)
            .map((l) => [l.day, Date.parse(l.until!) - Date.parse(l.at!)])
        : [],
    );
    for (const [day, e] of evenings)
      if (e.end - e.start >= MIN_RUN_MS)
        add(
          'league',
          {
            source: 'league',
            kind: 'league',
            title: null,
            seriesId: null,
            active: true,
            format: null,
            estimateMs: null,
          },
          e.end - e.start,
          e.late,
          reserved.get(day) ?? null,
          e.start,
        );
    const out: DurationGroup[] = [];
    for (const x of groups.values()) {
      const st = stats(x.ms)!;
      out.push({
        ...x.g,
        n: st.n,
        avgMs: Math.round(st.avg),
        medianMs: st.median,
        p10Ms: st.p10,
        p90Ms: st.p90,
        lateMs: x.late.length ? Math.round(x.late.reduce((a, b) => a + b, 0) / x.late.length) : 0,
        estimateMs: x.est.length
          ? Math.round(x.est.reduce((a, b) => a + b, 0) / x.est.length)
          : null,
      });
    }
    const median = (l: number[]) => stats(l)?.median ?? 0;
    return {
      groups: out.sort((a, b) => b.n - a.n),
      modes: [...modes.values()]
        .filter((m) => m.g.length)
        .map((m) => ({
          key: `${m.game}:${m.teamSize}`,
          game: m.game,
          teamSize: m.teamSize,
          games: m.g.length,
          gameMs: median(m.g),
          breakMs: median(m.b),
        }))
        .sort((a, b) => b.games - a.games),
    };
  }

  /** The durations page part: runs since the season start, the last 8 weeks or all. */
  durations(q: z.infer<typeof DurationsQuery>) {
    const now = this.clock.now();
    const season = this.seasons.current();
    const from =
      q.range === 'all'
        ? 0
        : q.range === 'weeks'
          ? now - OUTLOOK_WEEKS * 7 * DAY
          : season
            ? this.dayStart(season.startDate)
            : now - OUTLOOK_WEEKS * 7 * DAY;
    return { range: q.range, from: new Date(from).toISOString(), ...this.history(from) };
  }

  /**
   * What the tournament form estimates with (decision 410): the measured game and break per
   * mode (the last 12 weeks, else all time; from MODE_GAMES_MIN games on) and the runs of the
   * series measured at least MEASURED_MIN times in the last 12 weeks.
   */
  pace() {
    const recent = this.history(this.clock.now() - PLAN_HISTORY_DAYS * DAY);
    const modes = new Map(this.history(0).modes.map((m) => [m.key, m]));
    for (const m of recent.modes) if (m.games >= MODE_GAMES_MIN) modes.set(m.key, m);
    return {
      modes: [...modes.values()].filter((m) => m.games >= MODE_GAMES_MIN),
      series: recent.groups
        .filter((g) => g.source === 'series' && g.seriesId && g.n >= MEASURED_MIN)
        .map((g) => ({ seriesId: g.seriesId!, n: g.n, avgMs: g.avgMs, p90Ms: g.p90Ms })),
    };
  }

  /** What the plan measures with: the groups and modes of the last weeks. */
  private planLengths() {
    const h = this.history(this.clock.now() - PLAN_HISTORY_DAYS * DAY);
    const by = new Map<string, DurationStats>(
      h.groups.map((g) => [
        g.key,
        { n: g.n, avg: g.avgMs, median: g.medianMs, p10: g.p10Ms, p90: g.p90Ms },
      ]),
    );
    const modes = new Map(h.modes.map((m) => [m.key, m]));
    /** Estimate of a tournament: the forecast from its mode's games, else the website's. */
    const estimate = (s: TournamentSettings, parallel: number) => {
      const m = modes.get(`${s.game.adapter === 'ut99-mh' ? 'mh' : 'dm'}:${s.teamSize}`);
      if (!m || m.games < MODE_GAMES_MIN || s.format === 'ffa') return estimateMs(s);
      return forecastMs(
        { format: s.format, size: s.size, bestOf: s.bestOf?.default ?? 1, parallel },
        { gameMs: m.gameMs, breakMs: m.breakMs },
      );
    };
    return { by, estimate };
  }

  // ------------------------------------------------------------------------------------------
  // Planning
  // ------------------------------------------------------------------------------------------

  /** Everything planned, playing or played with a start in [from, to). */
  private items(from: number, to: number, L: ReturnType<PlanService['planLengths']>): PlanItem[] {
    const now = this.clock.now();
    const udt = this.settings.get().udt;
    const out: PlanItem[] = [];
    const kindOf = (k: string): PlanKind => (k === 'udt' ? 'cup' : 'tournament');

    // Tournaments (not the league's, challenges' or brawls': those come below).
    const rows = this.db
      .select()
      .from(tournaments)
      .where(
        or(
          and(
            isNotNull(tournaments.scheduledAt),
            gte(tournaments.scheduledAt, new Date(from - DAY).toISOString()),
            lt(tournaments.scheduledAt, new Date(to).toISOString()),
          ),
          inArray(tournaments.phase, ACTIVE_PHASES),
          and(
            inArray(tournaments.phase, DONE_PHASES),
            gte(tournaments.createdAt, new Date(from - 30 * DAY).toISOString()),
          ),
        ),
      )
      .all()
      .filter(
        (t) =>
          (t.kind !== 'udt' || udt.enabled) &&
          this.sourceOf(t) !== 'league' &&
          !challengeIdOf(t.udtJson) &&
          !brawlIdOf(t.udtJson),
      );
    const measured = new Map(
      this.measure(rows.filter((t) => t.phase !== 'draft' && t.phase !== 'seeded')).map((m) => [
        m.t.id,
        m,
      ]),
    );
    for (const t of rows) {
      const set = this.settingsOf(t);
      const len = L.estimate(set, t.parallel);
      const planned = t.seriesId ? lengths(L.by.get(`s:${t.seriesId}`), len) : lengths(null, len);
      const base = {
        key: `t:${t.id}`,
        source: (t.seriesId ? 'series' : 'single') as PlanSource,
        kind: kindOf(t.kind),
        title: t.name,
        ref: t.id,
        link: `/t/${t.id}`,
        meta: {
          series: t.seriesId,
          game: set.game.adapter === 'ut99-mh' ? 'mh' : 'dm',
          teamSize: set.teamSize,
          size: set.size,
          parallel: t.parallel,
        },
      };
      const m = measured.get(t.id);
      if (DONE_PHASES.includes(t.phase)) {
        if (!m?.run.start || !m.run.end || m.run.end < from || m.run.start >= to) continue;
        out.push({
          ...base,
          start: m.run.start,
          avgMs: m.run.end - m.run.start,
          safeMs: m.run.end - m.run.start,
          estimated: false,
          state: 'done',
          place: { fixed: t.agentId },
          extra: 0,
        });
      } else if (ACTIVE_PHASES.includes(t.phase)) {
        const start = m?.run.start ?? (t.scheduledAt ? Date.parse(t.scheduledAt) : now);
        const lanes = (JSON.parse(t.lanesJson) as { agentId: string }[]).map((l) => l.agentId);
        out.push({
          ...base,
          start,
          // At least until now and a little on.
          avgMs: Math.max(planned.avgMs, now - start + 5 * MIN),
          safeMs: Math.max(planned.safeMs, now - start + 10 * MIN),
          estimated: planned.estimated,
          state: 'live',
          place: { fixed: t.agentId },
          extra: 0,
          alsoOn: lanes,
        });
      } else if (t.scheduledAt) {
        const start = Date.parse(t.scheduledAt);
        if (start < from || start >= to) continue;
        out.push({
          ...base,
          start,
          ...planned,
          state: 'planned',
          place: t.serverAuto ? { auto: t.agentId } : { fixed: t.agentId },
          extra: Math.max(0, t.parallel - 1),
        });
      }
    }

    // The series' starts without a tournament yet.
    for (const p of this.seriesSvc.projected(from, to, udt.enabled)) {
      const planned = lengths(L.by.get(`s:${p.seriesId}`), L.estimate(p.settings, p.parallel));
      out.push({
        key: `sr:${p.seriesId}:${p.at}`,
        source: 'series',
        kind: kindOf(p.kind),
        title: p.name,
        ref: p.seriesId,
        link: `/series/${p.seriesId}/edit`,
        meta: {
          series: p.seriesId,
          game: p.game,
          teamSize: p.teamSize,
          size: p.size,
          parallel: p.parallel,
        },
        start: p.at,
        ...planned,
        state: 'projected',
        place: p.serverAuto ? { auto: p.agentId } : { fixed: p.agentId },
        extra: Math.max(0, p.parallel - 1),
      });
    }

    if (!udt.enabled) return out;

    // League evenings, relegation and final four: every server of the league.
    const servers = this.league.planServers();
    if (servers.length)
      for (const l of this.league.calendar(today(from, this.tz), today(to, this.tz), '')) {
        if (l.kind === 'payday' || !l.at || !l.until) continue;
        const start = Date.parse(l.at);
        if (start < from || start >= to) continue;
        const reserved = Date.parse(l.until) - start;
        const planned = lengths(L.by.get('league'), reserved);
        out.push({
          key: `lg:${l.season}:${l.kind}:${l.day}`,
          source: 'league',
          kind: 'league',
          title: l.kind,
          ref: null,
          link: l.state === 'projected' ? '/udt/league' : '/udt/league/games',
          meta: {
            leagueKind: l.kind,
            games: l.games,
            matchdays: l.matchdays,
            reservedMs: reserved,
          },
          start,
          // The league keeps its servers for the whole evening it reserved.
          avgMs: planned.avgMs,
          safeMs: Math.max(planned.safeMs, reserved),
          estimated: planned.estimated,
          state:
            l.state === 'live'
              ? 'live'
              : l.state === 'done'
                ? 'done'
                : l.state === 'projected'
                  ? 'projected'
                  : 'planned',
          place: { all: servers },
          extra: 0,
        });
      }

    // Booked challenges on their server.
    for (const c of this.challenges.planned(from, to)) {
      if (!c.agentId || c.start < from || c.start >= to) continue;
      const planned = lengths(L.by.get('challenge'), c.end - c.start);
      out.push({
        key: `ch:${c.id}`,
        source: 'challenge',
        kind: 'challenge',
        title: c.title,
        ref: c.id,
        link: c.tournamentId ? `/t/${c.tournamentId}` : '/udt/challenges',
        meta: { mode: c.mode, teamSize: c.teamSize, bestOf: c.bestOf },
        start: c.start,
        avgMs: planned.avgMs,
        safeMs: Math.max(planned.safeMs, c.end - c.start),
        estimated: planned.estimated,
        state: c.status === 'played' ? 'done' : 'planned',
        place: { fixed: c.agentId },
        extra: 0,
      });
    }

    // The Neuro Brawl of a week.
    for (const b of this.brawl.calendar(today(from, this.tz), today(to, this.tz))) {
      const start = Date.parse(b.at);
      if (start < from || start >= to) continue;
      const reserved = Date.parse(b.endsAt) - start;
      const planned = lengths(L.by.get('brawl'), reserved);
      out.push({
        key: `br:${b.id}`,
        source: 'brawl',
        kind: 'brawl',
        title: 'Neuro Brawl',
        ref: b.id,
        link: b.tournamentId ? `/t/${b.tournamentId}` : '/udt/brawl',
        meta: { mode: b.mode, size: b.size },
        start,
        avgMs: planned.avgMs,
        safeMs: Math.max(planned.safeMs, reserved),
        estimated: planned.estimated,
        state: b.status === 'played' ? 'done' : 'planned',
        place: { fixed: b.agentId },
        extra: 0,
      });
    }
    return out;
  }

  /** The Monday of the week of `day` (the season time zone). */
  private monday(day?: string): string {
    return mondayOf(day ?? today(this.clock.now(), this.tz));
  }

  /** Days of the week from `monday`: date, ISO weekday, start and end (ms). */
  private days(monday: string) {
    return Array.from({ length: 7 }, (_, i) => {
      const date = addDays(monday, i);
      return {
        date,
        weekday: i + 1,
        start: this.dayStart(date),
        end: this.dayStart(addDays(date, 1)),
      };
    });
  }

  /** The plan of the range from the earlier of the two Mondays to the outlook's end. */
  private plan(monday: string, current: string) {
    const first = monday < current ? monday : current;
    const last = addDays(
      monday > addDays(current, 7 * (OUTLOOK_WEEKS - 1))
        ? monday
        : addDays(current, 7 * (OUTLOOK_WEEKS - 1)),
      7,
    );
    const servers = this.servers();
    const from = this.dayStart(addDays(first, -1));
    const to = this.dayStart(last);
    const L = this.planLengths();
    const items = this.items(from, to, L);
    // A server something is planned on that is not listed (removed): it gets a lane too.
    for (const i of items)
      if ('fixed' in i.place && !servers.some((s) => s.id === (i.place as { fixed: string }).fixed))
        servers.push({ id: i.place.fixed, name: i.place.fixed, pool: false, online: false });
    return { servers, assigned: assign(items, servers), lengths: L };
  }

  /** Marks of the days: season start and end, relegation, final four. */
  private marks(from: string, to: string) {
    const out: { date: string; kind: string; season: number }[] = [];
    for (const s of this.seasons.overview().seasons) {
      if (s.startDate >= from && s.startDate <= to)
        out.push({ date: s.startDate, kind: 'seasonStart', season: s.number });
      if (s.endDate >= from && s.endDate <= to)
        out.push({ date: s.endDate, kind: 'seasonEnd', season: s.number });
    }
    if (this.settings.get().udt.enabled)
      for (const l of this.league.calendar(from, to, ''))
        if (l.kind === 'final' || l.kind === 'relegation')
          out.push({ date: l.day, kind: l.kind, season: l.season });
    return out;
  }

  /** Busy-and-free view of one week, the outlook and the windows free every week. */
  week(q: z.infer<typeof PlanQuery>) {
    const now = this.clock.now();
    const todayDay = today(now, this.tz);
    const current = this.monday();
    const monday = this.monday(q.week);
    const back = (Date.parse(current) - Date.parse(monday)) / (7 * DAY);
    if (back > BACK_WEEKS || -back > AHEAD_WEEKS)
      throw badRequest('the plan shows {back} weeks back and {ahead} weeks ahead', {
        back: BACK_WEEKS,
        ahead: AHEAD_WEEKS,
      });
    const { servers, assigned, lengths: L } = this.plan(monday, current);
    const ids = servers.map((s) => s.id);
    const days = this.days(monday);
    const from = days[0]!.start;
    const to = days[6]!.end;
    const inWeek = <T extends { start: number; safeEnd: number }>(x: T) =>
      x.start < to && x.safeEnd > from;
    const marks = this.marks(addDays(current, -7 * BACK_WEEKS), addDays(current, 7 * AHEAD_WEEKS));
    const dayView = (d: ReturnType<PlanService['days']>[number]) => ({
      ...d,
      capacity: capacity(assigned.busy, ids, d.start, d.end),
      utilization: utilization(assigned.blocks, ids, d.start, d.end),
      conflicts: assigned.conflicts.filter(
        (c) => c.reason !== 'extraShort' && c.start >= d.start && c.start < d.end,
      ).length,
      marks: marks.filter((m) => m.date === d.date),
    });
    // Gaps from now on (nothing is planned into the past).
    const soon = Math.ceil(now / (15 * MIN)) * 15 * MIN;
    const weekGaps = days
      .flatMap((d) => gaps(assigned.busy, ids, d.start, d.end))
      .filter((g) => g.end > soon)
      .map((g) => ({ ...g, start: Math.max(g.start, soon) }))
      .filter((g) => g.end - g.start >= 30 * MIN);

    // Outlook: the current week and the 7 after it.
    const outlook = Array.from({ length: OUTLOOK_WEEKS }, (_, w) => {
      const ds = this.days(addDays(current, 7 * w));
      const dv = ds.map((d) => ({
        date: d.date,
        utilization: utilization(assigned.blocks, ids, d.start, d.end),
        conflicts: assigned.conflicts.filter(
          (c) => c.reason !== 'extraShort' && c.start >= d.start && c.start < d.end,
        ).length,
      }));
      return {
        monday: ds[0]!.date,
        days: dv,
        utilization: utilization(assigned.blocks, ids, ds[0]!.start, ds[6]!.end),
        conflicts: dv.reduce((a, d) => a + d.conflicts, 0),
        marks: marks.filter((m) => m.date >= ds[0]!.date && m.date <= ds[6]!.date),
      };
    });

    // Free every week of the outlook (days already over are left out).
    const regularDays = Array.from({ length: OUTLOOK_WEEKS }, (_, w) =>
      this.days(addDays(current, 7 * w)),
    )
      .flat()
      .filter((d) => d.date >= todayDay);
    const windows = this.windows(
      days.map((d) => d.date),
      assigned,
    );
    const conflicts = assigned.conflicts.filter(inWeek);
    return {
      timeZone: this.tz,
      today: todayDay,
      now,
      monday,
      current,
      range: { back: BACK_WEEKS, ahead: AHEAD_WEEKS },
      servers,
      days: days.map(dayView),
      blocks: assigned.blocks.filter((b) => b.start < to && b.safeEnd > from),
      conflicts,
      gaps: weekGaps,
      windows,
      outlook,
      regular: regular(assigned.busy, ids, regularDays),
      series: this.seriesLengths(L),
      kpis: {
        utilization: utilization(assigned.blocks, ids, from, to),
        freeWindows: weekGaps.filter((g) => g.end - g.start >= 60 * MIN).length,
        conflicts: conflicts.filter((c) => c.reason !== 'extraShort').length,
        extraShort: conflicts.filter((c) => c.reason === 'extraShort').length,
      },
    };
  }

  /** Every series with the lengths the plan gives it (templates of a new series). */
  private seriesLengths(L: ReturnType<PlanService['planLengths']>) {
    return this.seriesSvc
      .list()
      .map((s) => {
        const settings = TournamentSettingsSchema.parse(s.template.settings);
        const parallel = s.template.parallel ?? 1;
        return {
          id: s.id,
          name: baseName(s.name),
          active: s.active,
          kind: (s.template.kind === 'udt' ? 'cup' : 'tournament') as PlanKind,
          agentId: s.template.agentId,
          serverAuto: !!s.template.serverAuto,
          parallel,
          ...lengths(L.by.get(`s:${s.id}`), L.estimate(settings, parallel)),
        };
      })
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  }

  /**
   * Soft windows of the week (decision 408, Mario: gaps in them count as free): the challenge
   * window on its days, and the Neuro Brawl's window while its date of the week is not drawn.
   */
  private windows(dates: string[], assigned: Assigned) {
    const out: {
      kind: 'challenge' | 'brawl';
      date: string;
      from: string;
      to: string;
      servers: number | null;
    }[] = [];
    const cw = this.challenges.planWindow();
    if (cw)
      for (const date of dates)
        if (cw.days.includes(isoWeekday(date) - 1))
          out.push({ kind: 'challenge', date, from: cw.from, to: cw.to, servers: cw.servers });
    if (this.settings.get().udt.enabled && this.brawl.enabled()) {
      const drawn = assigned.blocks.some(
        (b) => b.source === 'brawl' && dates.includes(today(b.start, this.tz)),
      );
      const last = dates.at(-1)!;
      if (!drawn && last >= today(this.clock.now(), this.tz)) {
        const w = this.brawl.window();
        for (const date of dates)
          if (w.days.includes(isoWeekday(date) - 1) && w.from && w.to)
            out.push({ kind: 'brawl', date, from: w.from, to: w.to, servers: 1 });
      }
    }
    return out;
  }

  /** Would a series with this schedule fit in the next weeks? Every start, and where. */
  fit(body: z.infer<typeof FitBody>) {
    const now = this.clock.now();
    const current = this.monday();
    const { servers, assigned } = this.plan(current, current);
    const end = this.dayStart(addDays(current, 7 * OUTLOOK_WEEKS));
    const starts = nextStarts(
      {
        days: body.days,
        times: body.times,
        every: null,
        everyWeeks: body.everyWeeks,
        anchorDate: today(now, this.tz),
      },
      now,
      this.tz,
      7 * 24 * OUTLOOK_WEEKS,
    ).filter((t) => t < end);
    if (body.agentId && !servers.some((s) => s.id === body.agentId))
      throw badRequest('server {id} not found', { id: body.agentId });
    const ms = body.minutes * MIN;
    const pool = servers.filter((s) => s.pool).map((s) => s.id);
    const list = starts.map((at) => {
      const f = fits(assigned.busy, servers, body.agentId, at, ms);
      if (!f.ok) return { at, ok: false, server: null, with: f.with, extraFree: 0 };
      const extraFree = pool.filter(
        (id) =>
          id !== f.server &&
          !(assigned.busy.get(id) ?? []).some((x) => x.start < at + ms && at < x.end),
      ).length;
      return {
        at,
        ok: true,
        server: f.server,
        with: null,
        extraFree: Math.min(extraFree, body.extra),
      };
    });
    return {
      starts: list,
      fits: list.filter((x) => x.ok).length,
      fullyFits: list.filter((x) => x.ok && x.extraFree >= body.extra).length,
    };
  }
}
