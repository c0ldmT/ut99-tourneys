import { describe, expect, it } from 'vitest';
import {
  BRAWL_MAX,
  DEFAULT_BRAWL,
  basePrizes,
  baseRate,
  brawlLimits,
  brawlPrizes,
  drawMode,
  drawSize,
  idealRange,
  isoWeek,
  measuredRate,
  pickMap,
  pickStart,
  plannedRate,
  wealthBrake,
} from '../src/brawl.js';

describe('Neuro Brawl rules (decision 395)', () => {
  it('names ISO weeks', () => {
    expect(isoWeek('2026-12-01')).toBe('2026-W49');
    expect(isoWeek('2026-12-06')).toBe('2026-W49');
    expect(isoWeek('2026-12-07')).toBe('2026-W50');
    expect(isoWeek('2021-01-03')).toBe('2020-W53');
    expect(isoWeek('2024-12-30')).toBe('2025-W01');
  });

  it('draws the size of the week within the range, all sizes over many weeks', () => {
    const seen = new Set<number>();
    for (let w = 1; w <= 200; w++) {
      const n = drawSize(`2026-W${w}`);
      expect(n).toBeGreaterThanOrEqual(8);
      expect(n).toBeLessThanOrEqual(16);
      seen.add(n);
    }
    expect(seen.size).toBe(9);
    expect(drawSize('2026-W49')).toBe(drawSize('2026-W49'));
    expect(drawSize('x', { ...DEFAULT_BRAWL, sizeMin: 40, sizeMax: 50 })).toBe(BRAWL_MAX);
    expect(drawSize('x', { ...DEFAULT_BRAWL, sizeMin: 12, sizeMax: 12 })).toBe(12);
  });

  it('draws the mode by the weight unless the admin fixed it', () => {
    let lms = 0;
    for (let w = 0; w < 400; w++) if (drawMode(`w${w}`, null) === 'lms') lms++;
    expect(lms).toBeGreaterThan(150);
    expect(lms).toBeLessThan(250);
    expect(drawMode('w1', 'dm')).toBe('dm');
    expect(drawMode('w1', null, { ...DEFAULT_BRAWL, lmsWeight: 1 })).toBe('lms');
    expect(drawMode('w1', null, { ...DEFAULT_BRAWL, lmsWeight: 0 })).toBe('dm');
  });

  it('picks one of the starts, fixed by the week', () => {
    const c = ['a', 'b', 'c', 'd'];
    expect(c).toContain(pickStart('2026-W49', c));
    expect(pickStart('2026-W49', c)).toBe(pickStart('2026-W49', c));
    expect(pickStart('2026-W49', [])).toBeNull();
  });

  it('plans about 40 minutes and calibrates by the games played', () => {
    // Before any brawl: the table of the plan.
    expect(brawlLimits('lms', 8, plannedRate(8, []))).toMatchObject({
      lives: 33,
      timeLimitMin: 60,
    });
    expect(brawlLimits('lms', 16, plannedRate(16, [])).lives).toBe(41);
    expect(brawlLimits('dm', 16, plannedRate(16, [])).fragLimit).toBe(67);
    expect(brawlLimits('dm', 32, plannedRate(32, [])).fragLimit).toBe(92);
    // Games were twice as bloody as planned: twice the lives.
    const played = [12, 14, 10].map((n) => ({ n, rate: baseRate(n) * 2 }));
    expect(plannedRate(16, played)).toBeCloseTo(baseRate(16) * 2, 2);
    // One wild game among four does not move the median much; the factor is bounded.
    const odd = [...played, { n: 9, rate: 50 }];
    expect(plannedRate(16, odd)).toBeLessThan(baseRate(16) * 2.5 + 0.01);
    expect(plannedRate(16, [{ n: 9, rate: 0.01 }])).toBeCloseTo(baseRate(16) * 0.4, 1);
    expect(measuredRate(12, 480, 40)).toBe(1);
    expect(measuredRate(1, 10, 10)).toBe(0);
  });

  it('reads ideal player counts and picks a map that fits', () => {
    expect(idealRange('8-16')).toEqual([8, 16]);
    expect(idealRange('4 - 8 Players')).toEqual([4, 8]);
    expect(idealRange('16')).toEqual([16, 16]);
    expect(idealRange('')).toBeNull();
    const maps = [
      { id: 'DM-Tiny', ideal: '2-4' },
      { id: 'DM-Mid', ideal: '6-12' },
      { id: 'DM-Big', ideal: '12-24' },
      { id: 'DM-Odd' },
    ];
    expect(pickMap('w', 10, maps)).toBe('DM-Mid');
    expect(pickMap('w', 20, maps)).toBe('DM-Big');
    // nothing fits 30: the largest upper bound
    expect(pickMap('w', 30, maps)).toBe('DM-Big');
    // both fit 12: the one played lately is avoided
    expect(pickMap('w', 12, maps, ['dm-big'])).toBe('DM-Mid');
    expect(pickMap('w', 12, [{ id: 'A' }, { id: 'B' }])).toMatch(/^[AB]$/);
    expect(pickMap('w', 12, [])).toBeNull();
  });

  it('pays the three best managers, braked by wealth, less for moving up past filler bots', () => {
    const ref = 14_000;
    expect(basePrizes(ref)).toEqual([5600, 2100, 1120]);
    expect(wealthBrake(ref, 28_000)).toBe(0.71);
    expect(wealthBrake(ref, 7_000)).toBe(1.4);
    expect(wealthBrake(ref, 100_000)).toBe(0.6);
    expect(wealthBrake(ref, 0)).toBe(1.4);
    const worth: Record<string, number> = { rich: 28_000, mid: 14_000, poor: 3_000, x: 14_000 };
    // a filler bot won: the best manager (2nd) gets the winner's prize less 20 %
    const p = brawlPrizes(
      [
        { place: 1, userId: null },
        { place: 2, userId: 'rich' },
        { place: 3, userId: 'mid' },
        { place: 4, userId: null },
        { place: 5, userId: 'poor' },
        { place: 6, userId: 'x' },
      ],
      ref,
      (u) => worth[u]!,
    );
    expect(p.map((x) => [x.userId, x.rank, x.steps])).toEqual([
      ['rich', 1, 1],
      ['mid', 2, 1],
      ['poor', 3, 2],
    ]);
    expect(p[0]!.amount).toBe(Math.round(5600 * 0.71 * 0.8));
    expect(p[1]!.amount).toBe(Math.round(2100 * 1 * 0.8));
    expect(p[2]!.amount).toBe(Math.round(1120 * 1.4 * 0.6));
    // far behind filler bots: never below 40 %
    const far = brawlPrizes(
      [
        ...Array.from({ length: 9 }, (_, i) => ({ place: i + 1, userId: null })),
        { place: 10, userId: 'mid' },
      ],
      ref,
      (u) => worth[u]!,
    );
    expect(far[0]!.amount).toBe(Math.round(5600 * 0.4));
    expect(brawlPrizes([{ place: 1, userId: null }], ref, () => 1)).toEqual([]);
  });
});
