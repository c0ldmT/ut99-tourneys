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

/** What names a round: its side, its number, its stage and how many matches it has. */
export interface RoundRef {
  side: 'W' | 'L' | 'GF';
  round: number;
  stage: MatchState['stage'];
  /** Double elimination (single elimination has one side only). */
  double: boolean;
  /** Matches of the round on its side; unknown: the stage alone names it. */
  of?: number;
}

/** A round's size where it is not given: the bracket names its last two rounds as stages. */
function roundSize(r: RoundRef): number {
  return r.of ?? (r.stage === 'final' ? 1 : r.stage === 'semifinal' ? 2 : 0);
}

/**
 * i18n key and parameters of a round (decision 432): the winners' side by its size (final, semi
 * final, quarter final, round of 16, else its number), the losers' side as "losers round n", the
 * grand final and its decider. One function for the bracket, the match page and the start page.
 */
export function roundName(r: RoundRef): { key: string; params?: Record<string, number> } {
  if (r.side === 'GF') return { key: `match.stage.${r.stage ?? 'grandFinal'}` };
  if (r.side === 'L')
    return r.stage === 'lbFinal'
      ? { key: 'match.stage.lbFinal' }
      : { key: 'match.stage.lbRound', params: { n: r.round } };
  switch (roundSize(r)) {
    case 1:
      return { key: r.double ? 'match.stage.wbFinal' : 'match.stage.final' };
    case 2:
      return { key: 'match.stage.semifinal' };
    case 4:
      return { key: 'match.stage.quarterfinal' };
    case 8:
      return { key: 'match.stage.round16' };
    default:
      return { key: 'match.round', params: { n: r.round } };
  }
}

/**
 * i18n key of the side, said apart only where the round's name does not carry it: the winners'
 * rounds of a double elimination before its final.
 */
export function roundSide(r: RoundRef): string | null {
  return r.double && r.side === 'W' && roundSize(r) !== 1 ? 'bracket.winners' : null;
}

/** The round of a match of a bracket (null: fixtures and free for alls have none). */
export function roundRef(b: BracketState, matchId: string): RoundRef | null {
  const m = b.byId[matchId];
  const f = b.definition.format;
  if (!m || f === 'fixtures' || f === 'ffa') return null;
  return {
    side: m.side,
    round: m.round,
    stage: m.stage,
    double: f === 'double',
    of: b.matches.filter((x) => x.side === m.side && x.round === m.round).length,
  };
}

/** i18n key and parameters of a match's round. Fixtures (league games, challenges) have none. */
export function roundLabel(
  b: BracketState,
  matchId: string,
): { key: string; params?: Record<string, number> } | null {
  const r = roundRef(b, matchId);
  return r ? roundName(r) : null;
}

/**
 * A match by its round, numbered where the round has several: "Quarter final 2", "Losers round
 * 1, match 2" (decision 432: players read rounds, the technical id is for organizers). Null for
 * fixtures and free for alls.
 */
export function matchLabel(
  b: BracketState,
  matchId: string,
  tr: (key: string, params?: Record<string, string | number>) => string,
): string | null {
  const r = roundRef(b, matchId);
  const m = b.byId[matchId];
  if (!r || !m) return null;
  const name = roundName(r);
  const round = tr(name.key, name.params);
  if ((r.of ?? 1) < 2) return round;
  // A round known by its number only gets the word "match" before the match's number.
  return tr(name.params ? 'bracket.nthMatch' : 'bracket.nth', { round, n: m.index });
}

/** i18n key of a match's side where its round does not name it (see `roundSide`). */
export function sideLabel(b: BracketState, matchId: string): string | null {
  const r = roundRef(b, matchId);
  return r ? roundSide(r) : null;
}
