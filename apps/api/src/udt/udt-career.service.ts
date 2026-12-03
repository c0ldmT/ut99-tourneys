import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { udtManagerOf } from '@tourney/protocol';
import {
  bestStage,
  career,
  drawSignatures,
  levelOf,
  prestigeStage,
  roundNeuro,
  type Career,
  type SignatureProfile,
  type StageMark,
  traitSlots,
} from '@tourney/udt';
import { z } from 'zod';
import type { User } from '../auth/users.service.js';
import { UsersService } from '../auth/users.service.js';
import { BotsService } from '../bots/bots.service.js';
import { conflict, notFound } from '../common/http.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { CLOCK, type ApiClock } from '../config.js';
import { DB, type Db } from '../db/database.js';
import {
  bots,
  neuroLedger,
  udtBots,
  udtHall,
  udtKeepers,
  udtRoster,
  udtSignatureRuns,
  udtSignatures,
  udtTeams,
} from '../db/schema.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { botKey } from '../stats/facts.js';
import { StatsService } from '../stats/stats.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { marksOf, UdtService } from './udt.service.js';

/** The day after `date` (YYYY-MM-DD). */
function dayAfter(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Graduation: this many Dream Team games in the season and this level. */
export const GRADUATE_GAMES = 15;
export const GRADUATE_LEVEL = 5;
export const HONOURS_LEVEL = 10;
/** At most this many graduations (nominations) per manager and season. */
export const GRADUATES_PER_SEASON = 2;
/** Breeder bonus: share of a graduate's market price, reward for a title (× index). */
const BREEDER_SALE = 0.05;
const BREEDER_TITLE = 150;

export const ApproveBody = z.object({
  /** Admins may give the graduate another name (and look) in the library. */
  name: z
    .string()
    .trim()
    .min(2)
    .max(20)
    .regex(/^[\x20-\x7e]+$/)
    .optional(),
});

/**
 * Dream Team careers: own bots that played enough (15 games, level 5) can be nominated by their
 * manager (at most two per season); an admin approves the graduation (optionally renaming the
 * bot): it becomes a normal library bot (inactive until activated) with its breeder, "with
 * honours" from level 10. All other own bots of past seasons go into the yearbook. Breeders get
 * a small bonus when a graduate is bought on the market or wins a Dream Team tournament.
 */
@Injectable()
export class UdtCareerService implements OnModuleInit {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(LOGGER) private readonly log: ApiLogger,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(EventLogService) private readonly events: EventLogService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(StatsService) private readonly stats: StatsService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
  ) {}

  onModuleInit(): void {
    // A graduate's team wins a Dream Team tournament: the breeder gets a bonus.
    this.events.onAppend((id, stored, after) => {
      if (!stored.some((e) => e.type === 'tournament.finished')) return;
      try {
        const champ = after.championId ? after.entrants[after.championId] : undefined;
        if (!champ || !udtManagerOf(champ.id)) return;
        const ids = (
          champ.kind === 'bot'
            ? [champ.bot.id]
            : champ.kind === 'team'
              ? champ.bots.map((b) => b.id)
              : []
        ).filter((x): x is string => !!x);
        this.titleBonus(id, ids);
      } catch (e) {
        this.log.error(`udt breeder bonus ${id}: ${(e as Error).message}`);
      }
    }, 'udt career');
  }

  private graduate(botId: string) {
    return this.db
      .select()
      .from(udtBots)
      .where(and(eq(udtBots.botId, botId), eq(udtBots.status, 'graduated')))
      .get();
  }

  private titleBonus(tournamentId: string, botIds: string[]) {
    const s = this.udt.season();
    for (const id of botIds) {
      const g = this.graduate(id);
      if (!g) continue;
      this.ledger.book({
        season: s.number,
        userId: breederOf(g),
        kind: 'udt_breeder',
        amount: roundNeuro(BREEDER_TITLE * this.udt.index(s.number)),
        ref: `breeder-title:${tournamentId}:${id}`,
        meta: { botId: id, tournamentId },
      });
    }
  }

  /** Called by the market when a bot is bought: a graduate pays its breeder a share. */
  saleBonus(season: number, botId: string, price: number, saleRef: string): void {
    const g = this.graduate(botId);
    if (!g || price <= 0) return;
    this.ledger.book({
      season,
      userId: breederOf(g),
      kind: 'udt_breeder',
      amount: roundNeuro(price * BREEDER_SALE),
      ref: `breeder-sale:${saleRef}`,
      meta: { botId },
    });
  }

  /** The manager's own bots of the season with what the graduation still needs. */
  graduation(user: User) {
    this.udt.assertOn();
    const running = this.udt.season();
    const season = running.number;
    const own = this.udt.ownBots(season, user.id);
    const rows = new Map(
      this.db
        .select()
        .from(udtRoster)
        .where(and(eq(udtRoster.season, season), eq(udtRoster.userId, user.id)))
        .all()
        .map((r) => [r.botId, r]),
    );
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    const taken = [...own.values()].filter(
      (b) => b.status === 'nominated' || b.status === 'graduated',
    ).length;
    return {
      games: GRADUATE_GAMES,
      level: GRADUATE_LEVEL,
      honours: HONOURS_LEVEL,
      perSeason: GRADUATES_PER_SEASON,
      left: Math.max(0, GRADUATES_PER_SEASON - taken),
      approveFrom: dayAfter(running.endDate),
      bots: [...own.values()].map((b) => {
        const r = rows.get(b.botId);
        const level = levelOf(r?.xp ?? 0);
        // A keeper graduates in a later season, not in its first one as a keeper (L-E7).
        const keeper = b.keptFrom !== null && this.udt.keeperSeasons(b.botId) <= 1;
        return {
          botId: b.botId,
          name: lib.get(b.botId)?.name ?? '?',
          origin: b.origin,
          status: b.status,
          games: r?.games ?? 0,
          level,
          keeper,
          ready: !keeper && (r?.games ?? 0) >= GRADUATE_GAMES && level >= GRADUATE_LEVEL,
          honours: level >= HONOURS_LEVEL,
        };
      }),
    };
  }

  /** The manager nominates an own bot for the graduation. */
  nominate(user: User, botId: string) {
    const g = this.graduation(user);
    const b = g.bots.find((x) => x.botId === botId);
    if (!b) throw notFound('own bot of this season');
    if (b.status !== 'own') throw conflict('the bot is {status}', { status: b.status });
    if (b.keeper) throw conflict('a keeper graduates in a later season');
    const season = this.udt.season().number;
    if (
      this.db
        .select()
        .from(udtKeepers)
        .where(and(eq(udtKeepers.season, season), eq(udtKeepers.botId, botId)))
        .get()
    )
      throw conflict('{name} is a keeper for next season: take it out first', { name: b.name });
    if (!b.ready)
      throw conflict('a graduation needs {games} Dream Team games and level {level}', {
        games: GRADUATE_GAMES,
        level: GRADUATE_LEVEL,
      });
    if (g.left <= 0)
      throw conflict('at most {n} graduations per season', { n: GRADUATES_PER_SEASON });
    this.db
      .update(udtBots)
      .set({ status: 'nominated', nominatedAt: new Date(this.clock.now()).toISOString() })
      .where(eq(udtBots.botId, botId))
      .run();
    return this.graduation(user);
  }

  /** The manager takes the nomination back (before an admin decided). */
  withdraw(user: User, botId: string) {
    const season = this.udt.season().number;
    const b = this.udt.ownBots(season, user.id).get(botId);
    if (!b || b.status !== 'nominated') throw conflict('not nominated');
    this.db
      .update(udtBots)
      .set({ status: 'own', nominatedAt: null })
      .where(eq(udtBots.botId, botId))
      .run();
    return this.graduation(user);
  }

  /**
   * Nominations waiting for an admin (all seasons); approvable once their season is over (`from`:
   * the first day, for the running season's). They stay until an admin decides, also over the
   * season's end and into the next season (decision 333).
   */
  nominations() {
    const rows = this.db.select().from(udtBots).where(eq(udtBots.status, 'nominated')).all();
    const running = this.seasons.current();
    const from = running ? dayAfter(running.endDate) : null;
    return rows.map((b) => {
      const approvable = b.season !== running?.number;
      return { ...this.entry(b), approvable, from: approvable ? null : from };
    });
  }

  /** For the administration's counters: waiting, approvable now, approvable from (decision 333). */
  nominationCount(): { waiting: number; approvable: number; from: string | null } {
    if (!this.udt.enabled()) return { waiting: 0, approvable: 0, from: null };
    const list = this.nominations();
    return {
      waiting: list.length,
      approvable: list.filter((n) => n.approvable).length,
      from: list.find((n) => !n.approvable)?.from ?? null,
    };
  }

  /** An admin approves: the bot becomes a library bot (inactive) with its breeder. */
  approve(id: string, body: z.infer<typeof ApproveBody>) {
    const b = this.db.select().from(udtBots).where(eq(udtBots.botId, id)).get();
    if (!b || b.status !== 'nominated') throw conflict('not nominated');
    // Graduation at the season end only (owner, 23.10.): the bot plays and develops in its
    // team until then; a library bot does not change any more afterwards.
    if (b.season === this.seasons.current()?.number)
      throw conflict('a graduation is approved when season {season} is over', {
        season: b.season,
      });
    const r = this.db
      .select()
      .from(udtRoster)
      .where(and(eq(udtRoster.season, b.season), eq(udtRoster.botId, id)))
      .get();
    if (body.name) this.bots.update(id, { name: body.name });
    this.db.update(bots).set({ udtOwner: null, active: false }).where(eq(bots.id, id)).run();
    this.db
      .update(udtBots)
      .set({
        status: 'graduated',
        graduatedAt: new Date(this.clock.now()).toISOString(),
        honours: levelOf(r?.xp ?? 0) >= HONOURS_LEVEL,
      })
      .where(eq(udtBots.botId, id))
      .run();
    this.log.info(`udt graduation ${id} approved`);
    return this.nominations();
  }

  reject(id: string) {
    const b = this.db.select().from(udtBots).where(eq(udtBots.botId, id)).get();
    if (!b || b.status !== 'nominated') throw conflict('not nominated');
    this.db.update(udtBots).set({ status: 'rejected' }).where(eq(udtBots.botId, id)).run();
    return this.nominations();
  }

  /** Whether an own bot was chosen as a keeper at the end of `season` (not yet moved over). */
  private keptLater(botId: string, season: number): boolean {
    return !!this.db
      .select()
      .from(udtKeepers)
      .where(and(eq(udtKeepers.season, season), eq(udtKeepers.botId, botId)))
      .get();
  }

  /** A yearbook entry; `keptTo`: the bot was kept for that season (the row is of the old one). */
  private entry(
    b: typeof udtBots.$inferSelect,
    keptTo: number | null = null,
    /** The traits on the season's bots (the yearbook reads them once for all entries). */
    onBots: ReturnType<UdtService['traitsOnBots']> | null = null,
  ) {
    const lib = this.bots.list().find((x) => x.id === b.botId);
    const r = this.db
      .select()
      .from(udtRoster)
      .where(and(eq(udtRoster.season, b.season), eq(udtRoster.botId, b.botId)))
      .get();
    const team = this.db
      .select()
      .from(udtTeams)
      .where(and(eq(udtTeams.season, b.season), eq(udtTeams.userId, b.userId)))
      .get();
    const level = levelOf(r?.xp ?? 0);
    // The yearbook is open to everybody: the potential only once the roster shows it too
    // (level 5) or the bot's time in a team is over (a keeper plays on: its row moved on).
    const row =
      keptTo === null ? b : this.db.select().from(udtBots).where(eq(udtBots.botId, b.botId)).get();
    const newest = this.seasons.latestStarted()?.number;
    const over =
      !row ||
      row.status !== 'own' ||
      (row.season !== this.seasons.current()?.number &&
        !(row.season === newest && this.keptLater(row.botId, row.season)));
    const shown = level >= 5 || over;
    // Decision 279: its stage of that season - a keeper's from its mark, else from the row (only
    // when the potential is shown, the stage would tell it).
    const stage: StageMark | null =
      keptTo !== null
        ? bestStage(marksOf(row?.marksJson).filter((m) => m.season === b.season))
        : shown
          ? bestStage([this.stageOf(b, lib?.skill ?? 0, level)])
          : null;
    return {
      botId: b.botId,
      season: b.season,
      name: lib?.name ?? '?',
      skill: lib?.skill ?? 0,
      traits: lib?.traits ?? {},
      origin: b.origin,
      status: b.status,
      honours: b.honours,
      potential: shown ? b.potential : null,
      games: r?.games ?? 0,
      xp: r?.xp ?? 0,
      level,
      // What a bot card shows of a roster bot (decision 441): its trait slots and stamina.
      ...(r && onBots
        ? {
            slots: traitSlots(level),
            udtTraits: onBots.get(b.botId) ?? [],
            stamina: r.stamina,
          }
        : {}),
      breeder: this.users.byId(breederOf(b))?.displayName ?? '?',
      team: team?.name ?? '?',
      tag: team?.tag ?? '',
      active: lib?.active ?? false,
      keptTo,
      stage,
    };
  }

  /** The stage a bot's row reached (with its stars when ascended); null: none. */
  private stageOf(
    b: Pick<typeof udtBots.$inferSelect, 'potential' | 'ascended' | 'stars'>,
    skill: number,
    level?: number,
  ): StageMark | null {
    const stage = prestigeStage({ skill, potential: b.potential, ascended: b.ascended, level });
    return stage ? { stage, stars: b.stars } : null;
  }

  /**
   * The yearbook of a season: every bot the managers made (graduated ones with their badge),
   * the seasons that have one. Before the season ends it shows the running season's class.
   */
  yearbook(season?: number) {
    this.udt.assertOn();
    const seasons = [
      ...new Set([
        ...this.db
          .select({ s: udtBots.season })
          .from(udtBots)
          .all()
          .map((x) => x.s),
        // A season whose own bots were all kept for the next one.
        ...this.db
          .select({ s: udtKeepers.season })
          .from(udtKeepers)
          .where(isNotNull(udtKeepers.appliedAt))
          .all()
          .map((x) => x.s),
      ]),
    ].sort((a, b) => b - a);
    const s = season ?? seasons[0] ?? this.udt.season().number;
    const rows = this.db.select().from(udtBots).where(eq(udtBots.season, s)).all();
    const onBots = this.udt.traitsOnBots(s);
    // Keepers moved on to a later season: they belong to this class too (with that season's
    // roster row: games and experience of this season).
    const kept = this.db
      .select()
      .from(udtKeepers)
      .where(and(eq(udtKeepers.season, s), isNotNull(udtKeepers.appliedAt)))
      .all()
      .flatMap((k) => {
        const b = this.db.select().from(udtBots).where(eq(udtBots.botId, k.botId)).get();
        return b && b.season !== s
          ? [this.entry({ ...b, season: s, userId: k.userId }, s + 1, onBots)]
          : [];
      });
    return {
      season: s,
      seasons,
      bots: [...rows.map((b) => this.entry(b, null, onBots)), ...kept].sort(
        (a, b) =>
          Number(b.status === 'graduated') - Number(a.status === 'graduated') || b.xp - a.xp,
      ),
    };
  }

  /** Best breeders: graduates, honours and breeder bonuses of all seasons. */
  breeders() {
    this.udt.assertOn();
    const grads = this.db.select().from(udtBots).where(eq(udtBots.status, 'graduated')).all();
    const users = [...new Set(grads.map(breederOf))];
    const bonus = new Map<string, number>();
    if (users.length)
      for (const l of this.db
        .select()
        .from(neuroLedger)
        .where(and(eq(neuroLedger.kind, 'udt_breeder'), inArray(neuroLedger.userId, users)))
        .all())
        bonus.set(l.userId, (bonus.get(l.userId) ?? 0) + l.amount);
    return users
      .map((u) => ({
        userId: u,
        name: this.users.byId(u)?.displayName ?? '?',
        graduates: grads.filter((g) => breederOf(g) === u).length,
        honours: grads.filter((g) => breederOf(g) === u && g.honours).length,
        bonus: bonus.get(u) ?? 0,
      }))
      .sort((a, b) => b.graduates - a.graduates || b.honours - a.honours || b.bonus - a.bonus);
  }

  /** Graduates by bot id (the market shows the "homegrown" badge with the breeder). */
  homegrown(): Map<string, { breeder: string; honours: boolean }> {
    return new Map(
      this.db
        .select()
        .from(udtBots)
        .where(eq(udtBots.status, 'graduated'))
        .all()
        .map((g) => [
          g.botId,
          { breeder: this.users.byId(breederOf(g))?.displayName ?? '?', honours: g.honours },
        ]),
    );
  }

  // ---------- a bot's Dream Team page ----------

  /**
   * A bot as Dream Team sees it: its team this season (card data as on the squads page), its
   * career, its statistics from the Dream Team tournaments (season and all seasons, the latest
   * matches) and whether it also plays the website's normal tournaments (then the profile there).
   */
  botPage(botId: string, viewer: User) {
    this.udt.assertOn();
    const b = this.bots.get(botId);
    if (!b) throw notFound('bot');
    // Between seasons (yearbook, hall of fame) the page shows the bot without a team.
    const season = this.udt.seasonNumber();
    const owner = season !== null ? (this.udt.owners(season).get(b.id) ?? null) : null;
    const team = owner && season !== null ? this.udt.team(owner, season) : null;
    const roster =
      owner && season !== null
        ? (this.udt.roster(owner, season).find((r) => r.botId === b.id) ?? null)
        : null;
    const key = botKey(b.id);
    const now =
      season !== null ? this.stats.udtPlayers(season).find((p) => p.key === key) : undefined;
    const all = this.stats.udtPlayer(key, 'lifetime');
    const normal = this.stats.players('lifetime', undefined, true).find((p) => p.key === key);
    const made = this.db.select().from(udtBots).where(eq(udtBots.botId, b.id)).get();
    return {
      bot: {
        id: b.id,
        name: b.name,
        gameName: roster?.gameName ?? b.gameName,
        skill: b.skill,
        traits: b.traits,
        active: b.active,
        value: roster ? roster.value : season !== null ? this.udt.value(b, season, []) : null,
      },
      team: team
        ? {
            userId: team.userId,
            name: team.name,
            tag: team.tag,
            manager: this.users.byId(team.userId)?.displayName ?? '?',
            ai: this.udt.aiIds().has(team.userId),
            mine: team.userId === viewer.id,
          }
        : null,
      roster,
      career: this.careerOf(b.id),
      /** A library bot's signature (decision 273). */
      signature: this.udt.signatures().get(b.id) ?? null,
      /** Made by a manager (talent, apprentice, blueprint, starter): origin, season, breeder. */
      made: made
        ? {
            origin: made.origin,
            season: made.season,
            status: made.status,
            breeder: this.users.byId(breederOf(made))?.displayName ?? '?',
          }
        : null,
      season,
      stats: now ?? null,
      lifetime: all ? all.row : null,
      recent: (all?.recent ?? []).slice(0, 10),
      /** Games in the website's normal tournaments: the bot profile there has more. */
      normalGames: normal?.games ?? 0,
    };
  }

  // ---------- careers of all bots ----------

  /**
   * Careers of all library bots: games and wins per season from the statistics (normal
   * tournaments) plus their Dream Team games and wins, age in seasons, phase, level, form of the
   * day.
   */
  careers(): Map<string, Career> {
    const per = new Map<string, { season: number; games: number; wins: number }[]>();
    const add = (id: string, season: number, games: number, wins: number) => {
      const l = per.get(id) ?? [];
      const e = l.find((x) => x.season === season);
      if (e) {
        e.games += games;
        e.wins += wins;
      } else l.push({ season, games, wins });
      per.set(id, l);
    };
    // Statistics keys carry the bot id in lower case (`b:<id>`): the careers go by that, too.
    for (const s of this.seasons.list())
      for (const p of this.stats.players(s.number, undefined, true))
        if (p.key.startsWith('b:')) add(p.key.slice(2), s.number, p.games, p.gamesWon);
    // Dream Team games from the rosters, their wins from the Dream Team tournaments' statistics.
    const udtWins = this.stats.udtWins();
    for (const r of this.db.select().from(udtRoster).all())
      if (r.games)
        add(
          r.botId.toLowerCase(),
          r.season,
          r.games,
          Math.min(r.games, udtWins.get(`${r.season}|${botKey(r.botId)}`) ?? 0),
        );
    const current = this.seasons.current()?.number;
    // The form of the day: the Dream Team's day (season time zone).
    const day = this.udt.today();
    const out = new Map<string, Career>();
    for (const b of this.bots.list())
      out.set(
        b.id,
        career({
          seasons: per.get(b.id.toLowerCase()) ?? [],
          id: b.id,
          day,
          ...(current ? { current } : {}),
        }),
      );
    return out;
  }

  // ---------- signatures (plan P4, decision 273) ----------

  /**
   * Draws the signatures of a season once (the market day calls it; `force` for the test mode):
   * library bots of career age 2 and level 10 get the mark of their lifetime statistics that
   * stands out most against their skill; held ones stay and rise to level 2 from career level 20.
   * Returns how many were drawn or raised.
   */
  drawSignatures(season: number, force = false): number {
    if (
      !force &&
      this.db.select().from(udtSignatureRuns).where(eq(udtSignatureRuns.season, season)).get()
    )
      return 0;
    const held = this.udt.signatures();
    const got = drawSignatures(this.signatureProfiles(), held, season);
    const now = new Date(this.clock.now()).toISOString();
    this.db.transaction((tx) => {
      for (const [botId, s] of got)
        tx.insert(udtSignatures)
          .values({ botId, signatureJson: JSON.stringify(s), updatedAt: now })
          .onConflictDoUpdate({
            target: udtSignatures.botId,
            set: { signatureJson: JSON.stringify(s), updatedAt: now },
          })
          .run();
      tx.insert(udtSignatureRuns)
        .values({ season, doneAt: now, drawn: got.size })
        .onConflictDoUpdate({
          target: udtSignatureRuns.season,
          set: { doneAt: now, drawn: got.size },
        })
        .run();
    });
    if (got.size) this.log.info(`udt signatures of season ${season}: ${got.size} drawn or raised`);
    return got.size;
  }

  /** Lifetime numbers of the library bots (not made by managers) for their signatures. */
  private signatureProfiles(): SignatureProfile[] {
    const careers = this.careers();
    const rows = new Map(
      this.stats
        .players('lifetime', undefined, true)
        .filter((p) => p.key.startsWith('b:'))
        .map((p) => [p.key, p]),
    );
    // Deathmatch games per map and bot (Monster Hunt runs have their own rules).
    const maps = new Map<string, Map<string, { games: number; won: number }>>();
    for (const t of this.stats.facts('lifetime')) {
      if (t.mode === 'mh') continue;
      for (const g of t.players) {
        if (!g.bot) continue;
        const m = maps.get(g.key) ?? new Map<string, { games: number; won: number }>();
        const e = m.get(g.map) ?? { games: 0, won: 0 };
        e.games++;
        if (g.won) e.won++;
        m.set(g.map, e);
        maps.set(g.key, m);
      }
    }
    return this.bots
      .list()
      .filter((b) => !b.udtOwner)
      .flatMap((b) => {
        const p = rows.get(botKey(b.id));
        const c = careers.get(b.id);
        if (!p || !c) return [];
        return [
          {
            botId: b.id,
            skill: b.skill,
            age: c.age,
            careerLevel: c.level,
            statGames: p.statGames,
            kills: p.kills,
            deaths: p.deaths,
            headshots: p.headshots,
            sprees: p.sprees,
            multiKills: p.multiKills,
            firstBloods: p.firstBloods,
            damageGames: p.damageGames,
            damageTaken: p.damageTaken,
            ...(p.favoriteWeapon ? { favoriteWeapon: p.favoriteWeapon } : {}),
            maps: [...(maps.get(botKey(b.id)) ?? new Map()).entries()].map(([map, e]) => ({
              map,
              ...e,
            })),
            games: p.games,
            gamesWon: p.gamesWon,
          },
        ];
      });
  }

  careerOf(botId: string): Career | null {
    return this.careers().get(botId) ?? null;
  }

  /** An admin retires a bot: inactive, in the hall of fame with its career. */
  retire(botId: string) {
    const b = this.bots.list().find((x) => x.id === botId);
    if (!b) throw notFound('bot');
    if (b.udtOwner) throw conflict('a bot a manager owns cannot retire');
    const season = this.seasons.current()?.number;
    if (season && this.udt.owners(season).has(botId))
      throw conflict('the bot plays in a Dream Team roster this season');
    if (this.db.select().from(udtHall).where(eq(udtHall.botId, botId)).get())
      throw conflict('retired already');
    const c = this.careerOf(botId);
    this.db.update(bots).set({ active: false }).where(eq(bots.id, botId)).run();
    this.db
      .insert(udtHall)
      .values({
        botId,
        name: b.name,
        season: season ?? null,
        retiredAt: new Date(this.clock.now()).toISOString(),
        careerJson: JSON.stringify(c),
      })
      .run();
    this.log.info(`bot ${b.name} retired (hall of fame)`);
    return this.hall();
  }

  /** The hall of fame: retired bots, newest first. */
  hall() {
    const grads = this.homegrown();
    return this.db
      .select()
      .from(udtHall)
      .all()
      .sort((a, b) => b.retiredAt.localeCompare(a.retiredAt))
      .map((h) => {
        const lib = this.bots.list().find((x) => x.id === h.botId);
        const own = this.db.select().from(udtBots).where(eq(udtBots.botId, h.botId)).get();
        return {
          botId: h.botId,
          name: lib?.name ?? h.name,
          skill: lib?.skill ?? 0,
          traits: lib?.traits ?? {},
          season: h.season,
          retiredAt: h.retiredAt,
          career: JSON.parse(h.careerJson) as Career | null,
          homegrown: grads.get(h.botId) ?? null,
          // Decision 279: the highest stage of its seasons as a manager's own bot.
          stage: own
            ? bestStage([...marksOf(own.marksJson), this.stageOf(own, lib?.skill ?? 0)])
            : null,
        };
      });
  }

  /** Bots whose career suggests retirement (admins see them in the hall of fame). */
  retireCandidates() {
    const retired = new Set(
      this.db
        .select({ id: udtHall.botId })
        .from(udtHall)
        .all()
        .map((h) => h.id),
    );
    const careers = this.careers();
    return this.bots
      .list()
      .filter((b) => !b.udtOwner && !retired.has(b.id) && careers.get(b.id)?.retire)
      .map((b) => ({ botId: b.id, name: b.name, career: careers.get(b.id)! }));
  }
}

/** Who made an own bot (it may belong to another manager after a trade). */
function breederOf(b: { userId: string; madeBy: string | null }): string {
  return b.madeBy ?? b.userId;
}
