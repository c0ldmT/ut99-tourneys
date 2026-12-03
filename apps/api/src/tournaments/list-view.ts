import type { BracketState } from '@tourney/bracket';
import {
  entrantUserIds,
  udtEntrantId,
  type Entrant,
  type TournamentProjection,
} from '@tourney/protocol';

/**
 * What the start page shows about a tournament beyond its row (decision 426): the round of a
 * match being played, the viewer's own match ("for you"), and the final with the viewer's place
 * once it is over. Pure functions over the projection.
 */

/** A match's place in the bracket (the kicker of a live tile): none for fixtures and free for alls. */
export interface RoundTag {
  side: 'W' | 'L' | 'GF';
  round: number;
  stage: 'semifinal' | 'final' | 'lbFinal' | 'grandFinal' | 'grandFinalReset' | null;
  double: boolean;
  /** Matches of the round on its side: the web names the round by it (quarter final …). */
  of: number;
}

/** The viewer's match in a tournament not over yet. */
export interface MyMatch {
  matchId: string;
  /** live: being played; next: both known, not started; waiting: the opponent is not known yet. */
  state: 'live' | 'next' | 'waiting';
  opponent: string | null;
  round: RoundTag | null;
  bestOf: number;
}

/** The final of a finished tournament (or the only match of a league game or challenge). */
export interface FinalView {
  matchId: string;
  ids: [string, string];
  names: [string, string];
  /** Series wins (best of n > 1), else the game's score; null for a forfeit or a simulation. */
  score: [number, number] | null;
}

export function roundTag(b: BracketState | undefined, matchId: string): RoundTag | null {
  const m = b?.byId[matchId];
  if (!b || !m) return null;
  const f = b.definition.format;
  if (f === 'fixtures' || f === 'ffa') return null;
  return {
    side: m.side,
    round: m.round,
    stage: m.stage,
    double: f === 'double',
    of: b.matches.filter((x) => x.side === m.side && x.round === m.round).length,
  };
}

/** The viewer's entrant ids: the player, a team they are in, their Dream Team lineup. */
export function myEntrantIds(entrants: Record<string, Entrant>, userId: string): string[] {
  const udt = udtEntrantId(userId);
  return Object.values(entrants)
    .filter((e) => e.id === udt || entrantUserIds(e).includes(userId))
    .map((e) => e.id);
}

const nameOf = (p: TournamentProjection, id: string | null) =>
  id ? (p.entrants[id]?.displayName ?? id) : null;

/**
 * The viewer's match: the one being played, else the next one with both entrants, else the one
 * waiting for an opponent. Null when the viewer does not play or is out.
 */
export function myMatch(p: TournamentProjection, userId: string): MyMatch | null {
  const b = p.bracket;
  if (!b) return null;
  const mine = new Set(myEntrantIds(p.entrants, userId));
  if (!mine.size) return null;
  const has = (ids: readonly (string | null)[]) => ids.some((id) => !!id && mine.has(id));
  const pick = (matchId: string, state: MyMatch['state']): MyMatch => {
    const m = b.byId[matchId]!;
    const other = m.entrants.find((id) => !!id && !mine.has(id)) ?? null;
    return {
      matchId,
      state,
      opponent: nameOf(p, other),
      round: roundTag(b, matchId),
      bestOf: m.bestOf,
    };
  };
  const live = Object.values(p.liveMatches).find((m) => has(m.entrants));
  if (live && b.byId[live.matchId]) return pick(live.matchId, 'live');
  // A free for all has no opponent: only its live game counts.
  if (b.definition.format === 'ffa') return null;
  const next = b.matches.find((m) => m.status === 'ready' && has(m.entrants));
  if (next) return pick(next.id, 'next');
  const waiting = b.matches.find((m) => m.status === 'waiting' && has(m.entrants));
  return waiting ? pick(waiting.id, 'waiting') : null;
}

/** The final: the champion's last match (fixtures: the last match played). */
export function finalOf(p: TournamentProjection): FinalView | null {
  const b = p.bracket;
  if (!b || b.definition.format === 'ffa') return null;
  const champ = p.championId;
  const r = [...p.results]
    .reverse()
    .find((x) => (champ ? x.entrants.includes(champ) : true) && b.byId[x.matchId]);
  if (!r) return null;
  const [a, c] = r.entrants;
  let score: [number, number] | null = null;
  const games = r.games ?? [];
  if (r.outcome === 'played' || r.outcome === 'override') {
    if ((b.byId[r.matchId]?.bestOf ?? 1) > 1) {
      const wins = (id: string) => games.filter((g) => g.winnerId === id).length;
      if (games.length) score = [wins(a), wins(c)];
    } else if (games.length === 1) {
      score = [games[0]!.scores[a] ?? 0, games[0]!.scores[c] ?? 0];
    }
  }
  return { matchId: r.matchId, ids: [a, c], names: [nameOf(p, a)!, nameOf(p, c)!], score };
}

/** The viewer's final place (null: not in it, or still in). */
export function myPlace(p: TournamentProjection, userId: string): number | null {
  const b = p.bracket;
  if (!b) return null;
  const mine = new Set(myEntrantIds(p.entrants, userId));
  const places = b.standings
    .filter((s) => mine.has(s.entrantId) && s.placement !== null)
    .map((s) => s.placement!);
  return places.length ? Math.min(...places) : null;
}
