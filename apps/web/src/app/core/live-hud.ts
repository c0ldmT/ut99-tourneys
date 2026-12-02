import type { KillFeedEntry } from './types';

/**
 * What the live map shows over the picture (decision 415), from the game's feed: the standing at
 * the moment the map plays, the last kills, UT's announcements (first blood, head shots, multi
 * kills, sprees, a bot out of a last man standing), and for the views of decision 420 what each
 * bot is up to and its traits. Live the entries play on the bridge's clock like the positions (a
 * human in the game holds both back), in a replay on the seconds of the game. Pure.
 */

export type FeedEntry = Omit<KillFeedEntry, 'tournamentId' | 'matchId' | 'game'>;

/** UT's spree messages by kills in a row, multi kills by kills in a short time. */
export const SPREES: Readonly<Record<number, string>> = {
  5: 'Killing Spree',
  10: 'Rampage',
  15: 'Dominating',
  20: 'Unstoppable',
  25: 'Godlike',
};
export const MULTIS: Readonly<Record<number, string>> = {
  2: 'Double Kill',
  3: 'Multi Kill',
  4: 'Ultra Kill',
};

/** A multi kill's UT name ('' for none). */
export const multiName = (n: number): string => (n >= 5 ? 'Monster Kill' : (MULTIS[n] ?? ''));

/** How long an announcement stays (ms) and how long a kill stays in the picture's feed. */
export const CALL_MS = 2200;
export const FEED_MS = 7000;

const kindOf = (e: FeedEntry) => e.kind ?? (e.chat ? 'chat' : 'kill');

/** An entry's time on the timeline the map plays (ms): live the bridge's, else the game's. */
export const feedTime = (e: FeedEntry, live: boolean): number =>
  live ? e.at : (e.sec ?? 0) * 1000;

/**
 * The game's feed on the map's timeline: kills, bots out, items, thoughts and trait episodes,
 * sorted by time (the HUD looks back from the time the map plays).
 */
export class FeedClock {
  readonly entries: { t: number; e: FeedEntry }[];
  constructor(feed: readonly FeedEntry[], live: boolean) {
    this.entries = feed
      .filter((e) => kindOf(e) !== 'chat')
      .map((e) => ({ t: feedTime(e, live), e }))
      .sort((a, b) => a.t - b.t);
  }

  /** Entries up to `t` (ms, inclusive). */
  upTo(t: number): { t: number; e: FeedEntry }[] {
    let lo = 0;
    let hi = this.entries.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.entries[mid]!.t <= t) lo = mid + 1;
      else hi = mid;
    }
    return this.entries.slice(0, lo);
  }
}

/** The last kills (and bots out) up to `t`, oldest first, at most `n`, none older than FEED_MS. */
export function recentKills(seen: readonly { t: number; e: FeedEntry }[], t: number, n = 4) {
  const out: { t: number; e: FeedEntry }[] = [];
  for (let i = seen.length - 1; i >= 0 && out.length < n; i--) {
    const x = seen[i]!;
    if (t - x.t > FEED_MS) break;
    const k = kindOf(x.e);
    if (k === 'kill' || k === 'out') out.unshift(x);
  }
  return out;
}

export interface Call {
  /** Changes with every new announcement. */
  key: string;
  /** UT's words (English, as UT announces them), or a key of the dictionary (`i18n`). */
  text: string;
  i18n?: { key: string; params: Record<string, string | number> };
  who: string;
  side: string | null;
  at: number;
}

/**
 * The announcement playing at `t` (the newest of the last CALL_MS), objectives of a Monster Hunt
 * too (`objectives`: when each was done, ms on the timeline, and how many there are).
 */
export function callAt(
  seen: readonly { t: number; e: FeedEntry }[],
  t: number,
  objectives: readonly number[] = [],
  ofObjectives = 0,
): Call | null {
  let best: Call | null = null;
  for (let i = seen.length - 1; i >= 0; i--) {
    const { t: at, e } = seen[i]!;
    if (t - at > CALL_MS) break;
    const k = kindOf(e);
    let text = '';
    let i18n: Call['i18n'];
    if (k === 'out' && e.place) i18n = { key: 'lmap.call.out', params: { n: e.place } };
    else if (k === 'kill' && !e.suicide) {
      text =
        multiName(e.multi) ||
        SPREES[e.spree] ||
        (e.firstBlood ? 'First Blood' : '') ||
        (e.headshot ? 'Head Shot' : '');
    }
    if (!text && !i18n) continue;
    best = {
      key: `${at}|${e.killer}|${text || i18n!.key}`,
      text,
      ...(i18n ? { i18n } : {}),
      who: e.killer,
      side: e.killerSide,
      at,
    };
    break;
  }
  objectives.forEach((at, i) => {
    if (at > t || t - at > CALL_MS || (best && best.at > at)) return;
    best = {
      key: `obj${i}`,
      text: '',
      i18n: { key: 'lmap.call.objective', params: { n: i + 1, of: ofObjectives } },
      who: '',
      side: null,
      at,
    };
  });
  return best;
}

/**
 * Score of a side up to `t` as UT counts it: its kills of others, less its suicides and team
 * kills (Monster Hunt: monsters killed).
 */
export function sideScore(seen: readonly { t: number; e: FeedEntry }[], side: string): number {
  let n = 0;
  for (const { e } of seen) {
    if (kindOf(e) !== 'kill') continue;
    if (e.suicide) {
      if (e.victimSide === side) n--;
    } else if (e.killerSide === side) n += e.teamKill ? -1 : 1;
  }
  return n;
}

/** Kills of each player up to `t` (by name, lower case), suicides taken off. */
export function killsByName(seen: readonly { t: number; e: FeedEntry }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { e } of seen) {
    if (kindOf(e) !== 'kill') continue;
    const k = (e.suicide ? e.victim : e.killer).toLowerCase();
    if (!k) continue;
    out.set(k, (out.get(k) ?? 0) + (e.suicide || e.teamKill ? -1 : 1));
  }
  return out;
}

/** Deaths of players (not monsters) of a side up to `t` (Monster Hunt). */
export function deathsOf(seen: readonly { t: number; e: FeedEntry }[], side: string): number {
  let n = 0;
  for (const { e } of seen) if (kindOf(e) === 'kill' && e.victimSide === side) n++;
  return n;
}

/** Bots out of a last man standing up to `t`. */
export function outCount(seen: readonly { t: number; e: FeedEntry }[]): number {
  let n = 0;
  for (const { e } of seen) if (kindOf(e) === 'out') n++;
  return n;
}

/** What each bot is up to at `t` (decision 420): its newest thought, by name in lower case. */
export function thoughtsAt(
  seen: readonly { t: number; e: FeedEntry }[],
): Map<string, { state: string; target: string }> {
  const out = new Map<string, { state: string; target: string }>();
  for (const { e } of seen)
    if (kindOf(e) === 'thought' && e.thought)
      out.set(e.killer.toLowerCase(), { state: e.thought.state, target: e.thought.target });
    else if (kindOf(e) === 'kill' && !e.suicide)
      // a bot that died thinks again after its respawn
      out.delete(e.victim.toLowerCase());
  return out;
}

/**
 * Trait episodes playing at `t` (decision 420) from a replay's feed: an entry comes when an
 * episode ended and says how long it lasted. Live the state names the traits active now.
 */
export function traitsAt(
  all: readonly { t: number; e: FeedEntry }[],
  t: number,
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const { t: end, e } of all) {
    if (kindOf(e) !== 'trait' || !e.trait) continue;
    const from = end - e.trait.dur * 1000;
    if (t < from || t > end) continue;
    const k = e.killer.toLowerCase();
    out.set(k, [...(out.get(k) ?? []), e.trait.code]);
  }
  return out;
}
