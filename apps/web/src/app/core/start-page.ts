import type {
  CupBot,
  RoundTag,
  SeriesOverview,
  TournamentFilter,
  TournamentSummary,
} from './types';

/**
 * The start page "Matches" (decision 426): pure helpers for its filters, the order of what comes
 * up, the round of a match and "for you".
 */

/** Translate a key with parameters. */
export type Tr = (key: string, params?: Record<string, string | number>) => string;

/** The two worlds of the page (as in the statistics, decision 423). */
export type World = 'all' | 't' | 'dt';

/** How far ahead "Coming up" looks; the calendar has the rest. */
export const AHEAD_DAYS = 7;
/** Registrations shown under "for you" when they start within this many hours. */
export const SOON_HOURS = 48;

/**
 * The stored filters (`tourney.listFilter`). Before 426 the kind was classic, udt, league or
 * event: the three Dream Team kinds are the Dream Team world now; search and series are not kept.
 */
export function readFilter(raw: string | null): TournamentFilter {
  try {
    const f = JSON.parse(raw ?? '{}') as Record<string, unknown>;
    const k = f['kind'];
    const kind =
      k === 'classic'
        ? 'classic'
        : k === 'dt' || k === 'udt' || k === 'league' || k === 'event'
          ? 'dt'
          : undefined;
    const mode = ['1v1', 'team', 'mh'].includes(String(f['mode']))
      ? (f['mode'] as TournamentFilter['mode'])
      : undefined;
    const status = ['finished', 'aborted'].includes(String(f['status']))
      ? (f['status'] as TournamentFilter['status'])
      : undefined;
    return {
      ...(kind ? { kind } : {}),
      ...(mode ? { mode } : {}),
      ...(status ? { status } : {}),
      ...(f['mine'] ? { mine: true } : {}),
    };
  } catch {
    return {};
  }
}

export function worldOf(f: TournamentFilter): World {
  return f.kind === 'classic' ? 't' : f.kind === 'dt' ? 'dt' : 'all';
}

export function kindOfWorld(w: World): TournamentFilter['kind'] {
  return w === 't' ? 'classic' : w === 'dt' ? 'dt' : undefined;
}

/** Whether a tournament belongs to the world (Dream Team: cups, league, challenges, brawls). */
export function inWorld(
  t: Pick<TournamentSummary, 'kind'>,
  kind: TournamentFilter['kind'],
): boolean {
  if (kind === 'classic') return t.kind !== 'udt';
  if (kind === 'dt') return t.kind === 'udt';
  return true;
}

/**
 * What comes up, by start: dated ones first, then those without a date by creation. (Before 426
 * the undated sorted first: `localeCompare` skips the "~" that should have put them last.)
 */
export function byStart<T extends Pick<TournamentSummary, 'scheduledAt' | 'createdAt'>>(
  list: readonly T[],
): T[] {
  const key = (t: T) => t.scheduledAt ?? '';
  return [...list].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    if (!x !== !y) return x ? -1 : 1;
    if (x !== y) return x < y ? -1 : 1;
    return a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0;
  });
}

/** Whether a start lies beyond the days "Coming up" shows. */
export function beyond(at: string | null, nowMs: number, days = AHEAD_DAYS): boolean {
  return !!at && Date.parse(at) > nowMs + days * 86_400_000;
}

/** "Semi final", "Winners bracket", "Round 2" … of a match (none for fixtures). */
export function roundParts(round: RoundTag | null | undefined, tr: Tr): string[] {
  if (!round) return [];
  const out: string[] = [];
  if (round.double && round.side !== 'GF')
    out.push(tr(round.side === 'W' ? 'bracket.winners' : 'bracket.losers'));
  out.push(round.stage ? tr(`match.stage.${round.stage}`) : tr('match.round', { n: round.round }));
  return out;
}

/**
 * The planned editions of the series (no tournament yet) within the days shown, as rows of
 * "Coming up" (decision 426).
 */
export function plannedEditions(
  series: readonly SeriesOverview[],
  nowMs: number,
  days = AHEAD_DAYS,
): SeriesOverview[] {
  return series.filter((s) => s.active && s.next && !s.next.id && !beyond(s.next.at, nowMs, days));
}

/** The kind of a tournament as the rows' small kicker line (decision 427): one label each. */
export function kindKey(
  t: Pick<TournamentSummary, 'kind' | 'league' | 'challenge' | 'brawl' | 'game'>,
): string {
  if (t.brawl) return 'list.kind.brawl';
  if (t.challenge) return 'list.kind.challenge';
  if (t.league) return 'list.kind.league';
  if (t.kind === 'udt') return 'list.kind.cup';
  return t.game === 'mh' ? 'list.kind.mh' : 'list.kind.tournament';
}

/** "now", "in 12 min", "in 2 h 5 min", "in 3 days" until a time (nothing once it is past). */
export function untilText(at: string, nowMs: number, tr: Tr): string | null {
  const min = Math.round((Date.parse(at) - nowMs) / 60_000);
  if (min < 0) return null;
  if (min < 1) return tr('list.in.now');
  if (min < 60) return tr('list.in.min', { m: min });
  if (min < 24 * 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? tr('list.in.hm', { h, m }) : tr('list.in.h', { h });
  }
  return tr('list.in.days', { n: Math.round(min / 1440) });
}

/** One thing for the viewer (decision 426, redone in 427): the first one is shown large. */
export interface ForYou {
  id: string;
  kind: 'checkIn' | 'live' | 'next' | 'waiting' | 'entry';
  /** Colour: urgent, the tournaments' or the Dream Team's. */
  tone: 'hot' | 't' | 'dt' | 'chall';
  /** The small line on top ("Check-in is on", "Your next match"). */
  label: string;
  /** The time it is about (check-in end, start); null: now or unknown. */
  at: string | null;
  /** The main line: the tournament, or the opponent ("against Brock"). */
  title: string;
  /** The tournament when the title is the opponent. */
  context: string | null;
  /** Small tags: round, best of, mode, server. */
  tags: string[];
  /** The Dream Team lineup, as faces. */
  bots: CupBot[];
  /** The tournament (for the live score and the pick dialog). */
  tid: string;
  matchId: string | null;
  action: string;
  link: unknown[];
  /** A Dream Team cup's bots can still be picked: the action opens the dialog. */
  pick?: boolean;
}

/**
 * What needs the viewer, most urgent first (decision 426): check-in on now, the own match being
 * played or next, then registrations starting within two days by start (Dream Team cups with
 * their bots, decision 427).
 */
export function forYou(active: readonly TournamentSummary[], nowMs: number, tr: Tr): ForYou[] {
  const out: ForYou[] = [];
  const tone = (t: TournamentSummary): ForYou['tone'] =>
    t.challenge ? 'chall' : t.kind === 'udt' ? 'dt' : 't';
  const name = (t: TournamentSummary) => {
    const pair = t.league ?? t.challenge;
    return pair ? `${pair.home} – ${pair.away}` : t.name;
  };
  const mode = (t: TournamentSummary) =>
    t.teamSize > 1 ? tr('team.mode', { k: t.teamSize }) : '1v1';
  const bots = (t: TournamentSummary) => t.myBots?.bots ?? [];
  for (const t of active)
    if (t.checkIn && !t.checkIn.done)
      out.push({
        id: 'ci-' + t.id,
        kind: 'checkIn',
        tone: 'hot',
        label: tr('list.fy.checkIn'),
        at: t.checkIn.until,
        title: t.name,
        context: null,
        tags: t.server ? [t.server] : [],
        bots: [],
        tid: t.id,
        matchId: null,
        action: 'list.fy.connect',
        link: ['/t', t.id],
      });
  const order = { live: 0, next: 1, waiting: 2 };
  const matches = active
    .filter((t) => t.myMatch)
    .sort((a, b) => order[a.myMatch!.state] - order[b.myMatch!.state]);
  for (const t of matches) {
    const m = t.myMatch!;
    const fixture = !!(t.league || t.challenge);
    out.push({
      id: 'm-' + t.id,
      kind: m.state,
      tone: tone(t),
      label: tr(`list.fy.${m.state}`),
      at: null,
      title: fixture
        ? name(t)
        : m.opponent
          ? tr('list.fy.against', { opp: m.opponent })
          : tr('list.fy.openOpp'),
      context: fixture ? tr(kindKey(t)) : t.name,
      tags: [...roundParts(m.round, tr), ...(m.bestOf > 1 ? ['Bo' + m.bestOf] : [])],
      bots: bots(t),
      tid: t.id,
      matchId: m.matchId,
      action: m.state === 'live' ? 'list.fy.watch' : 'list.fy.toMatch',
      link: ['/t', t.id, 'm', m.matchId],
    });
  }
  const soon = nowMs + SOON_HOURS * 3_600_000;
  for (const t of byStart(active))
    if (
      t.registeredMe &&
      !t.myMatch &&
      !t.checkIn &&
      !['running', 'paused', 'finished', 'aborted'].includes(t.phase) &&
      t.scheduledAt &&
      Date.parse(t.scheduledAt) <= soon
    ) {
      const pick = !!t.myBots && t.phase === 'draft';
      out.push({
        id: 'r-' + t.id,
        kind: 'entry',
        tone: tone(t),
        label: tr(kindKey(t)),
        at: t.scheduledAt,
        title: name(t),
        context: null,
        tags: [mode(t), ...(t.league || t.challenge ? [] : [tr('format.' + t.format)])],
        bots: bots(t),
        tid: t.id,
        matchId: null,
        action: pick
          ? t.myBots!.picked
            ? 'list.fy.change'
            : 'list.fy.pick'
          : t.league
            ? 'list.fy.lineup'
            : 'list.fy.details',
        link: t.league ? ['/udt/team'] : ['/t', t.id],
        ...(pick ? { pick } : {}),
      });
    }
  return out;
}
