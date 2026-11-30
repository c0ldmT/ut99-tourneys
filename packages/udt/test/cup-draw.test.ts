import { describe, expect, it } from 'vitest';
import { drawOrder, lotOf, shareOf, type DrawEntry } from '../src/cup-draw.js';

/** A season of draws: every cup takes its places in draw order, the standings follow. */
function season(cups: { id: string; size: number; entries: string[] }[]) {
  const st = new Map<string, { played: number; fair: number }>();
  const get = (u: string) => st.get(u) ?? { played: 0, fair: 0 };
  let worst = 0;
  let longest = 0;
  const waiting = new Map<string, number>();
  for (const c of cups) {
    const order = drawOrder(
      c.entries.map((u) => ({ userId: u, ...get(u) })),
      c.id,
    );
    const share = shareOf(c.size, c.entries.length);
    order.forEach((e, i) => {
      const drawn = i < c.size;
      st.set(e.userId, { played: e.played + (drawn ? 1 : 0), fair: e.fair + share });
      const w = drawn ? 0 : (waiting.get(e.userId) ?? 0) + 1;
      waiting.set(e.userId, w);
      longest = Math.max(longest, w);
    });
    for (const s of st.values()) worst = Math.max(worst, Math.abs(s.played - s.fair));
  }
  return { st, worst, longest };
}

const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `u${from + i}`);

describe('cup draw: fair share (decision 392)', () => {
  it('a share is places over entries, at most 1', () => {
    expect(shareOf(8, 10)).toBeCloseTo(0.8);
    expect(shareOf(8, 5)).toBe(1);
    expect(shareOf(8, 0)).toBe(0);
    expect(shareOf(0, 4)).toBe(0);
  });

  it('the lot is fixed per cup and manager and differs between cups', () => {
    expect(lotOf('c1', 'u1')).toBe(lotOf('c1', 'u1'));
    expect(lotOf('c1', 'u1')).toBeGreaterThanOrEqual(0);
    expect(lotOf('c1', 'u1')).toBeLessThan(1);
    const a = ids(20).map((u) => lotOf('c1', u));
    const b = ids(20).map((u) => lotOf('c2', u));
    expect(a).not.toEqual(b);
  });

  it('furthest behind the fair share first, ties by the lot', () => {
    const e: DrawEntry[] = [
      { userId: 'ahead', played: 6, fair: 5 },
      { userId: 'behind', played: 3, fair: 5 },
      { userId: 'new', played: 0, fair: 0 },
      { userId: 'even', played: 5, fair: 5 },
    ];
    const order = drawOrder(e, 'cup').map((x) => x.userId);
    expect(order[0]).toBe('behind');
    expect(order.at(-1)).toBe('ahead');
    // the new team and the even one are tied: the cup's lot decides
    const tied = ['new', 'even'].sort((x, y) => lotOf('cup', x) - lotOf('cup', y));
    expect(order.slice(1, 3)).toEqual(tied);
  });

  it('the same managers on every cup: everybody plays as often as the others', () => {
    // 32 managers, 20 cups of 8 and 2 of 16: 192 places, 6 each
    const cups = Array.from({ length: 22 }, (_, i) => ({
      id: `c${i}`,
      size: i === 6 || i === 15 ? 16 : 8,
      entries: ids(32),
    }));
    const { st, worst } = season(cups);
    expect([...st.values()].map((s) => s.played)).toEqual(new Array(32).fill(6));
    expect(worst).toBeLessThan(1);
  });

  it('managers joining during the season: no one falls behind by a whole cup, the first ones are not shut out', () => {
    // 9 at the start, 64 from cup 15 on
    const cups = Array.from({ length: 22 }, (_, i) => ({
      id: `g${i}`,
      size: i === 6 || i === 15 ? 16 : 8,
      entries: ids(Math.round(9 + 55 * Math.min(1, i / 14))),
    }));
    const { worst, longest } = season(cups);
    expect(worst).toBeLessThan(1);
    // 64 managers on 8 places: 7 cups without a place in a row is what the numbers give
    expect(longest).toBeLessThanOrEqual(7);
  });

  it('random seasons (2-120 managers, growing, cups of 4-32, not everybody everywhere): always within one cup', () => {
    let seed = 7;
    const rnd = () =>
      ((seed = (Math.imul(seed ^ (seed >>> 15), 2246822507) + 0x9e3779b9) | 0) >>> 0) / 4294967296;
    for (let trial = 0; trial < 150; trial++) {
      const max = 2 + Math.floor(rnd() * 119);
      let active = 1 + Math.floor(rnd() * max);
      const keen = Array.from({ length: max }, () => 0.3 + rnd() * 0.7);
      const cups: { id: string; size: number; entries: string[] }[] = [];
      for (let c = 0; c < 50; c++) {
        if (rnd() < 0.3) active = Math.min(max, active + Math.floor(rnd() * 10));
        const entries = ids(active).filter((_, u) => rnd() < keen[u]!);
        if (entries.length)
          cups.push({
            id: `t${trial}-${c}`,
            size: [4, 8, 8, 8, 16, 32][Math.floor(rnd() * 6)]!,
            entries,
          });
      }
      expect(season(cups).worst).toBeLessThan(1);
    }
  });
});
