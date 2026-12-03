import type { BracketState, MatchState } from './types';

/**
 * A match's place in its bracket for the match page (decision 424): where its entrants come
 * from, where its winner and loser go, and how the kicker names it.
 */

/** One source of an open place: the winner or loser of an earlier match. */
export interface PathFrom {
  matchId: string;
  role: 'winner' | 'loser';
  match: MatchState;
}

/** Where the winner and the loser of a match go (null: champion / out). */
export interface PathNext {
  winner: MatchState | null;
  loser: MatchState | null;
  /** The loser's final place once it is out (from the standings). */
  loserPlace: number | null;
}

/** The earlier matches whose winner or loser plays this match. */
export function pathFrom(b: BracketState, matchId: string): PathFrom[] {
  const m = b.byId[matchId];
  if (!m) return [];
  const out: PathFrom[] = [];
  for (const s of m.sources)
    if (s.kind !== 'slot' && b.byId[s.matchId])
      out.push({ matchId: s.matchId, role: s.kind, match: b.byId[s.matchId]! });
  return out;
}

/** The matches that take this match's winner and loser. */
export function pathNext(b: BracketState, matchId: string): PathNext {
  let winner: MatchState | null = null;
  let loser: MatchState | null = null;
  for (const x of b.matches)
    for (const s of x.sources)
      if (s.kind !== 'slot' && s.matchId === matchId) {
        if (s.kind === 'winner' && !winner) winner = x;
        if (s.kind === 'loser' && !loser) loser = x;
      }
  // A grand final reset that is not needed does not count.
  if (winner?.status === 'void') winner = null;
  if (loser?.status === 'void') loser = null;
  const m = b.byId[matchId];
  const place = m?.loserId
    ? (b.standings.find((s) => s.entrantId === m.loserId)?.placement ?? null)
    : null;
  return { winner, loser, loserPlace: loser ? null : place };
}

/**
 * i18n key and parameters of a match's round: the stage (final, semi final, …) where the bracket
 * names one, else the round of its side. Fixtures (league games, challenges) have no round.
 */
export function roundLabel(
  b: BracketState,
  matchId: string,
): { key: string; params?: Record<string, number> } | null {
  const m = b.byId[matchId];
  if (!m || b.definition.format === 'fixtures' || b.definition.format === 'ffa') return null;
  if (m.stage) return { key: `match.stage.${m.stage}` };
  return { key: 'match.round', params: { n: m.round } };
}

/** i18n key of a match's side in a double elimination (single elimination: none). */
export function sideLabel(b: BracketState, matchId: string): string | null {
  const m = b.byId[matchId];
  if (!m || b.definition.format !== 'double') return null;
  return m.side === 'W' ? 'bracket.winners' : m.side === 'L' ? 'bracket.losers' : null;
}
