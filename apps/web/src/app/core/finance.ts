import type { UdtLedgerEntry } from './types';

/** The bookings of one day (newest day first), with what came in and went out. */
export interface LedgerDay {
  /** Local day, "2026-12-14". */
  day: string;
  /** The first booking's time (for the day's label). */
  at: string;
  sum: number;
  entries: UdtLedgerEntry[];
}

export type LedgerFilter = 'all' | 'in' | 'out';

const pad = (n: number) => String(n).padStart(2, '0');

/** The viewer's local day of a time stamp. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The ledger by day (decision 441): bookings in their order (newest first), grouped by the
 * viewer's local day, each day with its sum. The filter keeps what came in or what went out.
 */
export function ledgerDays(
  entries: readonly UdtLedgerEntry[],
  filter: LedgerFilter = 'all',
): LedgerDay[] {
  const days: LedgerDay[] = [];
  for (const e of entries) {
    if ((filter === 'in' && e.amount <= 0) || (filter === 'out' && e.amount >= 0)) continue;
    const day = localDay(e.at);
    let last = days[days.length - 1];
    if (!last || last.day !== day) days.push((last = { day, at: e.at, sum: 0, entries: [] }));
    last.sum += e.amount;
    last.entries.push(e);
  }
  return days;
}
