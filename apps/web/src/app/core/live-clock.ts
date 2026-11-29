/**
 * Live map timing (decision 350). The positions are played on the bridge's timeline (each
 * sample's `at`), not by when they reach the browser: a sample that comes late because the page
 * or the network hung for a moment still lands where it belongs. The map plays a buffer behind
 * the newest sample; the buffer follows how unevenly the samples arrive (up at once, down slowly),
 * small drifts are made up by playing a little faster or slower, large ones by a jump (resync).
 * Without samples for a while the timeline is measured anew (the delay of the stream changed).
 */

/**
 * The buffer stays between these (ms). Up to 10 s (decision 360): the stream stalled for 3-14 s
 * at times (the website busy at the end of a game, the network) and 3 s froze the map each time;
 * the buffer only grows that far after such stalls and shrinks again when they stop.
 */
export const BUFFER_MIN = 250;
export const BUFFER_MAX = 10_000;
/** Arrivals the buffer looks back on (ms). */
const OFFSET_WINDOW_MS = 20_000;
/** Without a sample to play this long the timeline is measured anew (ms). */
const STARVE_REBASE_MS = 1500;
/** Playing faster or slower makes up at most this share of the time. */
const MAX_DRIFT = 0.15;

const pct = (values: number[], p: number) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * p))]!;
};

export class LiveClock {
  /** Time between two samples (ms), the median of the last ones. */
  step = 250;
  /** How far behind the newest sample the map plays (ms). */
  buffer = 400;
  bufferMax = 0;
  /** Jumps to catch up, and how long there was nothing to play (ms). */
  resyncs = 0;
  starveMs = 0;
  private target = 400;
  /** Arrival (local ms) and arrival minus the sample's time on the timeline. */
  private offs: { at: number; off: number }[] = [];
  private minOff = Infinity;
  private last = -Infinity;
  private steps: number[] = [];
  private play?: number;
  private newest = -Infinity;
  private starving = 0;
  /** When the last sample arrived (local ms). */
  private arrived = -Infinity;

  /**
   * A sample sent by the bridge at `at` (unix ms) arrived at `now` (local ms): its time on the
   * timeline. `reset`: the timeline began anew (a new game, the bridge's clock jumped) – the
   * samples before are dropped.
   */
  push(at: number, now: number): { t: number; reset: boolean } {
    let reset = false;
    if (this.last !== -Infinity && (at < this.last - 3000 || at > this.last + 60_000)) {
      this.offs = [];
      this.steps = [];
      this.play = undefined;
      this.last = -Infinity;
      this.newest = -Infinity;
      this.minOff = Infinity;
      reset = true;
    }
    if (this.last !== -Infinity) {
      const gap = at - this.last;
      if (gap > 20 && gap < 2000) {
        this.steps.push(gap);
        if (this.steps.length > 30) this.steps.shift();
        this.step = pct(this.steps, 0.5);
      }
    }
    // samples sent in a burst (the bridge hung for a moment) are spread over the timeline
    const t = this.last === -Infinity ? at : Math.max(at, this.last + this.step * 0.5);
    this.last = t;
    this.newest = Math.max(this.newest, t);
    this.arrived = now;
    this.offs.push({ at: now, off: now - t });
    while (this.offs.length > 1 && now - this.offs[0]!.at > OFFSET_WINDOW_MS) this.offs.shift();
    this.measure();
    return { t, reset };
  }

  private measure(): void {
    let min = Infinity;
    for (const o of this.offs) min = Math.min(min, o.off);
    this.minOff = min;
    // the longest lateness of the window (not 95 %): a stall that comes again is ridden out whole
    this.target = Math.min(BUFFER_MAX, Math.max(BUFFER_MIN, this.step + this.jitterAt(0.99) + 100));
    if (this.target > this.buffer) this.buffer = this.target;
    this.bufferMax = Math.max(this.bufferMax, this.buffer);
  }

  /** How much later than the earliest the samples arrived (95 %, ms). */
  jitterP95(): number {
    return this.jitterAt(0.95);
  }

  private jitterAt(p: number): number {
    return pct(
      this.offs.map((o) => o.off - this.minOff),
      p,
    );
  }

  /** The newest sample's time on the timeline (-Infinity: none yet). */
  get newestAt(): number {
    return this.newest;
  }

  /** Where the map plays at `now` (local ms), `dt` ms after the frame before. */
  tick(now: number, dt: number): number {
    if (!this.offs.length) return this.play ?? 0;
    if (this.target < this.buffer)
      this.buffer += (this.target - this.buffer) * Math.min(1, dt / 8000);
    const goal = now - this.minOff - this.buffer;
    if (this.play === undefined) this.play = goal;
    else {
      this.play += dt;
      const err = goal - this.play;
      if (Math.abs(err) > Math.max(1000, this.buffer)) {
        this.play = goal;
        this.resyncs++;
      } else
        this.play += Math.max(
          -MAX_DRIFT * dt,
          Math.min(MAX_DRIFT * dt, err * Math.min(1, dt / 1000)),
        );
    }
    if (this.play > this.newest) {
      this.starving += dt;
      this.starveMs += dt;
      // samples come but too late for the timeline: the stream's delay grew (e.g. held back while
      // a human plays), the latest arrivals count. Nothing comes at all: a stall, the buffer's
      // memory of it stays (decision 360).
      if (this.starving > STARVE_REBASE_MS && now - this.arrived < STARVE_REBASE_MS) {
        this.offs = this.offs.filter((o) => now - o.at < 3000).slice(-8);
        if (this.offs.length) this.measure();
        this.starving = 0;
      }
    } else this.starving = 0;
    return this.play;
  }
}

/** What a browser reports about a live map (decision 350); the API's schema says the same. */
export interface LiveDiagReport {
  match: string;
  client: string;
  win: number;
  hidden: number;
  view: '2d' | '3d';
  frames: number;
  frameMax: number;
  longFrames: number;
  fps: number;
  arrivals: number;
  gapMax: number;
  /**
   * Decision 360: the longest pause between two samples that came about after the website sent
   * them (the network, a proxy) and the longest pause in the website's sending; the protocol.
   */
  netStallMax?: number;
  sendGapMax?: number;
  proto?: string;
  jitterP95: number;
  bufferMs: number;
  bufferMax: number;
  resyncs: number;
  starveMs: number;
  reconnects: number;
  textures?: { ok: number; fail: number; pending: number; msAvg: number; msMax: number };
  models?: { ok: number; fail: number; msMax: number };
  figures?: number;
  dpr?: number;
  w?: number;
  h?: number;
  ua?: string;
}

/** Load counters of the 3D view (textures, models). */
export interface LoadStats {
  textures: { ok: number; fail: number; pending: number; ms: number; msMax: number };
  models: { ok: number; fail: number; msMax: number };
  figures: number;
}

/** Counts what a browser saw of a live map between two reports. */
export class LiveDiag {
  readonly client = Math.random().toString(36).slice(2, 10);
  reconnects = 0;
  private since: number;
  private hidden = 0;
  private frames = 0;
  private frameMax = 0;
  private longFrames = 0;
  private visibleMs = 0;
  /** Samples that came since the last report. */
  arrivals = 0;
  private gapMax = 0;
  private lastArrival = 0;
  private lastSent = 0;
  private netStallMax = 0;
  private sendGapMax = 0;
  private resyncs0 = 0;
  private starve0 = 0;
  private reconnects0 = 0;

  constructor(now: number) {
    this.since = now;
  }

  /** A frame drawn `dt` ms after the one before (hidden: the page is in the background). */
  frame(dt: number, hidden: boolean): void {
    if (hidden) {
      this.hidden += dt;
      return;
    }
    this.frames++;
    this.visibleMs += dt;
    this.frameMax = Math.max(this.frameMax, dt);
    if (dt > 50) this.longFrames++;
  }

  /** A sample came at `now` (local ms); `sent`: when the website wrote it (its clock, ms). */
  arrival(now: number, sent?: number): void {
    this.arrivals++;
    if (this.lastArrival) this.gapMax = Math.max(this.gapMax, now - this.lastArrival);
    if (sent !== undefined && this.lastSent && this.lastArrival) {
      const sendGap = sent - this.lastSent;
      this.sendGapMax = Math.max(this.sendGapMax, sendGap);
      this.netStallMax = Math.max(this.netStallMax, now - this.lastArrival - sendGap);
    }
    this.lastArrival = now;
    if (sent !== undefined) this.lastSent = sent;
  }

  /** Anything worth a report since the last one. */
  get due(): boolean {
    return this.arrivals > 0 || this.frames > 0;
  }

  /** The report of the time since the last one (the counters start anew). */
  take(
    now: number,
    clock: LiveClock,
    base: Pick<LiveDiagReport, 'match' | 'view'> & Partial<LiveDiagReport>,
    loads?: LoadStats,
  ): LiveDiagReport {
    const r: LiveDiagReport = {
      ...base,
      client: this.client,
      win: Math.round(now - this.since),
      hidden: Math.round(this.hidden),
      frames: this.frames,
      frameMax: Math.round(this.frameMax),
      longFrames: this.longFrames,
      fps: this.visibleMs > 0 ? Math.round((this.frames * 1000 * 10) / this.visibleMs) / 10 : 0,
      arrivals: this.arrivals,
      gapMax: Math.round(this.gapMax),
      ...(this.lastSent
        ? {
            netStallMax: Math.round(Math.max(0, this.netStallMax)),
            sendGapMax: Math.round(this.sendGapMax),
          }
        : {}),
      jitterP95: Math.round(clock.jitterP95()),
      bufferMs: Math.round(clock.buffer),
      bufferMax: Math.round(clock.bufferMax),
      resyncs: clock.resyncs - this.resyncs0,
      starveMs: Math.round(clock.starveMs - this.starve0),
      reconnects: this.reconnects - this.reconnects0,
      ...(loads
        ? {
            textures: {
              ok: loads.textures.ok,
              fail: loads.textures.fail,
              pending: loads.textures.pending,
              msAvg: loads.textures.ok ? Math.round(loads.textures.ms / loads.textures.ok) : 0,
              msMax: Math.round(loads.textures.msMax),
            },
            models: { ...loads.models, msMax: Math.round(loads.models.msMax) },
            figures: loads.figures,
          }
        : {}),
    };
    this.since = now;
    this.hidden = 0;
    this.frames = 0;
    this.frameMax = 0;
    this.longFrames = 0;
    this.visibleMs = 0;
    this.arrivals = 0;
    this.gapMax = 0;
    this.netStallMax = 0;
    this.sendGapMax = 0;
    this.resyncs0 = clock.resyncs;
    this.starve0 = clock.starveMs;
    this.reconnects0 = this.reconnects;
    clock.bufferMax = clock.buffer;
    return r;
  }
}
