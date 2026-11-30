import { describe, expect, it } from 'vitest';
import { DEATH_MS, fade, FxTracker, trackHits } from '../src/app/core/live-fx';
import type { Dot } from '../src/app/core/live-map';

const dot = (key: string, x = 0): Dot => ({
  key,
  name: key,
  side: null,
  bot: true,
  monster: false,
  boss: false,
  x,
  y: 0,
  z: 40,
  angle: 0,
  firing: false,
});

describe('deaths and hits of the live map (decision 382)', () => {
  it('finds a death where a pawn was last, and its hits', () => {
    const fx = new FxTracker();
    fx.frame([dot('p0', 10), dot('p1', 20)], 1000, [], 0);
    const a = fx.frame([dot('p0', 12), dot('p1', 22)], 1250, [{ key: 'p1', amount: 30 }], 16);
    expect(a.hits).toMatchObject([{ key: 'p1', amount: 30, x: 22 }]);
    const b = fx.frame([dot('p0', 14)], 1500, [], 32);
    expect(b.deaths).toMatchObject([{ key: 'p1', x: 22, z: 40 }]);
    expect(fx.deaths).toHaveLength(1);
    // the mark is gone after its time
    fx.frame([dot('p0', 14)], 1600, [], 32 + DEATH_MS);
    expect(fx.deaths).toHaveLength(0);
  });

  it('a seek or everybody gone at once is no death', () => {
    const fx = new FxTracker();
    fx.frame([dot('p0'), dot('p1')], 1000, [], 0);
    expect(fx.frame([dot('p0')], 9000, [{ key: 'p0', amount: 5 }], 16)).toEqual({
      deaths: [],
      hits: [],
    });
    fx.frame([dot('p0'), dot('p1')], 9100, [], 32);
    expect(fx.frame([], 9200, [], 48).deaths).toEqual([]);
    expect(fx.frame([dot('p0')], 500, [], 64).deaths).toEqual([]);
  });

  it('reads the hits of a stored track between two seconds', () => {
    const rows = [
      [1, 0, 10],
      [1.5, 0, 5, 3, 40],
      [2.25, 3, 12],
    ];
    expect(trackHits(rows, 1, 2)).toEqual([
      { key: 'p0', amount: 5 },
      { key: 'p3', amount: 40 },
    ]);
    expect(trackHits(rows, 2, 1)).toEqual([]);
    expect(trackHits(undefined, 0, 9)).toEqual([]);
  });

  it('fades out at the end of a life', () => {
    expect(fade(0, 1000)).toBe(1);
    expect(fade(850, 1000)).toBeCloseTo(0.5);
    expect(fade(1000, 1000)).toBe(0);
  });
});
