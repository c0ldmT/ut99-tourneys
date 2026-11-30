import type { LevelPreview } from '@tourney/protocol';
import { ITEM_KINDS, POWER_KINDS, type StoredTrack } from './live-map';

/**
 * Items on the live map (decision 389): the map's items (from the .unr) and, with mod 0.30.0,
 * whether each lies there now or when it comes back. The mod names an item by its location;
 * that is matched to the map's item there. Without the mod's data every item lies there.
 */

/** An item of the map: its kind, class and place; `power` decides fights, `ammo` is not drawn in 2D. */
export interface MapItem {
  kind: string;
  cls: string;
  x: number;
  y: number;
  z: number;
  power: boolean;
  ammo: boolean;
}

/** An item's state: `back` the time it lies there again (ms of the timeline), 0 there, -1 gone. */
export type ItemStates = Map<number, number>;

/** One change: at `t` (ms) item `i` is away until `back` (0 there, -1 gone). */
export interface ItemEvent {
  t: number;
  i: number;
  back: number;
}

/** Unreal units an item of the mod may lie off the map's (it is the same actor). */
const NEAR_XY = 64;
const NEAR_Z = 128;

/** The map's items (weapons, ammo, health, armour, powerups) in the order of its actors. */
export function mapItems(actors: LevelPreview['actors']): MapItem[] {
  return actors
    .filter((a) => ITEM_KINDS.has(a.kind) || a.kind === 'ammo')
    .map((a) => ({
      kind: a.kind,
      cls: a.cls,
      x: a.x,
      y: a.y,
      z: a.z,
      power: POWER_KINDS.has(a.kind),
      ammo: a.kind === 'ammo',
    }));
}

/** The map's item at a place the mod names (-1: none there). */
export function itemAt(items: readonly MapItem[], x: number, y: number, z: number): number {
  let best = -1;
  let bestD = Infinity;
  items.forEach((it, i) => {
    const dz = Math.abs(it.z - z);
    const d = Math.hypot(it.x - x, it.y - y);
    if (d > NEAR_XY || dz > NEAR_Z) return;
    const score = d + dz / 4;
    if (score < bestD) {
      bestD = score;
      best = i;
    }
  });
  return best;
}

/** The changes of a sample at time `t` (ms): `r` seconds until back (0 there, -1 gone). */
export function itemEvents(
  items: readonly MapItem[],
  t: number,
  list: readonly { x: number; y: number; z: number; r: number }[] | undefined,
  cache = new Map<string, number>(),
): ItemEvent[] {
  const out: ItemEvent[] = [];
  for (const e of list ?? []) {
    const key = `${e.x} ${e.y} ${e.z}`;
    let i = cache.get(key);
    if (i === undefined) cache.set(key, (i = itemAt(items, e.x, e.y, e.z)));
    if (i < 0) continue;
    out.push({ t, i, back: e.r > 0 ? t + e.r * 1000 : e.r });
  }
  return out;
}

/** The item rows of a stored track as changes on its timeline (ms = sec × 1000). */
export function trackItemEvents(tr: StoredTrack, items: readonly MapItem[]): ItemEvent[] {
  const cache = new Map<string, number>();
  const out: ItemEvent[] = [];
  for (const [sec, x, y, z, back] of tr.items ?? []) {
    const key = `${x} ${y} ${z}`;
    let i = cache.get(key);
    if (i === undefined) cache.set(key, (i = itemAt(items, x, y, z)));
    if (i >= 0) out.push({ t: sec * 1000, i, back: back > 0 ? back * 1000 : back });
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Every item's state at `t` from changes in time order (those after `t` do not count). */
export function itemsAt(events: readonly ItemEvent[], t: number, base?: ItemStates): ItemStates {
  const out: ItemStates = new Map(base);
  for (const e of events) {
    if (e.t > t) break;
    out.set(e.i, e.back);
  }
  return out;
}

/**
 * The live items: changes as the samples bring them, on the samples' timeline; old ones are
 * folded into the state they left.
 */
export class LiveItems {
  private base: ItemStates = new Map();
  private events: ItemEvent[] = [];
  /** The mod sent item data (mod 0.30.0): the map shows which are away. */
  known = false;

  reset(): void {
    this.base = new Map();
    this.events = [];
    this.known = false;
  }

  push(events: readonly ItemEvent[], sent: boolean): void {
    if (sent) this.known = true;
    for (const e of events) {
      // in time order (a late sample goes where it belongs)
      let k = this.events.length;
      while (k > 0 && this.events[k - 1]!.t > e.t) k--;
      this.events.splice(k, 0, e);
    }
  }

  /** The states at `t`; changes more than 10 s before it are folded in. */
  at(t: number): ItemStates {
    let n = 0;
    while (n < this.events.length && this.events[n]!.t <= t - 10_000) {
      const e = this.events[n]!;
      this.base.set(e.i, e.back);
      n++;
    }
    if (n) this.events.splice(0, n);
    return itemsAt(this.events, t, this.base);
  }
}

/**
 * Seconds until an item is back at `t` (0: it lies there, -1: gone for good); a time back that
 * has passed is there.
 */
export function awayFor(states: ItemStates, i: number, t: number): number {
  const back = states.get(i) ?? 0;
  if (back < 0) return -1;
  return back > t ? (back - t) / 1000 : 0;
}

/**
 * UT's pickup meshes of the stock items (their `PickupViewMesh`, lower case class) and draw scale;
 * others are drawn as a plain shape.
 */
export const ITEM_MESHES: Record<string, [string, number]> = {
  shockrifle: ['Botpack.ASMD2pick', 1],
  supershockrifle: ['Botpack.ASMD2pick', 1],
  ut_flakcannon: ['Botpack.Flak2Pick', 1],
  ut_eightball: ['Botpack.Eight2Pick', 1],
  pulsegun: ['Botpack.PulsePickup', 1],
  minigun2: ['Botpack.MinigunPick', 1],
  sniperrifle: ['Botpack.RiflePick', 1],
  ripper: ['Botpack.RazPick2', 1],
  ut_biorifle: ['Botpack.BRifle2Pick', 1],
  enforcer: ['Botpack.MagPick', 1],
  doubleenforcer: ['Botpack.MagPick', 1],
  chainsaw: ['Botpack.ChainSawPick', 1],
  impacthammer: ['Botpack.ImpPick', 1],
  translocator: ['Botpack.Trans3loc', 1],
  warheadlauncher: ['Botpack.WHPick', 1],
  shockcore: ['Botpack.ShockCoreM', 1],
  flakammo: ['Botpack.FlakAmmoM', 1],
  rocketpack: ['Botpack.RocketPackMesh', 1],
  pammo: ['Botpack.PAmmo', 1],
  miniammo: ['Botpack.MiniAmmom', 1],
  bulletbox: ['Botpack.BulletBoxM', 1],
  rifleshell: ['UnrealI.RifleRoundM', 1],
  bladehopper: ['Botpack.BladeHopperM', 1],
  bioammo: ['Botpack.BioAmmoM', 1],
  eclip: ['Botpack.EClipM', 1],
  healthvial: ['Botpack.Vial', 1],
  medbox: ['Botpack.MedBox', 1],
  healthpack: ['Botpack.hbox', 0.8],
  armor2: ['Botpack.Armor2M', 1],
  thighpads: ['Botpack.ThighPads', 1],
  ut_shieldbelt: ['Botpack.ShieldBeltMeshM', 1],
  udamage: ['Botpack.UDamage', 1],
  ut_jumpboots: ['Botpack.jboot', 1],
  ut_invisibility: ['Botpack.invis2M', 1],
};
