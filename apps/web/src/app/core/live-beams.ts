import type { Dot } from './live-map';

/**
 * Single shots of instant hit weapons (decision 414). The shock rifle and the sniper rifle fire
 * one trace per fire animation, however long the trigger is held: UT's shock rifle loops `Fire1`
 * (10 frames at 21 fps, rate 0.6) - a shot about every 0.79 s, its `ShockBeam` lives 0.27 s; the
 * sniper's fire animations (10 frames at 15 fps, rate 1) - one about every 0.67 s. The mod's
 * firing flag only says that the trigger is held, so a beam was drawn the whole time and followed
 * the aim. Now each shot is a beam of its own that fades in `BEAM_MS` where it was aimed when it
 * was fired. Mods from 0.32.0 count the shots (`fired`, decision 418): then the beams come as
 * counted; before, at UT's pace from when the trigger went down. Minigun, enforcer and the pulse
 * gun's beam fire so fast that they stay one steady beam (drawn from the dots).
 */

/** How long a single shot's beam is seen (ms): UT's `ShockBeam.LifeSpan`. */
export const BEAM_MS = 270;

/** Time between two shots (ms) of the weapons that fire single shots, at UT's normal pace. */
export const REFIRE_MS: Readonly<Record<string, number>> = { s: 790, n: 670 };

/** A weapon whose beam is drawn as single shots. */
export const singleShot = (w: string | undefined): boolean => !!w && w in REFIRE_MS;

export interface Beam {
  /** The shooter (`Dot.key`) and its weapon's letter. */
  key: string;
  w: string;
  /** When it was fired (ms on the timeline the map plays). */
  at: number;
  /** From the shooter's eyes (its feet; the views add the eye height) to where it hit. */
  from: { x: number; y: number; z: number };
  to: { x: number; y: number; z: number };
}

/** Timeline jumps longer than this (or backwards) are a seek: the shots start afresh. */
const SEEK_MS = 2000;

export class BeamTracker {
  beams: Beam[] = [];
  /** Per shooter: the time of the next shot at UT's pace while the trigger stays down. */
  private next = new Map<string, number>();
  private lastT = Number.NaN;

  reset(): void {
    this.beams = [];
    this.next.clear();
    this.lastT = Number.NaN;
  }

  /**
   * A frame at `t` (ms) without counted shots (mods before 0.32.0, decision 414): a beam when the
   * trigger goes down and then at the weapon's pace while it stays down.
   */
  frame(dots: readonly Dot[], t: number): void {
    if (!this.seek(t)) return;
    const seen = new Set<string>();
    for (const d of dots) {
      if (d.monster || d.fired !== undefined || !singleShot(d.weapon) || !d.firing || !d.hit)
        continue;
      seen.add(d.key);
      const due = this.next.get(d.key);
      if (due === undefined || t >= due) {
        this.add(d, d.hit, t);
        this.next.set(
          d.key,
          (due === undefined ? t : Math.max(due, t - 50)) + REFIRE_MS[d.weapon!]!,
        );
      }
    }
    // the trigger released (or gone): the next shot comes when it goes down again
    for (const k of [...this.next.keys()]) if (!seen.has(k)) this.next.delete(k);
    this.prune(t);
  }

  /**
   * The shots a sample counted (mod 0.32.0): `fired` beams of each dot spread over `step` ms
   * up to the sample's time `t`, aimed where the sample says.
   */
  sample(dots: readonly Dot[], t: number, step: number): void {
    if (!this.seek(t)) return;
    for (const d of dots) {
      const n = d.fired ?? 0;
      if (d.monster || !n || !d.hit || !singleShot(d.weapon)) continue;
      for (let i = 0; i < n; i++) this.add(d, d.hit, t - (step * (n - 1 - i)) / n);
    }
    this.prune(t);
  }

  /** The beams to draw at `t` with their age (0..1 of `BEAM_MS`). */
  at(t: number): { beam: Beam; age: number }[] {
    const out: { beam: Beam; age: number }[] = [];
    for (const b of this.beams) {
      const age = (t - b.at) / BEAM_MS;
      if (age >= 0 && age < 1) out.push({ beam: b, age });
    }
    return out;
  }

  private add(d: Dot, hit: { x: number; y: number; z: number }, at: number): void {
    this.beams.push({
      key: d.key,
      w: d.weapon!,
      at,
      from: { x: d.x, y: d.y, z: d.z },
      to: { ...hit },
    });
  }

  private seek(t: number): boolean {
    if (!Number.isNaN(this.lastT) && (t < this.lastT - 50 || t - this.lastT > SEEK_MS)) {
      this.beams = [];
      this.next.clear();
    }
    this.lastT = t;
    return true;
  }

  private prune(t: number): void {
    if (this.beams.length > 64 || this.beams.some((b) => t - b.at > BEAM_MS * 2))
      this.beams = this.beams.filter((b) => t - b.at <= BEAM_MS * 2).slice(-64);
  }
}

/** The beams of a stored track's shots (track v2) at `sec`-based ms, for a replay. */
export function beamsAt(all: readonly Beam[], t: number): { beam: Beam; age: number }[] {
  // binary search for the first shot that may still be seen
  let lo = 0;
  let hi = all.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (all[mid]!.at < t - BEAM_MS) lo = mid + 1;
    else hi = mid;
  }
  const out: { beam: Beam; age: number }[] = [];
  for (let i = lo; i < all.length && all[i]!.at <= t; i++)
    out.push({ beam: all[i]!, age: (t - all[i]!.at) / BEAM_MS });
  return out;
}
