/**
 * Neuro Brawl (decisions 395-): once a week every Dream Team manager sends one bot into a free
 * for all - deathmatch or last man standing - at a random time of the brawl window. Pure rules:
 * the week's draw (start, size, mode), the limits that make the game last about the target
 * time (calibrated by the games played), the map by its ideal player count and the prizes.
 */

import { lotOf } from './cup-draw.js';

export type BrawlMode = 'dm' | 'lms';

export interface BrawlConfig {
  /** Size of the brawl, drawn every week in [sizeMin, sizeMax] (at most BRAWL_MAX). */
  sizeMin: number;
  sizeMax: number;
  /** Chance of last man standing when the mode is drawn (0..1). */
  lmsWeight: number;
  /** Minutes the game should last; the time limit is a safety net. */
  targetMin: number;
  limitMin: number;
  /** Prizes of places 1-3 as shares of the reference net worth (index × indexRef). */
  prizes: readonly [number, number, number];
  /** The wealth brake: √(reference / own net worth) within [lo, hi]. */
  brake: readonly [number, number];
  /** Less prize per place a manager moved up past filler bots, down to `floor`. */
  stepCut: number;
  floor: number;
}

/** Bots in one game: the mod's statistics slots and UT's bots. */
export const BRAWL_MAX = 32;
export const BRAWL_MIN = 4;

export const DEFAULT_BRAWL: BrawlConfig = {
  sizeMin: 8,
  sizeMax: 16,
  lmsWeight: 0.5,
  targetMin: 40,
  limitMin: 60,
  prizes: [0.4, 0.15, 0.08],
  brake: [0.6, 1.4],
  stepCut: 0.2,
  floor: 0.4,
};

/** A number of [0, 1) fixed by the week and what it is for (start, size, mode, map …). */
export function weekLot(week: string, what: string): number {
  return lotOf(`brawl-${week}`, what);
}

/** ISO week of a calendar day (YYYY-MM-DD): "2026-W49". */
export function isoWeek(day: string): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = (t.getUTCDay() + 6) % 7; // 0 = Monday
  t.setUTCDate(t.getUTCDate() - dow + 3); // the week's Thursday decides the year
  const year = t.getUTCFullYear();
  const first = new Date(Date.UTC(year, 0, 4));
  const firstDow = (first.getUTCDay() + 6) % 7;
  first.setUTCDate(first.getUTCDate() - firstDow + 3);
  const n = 1 + Math.round((t.getTime() - first.getTime()) / (7 * 86_400_000));
  return `${year}-W${String(n).padStart(2, '0')}`;
}

/** The week's size of the brawl in [sizeMin, sizeMax] (clamped to 4..32). */
export function drawSize(week: string, cfg: BrawlConfig = DEFAULT_BRAWL): number {
  const lo = Math.max(BRAWL_MIN, Math.min(cfg.sizeMin, cfg.sizeMax, BRAWL_MAX));
  const hi = Math.min(BRAWL_MAX, Math.max(cfg.sizeMin, cfg.sizeMax, lo));
  return lo + Math.floor(weekLot(week, 'size') * (hi - lo + 1));
}

/** The week's mode: the admin's fixed one, else drawn by `lmsWeight`. */
export function drawMode(
  week: string,
  fixed: BrawlMode | null,
  cfg: BrawlConfig = DEFAULT_BRAWL,
): BrawlMode {
  if (fixed) return fixed;
  return weekLot(week, 'mode') < cfg.lmsWeight ? 'lms' : 'dm';
}

/** One of the candidate starts (sorted ISO times), fixed by the week; null if there is none. */
export function pickStart(week: string, candidates: readonly string[]): string | null {
  if (!candidates.length) return null;
  return candidates[Math.floor(weekLot(week, 'start') * candidates.length)] ?? null;
}

/** What a played brawl measured: deaths per bot and minute with `n` bots. */
export interface BrawlRate {
  n: number;
  rate: number;
}

/** Deaths per bot and minute with `n` bots before any brawl was played (more bots, more fights). */
export const baseRate = (n: number): number => 0.8 + 0.03 * n;

/**
 * The rate to plan with: the base rate times the median of measured / predicted over the last
 * (up to) four brawls, the factor within 0.4..2.5 (one odd game does not throw it off).
 */
export function plannedRate(n: number, played: readonly BrawlRate[]): number {
  const ratios = played
    .slice(-4)
    .filter((p) => p.n >= 2 && p.rate > 0)
    .map((p) => p.rate / baseRate(p.n))
    .sort((a, b) => a - b);
  if (!ratios.length) return round2(baseRate(n));
  const mid = ratios.length >> 1;
  const median = ratios.length % 2 ? ratios[mid]! : (ratios[mid - 1]! + ratios[mid]!) / 2;
  return round2(baseRate(n) * Math.min(2.5, Math.max(0.4, median)));
}

/** Last man standing: everyone loses lives at about the same pace, the game ends near lives / rate. */
export const LMS_FACTOR = 0.8;
/** Deathmatch: the leader kills about 1.3 times as often as the average bot dies. */
export const DM_FACTOR = 1.3;

/**
 * Lives (last man standing) or the frag limit (deathmatch) for `n` bots so the game lasts about
 * `targetMin`; the time limit is `limitMin`.
 */
export function brawlLimits(
  mode: BrawlMode,
  n: number,
  rate: number,
  cfg: Pick<BrawlConfig, 'targetMin' | 'limitMin'> = DEFAULT_BRAWL,
): { lives: number; fragLimit: number; timeLimitMin: number } {
  const per = rate * cfg.targetMin;
  if (mode === 'lms')
    return {
      lives: clampInt(per * LMS_FACTOR, 3, 99),
      fragLimit: 0,
      timeLimitMin: cfg.limitMin,
    };
  return { lives: 0, fragLimit: clampInt(per * DM_FACTOR, 10, 200), timeLimitMin: cfg.limitMin };
}

/** The measured rate of a played brawl: deaths of all bots / bots / minutes. */
export function measuredRate(n: number, deaths: number, minutes: number): number {
  if (n < 2 || minutes <= 0) return 0;
  return round2(deaths / n / minutes);
}

/** UT's IdealPlayerCount ("8-16", "4 - 8", "16", "2 to 4"): [min, max] or null. */
export function idealRange(ideal: string | undefined | null): [number, number] | null {
  const nums = (ideal ?? '').match(/\d+/g)?.map(Number) ?? [];
  if (!nums.length) return null;
  const lo = Math.min(...nums.slice(0, 2));
  const hi = Math.max(...nums.slice(0, 2));
  return lo > 0 ? [lo, hi] : null;
}

/**
 * The map for `n` bots: among the maps whose ideal player count holds `n` (else those with the
 * largest upper bound, else all) one not played lately, fixed by the week.
 */
export function pickMap(
  week: string,
  n: number,
  maps: readonly { id: string; ideal?: string | null }[],
  recent: readonly string[] = [],
): string | null {
  if (!maps.length) return null;
  const ranged = maps.map((m) => ({ id: m.id, r: idealRange(m.ideal) }));
  let fit = ranged.filter((m) => m.r && m.r[0] <= n && n <= m.r[1]);
  if (!fit.length) {
    const top = Math.max(0, ...ranged.map((m) => m.r?.[1] ?? 0));
    fit = top > 0 ? ranged.filter((m) => (m.r?.[1] ?? 0) === top) : ranged;
  }
  const old = new Set(recent.map((r) => r.toLowerCase()));
  const fresh = fit.filter((m) => !old.has(m.id.toLowerCase()));
  const pool = (fresh.length ? fresh : fit).map((m) => m.id).sort();
  return pool[Math.floor(weekLot(week, 'map') * pool.length)] ?? null;
}

/** A place of the final standing: a manager's bot, or a filler bot (`userId` null). */
export interface BrawlPlace {
  place: number;
  userId: string | null;
}

export interface BrawlPrize {
  userId: string;
  place: number;
  /** The prize rank among managers (1-3). */
  rank: number;
  /** Places moved up past filler bots. */
  steps: number;
  brake: number;
  amount: number;
}

/** The wealth brake of a manager: √(reference / net worth) within the config's bounds. */
export function wealthBrake(reference: number, worth: number, cfg = DEFAULT_BRAWL): number {
  const [lo, hi] = cfg.brake;
  if (!(worth > 0)) return hi;
  return round2(Math.min(hi, Math.max(lo, Math.sqrt(reference / worth))));
}

/**
 * Prizes of the three best managers (filler bots win nothing). The base is a share of the
 * reference net worth (index × indexRef, so it follows the economy fully), times the wealth
 * brake; a manager who moved up past filler bots gets `stepCut` less per place (not below
 * `floor`). Amounts are whole Neuro.
 */
export function brawlPrizes(
  standing: readonly BrawlPlace[],
  reference: number,
  worthOf: (userId: string) => number,
  cfg: BrawlConfig = DEFAULT_BRAWL,
): BrawlPrize[] {
  const managers = [...standing]
    .filter((p): p is BrawlPlace & { userId: string } => p.userId !== null)
    .sort((a, b) => a.place - b.place)
    .slice(0, cfg.prizes.length);
  return managers.map((p, i) => {
    const rank = i + 1;
    const steps = Math.max(0, p.place - rank);
    const brake = wealthBrake(reference, worthOf(p.userId), cfg);
    const cut = Math.max(cfg.floor, 1 - cfg.stepCut * steps);
    return {
      userId: p.userId,
      place: p.place,
      rank,
      steps,
      brake,
      amount: Math.round(reference * cfg.prizes[i]! * brake * cut),
    };
  });
}

/** What the page shows before the game: the base prize of each rank (brake 1). */
export function basePrizes(reference: number, cfg: BrawlConfig = DEFAULT_BRAWL): number[] {
  return cfg.prizes.map((s) => Math.round(reference * s));
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const clampInt = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));
