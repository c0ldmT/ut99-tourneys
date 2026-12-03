import type { RoundTag, SeriesOverview, TournamentFilter, TournamentSummary } from './types';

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

/** One card of "for you". */
export interface ForYou {
  id: string;
  /** Colour of the card's edge: urgent, the tournaments' or the Dream Team's. */
  tone: 'hot' | 't' | 'dt' | 'chall';
  /** The top line: what it is about (tournament name, league, cup). */
  what: string;
  title: string;
  /** Small facts: a label and a value each (no dotted lines, guideline 9). */
  facts: { label: string; value: string }[];
  action: string;
  link: unknown[];
  /** The Dream Team cup's bots: opens the pick dialog instead of a link. */
  pick?: boolean;
}

/**
 * What needs the viewer, most urgent first (decision 426): check-in on now, the own match being
 * played or next, then registrations starting within two days (Dream Team cups: their bots).
 */
export function forYou(
  active: readonly TournamentSummary[],
  nowMs: number,
  tr: Tr,
  when: (iso: string) => string,
): ForYou[] {
  const out: ForYou[] = [];
  const tone = (t: TournamentSummary): ForYou['tone'] =>
    t.challenge ? 'chall' : t.kind === 'udt' ? 'dt' : 't';
  const what = (t: TournamentSummary) =>
    t.league
      ? t.league.matchday
        ? tr('list.ev.matchday', { n: t.league.matchday })
        : tr(`league.kind.${t.league.kind}`)
      : t.challenge
        ? tr('list.kind.challenge')
        : t.name;
  for (const t of active)
    if (t.checkIn && !t.checkIn.done)
      out.push({
        id: 'ci-' + t.id,
        tone: 'hot',
        what: t.name,
        title: tr('list.fy.checkIn'),
        facts: [
          { label: tr('list.fy.until'), value: when(t.checkIn.until) },
          ...(t.server ? [{ label: tr('list.fy.server'), value: t.server }] : []),
        ],
        action: 'list.fy.connect',
        link: ['/t', t.id],
      });
  const matches = active.filter((t) => t.myMatch);
  const order = { live: 0, next: 1, waiting: 2 };
  matches.sort((a, b) => order[a.myMatch!.state] - order[b.myMatch!.state]);
  for (const t of matches) {
    const m = t.myMatch!;
    const facts = roundParts(m.round, tr).map((r, i) => ({
      label: tr(
        i === 0 && m.round?.double && m.round.side !== 'GF' ? 'list.fy.side' : 'list.fy.round',
      ),
      value: r,
    }));
    if (m.bestOf > 1) facts.push({ label: tr('list.fy.format'), value: 'Bo' + m.bestOf });
    const pair = t.league ?? t.challenge;
    if (pair) facts.unshift({ label: tr('list.fy.vs'), value: `${pair.home} – ${pair.away}` });
    out.push({
      id: 'm-' + t.id,
      tone: tone(t),
      what: what(t),
      title: m.opponent ? tr(`list.fy.${m.state}`, { opp: m.opponent }) : tr('list.fy.waitingOpen'),
      facts,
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
      const facts = [{ label: tr('list.fy.start'), value: when(t.scheduledAt) }];
      if (t.league)
        facts.unshift({ label: tr('list.fy.vs'), value: `${t.league.home} – ${t.league.away}` });
      if (t.myBots?.names.length)
        facts.push({ label: tr('list.fy.bots'), value: t.myBots.names.join(', ') });
      const pick = !!t.myBots && t.phase === 'draft';
      out.push({
        id: 'r-' + t.id,
        tone: tone(t),
        what: what(t),
        title: t.league
          ? tr('list.fy.league')
          : t.challenge
            ? tr('list.fy.challenge')
            : tr('list.fy.entered', { name: t.name }),
        facts,
        action: pick
          ? t.myBots!.picked
            ? 'udt.pick.change'
            : 'udt.pick.open'
          : t.league
            ? 'list.fy.lineup'
            : 'list.fy.details',
        link: t.league ? ['/udt/team'] : ['/t', t.id],
        ...(pick ? { pick } : {}),
      });
    }
  return out;
}
