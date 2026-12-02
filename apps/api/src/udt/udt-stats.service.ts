import { Inject, Injectable } from '@nestjs/common';
import { udtEntrantId } from '@tourney/protocol';
import { botRarity, type Crest } from '@tourney/udt';
import { UsersService } from '../auth/users.service.js';
import { BotsService } from '../bots/bots.service.js';
import { SeasonsService } from '../seasons/seasons.service.js';
import { playerTable, records, type PlayerRow, type RecordEntry } from '../stats/aggregate.js';
import { botKey } from '../stats/facts.js';
import { StatsService, type UdtComp } from '../stats/stats.service.js';
import {
  lastTeams,
  teamStats,
  traitMeta,
  udtTotals,
  type TraitMeta,
  type UdtTeamStats,
  type UdtTotals,
} from '../stats/udt-stats.js';
import { UdtCareerService } from './udt-career.service.js';
import { aiClubEntrantId, UdtLeagueService } from './udt-league.service.js';
import { UdtRewardsService } from './udt-rewards.service.js';
import { UdtService } from './udt.service.js';

export interface UdtTeamRef {
  userId: string;
  name: string;
  tag: string;
  crest: Crest | null;
  ai: boolean;
}

/** A bot's row in the Dream Team statistics (decision 423). Never its potential. */
export interface UdtStatBot extends PlayerRow {
  botId: string;
  /** The bot's skill today (the big number of its card) and its rarity. */
  skill: number;
  rarity: string;
  /** Career level and phase (all bots have a career). */
  level: number | null;
  phase: string | null;
  /** The team it played for in its last game of the scope. */
  team: UdtTeamRef | null;
}

export interface UdtStatTeam extends UdtTeamStats {
  tag: string;
  crest: Crest | null;
  manager: string;
  ai: boolean;
  /** League place in the season (tier 0 = Pro Series), cup table points and titles. */
  league: { tier: number; place: number } | null;
  cups: { points: number; titles: number } | null;
  /** Value of the roster today (null: the team is not in the running season). */
  value: number | null;
}

export interface UdtStats {
  season: number;
  comp: UdtComp | null;
  totals: UdtTotals;
  bots: UdtStatBot[];
  teams: UdtStatTeam[];
  records: RecordEntry[];
  /** The managers' bots, and the trait lab (AI clubs and AI managers) apart. */
  traits: TraitMeta;
  labTraits: TraitMeta;
}

/**
 * The Dream Team statistics of a season (decision 423): bots, teams, records and the trait meta
 * from the managers' tournaments (league, cups, challenges - brawls never), for the statistics
 * page. A game counts for the team its bots played for then.
 */
@Injectable()
export class UdtStatsService {
  constructor(
    @Inject(StatsService) private readonly stats: StatsService,
    @Inject(UdtService) private readonly udt: UdtService,
    @Inject(UdtLeagueService) private readonly league: UdtLeagueService,
    @Inject(UdtRewardsService) private readonly rewards: UdtRewardsService,
    @Inject(UdtCareerService) private readonly career: UdtCareerService,
    @Inject(BotsService) private readonly bots: BotsService,
    @Inject(UsersService) private readonly users: UsersService,
    @Inject(SeasonsService) private readonly seasons: SeasonsService,
  ) {}

  /** The season shown without one asked for: the running one, else the last started. */
  defaultSeason(): number | undefined {
    return (this.seasons.current() ?? this.seasons.latestStarted())?.number;
  }

  view(season: number, comp: UdtComp | null): UdtStats {
    const scoped = this.stats.udtScoped(season).filter((x) => !comp || x.comp === comp);
    const facts = scoped.map((x) => x.facts);
    const names = this.stats.names();
    const ai = this.udt.aiIds();
    const teamsNow = new Map(this.udt.teams(season).map((t) => [t.userId, t]));
    const crests = new Map<string, Crest | null>();
    const crestOf = (userId: string) => {
      if (!crests.has(userId)) crests.set(userId, this.udt.crestOf(season, userId));
      return crests.get(userId) ?? null;
    };
    const teamStatsRows = teamStats(scoped);
    const teamRef = (userId: string): UdtTeamRef => {
      const t = teamsNow.get(userId);
      const s = teamStatsRows.find((x) => x.userId === userId);
      return {
        userId,
        name: t?.name ?? s?.name ?? '?',
        tag: t?.tag ?? '',
        crest: crestOf(userId),
        ai: ai.has(userId),
      };
    };

    // Bots: the library bots of the managers' teams (fillers without an id stay out).
    const library = new Map(this.bots.list().map((b) => [botKey(b.id), b]));
    const careers = this.career.careers();
    const last = lastTeams(facts);
    const bots: UdtStatBot[] = [];
    for (const r of playerTable(facts, { bots: true, names })) {
      const b = library.get(r.key);
      if (!b) continue;
      const c = careers.get(b.id);
      const userId = last.get(r.key);
      bots.push({
        ...r,
        name: b.name,
        botId: b.id,
        skill: b.skill,
        rarity: botRarity(b.skill),
        level: c?.level ?? null,
        phase: c?.phase ?? null,
        team: userId ? teamRef(userId) : null,
      });
    }

    // Teams: every team of the season, and those that played in it without being one now.
    const places = this.league.placesOf(season);
    const cups = new Map(this.rewards.table(season).map((r) => [r.userId, r]));
    const empty = (userId: string, name: string): UdtTeamStats => ({
      userId,
      name,
      matches: 0,
      matchesWon: 0,
      games: 0,
      gamesWon: 0,
      frags: 0,
      kills: 0,
      deaths: 0,
      kd: 0,
      challenges: 0,
      challengesWon: 0,
      form: [],
    });
    const rows = new Map(teamStatsRows.map((r) => [r.userId, r]));
    for (const t of teamsNow.values())
      if (!rows.has(t.userId)) rows.set(t.userId, empty(t.userId, t.name));
    const teams: UdtStatTeam[] = [...rows.values()].map((r) => {
      const ref = teamRef(r.userId);
      const cup = cups.get(r.userId);
      return {
        ...r,
        name: ref.name,
        tag: ref.tag,
        crest: ref.crest,
        manager: this.users.byId(r.userId)?.displayName ?? '?',
        ai: ref.ai,
        league: places.get(r.userId) ?? null,
        cups: cup ? { points: cup.points, titles: cup.titles } : null,
        value: teamsNow.has(r.userId)
          ? this.udt.roster(r.userId, season).reduce((n, x) => n + x.value, 0)
          : null,
      };
    });

    // Trait lab (decision 251): AI clubs and AI managers drew their traits at random.
    const aiEntrants = new Set([...ai].map((id) => udtEntrantId(id)));
    const isLab = (entrantId: string) =>
      entrantId.startsWith(aiClubEntrantId('')) || aiEntrants.has(entrantId);
    const rec = records(facts, { names }).records.filter((x) =>
      x.holders.every((h) => library.has(h.key)),
    );
    return {
      season,
      comp,
      totals: udtTotals(scoped),
      bots,
      teams,
      records: rec.map((x) => ({
        ...x,
        holders: x.holders.map((h) => ({ ...h, name: library.get(h.key)?.name ?? h.name })),
      })),
      traits: traitMeta(facts, isLab, false),
      labTraits: traitMeta(facts, isLab, true),
    };
  }
}
