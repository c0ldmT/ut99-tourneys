/**
 * How long things really take (decision 408), pure: a tournament's run from its event log
 * (start to end, pauses left out), the games and the breaks between them, and a forecast of a
 * format from the measured game length per mode.
 */

/** The events that matter, with their time. */
export interface TimedEvent {
  type: string;
  at: number;
  matchId?: string;
  game?: number;
}

export interface Run {
  /** `tournament.started` (null: never started). */
  start: number | null;
  /** Finished or aborted (null: still running). */
  end: number | null;
  finished: boolean;
  /** Time paused between start and end. */
  pausedMs: number;
  /** Playing time: end - start - pauses (null without both). */
  ms: number | null;
}

export function runOf(events: TimedEvent[]): Run {
  let start: number | null = null;
  let end: number | null = null;
  let finished = false;
  let pausedMs = 0;
  let pausedAt: number | null = null;
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    if (e.type === 'tournament.started' && start === null) start = e.at;
    else if (e.type === 'tournament.paused' && pausedAt === null) pausedAt = e.at;
    else if (e.type === 'tournament.resumed' && pausedAt !== null) {
      pausedMs += e.at - pausedAt;
      pausedAt = null;
    } else if (e.type === 'tournament.finished' || e.type === 'tournament.aborted') {
      end = e.at;
      finished = e.type === 'tournament.finished';
    }
  }
  if (pausedAt !== null && end !== null) pausedMs += end - pausedAt;
  const ms = start !== null && end !== null ? Math.max(0, end - start - pausedMs) : null;
  return { start, end, finished, pausedMs, ms };
}

/**
 * The games of a tournament played on one server: each game from its first `match.started` to
 * its `match.gameFinished`, and the breaks from a game's end to the next game's start (map
 * change, next match called; pauses of the tournament and breaks over 15 minutes are left out).
 */
export function gamesOf(events: TimedEvent[]): { games: number[]; breaks: number[] } {
  const started = new Map<string, number>();
  const games: number[] = [];
  const breaks: number[] = [];
  let lastEnd: number | null = null;
  let paused = false;
  for (const e of [...events].sort((a, b) => a.at - b.at)) {
    if (e.type === 'tournament.paused') paused = true;
    else if (e.type === 'tournament.resumed') {
      paused = false;
      lastEnd = null;
    } else if (e.type === 'match.started' && e.matchId) {
      const k = `${e.matchId}:${e.game ?? 1}`;
      if (!started.has(k)) {
        started.set(k, e.at);
        if (lastEnd !== null && !paused && e.at - lastEnd <= BREAK_MAX_MS)
          breaks.push(e.at - lastEnd);
        lastEnd = null;
      }
    } else if (e.type === 'match.gameFinished' && e.matchId) {
      const s = started.get(`${e.matchId}:${e.game ?? 1}`);
      if (s !== undefined && e.at > s) games.push(e.at - s);
      lastEnd = e.at;
    }
  }
  return { games, breaks };
}

const BREAK_MAX_MS = 15 * 60_000;

/** Matches of a format (as the server calendar counts them). */
export function matchesOf(format: string, size: number): number {
  if (format === 'ffa') return 1;
  if (format === 'fixtures') return size / 2;
  if (format === 'double') return 2 * size - 1;
  return size - 1;
}

/** Games a match of best of n has on average (1 → 1, 3 → 2.5, 5 → 4). */
export function gamesPerMatch(bestOf: number): number {
  const b = Math.max(1, bestOf);
  return (b + 1) / 2 + (b - 1) / 4;
}

/**
 * Forecast of a tournament's playing time from the measured game and break of its mode: every
 * game of every match one after another, with extra servers the matches of a round shared.
 */
export function forecastMs(
  s: { format: string; size: number; bestOf: number; parallel: number },
  game: { gameMs: number; breakMs: number },
): number {
  const matches = matchesOf(s.format, s.size);
  const games = matches * gamesPerMatch(s.bestOf);
  const lanes = Math.max(1, Math.min(s.parallel, Math.floor(s.size / 2)));
  const serial = games * game.gameMs + Math.max(0, games - 1) * game.breakMs;
  // Later rounds have fewer matches than servers: count half of the gain.
  return lanes > 1 ? serial / (1 + (lanes - 1) / 2) : serial;
}
