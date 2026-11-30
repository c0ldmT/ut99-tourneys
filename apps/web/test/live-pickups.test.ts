import { describe, expect, it } from 'vitest';
import type { StoredTrack } from '../src/app/core/live-map';
import {
  awayFor,
  itemAt,
  itemEvents,
  itemsAt,
  LiveItems,
  mapItems,
  trackItemEvents,
} from '../src/app/core/live-pickups';

const actors = [
  { kind: 'start', cls: 'PlayerStart', x: 0, y: 0, z: 40, yaw: 0 },
  { kind: 'amp', cls: 'UDamage', x: 0, y: 0, z: -280, yaw: 0 },
  { kind: 'weapon', cls: 'ShockRifle', x: -1500, y: 0, z: 40, yaw: 0 },
  { kind: 'ammo', cls: 'ShockCore', x: -1450, y: 0, z: 40, yaw: 0 },
  { kind: 'health', cls: 'MedBox', x: 700, y: 0, z: 40, yaw: 0 },
] as const;

describe('live map items (decision 389)', () => {
  const items = mapItems([...actors]);

  it('takes the items of the map, power items and ammo marked', () => {
    expect(items.map((i) => [i.cls, i.power, i.ammo])).toEqual([
      ['UDamage', true, false],
      ['ShockRifle', false, false],
      ['ShockCore', false, true],
      ['MedBox', false, false],
    ]);
  });

  it('finds the item the mod names by its place, the nearest one', () => {
    expect(itemAt(items, 0, 0, -280)).toBe(0);
    // fallen a little, or replaced by a mutator a few units away
    expect(itemAt(items, 10, -5, -300)).toBe(0);
    expect(itemAt(items, -1460, 0, 40)).toBe(2);
    expect(itemAt(items, -1490, 0, 40)).toBe(1);
    expect(itemAt(items, 3000, 0, 40)).toBe(-1);
  });

  it('plays the changes of the live samples, the time back counts down', () => {
    const live = new LiveItems();
    expect(live.known).toBe(false);
    live.push(itemEvents(items, 1000, [{ x: 0, y: 0, z: -280, r: 30 }]), true);
    live.push(itemEvents(items, 2000, [{ x: 700, y: 0, z: 40, r: -1 }]), true);
    // a late sample goes where it belongs
    live.push(itemEvents(items, 1500, [{ x: -1500, y: 0, z: 40, r: 5 }]), true);
    expect(live.known).toBe(true);
    const at = live.at(1600);
    expect(awayFor(at, 0, 1600)).toBeCloseTo(29.4);
    expect(awayFor(at, 1, 1600)).toBeCloseTo(4.9);
    // not yet gone at 1.6 s, there after its time back
    expect(awayFor(at, 3, 1600)).toBe(0);
    expect(awayFor(live.at(2000), 3, 2000)).toBe(-1);
    expect(awayFor(live.at(7000), 1, 7000)).toBe(0);
    // folded after 10 s, still known
    expect(awayFor(live.at(25_000), 0, 25_000)).toBeCloseTo(6);
    expect(awayFor(live.at(25_000), 3, 25_000)).toBe(-1);
  });

  it('reads the item rows of a stored track; a seek back shows them as they were', () => {
    const tr = {
      samples: [],
      items: [
        [10, 0, 0, -280, 40],
        [40, 0, 0, -280, 0],
        [12, 700, 0, 40, 32],
        [13, 9999, 0, 0, 20],
      ],
    } as unknown as StoredTrack;
    const ev = trackItemEvents(tr, items);
    expect(ev.map((e) => [e.t, e.i, e.back])).toEqual([
      [10_000, 0, 40_000],
      [12_000, 3, 32_000],
      [40_000, 0, 0],
    ]);
    expect(awayFor(itemsAt(ev, 20_000), 0, 20_000)).toBe(20);
    expect(awayFor(itemsAt(ev, 5000), 0, 5000)).toBe(0);
    expect(awayFor(itemsAt(ev, 41_000), 0, 41_000)).toBe(0);
  });
});
