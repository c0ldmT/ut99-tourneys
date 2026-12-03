import { NotificationsService } from '../notify/notifications.service.js';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray, notInArray } from 'drizzle-orm';
import { ADAPTER_MH } from '@tourney/adapter-ut99';
import {
  botEntrant,
  TournamentSettingsSchema,
  udtEntrantId,
  udtManagerOf,
  type BotSpec,
  type Entrant,
  type TournamentSettings,
} from '@tourney/protocol';
import {
  botRarity,
  bracketOf,
  effectiveValues,
  modCodes,
  FORM_EFFECT,
  PHASE_EFFECT,
  roundNeuro,
  type Career,
  prestigeCode,
  signatureSpec,
  clubEffects,
  type ClubEffects,
  botStrength,
  gameChance,
  prestigeFromCode,
  prestigeSpent,
  traitByMod,
  valueScore,
  drawOrder,
  shareOf,
} from '@tourney/udt';
import { UsersService, type User } from '../auth/users.service.js';
import { BotsService, type LibraryBot } from '../bots/bots.service.js';
import { badRequest, conflict, notFound } from '../common/http.js';
import { randomId } from '../common/ids.js';
import { LedgerService } from '../ledger/ledger.service.js';
import { CLOCK, type ApiClock } from '../config.js';
import { DB, type Db } from '../db/database.js';
import { tournaments, udtAutoSkips, udtDrawLog, udtEntries, udtPicks } from '../db/schema.js';
import { SettingsService } from '../settings/settings.service.js';
import {
  TournamentsService,
  type DrawDrop,
  type TournamentRow,
  type UdtEventRules,
} from '../tournaments/tournaments.service.js';
import { UdtCareerService } from './udt-career.service.js';
import { gameName, UdtService, type RosterBot } from './udt.service.js';
import { pickTeamNames } from '../common/names.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { botsOf, lockedTournaments, playingIn, type LockedTournament } from './udt-playing.js';
import { estimateMs } from '../tournaments/server-calendar.js';
import { ServerActivity } from '../common/activity.js';

/** A bot of a cup lineup as the start page shows it (decision 427). */
export interface CupBot {
  id: string;
  name: string;
  skill: number;
  rarity: string;
  level: number | null;
  tired: boolean;
}

function cupBot(r: RosterBot, tired: boolean): CupBot {
  return { id: r.botId, name: r.name, skill: r.skill, rarity: r.rarity, level: r.level, tired };
}

export interface Lineup {
  bots: RosterBot[];
  /** Value of the lineup against the cap (`capValue`: own bots now, the starter above default). */
  value: number;
  /** Why the team cannot play (empty: it can). */
  problems: string[];
  /** The cup's limits that left bots out of a team that cannot play (decision 412). */
  limits: LineupLimit[];
}

/** A limit of a cup that can leave a team's bots out (decision 405). */
export type LineupLimit = 'value' | 'stars' | 'skill' | 'rating';

/**
 * Dream Team tournaments (kind "udt"): managers enter their team, the seeding takes each
 * team's lineup (deathmatch or Monster Hunt slots, the bench for strikers and tired bots, within
 * the team value cap and the star limit) and fills the bracket with free library bots of a
 * similar strength.
 */
@Injectable()
export class UdtEventsService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(ServerActivity) private readonly activity: ServerActivity,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(UdtCareerService) private readonly career: UdtCareerService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(EventLogService) private readonly log: EventLogService,
    @Inject(NotificationsService) private readonly notify: NotificationsService,
  ) {}

  onModuleInit(): void {
    this.tournaments.registerLineupProvider('udt', (t, s, rng) => this.provide(t, s, rng));
    // Deleted before it finished (draft or seeded): every ticket goes back.
    this.tournaments.onRemove((t) => {
      if (t.kind === 'udt' && t.phase !== 'finished') this.refundTickets(t.id);
      // a deleted cup counts for nobody's fair share (decision 392)
      if (t.kind === 'udt')
        this.db.delete(udtDrawLog).where(eq(udtDrawLog.tournamentId, t.id)).run();
    });
    this.tournaments.onResetAll(() => this.udt.wipeAll());
    // Sign-ups of a season that is over close by themselves (tickets back).
    this.timer = setInterval(() => {
      void this.activity.task('cupSignups', () => {
        try {
          this.closeStale();
          // decision 412: teams whose lineup cannot play any more leave first
          this.dropUnfit();
          // decision 390: teams that can play by now enter the cups still open
          this.autoFillOpen();
        } catch {
          // tried again in a minute
        }
      });
    }, 60_000);
    this.timer.unref();
    // AI managers enter as soon as a Dream Team tournament opens its sign-up.
    this.tournaments.onSaved((t) => {
      if (t.kind === 'udt' && t.phase === 'draft' && t.registrationOpen && !this.rules(t).finale) {
        this.autoFill(t.id);
        this.aiFill(t.id);
      }
    });
    // The tournament page signs up through the Dream Team: the manager enters the team.
    this.tournaments.registerSignupProvider('udt', {
      enter: (t, user) => {
        this.signUp(user, t.id);
        this.unskip(user.id, t.id);
      },
      leave: (t, userId) => this.withdraw(t.id, userId),
      entries: (id) => this.labelledEntries(id),
      info: (t, user) => {
        const cfg = this.settings.get().udt;
        return {
          aiOn: this.udt.aiOn(),
          aiCount: cfg.aiEnabled ? cfg.aiCount : 0,
          busyIn: user && t.phase === 'draft' ? this.busyIn(user, t.id) : [],
          ...(user ? { myBots: this.myBots(t, user.id) } : {}),
        };
      },
      mine: (t, userId) => this.myBots(t, userId),
    });
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Whether the tournament belongs to the running season (its sign-up and seeding need it). */
  private inSeason(t: TournamentRow): boolean {
    const s = this.tournaments.udtSeason(t);
    return s !== null && s === this.udt.seasonNumber();
  }

  /**
   * Dream Team tournaments of a season that is over (or made out of season) and not seeded: the
   * tickets go back into the season they were paid in, the entries go, the sign-up and the
   * autostart close (the organizer deletes it or leaves it). Runs every minute.
   */
  closeStale(): number {
    let n = 0;
    for (const t of this.db
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.kind, 'udt'), eq(tournaments.phase, 'draft')))
      .all()) {
      if (this.inSeason(t)) continue;
      const entered = this.entries(t.id).length;
      if (!entered && !t.registrationOpen && !t.autoStart) continue;
      this.refundTickets(t.id);
      this.db.delete(udtEntries).where(eq(udtEntries.tournamentId, t.id)).run();
      this.db
        .update(tournaments)
        .set({ registrationOpen: false, autoStart: false })
        .where(eq(tournaments.id, t.id))
        .run();
      this.tournaments.changed(t.id);
      n++;
    }
    return n;
  }

  /**
   * Decision 412: teams entered in a cup whose lineup cannot play any more (bots developed over
   * the skill cap, a rating or value cap or the star limit now, bots sold) leave it before the
   * draw: the ticket goes back, the place is free, the manager hears it. Strikes and bots that
   * play elsewhere do not count (they pass by the draw). "Enter automatically" enters the team
   * again once it fits. Runs every minute; returns how many teams left.
   */
  dropUnfit(): number {
    const season = this.udt.seasonNumber();
    if (season === null || !this.udt.enabled()) return 0;
    const drafts = this.db
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.kind, 'udt'), eq(tournaments.phase, 'draft')))
      .all()
      .filter((t) => this.inSeason(t));
    if (!drafts.length) return 0;
    const entries = this.db
      .select()
      .from(udtEntries)
      .where(
        inArray(
          udtEntries.tournamentId,
          drafts.map((t) => t.id),
        ),
      )
      .all();
    if (!entries.length) return 0;
    const ai = this.udt.aiIds();
    // One roster read per manager; striking bots count as available (a strike passes).
    const rosters = new Map<string, RosterBot[]>();
    const rosterOf = (userId: string) => {
      let r = rosters.get(userId);
      if (!r) {
        r = this.udt.roster(userId, season).map((b) => ({ ...b, striking: false }));
        rosters.set(userId, r);
      }
      return r;
    };
    let n = 0;
    for (const t of drafts) {
      const mine = entries.filter((e) => e.tournamentId === t.id);
      if (!mine.length) continue;
      const rules = this.rules(t);
      if (rules.finale || rules.league || rules.challenge || rules.brawl) continue;
      const s = this.settingsOf(t);
      const out: { userId: string; limits: LineupLimit[]; bots: number; ticket: boolean }[] = [];
      let left = 0;
      for (const e of mine) {
        const l = this.lineup(
          e.userId,
          s,
          rules,
          undefined,
          rosterOf(e.userId),
          this.picksOf(e.userId, cupRef(t.id)),
        );
        if (!l.problems.length) continue;
        this.dropEntry(t.id, e.userId);
        left++;
        if (!ai.has(e.userId))
          out.push({
            userId: e.userId,
            limits: l.limits,
            bots: l.bots.length,
            ticket: e.ticket > 0,
          });
      }
      if (!left) continue;
      n += left;
      this.tournaments.changed(t.id);
      if (out.length)
        this.notify.cupUnfit(t.id, out, {
          teamSize: s.teamSize,
          skillCap: rules.skillCap ?? null,
          ratingCap: rules.ratingCap ?? null,
          starLimit: rules.starLimit,
          valueCap:
            rules.valueCap === null ? null : Math.round(rules.valueCap * this.udt.index(season)),
        });
    }
    return n;
  }

  /** The place of a manager's team in a finished tournament (null without one). */
  private placeOf(tournamentId: string, userId: string): number | null {
    const me = udtEntrantId(userId);
    const s = this.log.projection(tournamentId)?.bracket?.standings.find((x) => x.entrantId === me);
    return s?.placement ?? null;
  }

  private row(id: string): TournamentRow {
    const t = this.db.select().from(tournaments).where(eq(tournaments.id, id)).get();
    if (!t || t.kind !== 'udt') throw notFound('Dream Team tournament {id}', { id });
    return t;
  }

  private settingsOf(t: TournamentRow): TournamentSettings {
    return TournamentSettingsSchema.parse(JSON.parse(t.settingsJson));
  }

  private rules(t: TournamentRow): UdtEventRules {
    return (
      this.tournaments.udtRules(t) ?? {
        valueCap: null,
        starLimit: null,
        skillCap: null,
        ratingCap: null,
        ticket: null,
        ticketIndexed: true,
        minTeams: 4,
        finale: false,
        league: null,
        challenge: null,
        brawl: null,
      }
    );
  }

  /**
   * League games (rules.league) are seeded by the league (set by UdtLeagueService): the two
   * clubs in their fixed slots.
   */
  leagueLineup: (
    t: TournamentRow,
    settings: TournamentSettings,
  ) => { entrants: Entrant[]; fill: Entrant[]; slots: string[] } = () => {
    throw conflict('the league is not running');
  };

  /**
   * Whether a manager's team plays a booked challenge (or has its lineup locked for one) while
   * the cup runs (set by the challenges).
   */
  challengeClash: (userId: string, from: number, to: number) => boolean = () => false;

  /** The cup's time (its start and the estimate) collides with a challenge of the manager. */
  playsChallenge(userId: string, tournamentId: string): boolean {
    const t = this.row(tournamentId);
    const from = Date.parse(t.scheduledAt ?? '');
    if (!Number.isFinite(from)) return false;
    return this.challengeClash(userId, from, from + estimateMs(this.settingsOf(t)));
  }

  /** Challenges (rules.challenge) are seeded by the challenges: the two lineups. */
  challengeLineup: (
    t: TournamentRow,
    settings: TournamentSettings,
  ) => { entrants: Entrant[]; fill: Entrant[]; slots: string[] } = () => {
    throw conflict('challenges are switched off');
  };

  /** A Neuro Brawl (rules.brawl, decision 398) is seeded by the brawl: its field. */
  brawlLineup: (
    t: TournamentRow,
    settings: TournamentSettings,
  ) => { entrants: Entrant[]; fill: Entrant[]; slots: string[] } = () => {
    throw conflict('the Neuro Brawl is switched off');
  };

  /**
   * A manager's club in a league game: the deathmatch lineup (bench for tired and striking
   * bots; no value cap or star limit), weak base bots in the places it cannot fill (L-E18);
   * bots playing in another drawn or running Dream Team tournament stay out (one at a time).
   */
  leagueTeam(
    userId: string,
    settings: TournamentSettings,
    entrantId: string,
    /** The draw of this tournament (its id): the automatic rest runs first (decision 372). */
    drawOf?: string,
  ): Entrant | null {
    return this.clubTeam(userId, settings, entrantId, true, drawOf)?.entrant ?? null;
  }

  /**
   * A manager's team in a challenge (decision 335): the lineup of the mode as in a league game,
   * but no base bots for missing places - `problems` says why it cannot play (it loses without a
   * game).
   */
  challengeTeam(
    userId: string,
    settings: TournamentSettings,
    entrantId: string,
    drawOf?: string,
    /** Bots picked for the challenge (decision 383). */
    picks: readonly string[] | null = null,
  ): { entrant: Entrant; problems: string[] } | null {
    return this.clubTeam(userId, settings, entrantId, false, drawOf, picks);
  }

  /**
   * The automatic rest of a manager right before a draw (set by the stamina service, decision
   * 372): rests tired bots of the lineup of `mode` (and the bench) that would play.
   */
  autoRest: (
    userId: string,
    mode: 'dm' | 'mh',
    size: number,
    busy: ReadonlySet<string>,
    ref: string,
    /** Bots picked for this cup or challenge (decision 383): rested first. */
    picks?: readonly string[] | null,
  ) => number = () => 0;

  private clubTeam(
    userId: string,
    settings: TournamentSettings,
    entrantId: string,
    fill: boolean,
    drawOf?: string,
    picks: readonly string[] | null = null,
  ): { entrant: Entrant; problems: string[] } | null {
    const season = this.udt.season().number;
    const team = this.udt.team(userId, season);
    if (!team) return null;
    const rules = { ...this.rules({ kind: 'standard' } as TournamentRow), valueCap: null };
    // The manager's other league games (and challenges) run one after another on the same
    // server: their bots are free for this one (cups in the league slot are kept out by the server
    // calendar, cups at a challenge's start by its booking).
    const busy = botsOf(
      lockedTournaments(this.db, this.log)
        .map((l) => l.projection)
        .filter((p) => p.settings.format !== 'fixtures'),
      userId,
    );
    if (drawOf !== undefined)
      this.autoRest(
        userId,
        settings.game.adapter === ADAPTER_MH ? 'mh' : 'dm',
        settings.teamSize,
        busy,
        drawOf,
        picks,
      );
    const l = this.lineup(userId, settings, rules, busy, undefined, picks);
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    const careers = this.career.careers();
    const named = uniqueNames();
    const club = this.udt.clubFx(season, userId);
    const specs: BotSpec[] = l.bots
      .map((r) => this.spec(r, team.tag, lib, careers, club))
      .map((s) => ({ ...s, name: named(s.name) }));
    if (fill)
      for (let i = specs.length; i < settings.teamSize; i++)
        specs.push({ name: named(gameName(team.tag, `Rookie${i + 1}`)), skill: 1 });
    // 1v1: the side is its bot, as in a cup (decision 346) - the bridge brings only bot entrants
    // onto the server in a game without teams.
    const entrant: Entrant =
      settings.teamSize === 1 && specs[0]
        ? { id: entrantId, kind: 'bot', displayName: team.name, bot: specs[0] }
        : {
            id: entrantId,
            kind: 'team',
            displayName: team.name,
            tag: team.tag,
            members: [],
            bots: specs,
          };
    return { entrant, problems: specs.length < settings.teamSize ? l.problems : [] };
  }

  /**
   * The season table (set by the rewards service, which owns it): the finale takes its top.
   * AI managers count when they play along.
   */
  tableOf: (season: number) => { userId: string; points: number; ai: boolean }[] = () => [];

  /**
   * Managers with the switch "enter automatically" enter open Dream Team tournaments where they
   * can: open sign-up, no high stakes ticket, a lineup that fits the rules (enough bots that
   * can play, value cap, star limit). A full bracket with AI teams makes room for them; with the
   * fair draw (decision 392) a full bracket takes them anyway, the draw gives the places.
   */
  autoFill(tournamentId?: string, onlyUser?: string): number {
    const season = this.udt.seasonNumber();
    if (season === null || !this.udt.enabled()) return 0;
    const fair = this.fairDraw();
    let n = 0;
    let locked: LockedTournament[] | undefined;
    let skips: Set<string> | undefined;
    let open: string[] | undefined;
    let inside: Set<string> | undefined;
    for (const id of this.udt.autoEntrants(season)) {
      if (onlyUser && id !== onlyUser) continue;
      // Read once for all managers (each entry changes no drawn tournament).
      open ??= tournamentId ? [tournamentId] : this.openCups();
      if (!open.length) return 0;
      inside ??= new Set(
        this.db
          .select({ u: udtEntries.userId, t: udtEntries.tournamentId })
          .from(udtEntries)
          .where(inArray(udtEntries.tournamentId, open))
          .all()
          .map((r) => `${r.u}|${r.t}`),
      );
      skips ??= new Set(
        this.db
          .select()
          .from(udtAutoSkips)
          .all()
          .map((r) => `${r.userId}|${r.tournamentId}`),
      );
      // In every open cup already (or left by hand): no lineups to work out (many managers,
      // every minute).
      if (open.every((c) => inside!.has(`${id}|${c}`) || skips!.has(`${id}|${c}`))) continue;
      const user = this.users.byId(id);
      if (!user) continue;
      locked ??= lockedTournaments(this.db, this.log);
      for (const e of this.events(user, tournamentId, locked)) {
        if (!e.open || e.entered || e.ticketNow > 0 || !e.lineup || e.lineup.problems.length)
          continue;
        // left by hand (decision 390): stays out
        if (skips.has(`${id}|${e.id}`)) continue;
        // Its bots play elsewhere: it would drop out at a draw now (decision 200). With the
        // fair draw it enters anyway: whether they are free at the start, the draw sees.
        if (!fair && e.lineup.busyIn.length) continue;
        try {
          this.signUp(user, e.id);
          n++;
        } catch {
          // full of humans, or changed meanwhile
        }
      }
    }
    return n;
  }

  /** Open Dream Team cups (draft, sign-up open, this season; no finale, league or challenge). */
  private openCups(): string[] {
    return this.db
      .select()
      .from(tournaments)
      .where(
        and(
          eq(tournaments.kind, 'udt'),
          eq(tournaments.phase, 'draft'),
          eq(tournaments.registrationOpen, true),
        ),
      )
      .all()
      .filter((t) => {
        const r = this.rules(t);
        return !r.finale && !r.league && !r.challenge && this.inSeason(t);
      })
      .map((t) => t.id);
  }

  // --- places at the draw (decision 392) ----------------------------------------------------

  /** Places given at the draw by the fair share (on by default), else first come, first served. */
  fairDraw(): boolean {
    return this.settings.get().udt.fairDraw !== false;
  }

  /**
   * Every manager's standing over the season's drawn cups (decision 392): cups played and the
   * sum of the fair shares of the draws they could play in. Cups back in draft (seeding thrown
   * away) or aborted do not count; deleted ones lose their rows.
   */
  standing(season: number): Map<string, { played: number; fair: number }> {
    const out = new Map<string, { played: number; fair: number }>();
    const rows = this.db
      .select({ userId: udtDrawLog.userId, share: udtDrawLog.share, drawn: udtDrawLog.drawn })
      .from(udtDrawLog)
      .innerJoin(tournaments, eq(tournaments.id, udtDrawLog.tournamentId))
      .where(
        and(eq(tournaments.udtSeason, season), notInArray(tournaments.phase, ['draft', 'aborted'])),
      )
      .all();
    for (const r of rows) {
      const s = out.get(r.userId) ?? { played: 0, fair: 0 };
      s.played += r.drawn ? 1 : 0;
      s.fair += r.share;
      out.set(r.userId, s);
    }
    return out;
  }

  /**
   * The players' entries of a cup in the order a draw now takes them (decision 392): furthest
   * behind the fair share first, then the cup's lot; without the fair draw in the order they
   * entered. `humans` in the order they entered.
   */
  private queue(
    tournamentId: string,
    humans: readonly string[],
    standing: () => Map<string, { played: number; fair: number }>,
  ): string[] {
    if (!this.fairDraw() || humans.length < 2) return [...humans];
    const st = standing();
    return drawOrder(
      humans.map((u) => ({ userId: u, ...(st.get(u) ?? { played: 0, fair: 0 }) })),
      tournamentId,
    ).map((e) => e.userId);
  }

  /** The name of a team left out of a draw, for the organizer. */
  private dropName(userId: string, season: number): string {
    const team = this.udt.team(userId, season);
    return team ? `${team.tag} ${team.name}` : (this.users.byId(userId)?.displayName ?? userId);
  }

  /**
   * The players' places at the draw of a cup (decision 392). Players who cannot play now (too
   * few bots that can, bots in another drawn tournament) are left out with their reason; the
   * others are taken in the order of `queue` up to the bracket's size, the rest lose their entry
   * (the ticket goes back) for lack of room. Returns the share of this draw and who could play,
   * for the draw log once the bracket stands.
   */
  private drawPlayers(
    t: TournamentRow,
    settings: TournamentSettings,
    rules: UdtEventRules,
    season: number,
    locked: readonly LockedTournament[],
    dropped: DrawDrop[],
  ): { share: number; could: string[] } {
    const ai = this.udt.aiIds();
    const lockedProj = locked.map((l) => l.projection);
    const could: string[] = [];
    for (const userId of this.entries(t.id)) {
      if (ai.has(userId)) continue;
      const picks = this.picksOf(userId, cupRef(t.id));
      const busy = botsOf(lockedProj, userId);
      const team = this.udt.team(userId, season);
      const l = team ? this.lineup(userId, settings, rules, busy, undefined, picks) : null;
      if (l && !l.problems.length) {
        could.push(userId);
        continue;
      }
      this.dropEntry(t.id, userId);
      const onlyBusy =
        !!l?.problems.length &&
        !!busy.size &&
        !this.lineup(userId, settings, rules, undefined, undefined, picks).problems.length;
      dropped.push(
        onlyBusy
          ? {
              name: this.dropName(userId, season),
              reason: 'busy',
              busyIn: playingIn(locked, userId),
            }
          : { name: this.dropName(userId, season), reason: 'lineup' },
      );
    }
    const order = this.queue(t.id, could, () => this.standing(season));
    for (const userId of order.slice(settings.size)) {
      this.dropEntry(t.id, userId);
      dropped.push({ name: this.dropName(userId, season), reason: 'full' });
    }
    return { share: shareOf(settings.size, could.length), could };
  }

  /** Writes the draw of a cup (decision 392): a new draw of the same cup replaces it. */
  private logDraw(
    tournamentId: string,
    draw: { share: number; could: string[] },
    drawn: Set<string>,
  ) {
    const createdAt = new Date(this.clock.now()).toISOString();
    this.db.transaction((tx) => {
      tx.delete(udtDrawLog).where(eq(udtDrawLog.tournamentId, tournamentId)).run();
      if (draw.could.length)
        tx.insert(udtDrawLog)
          .values(
            draw.could.map((userId) => ({
              tournamentId,
              userId,
              share: draw.share,
              drawn: drawn.has(userId),
              createdAt,
            })),
          )
          .run();
    });
  }

  /**
   * Decision 389: teams with "enter automatically" that could not play when a cup opened (too
   * few bots, over the value cap or star limit, bots in another cup) enter once they can: tried
   * every minute while a cup is open. Cups a manager left by hand stay out; their marks go with
   * the cup's sign-up.
   */
  autoFillOpen(): number {
    const open = this.db
      .select({ id: tournaments.id })
      .from(tournaments)
      .where(
        and(
          eq(tournaments.kind, 'udt'),
          eq(tournaments.phase, 'draft'),
          eq(tournaments.registrationOpen, true),
        ),
      )
      .all()
      .map((r) => r.id);
    this.db
      .delete(udtAutoSkips)
      .where(notInArray(udtAutoSkips.tournamentId, open.length ? open : ['-']))
      .run();
    const season = this.udt.seasonNumber();
    if (!open.length || season === null || !this.udt.enabled()) return 0;
    if (!this.udt.autoEntrants(season).length) return 0;
    return this.autoFill();
  }

  /** A manager entered a cup by hand: "enter automatically" may enter it again later. */
  private unskip(userId: string, tournamentId: string): void {
    this.db
      .delete(udtAutoSkips)
      .where(and(eq(udtAutoSkips.userId, userId), eq(udtAutoSkips.tournamentId, tournamentId)))
      .run();
  }

  /** The event log (the AI service reads the drawn tournaments through it). */
  get eventLog(): EventLogService {
    return this.log;
  }

  /** AI managers enter the tournament where they can (set by the AI service). */
  aiFill: (tournamentId: string) => void = () => {};

  /** Finale: the top `size` teams of the season table that can play. */
  qualified(t: TournamentRow, settings: TournamentSettings): string[] {
    const season = this.udt.season().number;
    const aiOn = this.udt.aiOn();
    return this.tableOf(season)
      .filter((r) => r.points > 0 && (aiOn || !r.ai))
      .map((r) => r.userId)
      .filter(
        (u) =>
          !this.lineup(
            u,
            settings,
            this.rules(t),
            undefined,
            undefined,
            this.picksOf(u, cupRef(t.id)),
          ).problems.length,
      )
      .slice(0, settings.size);
  }

  /** The entry ticket now (high stakes), 0 without one. */
  ticketNow(rules: UdtEventRules): number {
    if (!rules.ticket) return 0;
    return rules.ticketIndexed
      ? Math.max(10, roundNeuro(rules.ticket * this.udt.index(this.udt.season().number)))
      : rules.ticket;
  }

  /** Gives a manager's ticket back and takes the entry out. */
  private dropEntry(tournamentId: string, userId: string): void {
    const e = this.db
      .select()
      .from(udtEntries)
      .where(and(eq(udtEntries.tournamentId, tournamentId), eq(udtEntries.userId, userId)))
      .get();
    if (!e) return;
    if (e.ticket > 0 && e.ticketRef) {
      const season = this.ticketSeason(e.ticketRef, tournamentId);
      if (season !== null)
        this.ledger.book({
          season,
          userId,
          kind: 'udt_ticket',
          amount: e.ticket,
          ref: `${e.ticketRef}:back`,
          meta: { tournamentId },
        });
    }
    this.db
      .delete(udtEntries)
      .where(and(eq(udtEntries.tournamentId, tournamentId), eq(udtEntries.userId, userId)))
      .run();
  }

  /**
   * The season a ticket goes back into: the one it was paid in (also when another one runs now,
   * or none), else the tournament's.
   */
  private ticketSeason(ticketRef: string, tournamentId: string): number | null {
    const paid = this.ledger.seasonOfRef(ticketRef);
    if (paid !== null) return paid;
    const t = this.db.select().from(tournaments).where(eq(tournaments.id, tournamentId)).get();
    return t ? this.tournaments.udtSeason(t) : null;
  }

  /** All tickets of a tournament back (called off, deleted, too few teams, season over). */
  refundTickets(tournamentId: string): void {
    for (const e of this.db
      .select()
      .from(udtEntries)
      .where(eq(udtEntries.tournamentId, tournamentId))
      .all()) {
      const season =
        e.ticket > 0 && e.ticketRef ? this.ticketSeason(e.ticketRef, tournamentId) : null;
      if (season !== null)
        this.ledger.book({
          season,
          userId: e.userId,
          kind: 'udt_ticket',
          amount: e.ticket,
          ref: `${e.ticketRef}:back`,
          meta: { tournamentId },
        });
    }
  }

  /**
   * Cups for the Dream Team hub: one running, the next coming up (entered or not), how many
   * take sign-ups. League games do not count.
   */
  hubCups(userId: string, season: number) {
    const rows = this.db
      .select({
        id: tournaments.id,
        name: tournaments.name,
        phase: tournaments.phase,
        scheduledAt: tournaments.scheduledAt,
        registrationOpen: tournaments.registrationOpen,
        udtJson: tournaments.udtJson,
      })
      .from(tournaments)
      .where(
        and(
          eq(tournaments.kind, 'udt'),
          eq(tournaments.udtSeason, season),
          inArray(tournaments.phase, ['draft', 'seeded', 'checkIn', 'running', 'paused']),
        ),
      )
      .all()
      .filter(
        (t) =>
          !t.udtJson?.includes('"league":{') &&
          !t.udtJson?.includes('"challenge":{') &&
          !t.udtJson?.includes('"brawl":{'),
      );
    const mine = new Set(
      rows.length
        ? this.db
            .select({ id: udtEntries.tournamentId })
            .from(udtEntries)
            .where(
              and(
                eq(udtEntries.userId, userId),
                inArray(
                  udtEntries.tournamentId,
                  rows.map((t) => t.id),
                ),
              ),
            )
            .all()
            .map((e) => e.id)
        : [],
    );
    const coming = rows
      .filter((t) => t.phase !== 'running' && t.phase !== 'paused')
      .sort((a, b) => (a.scheduledAt ?? '~').localeCompare(b.scheduledAt ?? '~'));
    const next = coming[0];
    return {
      live: rows.some((t) => t.phase === 'running' || t.phase === 'paused'),
      open: coming.filter((t) => t.phase === 'draft' && t.registrationOpen).length,
      entered: coming.filter((t) => mine.has(t.id)).length,
      next: next
        ? {
            id: next.id,
            name: next.name,
            at: next.scheduledAt,
            entered: mine.has(next.id),
            ...this.crowdOf(next),
          }
        : null,
    };
  }

  /**
   * Decision 393: players' entries and places of an open cup when more players entered than
   * there are places (the hub says so on its card); nothing otherwise.
   */
  private crowdOf(t: { id: string; phase: string }): { humans?: number; size?: number } {
    if (t.phase !== 'draft') return {};
    const row = this.tournaments.get(t.id);
    if (!row) return {};
    const size = this.settingsOf(row).size;
    const ai = this.udt.aiIds();
    const humans = this.entries(t.id).filter((u) => !ai.has(u)).length;
    return humans > size ? { humans, size } : {};
  }

  private entries(tournamentId: string): string[] {
    return this.db
      .select()
      .from(udtEntries)
      .where(eq(udtEntries.tournamentId, tournamentId))
      .orderBy(asc(udtEntries.createdAt))
      .all()
      .map((e) => e.userId);
  }

  /**
   * The bots a manager's team plays with: the lineup slots in order, the bench before tired
   * players, strikers never; at most `starLimit` bots of skill 6-7, a total market value up
   * to the cap × index, each bot at most skill `skillCap` and rating `ratingCap` (decision 405).
   */
  lineup(
    userId: string,
    settings: TournamentSettings,
    rules: UdtEventRules,
    /**
     * Bots playing in another drawn or running Dream Team tournament (one at a time): only the
     * seeding leaves them out; sign-ups stay possible (they may be free by then).
     */
    busy: ReadonlySet<string> = new Set(),
    /** The manager's roster of the running season, when the caller has it already. */
    roster: readonly RosterBot[] = this.udt.roster(userId, this.udt.season().number),
    /**
     * Bots picked for this cup or challenge (decision 383): they play first, tired or not (the
     * manager chose them); places they cannot fill (striking, sold, playing elsewhere) come from
     * the lineup and the bench as usual.
     */
    picks: readonly string[] | null = null,
  ): Lineup {
    const season = this.udt.season().number;
    const mh = settings.game.adapter === ADAPTER_MH;
    const slot = (r: RosterBot) => (mh ? r.mhSlot : r.dmSlot);
    const slotted = roster.filter((r) => slot(r) !== null).sort((a, b) => slot(a)! - slot(b)!);
    const bench = roster
      .filter((r) => r.bench !== null && slot(r) === null)
      .sort((a, b) => a.bench! - b.bench!);
    const playable = (r: RosterBot) => !r.striking && !busy.has(r.botId);
    // The sports psychologist (decision 266): tired only below 30.
    const tiredBelow = this.udt.clubFx(season, userId).tiredBelow;
    const fit = (r: RosterBot) => r.stamina >= tiredBelow;
    const picked0 = (picks ?? []).flatMap((id) => roster.find((r) => r.botId === id) ?? []);
    const rest = (list: RosterBot[]) => list.filter((r) => !picks?.includes(r.botId));
    const order = [
      ...picked0.filter(playable),
      ...rest(slotted).filter((r) => playable(r) && fit(r)),
      ...rest(bench).filter((r) => playable(r) && fit(r)),
      ...rest(slotted).filter((r) => playable(r) && !fit(r)),
      ...rest(bench).filter((r) => playable(r) && !fit(r)),
    ];
    const cap = rules.valueCap === null ? Infinity : rules.valueCap * this.udt.index(season);
    const skillCap = rules.skillCap ?? null;
    const ratingCap = rules.ratingCap ?? null;
    const picked: RosterBot[] = [];
    let value = 0;
    let stars = 0;
    let capped = false;
    let starred = false;
    let skilled = false;
    let rated = false;
    for (const r of order) {
      if (picked.length >= settings.teamSize) break;
      // Decision 405: the skill on the bot's card, the rating as the match shows it.
      if (skillCap !== null && r.skill > skillCap) {
        skilled = true;
        continue;
      }
      if (
        ratingCap !== null &&
        this.tournaments.botRating(settings, r.botId, r.effective.skill) > ratingCap
      ) {
        rated = true;
        continue;
      }
      const star = bracketOf(r.effective.skill) === 'strong';
      if (star && rules.starLimit !== null && stars >= rules.starLimit) {
        starred = true;
        continue;
      }
      if (value + r.capValue > cap) {
        capped = true;
        continue;
      }
      picked.push(r);
      value += r.capValue;
      if (star) stars++;
    }
    const problems: string[] = [];
    const limits: LineupLimit[] = [];
    if (picked.length < settings.teamSize) {
      problems.push(
        `${picked.length} of ${settings.teamSize} bots can play (lineup and bench${roster.some((r) => r.striking) ? ', strikers left out' : ''}${roster.some((r) => busy.has(r.botId)) ? ', bots in another tournament left out' : ''})`,
      );
      if (capped) problems.push(`team value cap ${Math.round(cap)} Neuro`);
      if (starred) problems.push(`at most ${rules.starLimit} bots of skill 6-7`);
      if (skilled) problems.push(`bots up to skill ${skillCap}`);
      if (rated) problems.push(`bots up to rating ${ratingCap}`);
      if (capped) limits.push('value');
      if (starred) limits.push('stars');
      if (skilled) limits.push('skill');
      if (rated) limits.push('rating');
    }
    return { bots: picked, value, problems, limits };
  }

  private spec(
    r: RosterBot,
    tag: string,
    lib: Map<string, LibraryBot>,
    careers: Map<string, Career>,
    club: ClubEffects = clubEffects(),
  ): BotSpec {
    const b = lib.get(r.botId);
    const base = this.bots.resolveSpec({ id: r.botId, name: r.name, skill: r.skill }, lib);
    const tired = r.stamina < club.tiredBelow;
    // Values traits (category A) raise the skill and the play-style values the game gets.
    const eff = effectiveValues(base.skill, { ...(base.traits ?? b?.traits ?? {}) }, r.udtTraits);
    const traits = eff.values;
    if (tired) traits.accuracy = Math.max(-1, (traits.accuracy ?? 0) - 0.2);
    withCareer(traits, careers.get(r.botId), club.coldForm);
    // Body traits (category B) are played by the mod.
    const codes = modCodes(r.udtTraits);
    // Prestige (mod 0.20.0, decision 262): the points set on the menu.
    const prestige = prestigeCode(r.prestige?.alloc);
    // A signature (mod 0.21.0, decision 273).
    const signature = signatureSpec(r.signature);
    return {
      ...base,
      skill: eff.skill,
      name: gameName(tag, r.name),
      traits,
      ...(codes.length ? { gameTraits: codes } : {}),
      ...(prestige ? { prestige } : {}),
      ...(signature ? { signature } : {}),
    };
  }

  /** Lineup provider for the seeding (TournamentsService). */
  private provide(t: TournamentRow, settings: TournamentSettings, rng: () => number) {
    this.udt.assertOn();
    if (settings.botMatchMode === 'simulate')
      throw conflict('Dream Team matches are played, not simulated (bot matches: watch)');
    // Rosters, index and table are the season's: only the season it belongs to can seed it.
    if (!this.inSeason(t)) {
      const season = this.tournaments.udtSeason(t) ?? '–';
      if (t.phase !== 'draft')
        throw conflict(
          'this Dream Team tournament belongs to season {season}, which is not running',
          {
            season,
          },
        );
      this.closeStale();
      throw conflict(
        'this Dream Team tournament belongs to season {season}, which is not running: the tickets went back',
        { season: this.tournaments.udtSeason(t) ?? '–' },
      );
    }
    const rules = this.rules(t);
    if (rules.league) return this.leagueLineup(t, settings);
    if (rules.challenge) return this.challengeLineup(t, settings);
    if (rules.brawl) return this.brawlLineup(t, settings);
    const season = this.udt.season().number;
    // Career phases change the accuracy of every bot in Dream Team games.
    const careers = this.career.careers();
    const main: Entrant[] = [];
    const skills: number[] = [];
    // One tournament at a time (decision 200); the finale goes first and takes them anyway.
    const locked = rules.finale ? [] : lockedTournaments(this.db, this.log, t.id);
    const lockedProj = locked.map((l) => l.projection);
    // Human teams left out, for the organizer (AI teams are not reported).
    const dropped: DrawDrop[] = [];
    // The finale: no sign-up, the top of the season table plays.
    // Players get their places first (decision 392: by the fair share when more entered than
    // fit), then AI managers that can play take the free ones.
    let draw: { share: number; could: string[] } | null = null;
    if (!rules.finale) {
      this.autoFill(t.id);
      draw = this.drawPlayers(t, settings, rules, season, locked, dropped);
      this.aiFill(t.id);
    }
    // After the sign-ups: a new AI team brings its starter bot.
    const lib = new Map(this.bots.list().map((b) => [b.id, b]));
    const entered = rules.finale ? this.qualified(t, settings) : this.entries(t.id);
    const ai = this.udt.aiIds();
    const aiOn = this.udt.aiOn();
    // The game knows bots by name: one name twice ("[T]Xan" bought, "[T]Xan" made, or a fill
    // bot whose clan tag is a team tag) would put only one of them into the game.
    const named = uniqueNames();
    let humans = 0;
    const playing = new Set<string>();
    for (const userId of entered) {
      if (ai.has(userId) && !aiOn) {
        this.dropEntry(t.id, userId);
        continue;
      }
      const team = this.udt.team(userId, season);
      const busy = rules.finale ? undefined : botsOf(lockedProj, userId);
      const picks = this.picksOf(userId, cupRef(t.id));
      // Automatic rest first (decision 372): tiredness counts from this draw on.
      if (team && main.length < settings.size)
        this.autoRest(
          userId,
          settings.game.adapter === ADAPTER_MH ? 'mh' : 'dm',
          settings.teamSize,
          busy ?? new Set(),
          t.id,
          picks,
        );
      const l = team ? this.lineup(userId, settings, rules, busy, undefined, picks) : null;
      if (!team || !l || l.problems.length || main.length >= settings.size) {
        // Cannot play (any more) or no room: left out, the ticket goes back.
        this.dropEntry(t.id, userId);
        if (!ai.has(userId)) {
          const name = team
            ? `${team.tag} ${team.name}`
            : (this.users.byId(userId)?.displayName ?? userId);
          // Short only because of bots playing elsewhere?
          const onlyBusy =
            !!l?.problems.length &&
            !!busy?.size &&
            !this.lineup(userId, settings, rules, undefined, undefined, picks).problems.length;
          dropped.push(
            onlyBusy
              ? { name, reason: 'busy', busyIn: playingIn(locked, userId) }
              : { name, reason: l && !l.problems.length ? 'full' : 'lineup' },
          );
        }
        continue;
      }
      // Monster Hunt: each bot plays its own focus (decision 239).
      const mh = settings.game.adapter === ADAPTER_MH;
      const club = this.udt.clubFx(season, userId);
      const specs = l.bots
        .map((r) => ({
          s: this.spec(r, team.tag, lib, careers, club),
          focus: mh ? r.mhFocus : 0,
        }))
        .map(({ s, focus }) => ({
          ...s,
          name: named(s.name),
          ...(focus ? { mhFocus: focus } : {}),
        }));
      skills.push(...l.bots.map((r) => r.effective.skill));
      main.push(
        settings.teamSize > 1
          ? {
              id: udtEntrantId(userId),
              kind: 'team',
              displayName: team.name,
              tag: team.tag,
              members: [],
              bots: specs,
            }
          : { id: udtEntrantId(userId), kind: 'bot', displayName: team.name, bot: specs[0]! },
      );
      if (!ai.has(userId)) {
        humans++;
        playing.add(userId);
      }
    }
    // High stakes: too few human teams, everybody gets the ticket back.
    if (rules.ticket && humans < rules.minTeams) {
      this.refundTickets(t.id);
      this.db.delete(udtEntries).where(eq(udtEntries.tournamentId, t.id)).run();
      throw conflict(
        'high stakes needs {minTeams} human teams, {humans} can play: the tickets went back',
        { minTeams: rules.minTeams, humans },
      );
    }
    // Free library bots, closest to the managers' average skill first (ties at random); within
    // the cup's skill and rating caps too (decision 405).
    const owners = this.udt.owners(season);
    const avg = skills.length ? skills.reduce((a, b) => a + b, 0) / skills.length : 4;
    const withinCaps = (b: LibraryBot) =>
      (rules.skillCap === null || b.skill <= rules.skillCap) &&
      (rules.ratingCap === null ||
        this.tournaments.botRating(settings, b.id, b.skill) <= rules.ratingCap);
    const free = [...lib.values()]
      .filter((b) => b.active && !b.udtOwner && !owners.has(b.id) && withinCaps(b))
      .map((b) => ({ b, k: Math.abs(b.skill - avg) + rng() * 0.9 }))
      .sort((x, y) => x.k - y.k)
      .map((x) => x.b);
    const need = Math.max(0, settings.size - main.length);
    const fill: Entrant[] = [];
    // Bot teams get random names of the list, never one of a Dream Team (AI teams take theirs
    // from the same list) or of another entrant.
    const taken = new Set([
      ...this.udt.teams(season).map((x) => x.name.toLowerCase()),
      ...main.map((e) => e.displayName.toLowerCase()),
    ]);
    const names =
      settings.teamSize > 1
        ? pickTeamNames(this.settings.get().teamNames, need, taken, rng, (i) => `Bots ${i + 1}`)
        : [];
    const spec = (b: LibraryBot): BotSpec => {
      const s = this.bots.resolveSpec({ id: b.id, name: b.gameName, skill: b.skill }, lib);
      const traits = { ...(s.traits ?? b.traits ?? {}) };
      withCareer(traits, careers.get(b.id));
      return { ...s, name: named(s.name), traits };
    };
    for (let n = 0; n < need; n++) {
      if (settings.teamSize > 1) {
        const group = free.splice(0, settings.teamSize);
        if (group.length < settings.teamSize) break;
        fill.push({
          id: `udtbots-${n + 1}`,
          kind: 'team',
          displayName: names[n] ?? `Bots ${n + 1}`,
          members: [],
          bots: group.map(spec),
        });
      } else {
        const b = free.shift();
        if (!b) break;
        fill.push(botEntrant(spec(b)));
      }
    }
    if (main.length + fill.length < 2)
      throw conflict('not enough teams and free library bots for a bracket');
    if (draw) {
      this.logDraw(t.id, draw, playing);
      // Decision 394: more players than places - each of them hears whether the team is in.
      const left = draw.could.filter((u) => !playing.has(u));
      if (left.length)
        this.notify.cupDraw(t.id, {
          drawn: draw.could.filter((u) => playing.has(u)),
          left,
          places: settings.size,
          ticket: !!rules.ticket,
        });
    }
    return { entrants: main, fill, dropped };
  }

  /**
   * Dream Team tournaments: upcoming and running ones, the last finished ones (`only`: just
   * that one of them, for the sign-ups of the AI and of automatic entries).
   */
  events(
    user: User,
    only?: string,
    /** The locked tournaments, when the caller reads them once for many managers. */
    lockedNow?: readonly LockedTournament[],
  ) {
    this.udt.assertOn();
    const rows = this.db
      .select()
      .from(tournaments)
      .where(eq(tournaments.kind, 'udt'))
      .orderBy(desc(tournaments.createdAt))
      .all()
      // League games show on the league's pages, challenges on theirs, not among the cups.
      .filter((t) => !this.rules(t).league && !this.rules(t).challenge && !this.rules(t).brawl);
    const open = rows.filter((t) => t.phase !== 'finished' && t.phase !== 'aborted');
    const done = rows.filter((t) => t.phase === 'finished').slice(0, 5);
    const ai = this.udt.aiIds();
    const entries = new Map<string, string[]>();
    for (const e of this.db
      .select()
      .from(udtEntries)
      .where(inArray(udtEntries.tournamentId, [...open, ...done].map((t) => t.id).concat(['-'])))
      .orderBy(asc(udtEntries.createdAt))
      .all())
      entries.set(e.tournamentId, [...(entries.get(e.tournamentId) ?? []), e.userId]);
    const hasTeam = !!this.udt.team(user.id, this.udt.season().number);
    const listed = [...open, ...done].filter((t) => only === undefined || t.id === only);
    // Decision 392: the standing orders the entries of open cups (read once, only if needed);
    // drawn cups say whether the manager was left out.
    let standing: Map<string, { played: number; fair: number }> | undefined;
    const standingNow = () => (standing ??= this.standing(this.udt.season().number));
    const missed = new Set(
      listed.some((t) => t.phase !== 'draft')
        ? this.db
            .select({ t: udtDrawLog.tournamentId })
            .from(udtDrawLog)
            .where(
              and(
                eq(udtDrawLog.userId, user.id),
                eq(udtDrawLog.drawn, false),
                inArray(
                  udtDrawLog.tournamentId,
                  listed.map((t) => t.id),
                ),
              ),
            )
            .all()
            .map((r) => r.t)
        : [],
    );
    // The roster is the same for every tournament: read once.
    const roster =
      hasTeam && listed.length ? this.udt.roster(user.id, this.udt.season().number) : [];
    const locked =
      hasTeam && listed.some((t) => t.phase === 'draft')
        ? (lockedNow ?? lockedTournaments(this.db, this.log))
        : [];
    return listed.map((t) => {
      const s = this.settingsOf(t);
      const rules = this.rules(t);
      const who = entries.get(t.id) ?? [];
      const humans = who.filter((u) => !ai.has(u));
      // Decision 392: where the manager stands if the cup were drawn now (null: not entered).
      const rank =
        t.phase === 'draft' && humans.includes(user.id)
          ? humans.length <= s.size
            ? humans.indexOf(user.id) + 1
            : this.queue(t.id, humans, standingNow).indexOf(user.id) + 1
          : 0;
      const picks = hasTeam ? this.picksOf(user.id, cupRef(t.id)) : null;
      const mine = hasTeam ? this.lineup(user.id, s, rules, undefined, roster, picks) : null;
      const busyIn =
        mine && t.phase === 'draft'
          ? this.busyLineup(user.id, t, s, rules, roster, locked, picks)
          : [];
      return {
        id: t.id,
        name: t.name,
        phase: t.phase,
        scheduledAt: t.scheduledAt,
        teamSize: s.teamSize,
        size: s.size,
        game: s.game.adapter === ADAPTER_MH ? ('mh' as const) : ('dm' as const),
        rules,
        ticketNow: this.ticketNow(rules),
        pot: this.pot(t.id),
        valueCapNow:
          rules.valueCap === null
            ? null
            : Math.round(rules.valueCap * this.udt.index(this.udt.season().number)),
        entries: who.length,
        /** AI teams among them (a human takes the place of the last one when it is full). */
        aiEntries: who.filter((u) => ai.has(u)).length,
        /** Players' entries (decision 392: more than `size` may enter, the draw gives places). */
        humans: humans.length,
        entered: who.includes(user.id),
        /**
         * Decision 392: the standing now in an open cup - in the bracket (`rank` <= size) or
         * waiting (`rank - size`); null when not entered or drawn already.
         */
        forecast: rank ? { rank, inNow: rank <= s.size } : null,
        /** Decision 392: entered but not drawn (no room at the draw). */
        missed: t.phase !== 'draft' && !who.includes(user.id) && missed.has(t.id),
        /** Finished: the team's place (null: not entered or not placed). */
        place: t.phase === 'finished' && who.includes(user.id) ? this.placeOf(t.id, user.id) : null,
        open: t.phase === 'draft' && t.registrationOpen && !rules.finale && this.inSeason(t),
        /** Finale: the teams that would play now (top of the table). */
        qualified: rules.finale && t.phase === 'draft' ? this.qualified(t, s) : null,
        lineup: mine
          ? {
              bots: mine.bots.map((b) => b.name),
              value: mine.value,
              problems: mine.problems,
              /** Decision 383: the bots that would play (ids), the picked ones (null: lineup). */
              ids: mine.bots.map((b) => b.botId),
              picks,
              /** Bots that would play tired (a warning: picked bots play tired too). */
              tired: mine.bots
                .filter(
                  (b) => b.stamina < this.udt.clubFx(this.udt.season().number, user.id).tiredBelow,
                )
                .map((b) => b.name),
              /**
               * Tournaments the team's bots play in: drawn now, it would drop out (decision 200);
               * automatic sign-ups wait.
               */
              busyIn,
            }
          : null,
      };
    });
  }

  /**
   * Names of the drawn or running Dream Team tournaments whose bots the manager's lineup for
   * `t` would miss at a draw now (empty: it can play, or it could not play anyway, or finale).
   */
  private busyLineup(
    userId: string,
    t: TournamentRow,
    s: TournamentSettings,
    rules: UdtEventRules,
    roster: readonly RosterBot[],
    locked: readonly LockedTournament[],
    picks: readonly string[] | null = null,
  ): string[] {
    if (rules.finale) return [];
    const others = locked.filter((l) => l.id !== t.id);
    const busy = botsOf(
      others.map((l) => l.projection),
      userId,
    );
    if (!busy.size) return [];
    if (this.lineup(userId, s, rules, undefined, roster, picks).problems.length) return [];
    if (!this.lineup(userId, s, rules, busy, roster, picks).problems.length) return [];
    return playingIn(others, userId);
  }

  /** `busyLineup` for one tournament (the tournament page's sign-up). */
  busyIn(user: User, tournamentId: string): string[] {
    try {
      return this.events(user, tournamentId)[0]?.lineup?.busyIn ?? [];
    } catch {
      return []; // Dream Team off, no season
    }
  }

  /** Tickets paid into a tournament (high stakes). */
  pot(tournamentId: string): number {
    return this.db
      .select()
      .from(udtEntries)
      .where(eq(udtEntries.tournamentId, tournamentId))
      .all()
      .reduce((n, e) => n + e.ticket, 0);
  }

  /** Entries with their paid tickets (for the payout). */
  tickets(tournamentId: string) {
    return this.db
      .select()
      .from(udtEntries)
      .where(eq(udtEntries.tournamentId, tournamentId))
      .all()
      .map((e) => ({ userId: e.userId, ticket: e.ticket }));
  }

  /** Signs the manager's team up (draft, registration open, the lineup can play). */
  enter(user: User, id: string) {
    this.signUp(user, id);
    this.unskip(user.id, id);
    return this.events(user);
  }

  /** `enter` without the answer (the list of tournaments): automatic and AI sign-ups. */
  signUp(user: User, id: string): void {
    this.udt.assertOn();
    const t = this.row(id);
    if (this.rules(t).league)
      throw conflict('league games have no sign-up: the league sets both clubs');
    if (t.phase !== 'draft' || !t.registrationOpen || !this.inSeason(t))
      throw conflict('the sign-up is closed');
    if (this.rules(t).finale)
      throw conflict('the finale has no sign-up: the top of the season table plays');
    const season = this.udt.season().number;
    if (!this.udt.team(user.id, season)) throw conflict('found your team first');
    const s = this.settingsOf(t);
    // A challenge booked then keeps the team's bots (from its lock on): no cup at that time.
    if (this.playsChallenge(user.id, id)) throw conflict('your team plays a challenge then');
    const l = this.lineup(
      user.id,
      s,
      this.rules(t),
      undefined,
      undefined,
      this.picksOf(user.id, cupRef(id)),
    );
    if (l.problems.length)
      throw conflict('your team cannot play: {list}', { list: l.problems.join('; ') });
    const who = this.entries(id);
    if (who.includes(user.id)) return;
    const ai = this.udt.aiIds();
    if (who.length >= s.size) {
      // Humans first: the AI team that entered last makes room. With the fair draw (decision
      // 392) a player enters a full bracket anyway: the places are given at the draw.
      const last = [...who].reverse().find((u) => ai.has(u));
      if (ai.has(user.id) || (!last && !this.fairDraw())) throw conflict('the bracket is full');
      if (last) this.dropEntry(id, last);
    }
    // High stakes: the ticket is paid on entering (back on leaving or when it is called off).
    const ticket = this.ticketNow(this.rules(t));
    const ticketRef = ticket ? `ticket:${id}:${user.id}:${randomId(6)}` : null;
    if (ticket)
      this.ledger.charge({
        userId: user.id,
        kind: 'udt_ticket',
        amount: ticket,
        ref: ticketRef!,
        meta: { tournamentId: id },
      });
    this.db
      .insert(udtEntries)
      .values({
        tournamentId: id,
        userId: user.id,
        createdAt: new Date(this.clock.now()).toISOString(),
        ticket,
        ticketRef,
      })
      .run();
    this.tournaments.changed(id);
  }

  // --- the analysis room in cups (decision 385) ---------------------------------------------

  /**
   * The analysis room in a cup (decision 385): once the bracket is drawn, the opponent of the
   * team's next match with its lineup (skill, values, traits, prestige) and both lineups'
   * strength and win chance in the game model, as the league's analysis shows them. Without the
   * room: `locked`, so the page can say what it would show.
   */
  cupAnalysis(user: User, id: string) {
    this.udt.assertOn();
    const t = this.row(id);
    const rules = this.rules(t);
    if (t.kind !== 'udt' || rules.league || rules.challenge || rules.brawl) throw notFound('cup');
    const season = this.udt.season().number;
    if (!this.udt.clubFx(season, user.id).analysis) return { locked: true as const, next: null };
    const proj = this.log.projection(t.id);
    const me = udtEntrantId(user.id);
    if (!proj?.bracket || !proj.entrants[me]) return { locked: false as const, next: null };
    const open = proj.bracket.matches
      .filter((m) => m.entrants.includes(me) && (m.status === 'ready' || m.status === 'waiting'))
      .sort((a, b) => a.depth - b.depth);
    const m = open[0];
    if (!m) return { locked: false as const, next: null };
    const oppId = m.entrants.find((e) => e !== null && e !== me) ?? null;
    const specsOf = (eid: string): BotSpec[] => {
      const e = proj.entrants[eid];
      return e?.kind === 'team' ? e.bots : e?.kind === 'bot' ? [e.bot] : [];
    };
    const strength = (bots: readonly BotSpec[]) =>
      bots.reduce((n, b) => n + botStrength(b.skill, valueScore(b.traits ?? {})), 0);
    const teamSize = this.settingsOf(t).teamSize;
    const ours = strength(specsOf(me));
    if (!oppId) return { locked: false as const, next: { matchId: m.id, opponent: null } };
    const opp = proj.entrants[oppId]!;
    const mgr = udtManagerOf(oppId);
    const bots = specsOf(oppId);
    const theirs = strength(bots);
    return {
      locked: false as const,
      next: {
        matchId: m.id,
        opponent: { name: opp.displayName, ai: !mgr || this.udt.aiIds().has(mgr) },
        bots: bots.map((b) => ({
          name: b.name,
          skill: b.skill,
          accuracy: b.traits?.accuracy ?? 0,
          alertness: b.traits?.alertness ?? 0,
          strafing: b.traits?.strafing ?? 0,
          traits: (b.gameTraits ?? []).map((c) => traitByMod(c)?.code ?? c),
          prestige: prestigeSpent(prestigeFromCode(b.prestige)),
        })),
        strength: { ours: Math.round(ours * 100) / 100, theirs: Math.round(theirs * 100) / 100 },
        chance: Math.round(gameChance(ours, theirs, teamSize) * 1000) / 1000,
      },
    };
  }

  // --- bots picked for one cup or challenge (decision 383) ----------------------------------

  /**
   * The bots a manager's team plays a cup with (lists and the tournament page, decision 383):
   * until the draw the lineup it would play now (picks first), then the drawn one. Null: not
   * entered, not a cup, or over.
   */
  myBots(
    t: TournamentRow,
    userId: string,
  ): {
    names: string[];
    ids: string[];
    picked: boolean;
    tired: string[];
    /** Decision 393: where the team stands if the cup were drawn now (only with more players than places). */
    standing?: { rank: number; inNow: boolean; size: number };
    /** The bots as faces (decision 427): skill, rarity, level, tired. */
    bots: CupBot[];
  } | null {
    const rules = this.rules(t);
    const season = this.udt.seasonNumber();
    if (t.kind !== 'udt' || rules.league || rules.challenge || season === null) return null;
    if (t.phase === 'finished' || t.phase === 'aborted') return null;
    const team = this.udt.team(userId, season);
    if (!team) return null;
    const picks = this.picksOf(userId, cupRef(t.id));
    if (t.phase === 'draft') {
      const all = this.entries(t.id);
      if (!rules.finale && !all.includes(userId)) return null;
      const s = this.settingsOf(t);
      const l = this.lineup(userId, s, rules, undefined, undefined, picks);
      const tiredBelow = this.udt.clubFx(season, userId).tiredBelow;
      // Decision 393: the standing only where more players entered than there are places.
      const ai = this.udt.aiIds();
      const humans = all.filter((u) => !ai.has(u));
      const rank =
        !rules.finale && humans.length > s.size
          ? this.queue(t.id, humans, () => this.standing(season)).indexOf(userId) + 1
          : 0;
      return {
        names: l.bots.map((b) => b.name),
        ids: l.bots.map((b) => b.botId),
        picked: !!picks,
        tired: l.bots.filter((b) => b.stamina < tiredBelow).map((b) => b.name),
        ...(rank ? { standing: { rank, inNow: rank <= s.size, size: s.size } } : {}),
        bots: l.bots.map((b) => cupBot(b, b.stamina < tiredBelow)),
      };
    }
    const e = this.log.projection(t.id)?.entrants[udtEntrantId(userId)];
    if (!e) return null;
    const specs = e.kind === 'team' ? e.bots : e.kind === 'bot' ? [e.bot] : [];
    const strip = (n: string) => (n.startsWith(team.tag) ? n.slice(team.tag.length) : n);
    const roster = new Map(this.udt.roster(userId, season).map((r) => [r.botId, r]));
    return {
      names: specs.map((b) => strip(b.name)),
      ids: specs.flatMap((b) => (b.id ? [b.id] : [])),
      picked: !!picks,
      tired: [],
      // Drawn: the skill as drawn - the game plays that one (the roster's level stays).
      bots: specs.map((b) => {
        const r = b.id ? roster.get(b.id) : undefined;
        return r
          ? {
              ...cupBot(r, false),
              name: strip(b.name),
              skill: b.skill,
              rarity: botRarity(b.skill),
            }
          : {
              id: b.id ?? '',
              name: strip(b.name),
              skill: b.skill,
              rarity: botRarity(b.skill),
              level: null,
              tired: false,
            };
      }),
    };
  }

  /** The bots a manager picked for a cup or challenge (`cupRef`, `challengeRef`); null: none. */
  picksOf(userId: string, ref: string): string[] | null {
    const season = this.udt.seasonNumber();
    if (season === null) return null;
    const row = this.db
      .select()
      .from(udtPicks)
      .where(and(eq(udtPicks.userId, userId), eq(udtPicks.ref, ref), eq(udtPicks.season, season)))
      .get();
    if (!row) return null;
    try {
      const ids = JSON.parse(row.botsJson) as unknown;
      return Array.isArray(ids) && ids.length ? ids.map(String) : null;
    } catch {
      return null;
    }
  }

  /**
   * A challenge whose players its manager may still pick (set by the challenges): the team size;
   * throws when it is locked, decided or not the manager's.
   */
  challengePickable: (userId: string, challengeId: string) => { teamSize: number } = () => {
    throw conflict('challenges are switched off');
  };

  /**
   * Picks the bots of a cup (until the draw) or a challenge (until its lock): up to the team
   * size, own bots of this season, in the order they should play. Empty or null: the lineup.
   */
  setPicks(user: User, kind: 'cup' | 'challenge', id: string, bots: readonly string[] | null) {
    this.udt.assertOn();
    const season = this.udt.season().number;
    if (!this.udt.team(user.id, season)) throw conflict('found your team first');
    let size: number;
    if (kind === 'cup') {
      const t = this.row(id);
      const rules = this.rules(t);
      if (t.kind !== 'udt' || rules.league || rules.challenge || rules.brawl) throw notFound('cup');
      if (t.phase !== 'draft') throw conflict('the bracket is seeded: the bots are set');
      size = this.settingsOf(t).teamSize;
    } else size = this.challengePickable(user.id, id).teamSize;
    const ids = [...new Set(bots ?? [])];
    if (ids.length > size) throw badRequest('at most {n} bots play', { n: size });
    const own = new Set(this.udt.roster(user.id, season).map((r) => r.botId));
    if (ids.some((b) => !own.has(b))) throw badRequest('that bot is not in your team');
    const ref = kind === 'cup' ? cupRef(id) : challengeRef(id);
    const where = and(eq(udtPicks.userId, user.id), eq(udtPicks.ref, ref));
    if (!ids.length) this.db.delete(udtPicks).where(where).run();
    else
      this.db
        .insert(udtPicks)
        .values({
          userId: user.id,
          ref,
          season,
          botsJson: JSON.stringify(ids),
          updatedAt: new Date(this.clock.now()).toISOString(),
        })
        .onConflictDoUpdate({
          target: [udtPicks.userId, udtPicks.ref],
          set: {
            season,
            botsJson: JSON.stringify(ids),
            updatedAt: new Date(this.clock.now()).toISOString(),
          },
        })
        .run();
    if (kind === 'cup') this.tournaments.changed(id);
    return { picks: ids.length ? ids : null };
  }

  /** Takes the team out again (until the seeding). */
  leave(user: User, id: string) {
    this.udt.assertOn();
    this.withdraw(id, user.id);
    return this.events(user);
  }

  /** A team out of a tournament in draft (its manager or an admin), the ticket back. */
  withdraw(id: string, userId: string): void {
    const t = this.row(id);
    if (t.phase !== 'draft') throw conflict('the bracket is seeded: ask an organizer');
    this.dropEntry(id, userId);
    // out by hand (or by an admin): "enter automatically" does not enter it again (decision 390)
    this.db
      .insert(udtAutoSkips)
      .values({ userId, tournamentId: id, createdAt: new Date(this.clock.now()).toISOString() })
      .onConflictDoNothing()
      .run();
    this.tournaments.changed(id);
  }

  /**
   * The entries as the tournament page shows them: tag and team name. Before the draw the
   * players come first in the order a draw now takes them, `inNow` saying whether they have a
   * place (decision 392), then the AI teams.
   */
  private labelledEntries(
    id: string,
  ): { userId: string; label: string; ai: boolean; inNow?: boolean }[] {
    const season = this.udt.seasonNumber();
    const ai = this.udt.aiIds();
    const label = (userId: string) => {
      const team = season === null ? null : this.udt.team(userId, season);
      return team ? `${team.tag} ${team.name}` : userId;
    };
    const all = this.entries(id);
    const t = this.tournaments.get(id);
    if (t?.phase !== 'draft' || season === null)
      return all.map((userId) => ({ userId, label: label(userId), ai: ai.has(userId) }));
    const size = this.settingsOf(t).size;
    const humans = all.filter((u) => !ai.has(u));
    const order =
      humans.length > size ? this.queue(id, humans, () => this.standing(season)) : humans;
    return [
      ...order.map((userId, i) => ({ userId, label: label(userId), ai: false, inNow: i < size })),
      ...all.filter((u) => ai.has(u)).map((userId) => ({ userId, label: label(userId), ai: true })),
    ];
  }
}

/** The picks key of a cup (decision 383). */
export const cupRef = (tournamentId: string): string => `cup:${tournamentId}`;
/** The picks key of a challenge (decision 383). */
export const challengeRef = (challengeId: string): string => `challenge:${challengeId}`;

/**
 * Unique game names (case-insensitive, as long as the game keeps them): a taken one gets a
 * number at the end ("[T]Xan" -> "[T]Xan2").
 */
export function uniqueNames(max = 24): (name: string) => string {
  const used = new Set<string>();
  return (name) => {
    let out = name.slice(0, max);
    for (let i = 2; used.has(out.toLowerCase()); i++)
      out = `${name.slice(0, max - String(i).length)}${i}`;
    used.add(out.toLowerCase());
    return out;
  };
}

/**
 * The accuracy change (0..100 scale) of the career phase and the form of the day (the day of
 * the seeding) on the values sent to the game.
 */
function withCareer(
  traits: { accuracy?: number },
  c: Career | undefined,
  coldForm = FORM_EFFECT.cold,
): void {
  if (!c) return;
  // The sports psychologist (decision 266): a cold form costs less.
  const form = c.form === 'cold' ? coldForm : FORM_EFFECT[c.form];
  const d = (PHASE_EFFECT[c.phase].accuracy + form) / 50;
  if (d)
    traits.accuracy = Math.max(
      -1,
      Math.min(1, Math.round(((traits.accuracy ?? 0) + d) * 1000) / 1000),
    );
}
