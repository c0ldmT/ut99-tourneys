import type { BracketState, MatchState } from '@tourney/bracket';
import type { RoundRef } from '../core/match-path';
import { raceTime } from '../core/race';

/**
 * The bracket as a grid (decision 432): columns are rounds, rows come from the matches feeding a
 * match. Pure and without measuring - the page draws it with a CSS grid, so a match card may be
 * as high as its names need.
 */

/** How a match's line leaves towards the match it feeds: the upper or lower of two, or alone. */
export type Join = 'top' | 'bottom' | 'straight';

/** One round of a side. */
export interface GridColumn {
  /** "W2", "L3", "GF1": stable per round. */
  key: string;
  ref: RoundRef;
  bestOf: number;
  matches: MatchState[];
}

export interface GridCell {
  match: MatchState;
  /** 1-based column and first row, and how many rows the match spans. */
  col: number;
  row: number;
  span: number;
  /** A match shown feeds it (the line coming in). */
  fed: boolean;
  /** Its line to the match it feeds (null: the last column, or its next match is elsewhere). */
  out: Join | null;
}

export interface BracketGrid {
  columns: GridColumn[];
  cells: GridCell[];
  rows: number;
}

/**
 * The rounds of a side, in order. The winners' side ends with the grand final; its decider
 * (reset) only once it is played - an empty box that may never be needed says nothing.
 */
export function sideColumns(b: BracketState, side: 'W' | 'L'): GridColumn[] {
  const double = b.definition.format === 'double';
  const out: GridColumn[] = [];
  const add = (matches: MatchState[]) => {
    const m = matches[0];
    if (!m) return;
    out.push({
      key: `${m.side}${m.round}`,
      ref: { side: m.side, round: m.round, stage: m.stage, double, of: matches.length },
      bestOf: m.bestOf,
      matches,
    });
  };
  const own = b.matches.filter((m) => m.side === side);
  const rounds = own.reduce((n, m) => Math.max(n, m.round), 0);
  for (let r = 1; r <= rounds; r++)
    add(own.filter((m) => m.round === r).sort((x, y) => x.index - y.index));
  if (side === 'W')
    for (const g of b.matches.filter((m) => m.side === 'GF').sort((x, y) => x.round - y.round))
      if (g.status !== 'void' && (g.round === 1 || g.entrants.some(Boolean))) add([g]);
  return out;
}

/**
 * Places the matches of the columns from `from` on: a match fed by matches shown spans their
 * rows (and so sits at their middle), every other match takes the next free row. Leaving the
 * first rounds out (`from`, the round tabs on a phone) packs the first round shown without gaps.
 */
export function bracketGrid(all: readonly GridColumn[], from = 0): BracketGrid {
  const columns = all.slice(Math.max(0, Math.min(from, all.length - 1)));
  const pos = new Map<string, GridCell>();
  const cells: GridCell[] = [];
  let rows = 1;
  columns.forEach((c, ci) => {
    let next = 1;
    for (const match of c.matches) {
      const feeders = match.sources
        .map((s) => (s.kind === 'winner' ? pos.get(s.matchId) : undefined))
        .filter((f): f is GridCell => !!f);
      const row = feeders.length ? Math.min(...feeders.map((f) => f.row)) : next;
      const end = feeders.length ? Math.max(...feeders.map((f) => f.row + f.span)) : row + 1;
      const cell: GridCell = {
        match,
        col: ci + 1,
        row,
        span: end - row,
        fed: feeders.length > 0,
        out: null,
      };
      feeders
        .sort((x, y) => x.row - y.row)
        .forEach(
          (f, i) => (f.out = feeders.length === 1 ? 'straight' : i === 0 ? 'top' : 'bottom'),
        );
      pos.set(match.id, cell);
      cells.push(cell);
      next = end;
      rows = Math.max(rows, end - 1);
    }
  });
  return { columns, cells, rows };
}

/**
 * The column a phone starts with: the round of the viewer's open match, else the first round
 * with a match still to play, else (all played) the last two rounds.
 */
export function startColumn(columns: readonly GridColumn[], myEntrantId?: string | null): number {
  const open = (m: MatchState) => m.status !== 'completed' && m.status !== 'void';
  const mine = myEntrantId
    ? columns.findIndex((c) => c.matches.some((m) => open(m) && m.entrants.includes(myEntrantId)))
    : -1;
  if (mine >= 0) return mine;
  const next = columns.findIndex((c) => c.matches.some(open));
  return next >= 0 ? next : Math.max(0, columns.length - 2);
}

/** Who takes an open place: the winner or the loser of an earlier match (null: a seeded slot). */
export function slotSource(
  b: BracketState,
  m: MatchState,
  slot: 0 | 1,
): { role: 'winner' | 'loser'; match: MatchState } | null {
  const s = m.sources[slot];
  if (!s || s.kind === 'slot') return null;
  const match = b.byId[s.matchId];
  return match ? { role: s.kind, match } : null;
}

/** Two letters for a name's face: the first letters of its first two words, else its first two. */
export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .split(' ')
    .filter(Boolean);
  const two = words.length > 1 ? words[0]![0]! + words[1]![0]! : (words[0] ?? name).slice(0, 2);
  return two.toUpperCase();
}

/** What a match box shows next to each name: frags for a single game, games won in a series. */
export function matchScore(
  m: MatchState,
  /** Finished games of this match so far (projection.games[m.id]). */
  played: readonly { winnerId: string; scores: Record<string, number> }[],
  live?: {
    matchId: string;
    scores?: Record<string, number>;
    race?: { runner: string; timeMs: number; penaltyMs: number };
  } | null,
  /** Monster Hunt: game scores are final times in ms. */
  race = false,
  /** Monster Hunt: finished runs of the game in progress (only for the current match). */
  runs: readonly { entrantId: string; timeMs: number; penaltyMs: number }[] = [],
): [string, string] {
  const [a, b] = m.entrants;
  if (!a || !b) return ['', ''];
  const games = m.result?.games?.length ? m.result.games : played;
  const wins = (id: string) => games.filter((g) => g.winnerId === id).length;
  if (race) {
    const open = m.status !== 'completed';
    const r = open && live && live.matchId === m.id ? live.race : undefined;
    const done = open ? runs : [];
    if (r || done.length) {
      // A finished run shows its final time right away; the running team shows its live time.
      const t = (id: string) => {
        const run = done.find((x) => x.entrantId === id);
        if (run) return raceTime(run.timeMs + run.penaltyMs);
        return r && id === r.runner ? `▶ ${raceTime(r.timeMs + r.penaltyMs)}` : '';
      };
      return m.bestOf > 1 ? [`${wins(a)} ${t(a)}`, `${wins(b)} ${t(b)}`] : [t(a), t(b)];
    }
    if (m.bestOf === 1 && games.length === 1) {
      const g = games[0]!;
      const t = (id: string) => (g.scores[id] === undefined ? '' : raceTime(g.scores[id]!));
      return [t(a), t(b)];
    }
  }
  const running = live && live.matchId === m.id && live.scores && m.status !== 'completed';
  if (running) {
    const la = live.scores![a] ?? 0;
    const lb = live.scores![b] ?? 0;
    return m.bestOf > 1 ? [`${wins(a)} (${la})`, `${wins(b)} (${lb})`] : [String(la), String(lb)];
  }
  if (m.result?.outcome === 'forfeit' && !games.length) {
    return m.result.winnerId === a ? ['W', 'FF'] : ['FF', 'W'];
  }
  if (m.bestOf === 1 && games.length === 1) {
    const g = games[0]!;
    return [String(g.scores[a] ?? ''), String(g.scores[b] ?? '')];
  }
  if (games.length) return [String(wins(a)), String(wins(b))];
  if (m.result) return m.result.winnerId === a ? ['1', '0'] : ['0', '1'];
  return ['', ''];
}
