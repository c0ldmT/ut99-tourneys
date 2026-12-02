import { describe, expect, it } from 'vitest';
import type { TournamentEvent, WebsiteToBridge } from '@tourney/protocol';
import { memoryLogger } from '../src/log.js';
import type { WebsiteLink } from '../src/website/link.js';
import { RemoteEventStore } from '../src/website/remote-store.js';

const T = 'cup';
const at = '2026-12-02T18:24:39.000Z';
const actor = { kind: 'bridge' as const, id: 'vps-3' };
/** Simple events with the given seqs (the store does not fold them). */
const evs = (from: number, to: number): TournamentEvent[] =>
  Array.from(
    { length: to - from + 1 },
    (_, i) =>
      ({
        seq: from + i,
        at,
        actor,
        type: 'tournament.resumed',
        data: {},
      }) as TournamentEvent,
  );

/** A link whose answers the test hands out by hand. */
function fakeLink() {
  const waiting: ((m: WebsiteToBridge) => void)[] = [];
  const link = {
    connected: true,
    waitConnected: async () => undefined,
    request: () => new Promise<WebsiteToBridge>((resolve) => waiting.push(resolve)),
  };
  const ack = (accepted: boolean, events: TournamentEvent[]) =>
    waiting.shift()!({
      v: 1,
      id: 'ack',
      ts: 0,
      type: 'events.ack',
      payload: { tournamentId: T, accepted, events, ...(accepted ? {} : { reason: 'head' }) },
    } as WebsiteToBridge);
  return { link: link as unknown as WebsiteLink, ack, waiting };
}

describe('copy of the log on the bridge (decision 422)', () => {
  it('keeps events a sync brought while the answer to an append was on its way', async () => {
    const { link, ack, waiting } = fakeLink();
    const store = new RemoteEventStore(link, memoryLogger());
    store.applySync({ tournamentId: T, fromSeq: 0, events: evs(1, 80) });
    // The main server appends on top of 80; another server wrote 81 in the meantime (its sync
    // comes in while the append is on its way).
    const res = store.append(T, 80, [{ type: 'tournament.resumed', actor, data: {} }]);
    await Promise.resolve();
    expect(waiting).toHaveLength(1);
    expect(store.applySync({ tournamentId: T, fromSeq: 80, events: evs(81, 81) })).toBe(true);
    // The answer (81 is missing) and the sync of 82 arrive in one go, before the store goes on.
    ack(false, evs(81, 81));
    expect(store.applySync({ tournamentId: T, fromSeq: 81, events: evs(82, 82) })).toBe(true);
    expect((await res).accepted).toBe(false);
    expect((await store.load(T)).map((e) => e.seq).at(-1)).toBe(82);
    // The next sync fits on top.
    expect(store.gap({ tournamentId: T, fromSeq: 82 })).toBe(false);
    expect(store.applySync({ tournamentId: T, fromSeq: 82, events: evs(83, 83) })).toBe(true);
    expect(await store.load(T)).toHaveLength(83);
  });

  it('takes the answer when the copy holds nothing newer', async () => {
    const { link, ack } = fakeLink();
    const store = new RemoteEventStore(link, memoryLogger());
    store.applySync({ tournamentId: T, fromSeq: 0, events: evs(1, 5) });
    const res = store.append(T, 5, [{ type: 'tournament.resumed', actor, data: {} }]);
    await Promise.resolve();
    ack(true, evs(6, 6));
    expect((await res).accepted).toBe(true);
    expect((await store.load(T)).map((e) => e.seq)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('knows a sync that starts after the end of the copy', () => {
    const { link } = fakeLink();
    const store = new RemoteEventStore(link, memoryLogger());
    store.applySync({ tournamentId: T, fromSeq: 0, events: evs(1, 81) });
    expect(store.gap({ tournamentId: T, fromSeq: 81 })).toBe(false);
    expect(store.gap({ tournamentId: T, fromSeq: 82 })).toBe(true);
    expect(store.applySync({ tournamentId: T, fromSeq: 82, events: evs(83, 83) })).toBe(false);
  });
});
