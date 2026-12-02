import type { Dot } from './live-map';

/**
 * The auto camera's director (decision 416): whom to show and why. Before, only firing and the
 * nearest enemy counted - in Monster Hunt the monsters did not count as enemies (all hunters are
 * one side), so the camera stayed with the first hunter, in a replay (no firing in the tracks)
 * always. Now each player scores from what happens around them: damage taken by them and by the
 * enemies near them (a fight), kills of the last seconds (a streak), a boss or monsters near
 * (Monster Hunt), a damage amplifier; a little for an enemy near and for firing, and some for the
 * one shown now, so the camera does not hop. The strongest part is the reason the HUD names.
 */

export type Reason = 'fight' | 'streak' | 'boss' | 'monsters' | 'amp' | 'calm';

export interface DirectorInput {
  /** Damage taken in the last seconds: the pawn's key and how much. */
  hits: readonly { key: string; amount: number }[];
  /** Kills in the last seconds by the killer's name (lower case): how many. */
  kills: ReadonlyMap<string, number>;
  /** Keys of players with a damage amplifier. */
  amps: ReadonlySet<string>;
}

/** Enemies this close (Unreal units) count as in the fight. */
const FIGHT_RANGE = 1300;
/** Monsters this close count for the hunter; a boss further away still does. */
const MONSTER_RANGE = 1300;
const BOSS_RANGE = 1800;
/** The one shown now keeps this much ahead. */
const STAY = 1.2;

const enemies = (a: Dot, b: Dot) =>
  a !== b && !b.monster && !a.monster && (a.side === null || b.side === null || a.side !== b.side);

/** The player to show (`Dot.key`) and why; undefined without players. */
export function direct(
  dots: readonly Dot[],
  current: string,
  input: DirectorInput,
): { key: string; reason: Reason } | undefined {
  const taken = new Map<string, number>();
  for (const h of input.hits) taken.set(h.key, (taken.get(h.key) ?? 0) + h.amount);
  let best: { key: string; reason: Reason } | undefined;
  let bestScore = -Infinity;
  for (const d of dots) {
    if (d.monster) continue;
    let fight = (taken.get(d.key) ?? 0) / 25;
    let near = Infinity;
    let boss = 0;
    let monsters = 0;
    for (const e of dots) {
      const dist = Math.hypot(e.x - d.x, e.y - d.y, e.z - d.z);
      if (e.monster) {
        if (e.boss && dist < BOSS_RANGE) boss = 6;
        else if (!e.boss && dist < MONSTER_RANGE) monsters += 0.7;
        if (dist < FIGHT_RANGE) fight += (taken.get(e.key) ?? 0) / 25;
        continue;
      }
      if (!enemies(d, e)) continue;
      near = Math.min(near, dist);
      if (dist < FIGHT_RANGE) fight += (taken.get(e.key) ?? 0) / 25;
    }
    const streak = 4 * (input.kills.get(d.name.toLowerCase()) ?? 0);
    const amp = input.amps.has(d.key) ? 1.5 : 0;
    const parts: [number, Reason][] = [
      [fight, 'fight'],
      [streak, 'streak'],
      [boss, 'boss'],
      [monsters, 'monsters'],
      [amp, 'amp'],
    ];
    const base = (near < Infinity ? 900 / Math.max(300, near) : 0) + (d.firing ? 1 : 0);
    const score = parts.reduce((s, p) => s + p[0], 0) + base + (d.key === current ? STAY : 0);
    if (score > bestScore) {
      bestScore = score;
      const top = parts.reduce((a, b) => (b[0] > a[0] ? b : a));
      best = { key: d.key, reason: top[0] >= 0.5 ? top[1] : base >= 1.5 ? 'fight' : 'calm' };
    }
  }
  return best;
}
