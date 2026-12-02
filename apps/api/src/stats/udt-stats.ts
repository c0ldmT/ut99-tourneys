import { udtManagerOf } from '@tourney/protocol';
import { traitByMod, traitDef } from '@tourney/udt';
import type { TournamentFacts } from './facts.js';

/**
 * Dream Team statistics (pure, decision 423): what the website's statistics show for the
 * managers' tournaments - the season in numbers, each team's games, each bot's last team and the
 * trait meta. The bots' own rows come from `playerTable` over the same facts.
 */

/** Traits with fewer bot games stay out of the trait meta (Mario 02.12.: public from 20). */
export const TRAIT_META_MIN_GAMES = 20;
/** Matches of a team's form. */
export const TEAM_FORM = 5;

export interface UdtTotals {
  /** Games (Monster Hunt: games of a race) played on a server. */
  games: number;
  frags: number;
  /** Tournaments per competition that had at least one game. */
  cups: number;
  leagueDays: number;
  challenges: number;
  /** Bots that played at least one game. */
  bots: number;
}

export function udtTotals(
  all: readonly { facts: TournamentFacts; comp: 'league' | 'cup' | 'challenge' }[],
): UdtTotals {
  const bots = new Set<string>();
  const out: UdtTotals = { games: 0, frags: 0, cups: 0, leagueDays: 0, challenges: 0, bots: 0 };
  for (const { facts, comp } of all) {
    if (!facts.games.length) continue;
    out.games += facts.games.length;
    if (comp === 'cup') out.cups++;
    else if (comp === 'league') out.leagueDays++;
    else out.challenges++;
    for (const p of facts.players) {
      if (!p.bot) continue;
      bots.add(p.key);
      const s = p.stats;
      if (s) out.frags += s.kills - s.suicides - s.teamKills;
    }
  }
  out.bots = bots.size;
  return out;
}

/** The manager a bot played for in its last game of the facts (bot key -> user id). */
export function lastTeams(all: readonly TournamentFacts[]): Map<string, string> {
  const last = new Map<string, { at: string; userId: string }>();
  for (const t of all)
    for (const p of t.players) {
      const userId = udtManagerOf(p.entrantId);
      if (!p.bot || !userId) continue;
      const prev = last.get(p.key);
      if (!prev || p.at >= prev.at) last.set(p.key, { at: p.at, userId });
    }
  return new Map([...last].map(([k, v]) => [k, v.userId]));
}

export interface UdtTeamStats {
  userId: string;
  /** Name of the entrant in its last game (the team's name back then). */
  name: string;
  matches: number;
  matchesWon: number;
  games: number;
  gamesWon: number;
  frags: number;
  kills: number;
  deaths: number;
  /** Kills per death of the team's bots (deaths at least 1). */
  kd: number;
  /** Challenges (decision 335): matches and wins. */
  challenges: number;
  challengesWon: number;
  /** The last `TEAM_FORM` matches, oldest first. */
  form: boolean[];
}

/**
 * Every manager's team over the facts (decision 423): a game counts for the team the bots played
 * for then (the entrant `udt-<user id>`), not for the bots' owner today.
 */
export function teamStats(
  all: readonly { facts: TournamentFacts; comp: 'league' | 'cup' | 'challenge' }[],
): UdtTeamStats[] {
  const rows = new Map<string, UdtTeamStats & { last: string; results: [string, boolean][] }>();
  const row = (entrantId: string, t: TournamentFacts) => {
    const userId = udtManagerOf(entrantId);
    if (!userId) return undefined;
    let r = rows.get(userId);
    if (!r) {
      r = {
        userId,
        name: t.entrantNames[entrantId] ?? '?',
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
        last: '',
        results: [],
      };
      rows.set(userId, r);
    }
    if (t.at >= r.last && t.entrantNames[entrantId]) {
      r.last = t.at;
      r.name = t.entrantNames[entrantId];
    }
    return r;
  };
  for (const { facts: t, comp } of all) {
    for (const m of t.matches)
      for (const id of m.entrants) {
        const r = row(id, t);
        if (!r) continue;
        const won = m.winnerEntrantId === id;
        r.matches++;
        if (won) r.matchesWon++;
        if (comp === 'challenge') {
          r.challenges++;
          if (won) r.challengesWon++;
        }
        r.results.push([m.at, won]);
      }
    for (const g of t.games)
      for (const id of g.entrants) {
        const r = row(id, t);
        if (!r) continue;
        r.games++;
        if (g.winnerEntrantId === id) r.gamesWon++;
      }
    for (const p of t.players) {
      const s = p.stats;
      if (!s) continue;
      const r = row(p.entrantId, t);
      if (!r) continue;
      r.kills += s.kills;
      r.deaths += s.deaths;
      r.frags += s.kills - s.suicides - s.teamKills;
    }
  }
  return [...rows.values()].map(({ last: _last, results, ...r }) => ({
    ...r,
    kd: r.kills / Math.max(1, r.deaths),
    form: results
      .sort((a, b) => a[0].localeCompare(b[0]))
      .slice(-TEAM_FORM)
      .map(([, won]) => won),
  }));
}

export interface TraitMetaRow {
  /** Website trait code. */
  trait: string;
  rarity: string;
  /** Bots that played with the trait, and their games (runs) with a trait log. */
  bots: number;
  games: number;
  /** Win rate with the trait (0..1) and the one expected from bots of the same skill without it. */
  winRate: number;
  expected: number;
  /** Kills (Monster Hunt: monsters) per game with the trait, and expected without it. */
  kills: number;
  expectedKills: number;
  /** Per game: uses (episodes or counted events) and kills while the trait was on. */
  uses: number;
  activeKills: number;
}

export interface TraitMeta {
  min: number;
  /** Bot games with a trait log. */
  games: number;
  rows: TraitMetaRow[];
  /** Traits that played, but in fewer than `min` games. */
  hidden: number;
}

/**
 * The trait meta (decision 423): per trait the win rate and kills of the bots with it against
 * those of bots of the same skill without it (the skill is the strongest confounder), from the
 * trait log of mod 0.17.0. `lab` picks the entrants of the trait lab (AI clubs and AI managers,
 * decision 251): `false` leaves them out, `true` shows only them - their traits were drawn at
 * random, the managers' were chosen.
 */
export function traitMeta(
  all: readonly TournamentFacts[],
  isLab: (entrantId: string) => boolean,
  lab: boolean,
  min = TRAIT_META_MIN_GAMES,
): TraitMeta {
  interface Acc {
    games: number;
    won: number;
    kills: number;
  }
  const add = (a: Acc | undefined, won: boolean, kills: number): Acc => ({
    games: (a?.games ?? 0) + 1,
    won: (a?.won ?? 0) + (won ? 1 : 0),
    kills: (a?.kills ?? 0) + kills,
  });
  /** All bot games by skill, and per trait by skill. */
  const bySkill = new Map<number, Acc>();
  const per = new Map<
    string,
    { bySkill: Map<number, Acc>; bots: Set<string>; uses: number; activeKills: number }
  >();
  let games = 0;
  for (const t of all)
    for (const p of t.players) {
      const s = p.stats;
      if (!p.bot || !s?.traits?.length || isLab(p.entrantId) !== lab) continue;
      games++;
      const skill = Math.round(p.skill ?? 4);
      const kills = t.mode === 'mh' ? s.monsters : s.kills;
      bySkill.set(skill, add(bySkill.get(skill), p.won, kills));
      for (const code of new Set(s.traits.map((x) => x.code))) {
        const x = s.traits.find((y) => y.code === code)!;
        const trait = traitByMod(code)?.code ?? code;
        const e = per.get(trait) ?? {
          bySkill: new Map(),
          bots: new Set(),
          uses: 0,
          activeKills: 0,
        };
        e.bySkill.set(skill, add(e.bySkill.get(skill), p.won, kills));
        e.bots.add(p.key);
        e.uses += x.uses;
        e.activeKills += x.kills;
        per.set(trait, e);
      }
    }
  const rows: TraitMetaRow[] = [];
  let hidden = 0;
  for (const [trait, e] of per) {
    let n = 0;
    let won = 0;
    let kills = 0;
    let expWon = 0;
    let expKills = 0;
    let compared = 0;
    for (const [skill, w] of e.bySkill) {
      n += w.games;
      won += w.won;
      kills += w.kills;
      const all = bySkill.get(skill)!;
      const without = all.games - w.games;
      // Games at a skill nobody played without the trait cannot be compared.
      if (without <= 0) continue;
      compared += w.games;
      expWon += (w.games * (all.won - w.won)) / without;
      expKills += (w.games * (all.kills - w.kills)) / without;
    }
    if (n < min || !compared) {
      hidden++;
      continue;
    }
    rows.push({
      trait,
      rarity: traitDef(trait)?.rarity ?? '',
      bots: e.bots.size,
      games: n,
      winRate: won / n,
      // The expectation covers the compared games; scaled to all of them.
      expected: expWon / compared,
      kills: kills / n,
      expectedKills: expKills / compared,
      uses: e.uses / n,
      activeKills: e.activeKills / n,
    });
  }
  rows.sort((a, b) => b.winRate - b.expected - (a.winRate - a.expected));
  return { min, games, rows, hidden };
}
