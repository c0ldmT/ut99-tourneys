/**
 * Places in a Dream Team cup when more managers enter than it has room for (decision 392).
 *
 * Entering means "my team wants to play"; the places are given at the draw. Every draw gives
 * each human entry that can play a fair share of the places (places / such entries, at most 1).
 * Over a season a manager has played some cups and has a fair share (the sum of the shares); the
 * one furthest behind it (played - fair, smallest first) comes first, a tie goes by the cup's
 * lot. Nothing depends on how many managers there are: a manager who founds a team late starts
 * at 0 and 0 (neither in front nor behind), one who enters only now and then gets a share only
 * for those cups. With no more entries than places every share is 1 and nobody's standing moves.
 */

/** A human entry at a draw with its season standing. */
export interface DrawEntry {
  userId: string;
  /** Cups of the season the manager played (drawn into). */
  played: number;
  /** The sum of the fair shares of those draws the manager could play in. */
  fair: number;
}

/** Equal within float noise (shares like 8/9 add up). */
const EPS = 1e-9;

/** The fair share of one draw for each human entry that can play: places / entries, at most 1. */
export function shareOf(places: number, entries: number): number {
  if (entries <= 0 || places <= 0) return 0;
  return Math.min(1, places / entries);
}

/**
 * The cup's lot for a manager: a number in [0, 1), the same for the same cup and manager (so a
 * page can show the standing now), different from cup to cup. FNV-1a with a final mix.
 */
export function lotOf(tournamentId: string, userId: string): number {
  const s = `${tournamentId}|${userId}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** The order of a draw: furthest behind the fair share first, then the cup's lot. */
export function drawOrder<T extends DrawEntry>(entries: readonly T[], tournamentId: string): T[] {
  return entries
    .map((e) => ({ e, gap: e.played - e.fair, lot: lotOf(tournamentId, e.userId) }))
    .sort((a, b) => (Math.abs(a.gap - b.gap) > EPS ? a.gap - b.gap : a.lot - b.lot))
    .map((x) => x.e);
}
