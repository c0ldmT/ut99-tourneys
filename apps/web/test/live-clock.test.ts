import { describe, expect, it } from 'vitest';
import { BUFFER_MAX, BUFFER_MIN, LiveClock, LiveDiag } from '../src/app/core/live-clock';

/** Feeds samples every `step` ms of the bridge, arriving with the given extra delays. */
function feed(
  clock: LiveClock,
  from: number,
  n: number,
  step: number,
  delay: (i: number) => number,
) {
  const out: { at: number; arrival: number; t: number }[] = [];
  for (let i = 0; i < n; i++) {
    const at = 1_700_000_000_000 + from + i * step;
    const arrival = 5000 + from + i * step + 40 + delay(i);
    out.push({ at, arrival, t: clock.push(at, arrival).t });
  }
  return out;
}

describe('live map timing (decision 350)', () => {
  it('plays on the bridge timeline, steadily behind the newest sample', () => {
    const c = new LiveClock();
    const s = feed(c, 0, 40, 250, () => 0);
    expect(c.step).toBe(250);
    expect(c.buffer).toBeGreaterThanOrEqual(BUFFER_MIN);
    // play at the arrival of the last sample: buffer behind it, never past it
    const now = s.at(-1)!.arrival;
    let play = c.tick(now, 16);
    for (let k = 1; k <= 6; k++) play = c.tick(now + k * 16, 16);
    expect(play).toBeLessThan(s.at(-1)!.t);
    expect(s.at(-1)!.t - play).toBeLessThan(c.buffer + 200);
    expect(c.resyncs).toBe(0);
  });

  it('keeps samples that came in a burst on their own times, and the buffer grows', () => {
    const c = new LiveClock();
    // every 8th sample the page hung: three come at once 700 ms late
    const s = feed(c, 0, 80, 250, (i) => (i % 8 < 3 ? 700 - (i % 8) * 250 : 0));
    const times = s.map((x) => x.t);
    for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeGreaterThan(100);
    expect(c.jitterP95()).toBeGreaterThan(300);
    expect(c.buffer).toBeGreaterThan(c.jitterP95());
  });

  it('spreads samples the bridge sent in one burst', () => {
    const c = new LiveClock();
    feed(c, 0, 20, 250, () => 0);
    const base = 1_700_000_000_000 + 20 * 250;
    // the bridge hung: two samples with almost the same time
    const a = c.push(base + 300, 10_000).t;
    const b = c.push(base + 305, 10_001).t;
    expect(b - a).toBeGreaterThanOrEqual(125);
  });

  it('jumps back in when it fell far behind (a hidden tab) and counts it', () => {
    const c = new LiveClock();
    const s = feed(c, 0, 20, 250, () => 0);
    c.tick(s.at(-1)!.arrival, 16);
    // the stream goes on while frames stopped for 10 s; then one long frame
    feed(c, 20 * 250, 40, 250, () => 0);
    const now = s.at(-1)!.arrival + 10_000;
    const play = c.tick(now, 16);
    expect(c.resyncs).toBe(1);
    expect(play).toBeGreaterThan(1_700_000_000_000 + 50 * 250);
  });

  it('measures the delay anew when the stream comes later from now on', () => {
    const c = new LiveClock();
    const s = feed(c, 0, 40, 250, () => 0);
    let now = s.at(-1)!.arrival;
    c.tick(now, 16);
    // from here every sample comes 5 s later (held back while a human plays)
    for (let i = 40; i < 120; i++) {
      const at = 1_700_000_000_000 + i * 250;
      const arrival = 5000 + i * 250 + 40 + 5000;
      while (now + 16 < arrival) {
        now += 16;
        c.tick(now, 16);
      }
      c.push(at, arrival);
    }
    const last = c.tick(now + 16, 16);
    // it plays again (behind the newest), not stuck past it
    expect(last).toBeLessThan(c.newestAt);
    expect(c.newestAt - last).toBeLessThan(c.buffer + 500);
  });

  it('starts anew when the time goes back (another game)', () => {
    const c = new LiveClock();
    feed(c, 10_000, 10, 250, () => 0);
    expect(c.push(1_700_000_000_000, 20_000).reset).toBe(true);
  });

  it('rides out stalls of several seconds that come again and again (decision 360)', () => {
    const c = new LiveClock();
    // every 10 s the stream stalls for 4 s, then the held samples come at once
    const s = feed(c, 0, 160, 250, (i) => {
      const k = i % 40;
      return k < 16 ? (16 - k) * 250 : 0;
    });
    expect(c.buffer).toBeGreaterThan(3000);
    expect(c.buffer).toBeLessThanOrEqual(BUFFER_MAX);
    // the next rounds of the same: the map keeps playing (a frame or so without a sample)
    const starved = c.starveMs;
    const t0 = s.at(-1)!.arrival;
    let k = 160;
    for (let now = t0; now < t0 + 10_000; now += 16) {
      while (5000 + k * 250 + 40 + Math.max(0, 16 - (k % 40)) * 250 <= now && k < 400) {
        c.push(1_700_000_000_000 + k * 250, now);
        k++;
      }
      c.tick(now, 16);
    }
    expect(c.starveMs - starved).toBeLessThan(250);
  });

  it('reports pauses the network added after the website sent (decision 360)', () => {
    const c = new LiveClock();
    const d = new LiveDiag(0);
    // sent every 250 ms; the 5th arrives 6 s late, the others in a rush after it
    for (let i = 0; i < 10; i++) d.arrival(i < 4 ? i * 250 : 6000 + i * 10, 100_000 + i * 250);
    const r = d.take(30_000, c, { match: 'W1-1', view: '3d' });
    expect(r.sendGapMax).toBe(250);
    expect(r.netStallMax).toBeGreaterThan(5000);
  });

  it('reports what the page saw and starts counting anew', () => {
    const c = new LiveClock();
    const d = new LiveDiag(0);
    feed(c, 0, 10, 250, () => 0);
    for (let i = 0; i < 10; i++) d.arrival(i * 250);
    d.frame(16, false);
    d.frame(80, false);
    d.frame(1000, true);
    d.reconnects++;
    const r = d.take(30_000, c, { match: 'W1-1', view: '3d' });
    expect(r).toMatchObject({
      match: 'W1-1',
      view: '3d',
      frames: 2,
      longFrames: 1,
      frameMax: 80,
      hidden: 1000,
      arrivals: 10,
      gapMax: 250,
      reconnects: 1,
      win: 30_000,
    });
    expect(r.client).toMatch(/^[a-z0-9]+$/);
    const next = d.take(60_000, c, { match: 'W1-1', view: '3d' });
    expect(next).toMatchObject({ frames: 0, arrivals: 0, reconnects: 0 });
  });
});
