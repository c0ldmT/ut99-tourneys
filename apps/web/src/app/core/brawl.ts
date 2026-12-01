/**
 * Neuro Brawl (decision 399): helpers of the event page and the live view - a colour per bot of
 * the free for all (the field has up to 32, sides a/b do not exist there), the week's label.
 */

/**
 * Hues around the circle, spaced by the golden angle: neighbours in the field never look alike.
 * As "#rrggbb" (canvas, three.js and CSS all read it).
 */
export function brawlColor(i: number, light = 62): string {
  const h = (i * 137.508 + 75) % 360;
  const s = 0.88;
  const l = light / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  const hex = (x: number) =>
    Math.round(x * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

/** "2026-W49" → 49. */
export function weekNumber(week: string): number {
  return Number(week.split('-W')[1] ?? 0);
}

/** A countdown "2 T 05:41:12" / "05:41:12" from milliseconds (never below zero). */
export function countdown(ms: number, dayWord: string): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86_400);
  const pad = (n: number) => String(n).padStart(2, '0');
  const hms = `${pad(Math.floor((s % 86_400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  return d > 0 ? `${d} ${dayWord} ${hms}` : hms;
}

/** Points on a ring for `n` bots (viewBox 500 × 400), the first at the top. */
export function ringPoints(n: number, r = 150, cx = 250, cy = 200) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
    const cos = Math.cos(a);
    return {
      x: cx + cos * r,
      y: cy + Math.sin(a) * r,
      lx: cx + cos * (r + 34),
      ly: cy + Math.sin(a) * (r + 34) + 4,
      anchor: cos > 0.3 ? 'start' : cos < -0.3 ? 'end' : 'middle',
    };
  });
}
