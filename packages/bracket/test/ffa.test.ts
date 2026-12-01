import { describe, expect, it } from 'vitest';
import { computeBracket, FFA_MATCH, type BracketDefinition } from '../src/index.js';

const field = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const def = (slots = field): BracketDefinition => ({
  format: 'ffa',
  size: slots.length,
  slots,
  grandFinalReset: false,
  bestOf: { default: 1 },
});

describe('free for all (Neuro Brawl, decision 397)', () => {
  it('is one match of every entrant, ready at once', () => {
    const s = computeBracket(def(), []);
    expect(s.matches).toHaveLength(1);
    expect(s.matches[0]).toMatchObject({ id: FFA_MATCH, status: 'ready', entrants: ['a', 'b'] });
    expect(s.matches[0]!.field).toEqual(field);
    expect(s.status).toBe('running');
    expect(() => computeBracket(def(['a']), [])).toThrow();
    expect(() => computeBracket({ ...def(), size: 40 }, [])).toThrow();
  });

  it('takes any entrant as the winner and places everyone by the ranking', () => {
    const ranking = ['e', 'c', 'a', 'g', 'b', 'f', 'd'];
    const s = computeBracket(def(), [
      { matchId: FFA_MATCH, entrants: ['a', 'b'], winnerId: 'e', outcome: 'played', ranking },
    ]);
    expect(s.status).toBe('finished');
    expect(s.championId).toBe('e');
    expect(s.matches[0]).toMatchObject({ winnerId: 'e', loserId: 'c' });
    expect(s.standings.map((x) => [x.entrantId, x.placement])).toEqual(
      ranking.map((id, i) => [id, i + 1]),
    );
  });

  it('refuses a winner outside the field or a ranking that does not fit', () => {
    const bad = (r: Partial<{ winnerId: string; ranking: string[] }>) =>
      computeBracket(def(), [
        { matchId: FFA_MATCH, entrants: ['a', 'b'], winnerId: 'a', outcome: 'played', ...r },
      ]);
    expect(bad({ winnerId: 'z' }).issues[0]?.code).toBe('invalid_winner');
    expect(bad({ ranking: ['b', 'a'] }).issues[0]?.code).toBe('invalid_winner');
    expect(bad({ ranking: ['a', 'a'] }).issues[0]?.code).toBe('invalid_winner');
    // without a ranking: the winner first, the others share the next place
    const s = bad({ winnerId: 'c' });
    expect(s.championId).toBe('c');
    expect(s.standings.filter((x) => x.placement === 2)).toHaveLength(6);
  });
});
