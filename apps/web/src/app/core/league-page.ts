import { finalFour, promotion, relegationPairs, tableMoney } from '@tourney/udt';
import { LINEUP_SIZE } from './for-you';
import type { PageForYou } from './tournament-for-you';
import type { LeagueClubRef, LeagueGame, LeagueRow, LeagueView } from './types';

/**
 * The league area (decision 439) as plain functions: the zones of a table, the state of a game,
 * the season finale as it would be today, the strip "for you" and the table money. The pages
 * only draw what these say.
 */

type Tr = (key: string, params?: Record<string, string | number>) => string;

/** Zones of a table: final four, promotion, relegation ties (up, down), relegation. */
export type LeagueZone = 'final' | 'up' | 'relup' | 'rel' | 'down' | '';

/** The zone of a place in a tier (as promotion / finalFour of the league rules). */
export function leagueZone(tier: number, place: number, tiers: number, size: number): LeagueZone {
  const last = tiers - 1;
  const pairs = relegationPairs(tiers, size);
  if (tier === 0 && place <= 4) return 'final';
  if (tier > 0 && place <= 2) return 'up';
  if (tier > 0 && place <= 2 + (pairs[tier] ?? 0)) return 'relup';
  if (tier < last && place > size - 2) return 'down';
  if (tier < last && place > size - 2 - (pairs[tier + 1] ?? 0)) return 'rel';
  return '';
}

/** Played, on the server now (check-in counts), or still to come. */
export type GameState = 'done' | 'live' | 'open';

export function gameState(g: LeagueGame): GameState {
  if (g.winner) return 'done';
  return g.tournament && ['checkIn', 'running', 'paused'].includes(g.tournament.phase)
    ? 'live'
    : 'open';
}

export const isMine = (g: LeagueGame): boolean => g.home.me || g.away.me;

/** The last matchday with a result (0: none yet). */
export function playedMatchday(v: LeagueView): number {
  return Math.max(
    0,
    ...(v.fixtures ?? []).filter((f) => f.kind === 'league' && f.winner).map((f) => f.matchday),
  );
}

/** The matchday the games page opens with: the evening's, else the next open one, else the last. */
export function openMatchday(v: LeagueView): number {
  const total = v.run?.matchdays ?? 1;
  const evening = v.matchdays?.[0];
  if (evening) return evening;
  const open = (v.fixtures ?? [])
    .filter((f) => f.kind === 'league' && !f.winner)
    .map((f) => f.matchday);
  return open.length ? Math.min(...open) : total;
}

/** A pairing of the finale: fixed (a fixture) or as the tables stand now. */
export interface FinalePair {
  home: LeagueClubRef | null;
  away: LeagueClubRef | null;
  /** Their places in the table (semi finals: of the Pro Series; relegation: of each tier). */
  homePlace: number | null;
  awayPlace: number | null;
  /** The fixture once the league made it. */
  game: LeagueGame | null;
  /** The boundary of a relegation tie (the lower tier). */
  tier: number;
}

export interface Finale {
  /** True while the pairings are only what the tables say today. */
  projected: boolean;
  semis: FinalePair[];
  final: FinalePair;
  third: FinalePair;
  relegation: FinalePair[];
  /** Who moves, per boundary: into the upper tier and into the lower one. */
  moves: {
    tier: number;
    up: boolean;
    clubs: { club: LeagueRow; how: 'direct' | 'won' | 'lost' }[];
  }[];
  champion: LeagueClubRef | null;
}

const placeOf = (rows: readonly LeagueRow[], id: string | undefined): number | null =>
  rows.find((r) => r.club === id)?.place ?? null;

/**
 * The season finale: the league's fixtures where they exist, else the pairings the tables give
 * today (final four 1-4 and 2-3, relegation ties, direct moves) - the same rules the league
 * draws with at the end.
 */
export function leagueFinale(v: LeagueView): Finale {
  const tables = (v.tables ?? []).map((t) => t.rows);
  const pro = tables[0] ?? [];
  const fixtures = v.fixtures ?? [];
  const byKind = (k: LeagueGame['kind']) => fixtures.filter((f) => f.kind === k);
  const row = (id: string | undefined) => tables.flat().find((r) => r.club === id) ?? null;
  const fixed = (g: LeagueGame, tier = 0): FinalePair => ({
    home: g.home,
    away: g.away,
    homePlace: placeOf(tables[tier === 0 ? 0 : tier - 1] ?? [], g.home.id),
    awayPlace: placeOf(tables[tier] ?? [], g.away.id),
    game: g,
    tier,
  });
  const open: FinalePair = {
    home: null,
    away: null,
    homePlace: null,
    awayPlace: null,
    game: null,
    tier: 0,
  };
  const rules = promotion(tables);
  const semiGames = byKind('semi');
  const relGames = byKind('relegation');
  const done = v.run?.status === 'done';
  const semis: FinalePair[] = semiGames.length
    ? semiGames.map((g) => fixed(g))
    : pro.length >= 4
      ? finalFour(pro).map((p) => ({
          home: row(p.home),
          away: row(p.away),
          homePlace: placeOf(pro, p.home),
          awayPlace: placeOf(pro, p.away),
          game: null,
          tier: 0,
        }))
      : [];
  const relegation: FinalePair[] = relGames.length
    ? relGames.map((g) => fixed(g, g.tier))
    : done
      ? []
      : rules.relegation.map((t) => ({
          home: row(t.upper),
          away: row(t.lower),
          homePlace: t.upperPlace,
          awayPlace: t.lowerPlace,
          game: null,
          tier: t.tier,
        }));
  const final = byKind('final')[0];
  const third = byKind('third')[0];
  const moves: Finale['moves'] = [];
  for (let t = 1; t < tables.length; t++) {
    const ties = relGames.filter((g) => g.tier === t && g.winner);
    const direct = (list: { club: string; from: number }[], from: number) =>
      list
        .filter((x) => x.from === from)
        .map((x) => row(x.club))
        .filter((r): r is LeagueRow => !!r)
        .map((club) => ({ club, how: 'direct' as const }));
    const viaTie = (winnerIsLower: boolean, side: 'home' | 'away', how: 'won' | 'lost') =>
      ties
        .filter((g) => (g.winner === g.away.id) === winnerIsLower)
        .map((g) => row(g[side].id))
        .filter((r): r is LeagueRow => !!r)
        .map((club) => ({ club, how }));
    moves.push({
      tier: t - 1,
      up: true,
      clubs: [...direct(rules.up, t), ...viaTie(true, 'away', 'won')],
    });
    moves.push({
      tier: t,
      up: false,
      clubs: [...direct(rules.down, t - 1), ...viaTie(true, 'home', 'lost')],
    });
  }
  const champion = final?.winner
    ? final.winner === final.home.id
      ? final.home
      : final.away
    : null;
  return {
    projected: !semiGames.length && !done,
    semis,
    final: final ? fixed(final) : open,
    third: third ? fixed(third) : open,
    relegation,
    moves,
    champion,
  };
}

/** The table money of the bands of four places a tier of this size has, as Monday pays it. */
export function moneyBands(
  v: LeagueView,
  tier: number,
): { from: number; to: number; amount: number }[] {
  const r = v.rules;
  const size = v.run?.size ?? 0;
  if (!r || !v.run?.tableMoney) return [];
  const out: { from: number; to: number; amount: number }[] = [];
  for (let from = 1; from <= size; from += 4) {
    const amount =
      Math.round((tableMoney(from, tier, r.tableMoney, r.tierMult) * (r.rewardIndex ?? 1)) / 10) *
      10;
    if (amount > 0) out.push({ from, to: Math.min(size, from + 3), amount });
  }
  return out;
}

/** What the strip needs beside the text: the viewer's row for place, zone and form. */
export interface LeagueForYou {
  strip: PageForYou;
  row: LeagueRow | null;
  zone: LeagueZone;
}

/**
 * "For you" of the league pages: the next league game (the lineup first when it is incomplete),
 * nothing while the own game is on the server (it is the first tile below, as on the tournament
 * page, decision 436), and after the season how it ended. `where` drops the way to the page the
 * viewer is on.
 */
export function leagueForYou(
  v: LeagueView,
  tr: Tr,
  when: (iso: string) => string,
  where: 'table' | 'games' | 'final',
): LeagueForYou | null {
  const me = v.myClub;
  const run = v.run;
  if (!me || !run || me.tier === null) return null;
  const rows = v.tables?.find((t) => t.tier === me.tier)?.rows ?? [];
  const row = rows.find((r) => r.me) ?? null;
  const zone = row ? leagueZone(me.tier, row.place, run.tiers, run.size) : '';
  const tierName = me.tier === 0 ? 'Pro Series' : tr('league.division', { n: me.tier });
  const base = {
    kind: 'fixture' as const,
    note: null,
    until: null,
    connect: false,
    matchId: null,
    people: [],
  };
  const fin = leagueFinale(v);
  if (run.status === 'done') {
    const tags: string[] = [];
    const finalPlace = v.final?.find((c) => c.id === me.id)?.place;
    if (fin.champion?.id === me.id) tags.push(tr('league.champion'));
    else if (finalPlace) tags.push(tr('league.fy.ffPlace', { p: finalPlace }));
    for (const m of fin.moves) {
      const mine = m.clubs.find((c) => c.club.me);
      if (mine) tags.push(tr(m.up ? 'league.fy.up' : 'league.fy.down'));
    }
    const tie = fin.relegation.find((p) => p.game && isMine(p.game) && p.game.winner);
    if (tie?.game)
      tags.push(tr(tie.game.winner === me.id ? 'league.fy.relWon' : 'league.fy.relLost'));
    return {
      row,
      zone,
      strip: {
        ...base,
        tone: 'dt',
        label: tr('league.fy.season'),
        title: row ? tr('league.fy.placeIn', { p: row.place, tier: tierName }) : tierName,
        tags,
        action:
          where === 'final'
            ? null
            : { key: 'league.view.final', link: ['/udt/league/final'], tone: '' },
      },
    };
  }
  // The own game on the server: the tile below is it.
  if ((v.conference ?? []).some((g) => isMine(g) && gameState(g) === 'live')) return null;
  const n = v.next;
  if (!n) {
    return row
      ? {
          row,
          zone,
          strip: {
            ...base,
            tone: 'dt',
            label: tr('league.fy.league'),
            title: tr('league.fy.placeIn', { p: row.place, tier: tierName }),
            tags: zone ? [tr(`league.zoneShort.${zone}`)] : [],
            action:
              where === 'final'
                ? null
                : { key: 'league.view.final', link: ['/udt/league/final'], tone: '' },
          },
        }
      : null;
  }
  const home = n.home.me;
  const opp = home ? n.away : n.home;
  const short = (me.lineup ?? LINEUP_SIZE) < LINEUP_SIZE;
  const tags = [
    when(n.scheduledAt),
    n.kind === 'league' ? tr('league.matchday', { n: n.matchday }) : tr(`league.kind.${n.kind}`),
    tr(home ? 'league.an.home' : 'league.an.away'),
  ];
  if (n.map) tags.push(tr('league.mapIs', { map: n.map }));
  else if (n.kind === 'league')
    tags.push(home ? tr('league.fy.mapYou') : tr('league.fy.mapOpp', { name: opp.name }));
  return {
    row,
    zone,
    strip: {
      ...base,
      tone: short ? 'hot' : 'dt',
      label: tr('league.next'),
      title: tr(home ? 'league.fy.vs' : 'league.fy.at', { name: opp.name }),
      note: short ? tr('udt.fd.lineup', { n: me.lineup ?? 0, of: LINEUP_SIZE }) : null,
      tags,
      action: {
        key: short ? 'league.fy.setLineup' : 'league.fy.lineup',
        link: ['/udt/team'],
        tone: short ? 'udt' : '',
      },
    },
  };
}
