import { describe, expect, it } from 'vitest';
import { css, ended } from '../src/app/core/live-effects';
import type { Dot, Shot } from '../src/app/core/live-map';

const shot = (k: string, x: number, vx = 1000): Shot => ({ k, x, y: 0, z: 0, vx, vy: 0, vz: 0 });

describe('shots in the look of the weapons (decision 355)', () => {
  it('finds the projectiles that ended between two samples, only those that explode', () => {
    // a rocket flew on (its successor 250 units further), one ended, a flak chunk vanished
    const before = [shot('r', 0), shot('r', 2000), shot('f', 500)];
    const after = [shot('r', 250)];
    const out = ended(before, after, 0.25, []);
    expect(out).toHaveLength(1);
    expect(out[0]!.k).toBe('r');
    expect(out[0]!.x).toBeGreaterThan(2000);
  });

  it('a shock ball ending where a shock beam hits is the combo', () => {
    const dot = { firing: true, weapon: 's', hit: { x: 520, y: 0, z: 0 } } as Dot;
    expect(ended([shot('s', 500, 0)], [], 0.25, [dot])[0]!.k).toBe('c');
    expect(ended([shot('s', 500, 0)], [], 0.25, [])[0]!.k).toBe('s');
  });

  it('writes the effect colours for the canvas', () => {
    expect(css(0x9b6bff)).toBe('rgb(155,107,255)');
    expect(css(0xffffff, 0.5)).toBe('rgb(255 255 255 / 0.5)');
  });
});
