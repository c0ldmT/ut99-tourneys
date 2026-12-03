import { computeBracket, type BracketDefinition } from '@tourney/bracket';
import { describe, expect, it } from 'vitest';
import { pathFrom, pathNext, roundLabel, sideLabel } from '../src/app/core/match-path';

const slots = ['a', 'b', 'c', 'd'];
const def = (format: 'single' | 'double'): BracketDefinition => ({
  format,
  size: 4,
  slots,
  grandFinalReset: true,
  bestOf: { default: 1 },
});

describe('match path (decision 424)', () => {
  it('single elimination: semi finals feed the final, the loser of a semi final is out', () => {
    let b = computeBracket(def('single'), []);
    const semi = b.matches.find((m) => m.round === 1)!;
    const final = b.matches.find((m) => m.stage === 'final')!;
    expect(roundLabel(b, semi.id)).toEqual({ key: 'match.stage.semifinal' });
    expect(roundLabel(b, final.id)).toEqual({ key: 'match.stage.final' });
    expect(sideLabel(b, semi.id)).toBeNull();
    expect(pathFrom(b, semi.id)).toEqual([]);
    expect(pathFrom(b, final.id).map((f) => [f.matchId, f.role])).toEqual([
      ['W1-1', 'winner'],
      ['W1-2', 'winner'],
    ]);
    const [x, y] = semi.entrants as [string, string];
    b = computeBracket(def('single'), [
      {
        matchId: semi.id,
        entrants: [x, y],
        winnerId: x,
        outcome: 'played',
        games: [{ map: 'DM-Deck16][', scores: { [x]: 20, [y]: 5 }, winnerId: x }],
      },
    ]);
    const next = pathNext(b, semi.id);
    expect(next.winner?.id).toBe(final.id);
    expect(next.loser).toBeNull();
    expect(next.loserPlace).toBe(3);
  });

  it('double elimination: sides, rounds and where the loser goes', () => {
    const b = computeBracket(def('double'), []);
    expect(sideLabel(b, 'W1-1')).toBe('bracket.winners');
    expect(sideLabel(b, 'L1-1')).toBeNull();
    expect(roundLabel(b, 'L1-1')).toEqual({ key: 'match.stage.lbRound', params: { n: 1 } });
    expect(roundLabel(b, 'L2-1')).toEqual({ key: 'match.stage.lbFinal' });
    expect(roundLabel(b, 'W1-1')).toEqual({ key: 'match.stage.semifinal' });
    expect(roundLabel(b, 'W2-1')).toEqual({ key: 'match.stage.wbFinal' });
    expect(sideLabel(b, 'W2-1')).toBeNull();
    const big = computeBracket({ ...def('double'), size: 8, slots: 'abcdefgh'.split('') }, []);
    expect(roundLabel(big, 'W1-1')).toEqual({ key: 'match.stage.quarterfinal' });
    expect(roundLabel(big, 'L2-1')).toEqual({ key: 'match.stage.lbRound', params: { n: 2 } });
    const next = pathNext(b, 'W1-1');
    expect(next.winner?.id).toBe('W2-1');
    expect(next.loser?.id).toBe('L1-1');
  });
});
