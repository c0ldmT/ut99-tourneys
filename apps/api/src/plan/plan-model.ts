/**
 * The resource plan (decision 408), pure: what runs on which game server when - the planned
 * starts of the series, single tournaments, the league evenings, booked challenges and the
 * Neuro Brawl - placed on the servers the way the website will place them (automatic
 * tournaments take the first free server of the pool, the preferred one first; extra servers of
 * parallel tournaments count as planned too), with the conflicts, the free gaps and the free
 * servers per quarter of an hour.
 */

const MIN = 60_000;
/** Raster of gaps and capacity. */
export const SLOT_MS = 15 * MIN;
/** Gaps shorter than this are no gaps. */
export const GAP_MIN_MS = 30 * MIN;
/** Windows free in every week of the outlook from this length on. */
export const REGULAR_MIN_MS = 60 * MIN;

export interface PlanServer {
  id: string;
  name: string;
  /** In the pool: automatic tournaments may take it. */
  pool: boolean;
  online: boolean;
}

export type PlanKind = 'tournament' | 'cup' | 'league' | 'challenge' | 'brawl';
export type PlanSource = 'series' | 'single' | 'league' | 'challenge' | 'brawl';
export type PlanState = 'projected' | 'planned' | 'live' | 'done';

/** Where an item runs: one server, the pool (a preferred server first) or every listed server. */
export type PlanPlace = { fixed: string } | { auto: string | null } | { all: string[] };

export interface PlanItem {
  /** Unique in the plan ("sr:<series>:<start>", "t:<id>", "lg:<day>" ...). */
  key: string;
  source: PlanSource;
  kind: PlanKind;
  title: string;
  /** Series, tournament, challenge or brawl id. */
  ref: string | null;
  start: number;
  /** Planned length: measured average (or the estimate without enough data). */
  avgMs: number;
  /** Safe length: 9 of 10 were done by then; gaps and conflicts count with it. */
  safeMs: number;
  estimated: boolean;
  state: PlanState;
  place: PlanPlace;
  /** Extra servers it wants (parallel matches: parallel - 1); they count as planned. */
  extra: number;
  /** Extra servers it plays on now (a running tournament's lanes). */
  alsoOn?: string[];
  link: string | null;
  meta?: Record<string, unknown>;
}

export interface PlanBlock {
  key: string;
  source: PlanSource;
  kind: PlanKind;
  title: string;
  ref: string | null;
  link: string | null;
  meta?: Record<string, unknown>;
  server: string;
  start: number;
  end: number;
  safeEnd: number;
  estimated: boolean;
  state: PlanState;
  /** Placed by the pool (an automatic tournament). */
  auto: boolean;
  /** An extra server of a parallel tournament. */
  extra: boolean;
}

export type PlanConflictReason = 'overlap' | 'noServer' | 'extraShort';

export interface PlanConflict {
  key: string;
  source: PlanSource;
  kind: PlanKind;
  title: string;
  ref: string | null;
  link: string | null;
  start: number;
  end: number;
  safeEnd: number;
  reason: PlanConflictReason;
  estimated: boolean;
  /** The server it wanted (overlap) or got (extraShort). */
  server: string | null;
  /** What is in the way (overlap), and its source. */
  with: string | null;
  withSource: PlanSource | null;
  /** When a server would be free (noServer). */
  waitUntil: number | null;
  /** Extra servers that are missing (extraShort). */
  missing: number;
}

export interface PlanGap {
  server: string;
  start: number;
  end: number;
}

interface Taken {
  start: number;
  end: number;
  title: string;
  source: PlanSource;
}

export interface Assigned {
  blocks: PlanBlock[];
  conflicts: PlanConflict[];
  /** Busy times per server (safe ends). */
  busy: Map<string, Taken[]>;
}

const RANK: Record<PlanState, number> = { done: 0, live: 0, planned: 1, projected: 1 };

/** Order of placing: what ran, reservations, fixed servers, then the pool by start. */
function order(i: PlanItem): number {
  if (RANK[i.state] === 0) return 0;
  if ('all' in i.place || i.source === 'challenge' || i.source === 'brawl') return 1;
  if ('fixed' in i.place) return 2;
  return 3;
}

/** Places the items on the servers (one pass over the whole range, so midnight is no edge). */
export function assign(items: PlanItem[], servers: PlanServer[]): Assigned {
  const busy = new Map<string, Taken[]>();
  for (const s of servers) busy.set(s.id, []);
  const pool = servers.filter((s) => s.pool).map((s) => s.id);
  const blocks: PlanBlock[] = [];
  const conflicts: PlanConflict[] = [];
  const list = (id: string) => {
    let l = busy.get(id);
    if (!l) busy.set(id, (l = []));
    return l;
  };
  const hit = (id: string, start: number, end: number) =>
    list(id).find((x) => x.start < end && start < x.end) ?? null;
  const take = (id: string, i: PlanItem, auto: boolean, extra: boolean) => {
    const end = i.start + i.safeMs;
    list(id).push({ start: i.start, end, title: i.title, source: i.source });
    blocks.push({
      key: extra ? `${i.key}+${id}` : i.key,
      source: i.source,
      kind: i.kind,
      title: i.title,
      ref: i.ref,
      link: i.link,
      ...(i.meta ? { meta: i.meta } : {}),
      server: id,
      start: i.start,
      end: i.start + i.avgMs,
      safeEnd: end,
      estimated: i.estimated,
      state: i.state,
      auto,
      extra,
    });
  };
  const conflict = (i: PlanItem, c: Pick<PlanConflict, 'reason'> & Partial<PlanConflict>) =>
    conflicts.push({
      key: i.key,
      source: i.source,
      kind: i.kind,
      title: i.title,
      ref: i.ref,
      link: i.link,
      start: i.start,
      end: i.start + i.avgMs,
      safeEnd: i.start + i.safeMs,
      estimated: i.estimated,
      server: null,
      with: null,
      withSource: null,
      waitUntil: null,
      missing: 0,
      ...c,
    });

  const sorted = [...items].sort((a, b) => order(a) - order(b) || a.start - b.start);
  for (const i of sorted) {
    const end = i.start + i.safeMs;
    let placed: string | null = null;
    if ('all' in i.place) {
      for (const id of i.place.all) {
        const h = hit(id, i.start, end);
        if (h) conflict(i, { reason: 'overlap', server: id, with: h.title, withSource: h.source });
        else take(id, i, false, false);
      }
      continue;
    }
    const auto = 'auto' in i.place && pool.length > 0 && RANK[i.state] !== 0;
    if (!auto) {
      const id = 'fixed' in i.place ? i.place.fixed : (i.place as { auto: string | null }).auto;
      if (!id) {
        conflict(i, { reason: 'noServer' });
        continue;
      }
      const h = RANK[i.state] === 0 ? null : hit(id, i.start, end);
      if (h) {
        conflict(i, {
          reason: 'overlap',
          server: id,
          with: h.title,
          withSource: h.source,
          waitUntil: nextFree([id], i, hit),
        });
        continue;
      }
      take(id, i, false, false);
      placed = id;
    } else {
      const prefer = (i.place as { auto: string | null }).auto;
      const candidates = [
        ...(prefer && pool.includes(prefer) ? [prefer] : []),
        ...pool.filter((x) => x !== prefer),
      ];
      placed = candidates.find((id) => !hit(id, i.start, end)) ?? null;
      if (!placed) {
        conflict(i, { reason: 'noServer', waitUntil: nextFree(candidates, i, hit) });
        continue;
      }
      take(placed, i, true, false);
    }
    for (const id of i.alsoOn ?? []) if (id !== placed) take(id, i, false, true);
    if (i.extra > 0) {
      const free = pool.filter((id) => id !== placed && !hit(id, i.start, end)).slice(0, i.extra);
      for (const id of free) take(id, i, false, true);
      if (free.length < i.extra)
        conflict(i, { reason: 'extraShort', server: placed, missing: i.extra - free.length });
    }
  }
  for (const l of busy.values()) l.sort((a, b) => a.start - b.start);
  return { blocks, conflicts, busy };
}

/** The earliest start from the item's on with a free candidate server (a few tries). */
function nextFree(
  candidates: string[],
  i: PlanItem,
  hit: (id: string, start: number, end: number) => Taken | null,
): number | null {
  let at = i.start;
  for (let n = 0; n < 40; n++) {
    let soonest = Infinity;
    for (const id of candidates) {
      const h = hit(id, at, at + i.safeMs);
      if (!h) return at;
      soonest = Math.min(soonest, h.end);
    }
    if (!Number.isFinite(soonest)) return null;
    at = soonest;
  }
  return null;
}

/** Busy times of a server within [from, to), merged. */
function busyIn(busy: Map<string, Taken[]>, id: string, from: number, to: number) {
  const out: { start: number; end: number }[] = [];
  for (const x of busy.get(id) ?? []) {
    if (x.end <= from || x.start >= to) continue;
    const s = Math.max(from, x.start);
    const e = Math.min(to, x.end);
    const last = out.at(-1);
    if (last && s <= last.end) last.end = Math.max(last.end, e);
    else out.push({ start: s, end: e });
  }
  return out;
}

/**
 * Free gaps of the servers in [from, to) (a day), on the quarter hours of `from`: a gap starts
 * at the quarter after something ends and ends at the quarter before the next start.
 */
export function gaps(
  busy: Map<string, Taken[]>,
  servers: string[],
  from: number,
  to: number,
  minMs = GAP_MIN_MS,
): PlanGap[] {
  const up = (t: number) => from + Math.ceil((t - from) / SLOT_MS) * SLOT_MS;
  const down = (t: number) => from + Math.floor((t - from) / SLOT_MS) * SLOT_MS;
  const out: PlanGap[] = [];
  for (const id of servers) {
    let at = from;
    for (const b of [...busyIn(busy, id, from, to), { start: to, end: to }]) {
      const s = up(at);
      const e = b.start >= to ? to : down(b.start);
      if (e - s >= minMs) out.push({ server: id, start: s, end: e });
      at = Math.max(at, b.end);
    }
  }
  return out;
}

/** Free servers per quarter hour of [from, to) (a day). */
export function capacity(
  busy: Map<string, Taken[]>,
  servers: string[],
  from: number,
  to: number,
): number[] {
  const n = Math.round((to - from) / SLOT_MS);
  const out = new Array<number>(n).fill(servers.length);
  for (const id of servers)
    for (const b of busyIn(busy, id, from, to)) {
      const a = Math.floor((b.start - from) / SLOT_MS);
      const z = Math.ceil((b.end - from) / SLOT_MS);
      for (let i = Math.max(0, a); i < Math.min(n, z); i++) out[i]!--;
    }
  return out;
}

/** Share of the server time in [from, to) that blocks take (their planned length). */
export function utilization(
  blocks: PlanBlock[],
  servers: string[],
  from: number,
  to: number,
): number {
  if (!servers.length || to <= from) return 0;
  const set = new Set(servers);
  let used = 0;
  for (const id of servers) {
    const own = blocks
      .filter((b) => b.server === id && set.has(b.server))
      .map((b) => ({ start: Math.max(from, b.start), end: Math.min(to, b.end) }))
      .filter((x) => x.end > x.start)
      .sort((a, b) => a.start - b.start);
    let at = from;
    for (const x of own) {
      const s = Math.max(at, x.start);
      if (x.end > s) used += x.end - s;
      at = Math.max(at, x.end);
    }
  }
  return used / (servers.length * (to - from));
}

export interface RegularWindow {
  /** ISO weekday 1-7. */
  weekday: number;
  server: string;
  /** Minutes after midnight. */
  from: number;
  to: number;
  /** Weeks it was checked in (all of them free). */
  weeks: number;
}

/**
 * Windows free in every checked week (decision 408): per weekday and server the quarter hours
 * free on all of the given days, joined to runs of at least `minMs`. `days` are the day starts
 * per weekday (index 0 = Monday) that count (days in the past are left out by the caller); the
 * time of day counts in quarters from the day's start (a 23 or 25 hour day ends early or late).
 */
export function regular(
  busy: Map<string, Taken[]>,
  servers: string[],
  days: { weekday: number; start: number; end: number }[],
  minMs = REGULAR_MIN_MS,
): RegularWindow[] {
  const out: RegularWindow[] = [];
  for (let wd = 1; wd <= 7; wd++) {
    const list = days.filter((d) => d.weekday === wd);
    if (!list.length) continue;
    const slots = Math.min(...list.map((d) => Math.round((d.end - d.start) / SLOT_MS)));
    for (const id of servers) {
      const free = new Array<boolean>(slots).fill(true);
      for (const d of list) {
        const cap = capacity(busy, [id], d.start, d.start + slots * SLOT_MS);
        cap.forEach((c, i) => {
          if (c === 0) free[i] = false;
        });
      }
      let run = -1;
      for (let i = 0; i <= slots; i++) {
        if (i < slots && free[i]) {
          if (run < 0) run = i;
          continue;
        }
        if (run >= 0 && (i - run) * SLOT_MS >= minMs)
          out.push({ weekday: wd, server: id, from: run * 15, to: i * 15, weeks: list.length });
        run = -1;
      }
    }
  }
  return out.sort((a, b) => b.to - b.from - (a.to - a.from) || a.weekday - b.weekday);
}

/** Is [start, start + ms) free on the server (or, with null, on a pool server: which one)? */
export function fits(
  busy: Map<string, Taken[]>,
  servers: PlanServer[],
  server: string | null,
  start: number,
  ms: number,
): { ok: true; server: string } | { ok: false; with: string | null } {
  const ids = server ? [server] : servers.filter((s) => s.pool).map((s) => s.id);
  let first: string | null = null;
  for (const id of ids) {
    const h = (busy.get(id) ?? []).find((x) => x.start < start + ms && start < x.end);
    if (!h) return { ok: true, server: id };
    first ??= h.title;
  }
  return { ok: false, with: first };
}

/** Nearest rank quantile of sorted numbers. */
export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i]!;
}

export interface DurationStats {
  n: number;
  avg: number;
  median: number;
  p10: number;
  p90: number;
}

export function stats(values: number[]): DurationStats | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return {
    n: s.length,
    avg: s.reduce((a, b) => a + b, 0) / s.length,
    median: quantile(s, 0.5),
    p10: quantile(s, 0.1),
    p90: quantile(s, 0.9),
  };
}

/** Measured runs needed before the plan trusts them over the estimate. */
export const MEASURED_MIN = 3;
/** The safe length of an estimate: a quarter more. */
export const ESTIMATE_SAFETY = 1.25;

/** Planned and safe length from measured runs, else from the estimate. */
export function lengths(
  measured: DurationStats | null | undefined,
  estimateMs: number,
): { avgMs: number; safeMs: number; estimated: boolean } {
  if (measured && measured.n >= MEASURED_MIN)
    return {
      avgMs: Math.round(measured.avg),
      safeMs: Math.round(Math.max(measured.avg, measured.p90)),
      estimated: false,
    };
  return {
    avgMs: Math.round(estimateMs),
    safeMs: Math.round(estimateMs * ESTIMATE_SAFETY),
    estimated: true,
  };
}
