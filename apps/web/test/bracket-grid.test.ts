import { computeBracket, type BracketState, type MatchResult } from '@tourney/bracket';
import { describe, expect, it } from 'vitest';
import {
  bracketGrid,
  initials,
  matchScore,
  sideColumns,
  slotSource,
  startColumn,
} from '../src/app/bracket/grid';
import { matchLabel, roundName, roundSide } from '../src/app/core/match-path';

const slots = (n: number) => Array.from({ length: n }, (_, i) => `e${i + 1}`);
const bracket = (format: 'single' | 'double', size: 4 | 8 | 16 | 32, results: MatchResult[] = []) =>
  computeBracket(
    { format, size, slots: slots(size), grandFinalReset: true, bestOf: { default: 1 } },
    results,
  );
const names = (b: BracketState, side: 'W' | 'L') =>
  sideColumns(b, side).map((c) => {
    const n = roundName(c.ref);
    return n.params ? `${n.key}(${n.params['n']})` : n.key;
  });

describe('bracket grid (decision 432)', () => {
  it('single elimination: a match spans the rows of the two matches feeding it', () => {
    const g = bracketGrid(sideColumns(bracket('single', 8), 'W'));
    expect(g.columns.map((c) => c.matches.length)).toEqual([4, 2, 1]);
    expect(g.rows).toBe(4);
    const cell = (id: string) => g.cells.find((c) => c.match.id === id)!;
    expect(cell('W1-3')).toMatchObject({ col: 1, row: 3, span: 1, fed: false, out: 'top' });
    expect(cell('W1-4')).toMatchObject({ row: 4, out: 'bottom' });
    expect(cell('W2-2')).toMatchObject({ col: 2, row: 3, span: 2, fed: true, out: 'bottom' });
    expect(cell('W3-1')).toMatchObject({ col: 3, row: 1, span: 4, fed: true, out: null });
  });

  it('names the rounds of the winners side by their size', () => {
    expect(names(bracket('single', 4), 'W')).toEqual([
      'match.stage.semifinal',
      'match.stage.final',
    ]);
    expect(names(bracket('single', 32), 'W')).toEqual([
      'match.round(1)',
      'match.stage.round16',
      'match.stage.quarterfinal',
      'match.stage.semifinal',
      'match.stage.final',
    ]);
    const d = bracket('double', 8);
    expect(names(d, 'W')).toEqual([
      'match.stage.quarterfinal',
      'match.stage.semifinal',
      'match.stage.wbFinal',
      'match.stage.grandFinal',
    ]);
    expect(names(d, 'L')).toEqual([
      'match.stage.lbRound(1)',
      'match.stage.lbRound(2)',
      'match.stage.lbRound(3)',
      'match.stage.lbFinal',
    ]);
    // The side is said apart only where the name does not carry it.
    const [quarter, , final, grand] = sideColumns(d, 'W');
    expect(roundSide(quarter!.ref)).toBe('bracket.winners');
    expect(roundSide(final!.ref)).toBeNull();
    expect(roundSide(grand!.ref)).toBeNull();
    expect(roundSide(sideColumns(d, 'L')[0]!.ref)).toBeNull();
    expect(roundSide(sideColumns(bracket('single', 8), 'W')[0]!.ref)).toBeNull();
    // Without the round's size (older data) the stage names the last two rounds.
    expect(roundName({ side: 'W', round: 2, stage: 'semifinal', double: false })).toEqual({
      key: 'match.stage.semifinal',
    });
    expect(roundName({ side: 'W', round: 1, stage: null, double: false })).toEqual({
      key: 'match.round',
      params: { n: 1 },
    });
  });

  it('double elimination: both sides without overlaps, the grand final after the winners', () => {
    for (const size of [4, 8, 16, 32] as const) {
      const b = bracket('double', size);
      const rounds = Math.log2(size);
      const w = bracketGrid(sideColumns(b, 'W'));
      const l = bracketGrid(sideColumns(b, 'L'));
      // The decider of the grand final is not shown before it is needed.
      expect(w.columns).toHaveLength(rounds + 1);
      expect(w.columns.at(-1)!.matches[0]!.id).toBe('GF1');
      expect(l.columns).toHaveLength(2 * (rounds - 1));
      expect(w.rows).toBe(size / 2);
      expect(l.rows).toBe(size / 4);
      for (const g of [w, l]) {
        for (const c of g.cells) {
          // Every match after the first round is fed by a match shown.
          expect(c.fed, c.match.id).toBe(c.col > 1);
          for (const o of g.cells)
            if (o !== c && o.col === c.col)
              expect(c.row + c.span <= o.row || o.row + o.span <= c.row, c.match.id).toBe(true);
        }
        // Every column fills the rows of the first one.
        for (let col = 1; col <= g.columns.length; col++)
          expect(g.cells.filter((c) => c.col === col).reduce((n, c) => n + c.span, 0)).toBe(g.rows);
      }
      // The losers side: a round of the same size joins straight, a round of half the size in pairs.
      const joins = (col: number) =>
        new Set(l.cells.filter((c) => c.col === col).map((c) => c.out));
      expect([...joins(1)]).toEqual(['straight']);
      if (size > 4) expect(joins(2)).toEqual(new Set(['top', 'bottom']));
      // The winners final goes straight into the grand final.
      expect(w.cells.find((c) => c.col === rounds)!.out).toBe('straight');
    }
  });

  it('shows the decider of the grand final once it has its players', () => {
    const b = bracket('double', 4);
    expect(sideColumns(b, 'W').map((c) => c.key)).toEqual(['W1', 'W2', 'GF1']);
    const needed: BracketState = {
      ...b,
      matches: b.matches.map((m) => (m.id === 'GF2' ? { ...m, entrants: ['e1', 'e2'] } : m)),
    };
    expect(sideColumns(needed, 'W').map((c) => c.key)).toEqual(['W1', 'W2', 'GF1', 'GF2']);
    const skipped: BracketState = {
      ...b,
      matches: b.matches.map((m) => (m.id === 'GF2' ? { ...m, status: 'void' as const } : m)),
    };
    expect(sideColumns(skipped, 'W').map((c) => c.key)).toEqual(['W1', 'W2', 'GF1']);
  });

  it('starts at a later round without gaps (round tabs on a phone)', () => {
    const cols = sideColumns(bracket('single', 16), 'W');
    const g = bracketGrid(cols, 2);
    expect(g.columns.map((c) => c.key)).toEqual(['W3', 'W4']);
    expect(g.rows).toBe(2);
    expect(g.cells.map((c) => [c.match.id, c.row, c.span, c.fed])).toEqual([
      ['W3-1', 1, 1, false],
      ['W3-2', 2, 1, false],
      ['W4-1', 1, 2, true],
    ]);
    // Beyond the last round: the last round.
    expect(bracketGrid(cols, 9).columns.map((c) => c.key)).toEqual(['W4']);
  });

  it('opens a phone at the round of the viewer, else at the first round to play', () => {
    const win = (matchId: string, a: string, b: string): MatchResult => ({
      matchId,
      entrants: [a, b],
      winnerId: a,
      outcome: 'played',
      games: [{ winnerId: a, scores: { [a]: 20, [b]: 5 } }],
    });
    const fresh = sideColumns(bracket('single', 8), 'W');
    expect(startColumn(fresh)).toBe(0);
    const r1 = [
      win('W1-1', 'e1', 'e2'),
      win('W1-2', 'e3', 'e4'),
      win('W1-3', 'e5', 'e6'),
      win('W1-4', 'e7', 'e8'),
    ];
    const second = sideColumns(bracket('single', 8, r1), 'W');
    expect(startColumn(second)).toBe(1);
    expect(startColumn(second, 'e1')).toBe(1);
    // Out of the tournament: the round being played.
    expect(startColumn(second, 'e2')).toBe(1);
    const over = sideColumns(
      bracket('single', 8, [
        ...r1,
        win('W2-1', 'e1', 'e3'),
        win('W2-2', 'e5', 'e7'),
        win('W3-1', 'e1', 'e5'),
      ]),
      'W',
    );
    expect(startColumn(over)).toBe(1);
    // Double elimination: a player who lost plays on the losers side.
    const d = bracket('double', 8, [win('W1-1', 'e1', 'e2')]);
    expect(startColumn(sideColumns(d, 'L'), 'e2')).toBe(0);
    expect(startColumn(sideColumns(d, 'W'), 'e2')).toBe(0);
  });

  it('says who takes an open place', () => {
    const b = bracket('double', 8);
    expect(slotSource(b, b.byId['W1-1']!, 0)).toBeNull();
    const semi = slotSource(b, b.byId['W2-1']!, 1)!;
    expect([semi.role, semi.match.id]).toEqual(['winner', 'W1-2']);
    const drop = slotSource(b, b.byId['L1-1']!, 0)!;
    expect([drop.role, drop.match.id]).toEqual(['loser', 'W1-1']);
    const grand = slotSource(b, b.byId['GF1']!, 1)!;
    expect([grand.role, grand.match.stage]).toEqual(['winner', 'lbFinal']);
    // Matches by their round: numbered where the round has several, "match" after a number.
    const tr = (k: string, p?: Record<string, string | number>) =>
      p ? `${k}(${Object.values(p).join(',')})` : k;
    expect(matchLabel(b, 'W1-3', tr)).toBe('bracket.nth(match.stage.quarterfinal,3)');
    expect(matchLabel(b, 'L1-2', tr)).toBe('bracket.nthMatch(match.stage.lbRound(1),2)');
    expect(matchLabel(b, 'W3-1', tr)).toBe('match.stage.wbFinal');
    expect(matchLabel(b, 'GF1', tr)).toBe('match.stage.grandFinal');
  });

  it('makes two letters of a name', () => {
    expect(initials('Nexus Gaming')).toBe('NG');
    expect(initials('Xan')).toBe('XA');
    expect(initials('xX_DarkLord_Xx')).toBe('XD');
    expect(initials('[T5] Test Team 5')).toBe('TT');
    expect(initials('Ä')).toBe('Ä');
  });

  it('shows frags for one game, games won for a series, live scores while playing', () => {
    const s = computeBracket(
      {
        format: 'single',
        size: 8,
        slots: slots(8),
        grandFinalReset: false,
        bestOf: { default: 3 },
      },
      [],
    );
    const m = s.byId['W1-1']!;
    expect(matchScore(m, [], null)).toEqual(['', '']);
    const games = [{ winnerId: 'e1', scores: { e1: 20, e2: 5 } }];
    expect(matchScore(m, games, { matchId: 'W1-1', scores: { e1: 3, e2: 7 } })).toEqual([
      '1 (3)',
      '0 (7)',
    ]);
    const result: MatchResult = {
      matchId: 'W1-1',
      entrants: ['e1', 'e2'],
      winnerId: 'e1',
      outcome: 'played',
      games: [...games, { winnerId: 'e1', scores: { e1: 20, e2: 19 } }],
    };
    const done = computeBracket(s.definition, [result]).byId['W1-1']!;
    expect(matchScore(done, [], null)).toEqual(['2', '0']);
    const bo1 = computeBracket({ ...s.definition, bestOf: { default: 1 } }, [
      { ...result, games: [games[0]!] },
    ]);
    expect(matchScore(bo1.byId['W1-1']!, [], null)).toEqual(['20', '5']);
  });

  it('shows run times in a Monster Hunt race', () => {
    const def = {
      format: 'single' as const,
      size: 8 as const,
      slots: slots(8),
      grandFinalReset: false,
      bestOf: { default: 1 },
    };
    const m = computeBracket(def, []).byId['W1-1']!;
    const live = {
      matchId: 'W1-1',
      race: { runner: 'e2', timeMs: 61_000, penaltyMs: 5_000 },
    };
    expect(matchScore(m, [], live, true)).toEqual(['', '▶ 1:06.0']);
    // The first run is over, the second team runs: both times are in the bracket.
    const firstRun = [{ entrantId: 'e1', timeMs: 287_600, penaltyMs: 150_000 }];
    expect(matchScore(m, [], live, true, firstRun)).toEqual(['7:17.6', '▶ 1:06.0']);
    // Between the runs (no live run yet): the finished run stays.
    expect(matchScore(m, [], null, true, firstRun)).toEqual(['7:17.6', '']);
    const done = computeBracket(def, [
      {
        matchId: 'W1-1',
        entrants: ['e1', 'e2'],
        winnerId: 'e1',
        outcome: 'played',
        games: [{ winnerId: 'e1', scores: { e1: 310_000, e2: 315_400 } }],
      },
    ]).byId['W1-1']!;
    expect(matchScore(done, [], null, true)).toEqual(['5:10.0', '5:15.4']);
    // Bo3: games won, then the times of the game in progress.
    const bo3 = computeBracket({ ...def, bestOf: { default: 3 } }, []).byId['W1-1']!;
    const played = [{ winnerId: 'e1', scores: { e1: 310_000, e2: 315_400 } }];
    const run2 = [{ entrantId: 'e2', timeMs: 200_000, penaltyMs: 10_000 }];
    const live1 = { matchId: 'W1-1', race: { runner: 'e1', timeMs: 30_000, penaltyMs: 0 } };
    expect(matchScore(bo3, played, live1, true, run2)).toEqual(['1 ▶ 0:30.0', '0 3:30.0']);
    // Runs of a finished match are ignored (the result decides).
    expect(matchScore(done, [], live, true, firstRun)).toEqual(['5:10.0', '5:15.4']);
  });
});
