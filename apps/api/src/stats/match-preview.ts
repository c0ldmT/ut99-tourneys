import type { PlayerRow } from './aggregate.js';
import type { TournamentFacts } from './facts.js';

/**
 * A side's season numbers for the match page (decision 424): from the rows of its players (one
 * for a player or bot, several for a team - then the averages of the members).
 */
export interface PreviewNumbers {
  matches: number;
  matchesWon: number;
  games: number;
  gamesWon: number;
  /** Games with statistics from the mod; the per game values come from these (null: none). */
  statGames: number;
  fragsPerGame: number | null;
  headshotsPerGame: number | null;
  kd: number | null;
}

export function previewNumbers(rows: readonly PlayerRow[]): PreviewNumbers {
  const n = rows.length;
  const avg = (f: (r: PlayerRow) => number) => (n ? rows.reduce((s, r) => s + f(r), 0) / n : 0);
  const stat = rows.filter((r) => r.statGames > 0);
  const per = (f: (r: PlayerRow) => number) =>
    stat.length ? stat.reduce((s, r) => s + f(r) / r.statGames, 0) / stat.length : null;
  return {
    matches: Math.round(avg((r) => r.matches)),
    matchesWon: Math.round(avg((r) => r.matchesWon)),
    games: Math.round(avg((r) => r.games)),
    gamesWon: Math.round(avg((r) => r.gamesWon)),
    statGames: Math.round(
      stat.length ? stat.reduce((s, r) => s + r.statGames, 0) / stat.length : 0,
    ),
    fragsPerGame: per((r) => r.frags),
    headshotsPerGame: per((r) => r.headshots),
    kd: stat.length ? stat.reduce((s, r) => s + r.kd, 0) / stat.length : null,
  };
}

/**
 * Matches two entrants played against each other (Dream Team teams: `udt-<user id>` stays the
 * same across cups, league and challenges) and how many each won.
 */
export function entrantHeadToHead(
  all: readonly TournamentFacts[],
  a: string,
  b: string,
): { matches: number; wins: Record<string, number> } {
  const out = { matches: 0, wins: { [a]: 0, [b]: 0 } as Record<string, number> };
  for (const t of all)
    for (const m of t.matches) {
      if (!m.entrants.includes(a) || !m.entrants.includes(b)) continue;
      out.matches++;
      if (m.winnerEntrantId === a || m.winnerEntrantId === b) out.wins[m.winnerEntrantId]!++;
    }
  return out;
}
