import type { Response } from 'express';

/**
 * How long a new event stream sends nothing but its first comment (decision 368). A proxy that
 * compresses (Caddy 2.6 with `encode gzip`) decides on the first chunk it reads:
 * more than 512 bytes and it gzips the stream, ignores `no-transform` and never flushes the
 * compressor – the browser then gets the events in bursts every 7-18 s. A short first chunk
 * alone keeps the stream as it is.
 */
export const SSE_QUIET_MS = 150;

export interface EventStream {
  /** Writes `text` now, or after the quiet start (in order). */
  write(text: string): void;
  /** Bytes the socket has not taken yet (a slow browser). */
  readonly backlog: number;
  /** Drops what waits (the browser went away). */
  close(): void;
}

/** Opens a server-sent event stream on `res`: headers, a short comment, then the events. */
export function openEventStream(res: Response, quietMs = SSE_QUIET_MS): EventStream {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(': connected\n\n');
  let waiting: string[] | undefined = [];
  const timer = setTimeout(() => {
    const list = waiting ?? [];
    waiting = undefined;
    if (list.length && !res.writableEnded) res.write(list.join(''));
  }, quietMs);
  return {
    write(text: string) {
      if (waiting) waiting.push(text);
      else if (!res.writableEnded) res.write(text);
    },
    get backlog() {
      return res.writableLength + (waiting?.reduce((n, t) => n + t.length, 0) ?? 0);
    },
    close() {
      clearTimeout(timer);
      waiting = undefined;
    },
  };
}
