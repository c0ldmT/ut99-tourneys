import { describe, expect, it } from 'vitest';
import {
  gameState,
  leagueFinale,
  leagueForYou,
  leagueZone,
  moneyBands,
  openMatchday,
  playedMatchday,
} from '../src/app/core/league-page';
import type { LeagueClubRef, LeagueGame, LeagueRow, LeagueView } from '../src/app/core/types';

const tr = (k: string, p?: Record<string, string | number>) =>
  p ? `${k}(${Object.values(p).join(',')})` : k;
const when = (iso: string) => `at ${iso.slice(11, 16)}`;

const club = (id: string, over: Partial<LeagueClubRef> = {}): LeagueClubRef => ({
  id,
  name: id.toUpperCase(),
  tag: id,
  manager: true,
  me: false,
  ...over,
});

/** A tier of eight: `p1` … `p8` (Pro Series) or `d1` … `d8`; `mine` marks the viewer's club. */
function rows(prefix: string, mine?: number): LeagueRow[] {
  return Array.from({ length: 8 }, (_, i) => ({
    ...club(`${prefix}${i + 1}`, { me: mine === i + 1, manager: i % 3 !== 2 }),
    club: `${prefix}${i + 1}`,
    place: i + 1,
    played: 7,
    won: 7 - i,
    wonOt: 0,
    lostOt: 0,
    lost: i,
    fragsFor: 300 - i * 10,
    fragsAgainst: 250,
    points: (7 - i) * 2,
    form: ['W', 'L', 'W'],
    strength: null,
    move: 0,
  }));
}

function game(
  over: Omit<Partial<LeagueGame>, 'home' | 'away'> & { id: string; home: string; away: string },
): LeagueGame {
  const { home, away, ...rest } = over;
  return {
    tier: 0,
    matchday: 8,
    kind: 'league',
    day: '2026-12-13',
    scheduledAt: '2026-12-13T17:00:00.000Z',
    real: true,
    map: null,
    status: 'scheduled',
    homeFrags: null,
    awayFrags: null,
    overtime: false,
    winner: null,
    homeWins: null,
    awayWins: null,
    postponed: 0,
    tournament: null,
    ...rest,
    home: club(home, { me: home === 'p6' }),
    away: club(away, { me: away === 'p6' }),
  };
}

function view(over: Partial<LeagueView> = {}): LeagueView {
  return {
    season: 3,
    enabled: true,
    seasons: [3],
    today: '2026-12-13',
    run: {
      season: 3,
      test: false,
      status: 'running',
      tiers: 2,
      size: 8,
      perEvening: 1,
      tableMoney: true,
      startedAt: '',
      endedAt: null,
      plan: { slotTime: '17:00', evenings: [], relegation: '2026-12-20', final: '2026-12-21' },
      matchdays: 14,
    },
    myClub: { ...club('p6', { me: true }), tier: 0, lineup: 5 },
    tables: [
      { tier: 0, rows: rows('p', 6), final: false },
      { tier: 1, rows: rows('d'), final: false },
    ],
    matchdays: [8],
    conference: [],
    fixtures: [],
    next: null,
    rules: {
      fragLimit: 50,
      timeLimitMin: 15,
      tableMoney: [1200, 700, 400, 200],
      tierMult: [1.4, 1],
    },
    final: [],
    ...over,
  } as LeagueView;
}

describe('league pages (decision 439)', () => {
  it('names the zones of two tiers of eight', () => {
    const zone = (tier: number) =>
      Array.from({ length: 8 }, (_, i) => leagueZone(tier, i + 1, 2, 8)).join(',');
    expect(zone(0)).toBe('final,final,final,final,rel,rel,down,down');
    expect(zone(1)).toBe('up,up,relup,relup,,,,');
    // One tier: only the final four.
    expect(leagueZone(0, 8, 1, 8)).toBe('');
  });

  it('tells a played game from one on the server and one to come', () => {
    expect(gameState(game({ id: 'a', home: 'p1', away: 'p2', winner: 'p1' }))).toBe('done');
    const checkIn = { id: 't', phase: 'checkIn' as const };
    expect(gameState(game({ id: 'b', home: 'p1', away: 'p2', tournament: checkIn }))).toBe('live');
    const drawn = { id: 't', phase: 'seeded' as const };
    expect(gameState(game({ id: 'c', home: 'p1', away: 'p2', tournament: drawn }))).toBe('open');
  });

  it('opens the matchday of the evening, else the next open one', () => {
    const fixtures = [
      game({ id: 'a', home: 'p1', away: 'p2', matchday: 7, winner: 'p1' }),
      game({ id: 'b', home: 'p3', away: 'p4', matchday: 9 }),
    ];
    expect(playedMatchday(view({ fixtures }))).toBe(7);
    expect(openMatchday(view({ fixtures }))).toBe(8);
    expect(openMatchday(view({ fixtures, matchdays: [] }))).toBe(9);
    expect(openMatchday(view({ fixtures: [fixtures[0]!], matchdays: [] }))).toBe(14);
  });

  it('shows the finale as the tables stand while the season runs', () => {
    const f = leagueFinale(view());
    expect(f.projected).toBe(true);
    // Final four: 1 against 4 and 2 against 3, the final still open.
    expect(f.semis.map((p) => `${p.home?.id}-${p.away?.id}`)).toEqual(['p1-p4', 'p2-p3']);
    expect(f.semis[0]).toMatchObject({ homePlace: 1, awayPlace: 4, game: null });
    expect(f.final.home).toBeNull();
    // Relegation: the upper tier's 6 and 5 against the lower tier's 3 and 4.
    expect(f.relegation.map((p) => `${p.home?.id}-${p.away?.id}`).sort()).toEqual([
      'p5-d4',
      'p6-d3',
    ]);
    // Direct moves only: two up, two down.
    const up = f.moves.find((m) => m.up)!;
    const down = f.moves.find((m) => !m.up)!;
    expect(up.clubs.map((c) => c.club.id)).toEqual(['d1', 'd2']);
    expect(down.clubs.map((c) => c.club.id).sort()).toEqual(['p7', 'p8']);
    expect(up.clubs.every((c) => c.how === 'direct')).toBe(true);
    expect(f.champion).toBeNull();
  });

  it('takes the fixtures of the finale once the league made them', () => {
    const t = { id: 't', phase: 'finished' as const };
    const fixtures = [
      game({ id: 's1', kind: 'semi', home: 'p1', away: 'p4', winner: 'p1', tournament: t }),
      game({ id: 's2', kind: 'semi', home: 'p2', away: 'p3', winner: 'p3', tournament: t }),
      game({ id: 'f', kind: 'final', home: 'p1', away: 'p3', winner: 'p3', tournament: t }),
      game({ id: 'th', kind: 'third', home: 'p4', away: 'p2', winner: 'p4', tournament: t }),
      // The lower club wins one tie, the upper one keeps its place in the other.
      game({ id: 'r1', kind: 'relegation', tier: 1, home: 'p6', away: 'd3', winner: 'd3' }),
      game({ id: 'r2', kind: 'relegation', tier: 1, home: 'p5', away: 'd4', winner: 'p5' }),
    ];
    const v = view({ fixtures });
    v.run!.status = 'done';
    const f = leagueFinale(v);
    expect(f.projected).toBe(false);
    expect(f.champion?.id).toBe('p3');
    expect(f.final.game?.id).toBe('f');
    expect(f.relegation.map((p) => [p.homePlace, p.awayPlace])).toEqual([
      [6, 3],
      [5, 4],
    ]);
    const up = f.moves.find((m) => m.up)!;
    const down = f.moves.find((m) => !m.up)!;
    expect(up.clubs.map((c) => `${c.club.id}:${c.how}`)).toEqual([
      'd1:direct',
      'd2:direct',
      'd3:won',
    ]);
    expect(down.clubs.map((c) => `${c.club.id}:${c.how}`).sort()).toEqual([
      'p6:lost',
      'p7:direct',
      'p8:direct',
    ]);
    // The viewer (p6) lost the tie: the strip says how the season ended.
    const fy = leagueForYou(v, tr, when, 'table')!;
    expect(fy.strip.label).toBe('league.fy.season');
    expect(fy.strip.tags).toEqual(['league.fy.down', 'league.fy.relLost']);
    expect(fy.strip.action?.link).toEqual(['/udt/league/final']);
    expect(leagueForYou(v, tr, when, 'final')!.strip.action).toBeNull();
  });

  it('says the next league game for the viewer, the lineup first when it is short', () => {
    const next = {
      ...game({ id: 'n', home: 'p3', away: 'p6', map: null }),
      place: 3,
      awayPlace: 6,
      canPickMap: false,
    };
    const fy = leagueForYou(view({ next }), tr, when, 'table')!;
    expect(fy.zone).toBe('rel');
    expect(fy.row?.place).toBe(6);
    expect(fy.strip).toMatchObject({
      tone: 'dt',
      label: 'league.next',
      title: 'league.fy.at(P3)',
      note: null,
      action: { key: 'league.fy.lineup', link: ['/udt/team'] },
    });
    expect(fy.strip.tags).toEqual([
      'at 17:00',
      'league.matchday(8)',
      'league.an.away',
      'league.fy.mapOpp(P3)',
    ]);
    // Three of five bots in the lineup: urgent, and the way on sets it.
    const short = leagueForYou(
      view({ next, myClub: { ...club('p6', { me: true }), tier: 0, lineup: 3 } }),
      tr,
      when,
      'table',
    )!;
    expect(short.strip).toMatchObject({
      tone: 'hot',
      note: 'udt.fd.lineup(3,5)',
      action: { key: 'league.fy.setLineup' },
    });
    // The own game on the server is the first tile: no strip. A viewer without a club: none.
    const live = game({
      id: 'l',
      home: 'p3',
      away: 'p6',
      tournament: { id: 't', phase: 'running' },
    });
    expect(leagueForYou(view({ next, conference: [live] }), tr, when, 'table')).toBeNull();
    expect(leagueForYou(view({ next, myClub: null }), tr, when, 'table')).toBeNull();
  });

  it('pays the table money per band of four places, times tier and reward index', () => {
    expect(moneyBands(view(), 0)).toEqual([
      { from: 1, to: 4, amount: 1680 },
      { from: 5, to: 8, amount: 980 },
    ]);
    const v = view();
    v.rules!.rewardIndex = 0.84;
    expect(moneyBands(v, 1).map((b) => b.amount)).toEqual([1010, 590]);
    v.run!.tableMoney = false;
    expect(moneyBands(v, 0)).toEqual([]);
  });
});
