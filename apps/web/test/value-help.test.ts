import { describe, expect, it } from 'vitest';
import { SKILL_STEPS, valueHelp } from '../src/app/core/value-help';

describe('what the values do (decision 391)', () => {
  it('compares a skill step with maxed values and one point each', () => {
    const h = valueHelp(4, { accuracy: 0, alertness: 0, strafing: 0 });
    expect(h.values).toEqual({ accuracy: 50, alertness: 50, strafing: 50 });
    // skill 4 → 5: 3.4 → 4.6
    expect(h.skillUp).toMatchObject({ points: 3, pct: 35.3 });
    expect(h.skillUp!.chance).toBeCloseTo(0.712, 2);
    // all three from 50 to 100: 30 points for +15 %
    expect(h.maxed).toMatchObject({ points: 30, pct: 15 });
    expect(h.maxed!.chance).toBeCloseTo(0.603, 2);
    expect(h.perPoint).toEqual({ skillStep: 11.8, accuracy: 0.8, strafing: 0.4, alertness: 0.3 });
  });

  it('has no skill step at Godlike and no value step at 100', () => {
    const h = valueHelp(7, { accuracy: 1, alertness: 1, strafing: 0.9 });
    expect(h.skillUp).toBeNull();
    expect(h.maxed).toMatchObject({ points: 1 });
    expect(h.perPoint.accuracy).toBe(0);
    expect(h.perPoint.strafing).toBeGreaterThan(0);
    expect(valueHelp(3, { accuracy: 1, alertness: 1, strafing: 1 }).maxed).toBeNull();
  });

  it('lists the gain of every skill step', () => {
    expect(SKILL_STEPS).toEqual([25, 28, 31, 62, 35, 57, 32]);
  });
});
