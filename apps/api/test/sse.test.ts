import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Response } from 'express';
import { openEventStream, SSE_QUIET_MS } from '../src/common/sse.js';

function fakeRes() {
  const chunks: string[] = [];
  const res = {
    headers: {} as Record<string, string>,
    writableEnded: false,
    writableLength: 0,
    writeHead(_status: number, h: Record<string, string>) {
      this.headers = h;
    },
    write(t: string) {
      chunks.push(t);
      return true;
    },
  };
  return { res: res as unknown as Response & typeof res, chunks };
}

describe('event streams (decision 368)', () => {
  afterEach(() => vi.useRealTimers());

  it('sends only a short comment first, the events after a quiet start, in order', () => {
    vi.useFakeTimers();
    const { res, chunks } = fakeRes();
    const out = openEventStream(res);
    expect(res.headers['Content-Type']).toBe('text/event-stream');
    out.write(`event: pos\ndata: ${'x'.repeat(2000)}\n\n`);
    out.write('event: ping\ndata: 1\n\n');
    // a compressing proxy decides on the first chunk: it stays below 512 bytes
    expect(chunks).toEqual([': connected\n\n']);
    expect(out.backlog).toBeGreaterThan(2000);
    vi.advanceTimersByTime(SSE_QUIET_MS);
    expect(chunks).toHaveLength(2);
    expect(chunks[1]!.endsWith('event: ping\ndata: 1\n\n')).toBe(true);
    out.write('event: ping\ndata: 2\n\n');
    expect(chunks.at(-1)).toBe('event: ping\ndata: 2\n\n');
  });

  it('drops what waits when the browser goes away', () => {
    vi.useFakeTimers();
    const { res, chunks } = fakeRes();
    const out = openEventStream(res);
    out.write('event: ping\ndata: 1\n\n');
    out.close();
    vi.advanceTimersByTime(SSE_QUIET_MS * 2);
    expect(chunks).toEqual([': connected\n\n']);
  });
});
