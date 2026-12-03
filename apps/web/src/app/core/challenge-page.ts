import type { TileTournament } from '../components/match-tile';
import { raceTime } from './race';
import type { Tr } from './start-page';
import type { PageForYou } from './tournament-for-you';
import type {
  ChallengeFormat,
  ChallengeSide,
  MyMatch,
  NowMatch,
  UdtChallenge,
  UdtChallengeEvenings,
  UdtChallenges,
} from './types';

/**
 * What the challenge pages show (decision 440), pure: the format as tags, the score of a played
 * challenge, a challenge as the match tile of the start page, the parts of an evening, and the
 * strip "for you" of the own page.
 */

/** The format as small facts: "1v1", "Bo3" – Monster Hunt with its difficulty. */
export function formatTags(c: ChallengeFormat, tr: Tr): string[] {
  if (c.mode === 'mh') return [tr('udt.ch.mode.mh'), tr(`udt.ch.hard.${c.hardness ?? 'normal'}`)];
  return [`${c.teamSize}v${c.teamSize}`, `Bo${c.bestOf}`];
}

/** The two numbers of a played challenge, challenger first; null without a game played. */
export function scoreParts(c: Pick<UdtChallenge, 'score'>): [string, string] | null {
  const s = c.score;
  if (!s) return null;
  const one = (n: number | null) =>
    n === null ? '–' : s.kind === 'time' ? raceTime(n, false) : String(n);
  return [one(s.from), one(s.to)];
}

/** Won by the challenger (0), the challenged team (1), or not decided. */
export function winnerSide(c: Pick<UdtChallenge, 'winner' | 'from' | 'to'>): 0 | 1 | null {
  if (!c.winner) return null;
  return c.winner === c.from.userId ? 0 : c.winner === c.to?.userId ? 1 : null;
}

/** The viewer's side of a challenge (null: not theirs). */
export function mySide(c: UdtChallenge, me: string | null): ChallengeSide | null {
  if (!me) return null;
  return c.from.userId === me ? c.from : c.to?.userId === me ? c.to : null;
}

export const isMine = (c: UdtChallenge, me: string | null) => !!mySide(c, me);

/** The other team from the viewer's side (the challenged one for a spectator). */
export function otherSide(c: UdtChallenge, me: string | null): ChallengeSide | null {
  return c.from.userId === me ? c.to : c.to?.userId === me ? c.from : c.to;
}

/**
 * Where a challenge stands for a list: waiting for an answer, booked, drawn (lineups fixed, the
 * bets are open), on the server, played, or off (declined, expired, called off).
 */
export type ChallengeState = 'pending' | 'booked' | 'drawn' | 'live' | 'done' | 'off';

export function challengeState(c: UdtChallenge): ChallengeState {
  if (c.status === 'played') return 'done';
  if (c.status === 'pending') return 'pending';
  if (c.status === 'accepted') return 'booked';
  if (c.status !== 'locked') return 'off';
  if (c.live || c.phase === 'running' || c.phase === 'paused') return 'live';
  return 'drawn';
}

/** The bets on a challenge are open: drawn and not started (not for who plays it). */
export const betsOpen = (c: UdtChallenge) =>
  challengeState(c) === 'drawn' && (c.phase === 'seeded' || c.phase === 'checkIn');

/** A challenge as the tournament and the match the tile of the start page shows. */
export function challengeTile(
  c: UdtChallenge,
  me: string | null,
): {
  t: TileTournament;
  now: NowMatch;
  soon: boolean;
  result: { score: [string, string]; winner: 0 | 1 | null } | null;
} {
  const mine = mySide(c, me);
  const other = otherSide(c, me);
  const names: [string, string] = [c.from.name, c.to?.name ?? ''];
  const t: TileTournament = {
    id: c.tournamentId ?? '',
    name: '',
    format: 'fixtures',
    kind: 'udt',
    game: c.mode,
    challenge: {
      id: c.id,
      season: 0,
      day: c.scheduledAt.slice(0, 10),
      at: c.scheduledAt,
      mode: c.mode,
      teamSize: c.teamSize,
      bestOf: c.bestOf,
      hardness: c.hardness,
      map: c.map,
      stake: c.stake,
      pot: c.pot,
      prize: c.prize,
      home: names[0],
      away: names[1],
      mine: !!mine,
      main: false,
    },
    ...(mine && other ? { myMatch: { opponent: other.name } as MyMatch } : {}),
  };
  const now: NowMatch = c.live ?? {
    // The match of a drawn or played challenge is the one of its tournament.
    matchId: c.tournamentId ? 'W1-1' : '',
    game: 1,
    ...(c.map ? { map: c.map } : {}),
    status: 'called',
    entrants: [`udt-${c.from.userId}`, `udt-${c.to?.userId ?? ''}`],
    names,
    wins: [0, 0],
    bestOf: c.bestOf,
  };
  const done = c.status === 'played';
  const score = scoreParts(c);
  return {
    t,
    now,
    soon: !done && !c.live,
    result: done ? { score: score ?? ['', ''], winner: winnerSide(c) } : null,
  };
}

/** The evenings to choose from: every day with challenges and today, oldest first. */
export function eveningDates(e: UdtChallengeEvenings): string[] {
  return [...new Set([...e.days.map((d) => d.date), e.today])].sort();
}

export interface EveningParts<C extends UdtChallenge> {
  main: C | null;
  /** On the server now. */
  live: C[];
  /** Booked or drawn, by start. */
  next: C[];
  /** Played (or decided without a game), by start. */
  done: C[];
}

/** An evening in its parts; the main fight stands alone (not while it is on the server). */
export function eveningParts<C extends UdtChallenge>(
  items: readonly C[],
  mainId: string | null,
): EveningParts<C> {
  const main = items.find((c) => c.id === mainId) ?? null;
  const top = main && challengeState(main) !== 'live' ? main : null;
  const rest = items.filter((c) => c !== top);
  const of = (...s: ChallengeState[]) => rest.filter((c) => s.includes(challengeState(c)));
  return {
    main: top,
    live: of('live'),
    next: of('booked', 'drawn'),
    done: of('done'),
  };
}

/** The viewer's next challenge: on the server first, then the soonest booked one. */
export function nextOwn(v: UdtChallenges): UdtChallenge | null {
  return (
    v.upcoming.find((c) => challengeState(c) === 'live') ??
    v.upcoming.find((c) => c.status === 'accepted' || c.status === 'locked') ??
    null
  );
}

export interface ChallengeForYou {
  strip: PageForYou;
  /** The challenge the strip is about (the page adds "pick bots" for it). */
  challenge: UdtChallenge | null;
}

/**
 * "For you" on the own challenges page: the next own challenge with what it is about, or the
 * first step for a manager without any. None while the own challenge is on the server – it is
 * the tile below (the rule of the tournament page, decision 436).
 */
export function challengeForYou(
  v: UdtChallenges,
  tr: Tr,
  when: (iso: string) => string,
  neuro: (n: number) => string,
): ChallengeForYou | null {
  const base = {
    kind: 'fixture' as const,
    tone: 'chall' as const,
    until: null,
    connect: false,
    matchId: null,
    people: [],
  };
  if (v.team === false)
    return {
      challenge: null,
      strip: {
        ...base,
        label: tr('udt.ch.fy.first'),
        title: tr('udt.ch.fy.noTeam'),
        note: tr('udt.ch.fy.noTeamNote'),
        tags: [],
        action: { key: 'udt.ch.fy.toTeam', link: ['/udt/team'], tone: 'udt' },
      },
    };
  const c = nextOwn(v);
  if (!c) {
    if (v.incoming.length || v.outgoing.length || v.recent.some((x) => x.status === 'played'))
      return null;
    return {
      challenge: null,
      strip: {
        ...base,
        label: tr('udt.ch.fy.first'),
        title: tr('udt.ch.fy.firstTitle'),
        note: tr('udt.ch.fy.firstNote', { from: v.rules.from, to: v.rules.to }),
        tags: [],
        action: null,
      },
    };
  }
  const state = challengeState(c);
  if (state === 'live') return null;
  const other = otherSide(c, v.me);
  const bots = c.myBots;
  return {
    challenge: c,
    strip: {
      ...base,
      label: tr('udt.ch.fy.next'),
      title: tr('udt.ch.vs', { team: other?.name ?? '' }),
      tags: [
        when(c.scheduledAt),
        ...formatTags(c, tr),
        ...(c.map ? [c.map] : []),
        c.stake ? tr('udt.ch.fy.stake', { n: neuro(c.stake) }) : tr('udt.ch.friendly'),
        ...(c.stake ? [tr('udt.ch.fy.prize', { n: neuro(c.prize) })] : []),
      ],
      note:
        state === 'drawn'
          ? tr('udt.ch.fy.drawn')
          : bots
            ? tr(bots.picked ? 'udt.ch.fy.picked' : 'udt.ch.fy.lineup', {
                bots: bots.names.join(', '),
                n: bots.names.length,
              })
            : null,
      action: c.tournamentId
        ? { key: 'udt.ch.toPage', link: ['/t', c.tournamentId], tone: '' }
        : null,
    },
  };
}
