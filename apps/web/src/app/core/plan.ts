import type { I18n } from './i18n';
import type { PlanBlock, PlanConflict, PlanDay, PlanKind, PlanSource } from './types';

/**
 * The resource plan (decision 408), pure helpers of the page: layers, lengths, positions on a
 * day's time axis and the ISO week number.
 */

/** Filter layers of the plan: series by kind, single tournaments apart. */
export type PlanLayer = 'tournament' | 'cup' | 'league' | 'challenge' | 'brawl' | 'single';
export const PLAN_LAYERS: PlanLayer[] = [
  'tournament',
  'cup',
  'league',
  'challenge',
  'brawl',
  'single',
];

export function layerOf(b: { source: PlanSource; kind: PlanKind }): PlanLayer {
  return b.source === 'single' ? 'single' : b.kind;
}

/** "45 min", "1 h 35", "2 h". */
export function durText(ms: number, i18n: I18n): string {
  const m = Math.max(0, Math.round(ms / 60_000));
  if (m < 60) return i18n.t('plan.dur.m', { m });
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r
    ? i18n.t('plan.dur.hm', { h, m: String(r).padStart(2, '0') })
    : i18n.t('plan.dur.h', { h });
}

/** "20:00" in the plan's time zone. */
export function timeText(ms: number, i18n: I18n, timeZone: string): string {
  return i18n.when(new Date(ms).toISOString(), 'time', timeZone);
}

/** "20:00" of minutes after midnight (the windows free every week). */
export function minutesText(min: number): string {
  const h = Math.floor(min / 60);
  return `${String(h).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/** Position on the axis of a day from hour `fromHour` to its end, in percent (clamped). */
export function axisPct(ms: number, day: Pick<PlanDay, 'start' | 'end'>, fromHour: number) {
  const from = day.start + fromHour * 3_600_000;
  return Math.min(100, Math.max(0, ((ms - from) / (day.end - from)) * 100));
}

/** The title of a block: league blocks by kind, the rest by name. */
export function planTitle(b: Pick<PlanBlock | PlanConflict, 'source' | 'title'>, i18n: I18n) {
  return b.source === 'league' ? i18n.t(`plan.league.${b.title}`) : b.title;
}

/** ISO week number of a date (YYYY-MM-DD). */
export function isoWeekNo(date: string): number {
  const d = new Date(`${date}T12:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const firstThursday = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  const fd = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - fd + 3);
  return 1 + Math.round((d.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

/** A date plus days (YYYY-MM-DD). */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}
