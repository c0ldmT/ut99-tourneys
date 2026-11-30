import type { Dot } from './live-map';

/**
 * Deaths and hits of the live map (decision 382), found in the frames as they are drawn: a
 * player (or monster) that was in the frame before and is gone died where it was last (the mod
 * sends nobody while dead); hits come with the samples (mod 0.29.0, `d`: health and armour lost
 * since the sample before). Both views draw them - 2D a skull and rising numbers, 3D gibs, blood
 * and the numbers as sprites. Pure: no drawing here.
 */

/** How long a death mark stays (ms, wall clock). */
export const DEATH_MS = 2500;
/** How long a hit number rises and fades (ms, wall clock). */
export const HIT_MS = 1100;
/** A jump of the timeline longer than this (or backwards) is a seek: nothing dies then. */
const SEEK_MS = 2000;

export interface FxDeath {
  key: string;
  x: number;
  y: number;
  z: number;
  side: string | null;
  monster: boolean;
  boss: boolean;
  /** `performance.now()` when it happened. */
  born: number;
}

export interface FxHit {
  key: string;
  amount: number;
  x: number;
  y: number;
  z: number;
  /** Numbers of one pawn in a row lean left and right, so they do not cover each other. */
  lean: number;
  born: number;
}

export class FxTracker {
  deaths: FxDeath[] = [];
  hits: FxHit[] = [];
  private prev = new Map<string, Dot>();
  private lastT = Number.NaN;
  private leans = new Map<string, number>();

  /** Forgets what was seen (another game, a reload): the next frame starts afresh. */
  reset(): void {
    this.prev.clear();
    this.lastT = Number.NaN;
    this.deaths = [];
    this.hits = [];
  }

  /**
   * A frame at `t` (ms on the timeline the map plays) with its dots and the hits that played
   * since the frame before (pawn key and amount). Returns the new deaths and hits.
   */
  frame(
    dots: readonly Dot[],
    t: number,
    hits: readonly { key: string; amount: number }[],
    now: number,
  ): { deaths: FxDeath[]; hits: FxHit[] } {
    const seek = Number.isNaN(this.lastT) || t < this.lastT - 50 || t - this.lastT > SEEK_MS;
    this.lastT = t;
    const cur = new Map(dots.map((d) => [d.key, d]));
    const died: FxDeath[] = [];
    const hit: FxHit[] = [];
    if (!seek) {
      const gone = [...this.prev.values()].filter((d) => !cur.has(d.key));
      // everybody gone at once: the game ended or the stream broke off, nobody died
      if (!(gone.length >= 2 && cur.size === 0))
        for (const d of gone)
          died.push({
            key: d.key,
            x: d.x,
            y: d.y,
            z: d.z,
            side: d.side,
            monster: d.monster,
            boss: d.boss,
            born: now,
          });
      for (const h of hits) {
        const d = cur.get(h.key) ?? this.prev.get(h.key);
        if (!d || h.amount <= 0) continue;
        const lean = ((this.leans.get(h.key) ?? 0) + 1) % 3;
        this.leans.set(h.key, lean);
        hit.push({
          key: h.key,
          amount: h.amount,
          x: d.x,
          y: d.y,
          z: d.z,
          lean: lean - 1,
          born: now,
        });
      }
    }
    this.prev = cur;
    this.deaths = [...this.deaths.filter((d) => now - d.born < DEATH_MS), ...died].slice(-24);
    this.hits = [...this.hits.filter((h) => now - h.born < HIT_MS), ...hit].slice(-48);
    return { deaths: died, hits: hit };
  }
}

/** 0..1 over a mark's life: pops in, holds, fades out over the last `fade` share. */
export function fade(age: number, life: number, fadeShare = 0.3): number {
  if (age < 0 || age >= life) return 0;
  const left = 1 - age / life;
  return Math.min(1, left / fadeShare);
}

/** The hits of a stored track between two seconds (`(from, to]`), by pawn key. */
export function trackHits(
  rows: readonly number[][] | undefined,
  from: number,
  to: number,
): { key: string; amount: number }[] {
  const out: { key: string; amount: number }[] = [];
  if (!rows || to <= from) return out;
  for (const r of rows) {
    const sec = r[0]!;
    if (sec <= from) continue;
    if (sec > to) break;
    for (let k = 1; k + 1 < r.length; k += 2) out.push({ key: `p${r[k]}`, amount: r[k + 1]! });
  }
  return out;
}
