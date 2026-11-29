import type { PosSample } from '@tourney/protocol';
import { z } from 'zod';

/**
 * Diagnostics of the live map per game (decision 350): how regularly the positions came from the
 * bridge, how late they reached the website, how long the event loops of bridge and website were
 * held up, whether the streams to the browsers fell behind, and what the browsers that watched
 * report themselves (frame rate, jitter, resyncs, texture and model loads). Kept next to the
 * tracks as one file per game (run), for the owner to hand in when the map stutters.
 */

/** A window of the diagnostics covers this long (ms). */
export const DIAG_WINDOW_MS = 10_000;
/** Windows kept per game (3 hours). */
export const DIAG_MAX_WINDOWS = 1080;
/** Browser reports kept per game. */
export const DIAG_MAX_REPORTS = 400;
/** Asset loads kept per game (the slowest when there are more). */
const DIAG_MAX_ASSETS = 200;

const n = (max = 1e9) => z.number().finite().min(0).max(max);

/** What a browser that shows the live map reports about every 30 s. */
export const SpectateDiagReportSchema = z.object({
  match: z.string().min(1).max(64),
  /** A random id of the page (several tabs of one person count apart). */
  client: z.string().min(1).max(16),
  /** ms the report covers, and of them hidden (tab in the background). */
  win: n(600_000),
  hidden: n(600_000),
  view: z.enum(['2d', '3d']),
  /** Frames drawn, the longest frame, frames over 50 ms, frames per second while visible. */
  frames: n(),
  frameMax: n(600_000),
  longFrames: n(),
  fps: n(1000),
  /** Samples that came, the longest pause between two, jitter (95 %) of their arrival. */
  arrivals: n(),
  gapMax: n(600_000),
  /** Decision 360: pauses added after the website sent (network), of its sending; protocol. */
  netStallMax: n(600_000).optional(),
  sendGapMax: n(600_000).optional(),
  proto: z.string().max(16).optional(),
  jitterP95: n(600_000),
  /** The buffer the map plays behind (now, largest), jumps to catch up, time without samples. */
  bufferMs: n(600_000),
  bufferMax: n(600_000),
  resyncs: n(),
  starveMs: n(600_000),
  /** The stream was opened again (silent for too long). */
  reconnects: n(),
  textures: z
    .object({ ok: n(), fail: n(), pending: n(), msAvg: n(600_000), msMax: n(600_000) })
    .optional(),
  models: z.object({ ok: n(), fail: n(), msMax: n(600_000) }).optional(),
  figures: n(1000).optional(),
  dpr: n(8).optional(),
  w: n(20_000).optional(),
  h: n(20_000).optional(),
  ua: z.string().max(160).optional(),
});
export type SpectateDiagReport = z.infer<typeof SpectateDiagReportSchema>;

export interface DiagWindow {
  /** Start of the window in ms since the first sample. */
  t: number;
  /** Samples received, the longest pause between two (ms, by arrival at the website). */
  n: number;
  gapMax: number;
  /** Arrival at the website minus the bridge's time of the sample (ms): min, median, 95 %, max. */
  lag: [number, number, number, number];
  /** Longest hold-up of the website's event loop in the window (ms). */
  loopMax: number;
  /** Streams to browsers (most at once), largest backlog of one (bytes), samples left out. */
  streams: number;
  backlogMax: number;
  dropped: number;
  /** Games with positions on the website at the time (parallel matches). */
  parallel: number;
  humans: boolean;
  /** The bridge's own diagnostics of the window (summed / largest). */
  bridge?: {
    n: number;
    gapMax: number;
    burst: number;
    lines: number;
    loopMax: number;
    loopP99: number;
    assets: number;
    assetMs: number;
    assetMax: number;
  };
}

export interface DiagAsset {
  /** ms since the first sample (negative: before it). */
  t: number;
  kind: 'level' | 'texture';
  ms: number;
  ok: boolean;
  name: string;
}

export interface DiagFile {
  v: 1;
  tournamentId: string;
  matchId: string;
  game: number;
  run: number;
  map?: string;
  agentId: string;
  hz: number;
  /** Unix ms of the first and the last sample. */
  from: number;
  to: number;
  summary: DiagSummary;
  windows: DiagWindow[];
  assets: DiagAsset[];
  browsers: (SpectateDiagReport & { at: number })[];
}

export interface DiagSummary {
  samples: number;
  /** Samples the rate would give over the time (hz × seconds). */
  expected: number;
  gapMax: number;
  lagP50: number;
  lagP95: number;
  lagMax: number;
  loopMax: number;
  bridgeLoopMax: number;
  bridgeBurst: number;
  bridgeAssetMs: number;
  dropped: number;
  parallelMax: number;
  browsers: number;
  fpsMin: number | null;
  resyncs: number;
  reconnects: number;
  starveMs: number;
  jitterP95Max: number;
  /** Decision 360: the longest pause the network added, and in the website's sending. */
  netStallMax: number;
  sendGapMax: number;
  texturesFailed: number;
  textureMsMax: number;
}

const pct = (sorted: number[], p: number) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]! : 0;

/** The diagnostics of one game (run) while it is played. */
export class MatchDiag {
  private from = 0;
  private to = 0;
  private winStart = 0;
  private lags: number[] = [];
  private allLags: number[] = [];
  private lastArrival = 0;
  private win?: Omit<DiagWindow, 'lag'>;
  private readonly windows: DiagWindow[] = [];
  private readonly assets: DiagAsset[] = [];
  private readonly reports: (SpectateDiagReport & { at: number })[] = [];
  private samples = 0;
  private readonly early: DiagAsset[] = [];

  constructor(
    readonly meta: {
      tournamentId: string;
      matchId: string;
      game: number;
      run: number;
      map?: string;
      agentId: string;
      hz: number;
    },
  ) {}

  /** A sample arrived at `now`; `loopMax` of the website since the window began. */
  sample(
    now: number,
    s: PosSample,
    ctx: { streams: number; parallel: number; loopMax: () => number },
  ): void {
    if (!this.from) {
      this.from = now;
      for (const a of this.early) this.assets.push({ ...a, t: a.t - now });
      this.early.length = 0;
    }
    if (!this.win || now - this.winStart >= DIAG_WINDOW_MS) {
      this.close(ctx.loopMax());
      this.winStart = now;
      this.win = {
        t: now - this.from,
        n: 0,
        gapMax: 0,
        loopMax: 0,
        streams: 0,
        backlogMax: 0,
        dropped: 0,
        parallel: 0,
        humans: false,
      };
    }
    const w = this.win;
    this.to = now;
    this.samples++;
    w.n++;
    if (this.lastArrival) w.gapMax = Math.max(w.gapMax, now - this.lastArrival);
    this.lastArrival = now;
    const lag = now - s.at;
    this.lags.push(lag);
    if (this.allLags.length < 50_000) this.allLags.push(lag);
    w.streams = Math.max(w.streams, ctx.streams);
    w.parallel = Math.max(w.parallel, ctx.parallel);
    if (s.humans) w.humans = true;
    if (s.diag) {
      const b = (w.bridge ??= {
        n: 0,
        gapMax: 0,
        burst: 0,
        lines: 0,
        loopMax: 0,
        loopP99: 0,
        assets: 0,
        assetMs: 0,
        assetMax: 0,
      });
      b.n += s.diag.n;
      b.gapMax = Math.max(b.gapMax, s.diag.gapMax);
      b.burst += s.diag.burst;
      b.lines += s.diag.lines;
      b.loopMax = Math.max(b.loopMax, s.diag.loopMax);
      b.loopP99 = Math.max(b.loopP99, s.diag.loopP99);
      b.assets += s.diag.assets;
      b.assetMs += s.diag.assetMs;
      b.assetMax = Math.max(b.assetMax, s.diag.assetMax);
    }
  }

  /** A stream to a browser wrote a sample (`backlog` bytes waiting) or left it out. */
  stream(backlog: number, dropped: boolean): void {
    const w = this.win;
    if (!w) return;
    w.backlogMax = Math.max(w.backlogMax, backlog);
    if (dropped) w.dropped++;
  }

  /** A map or texture was loaded for the match (or failed) in `ms`. */
  asset(now: number, kind: DiagAsset['kind'], name: string, ms: number, ok: boolean): void {
    const a = { t: now - this.from, kind, ms: Math.round(ms), ok, name: name.slice(0, 96) };
    if (!this.from) {
      a.t = now;
      if (this.early.length < DIAG_MAX_ASSETS) this.early.push(a);
      return;
    }
    if (this.assets.length < DIAG_MAX_ASSETS) return void this.assets.push(a);
    // full: keep the slowest
    let low = 0;
    for (let i = 1; i < this.assets.length; i++)
      if (this.assets[i]!.ms < this.assets[low]!.ms) low = i;
    if (this.assets[low]!.ms < a.ms) this.assets[low] = a;
  }

  /** A browser's report. */
  report(now: number, r: SpectateDiagReport): void {
    if (this.reports.length < DIAG_MAX_REPORTS) this.reports.push({ ...r, at: now });
  }

  /** Takes over what was noted before the first sample (`other` has none). */
  adopt(other: MatchDiag): void {
    for (const a of other.early) if (this.early.length < DIAG_MAX_ASSETS) this.early.push(a);
    for (const r of other.reports) if (this.reports.length < DIAG_MAX_REPORTS) this.reports.push(r);
  }

  get empty(): boolean {
    return !this.samples;
  }

  private close(loopMax: number): void {
    const w = this.win;
    if (!w) return;
    w.loopMax = Math.max(w.loopMax, Math.round(loopMax));
    const s = [...this.lags].sort((a, b) => a - b);
    this.windows.push({
      ...w,
      lag: [s[0] ?? 0, pct(s, 0.5), pct(s, 0.95), s.at(-1) ?? 0],
    });
    if (this.windows.length > DIAG_MAX_WINDOWS) this.windows.shift();
    this.lags = [];
    this.win = undefined;
  }

  /** The file of the game (the open window is closed). */
  finish(loopMax: number): DiagFile {
    this.close(loopMax);
    const lags = [...this.allLags].sort((a, b) => a - b);
    const ws = this.windows;
    const max = (f: (w: DiagWindow) => number) => ws.reduce((m, w) => Math.max(m, f(w)), 0);
    const sum = (f: (w: DiagWindow) => number) => ws.reduce((m, w) => m + f(w), 0);
    const rs = this.reports;
    const fps = rs.filter((r) => r.frames > 0 && r.win - r.hidden > 5000).map((r) => r.fps);
    const clients = new Set(rs.map((r) => r.client));
    const last = new Map<string, SpectateDiagReport>();
    for (const r of rs) last.set(r.client, r);
    const summary: DiagSummary = {
      samples: this.samples,
      expected: Math.round(((this.to - this.from) / 1000) * this.meta.hz) + 1,
      gapMax: max((w) => w.gapMax),
      lagP50: pct(lags, 0.5),
      lagP95: pct(lags, 0.95),
      lagMax: lags.at(-1) ?? 0,
      loopMax: max((w) => w.loopMax),
      bridgeLoopMax: max((w) => w.bridge?.loopMax ?? 0),
      bridgeBurst: sum((w) => w.bridge?.burst ?? 0),
      bridgeAssetMs: sum((w) => w.bridge?.assetMs ?? 0),
      dropped: sum((w) => w.dropped),
      parallelMax: max((w) => w.parallel),
      browsers: clients.size,
      fpsMin: fps.length ? Math.round(Math.min(...fps)) : null,
      resyncs: rs.reduce((m, r) => m + r.resyncs, 0),
      reconnects: rs.reduce((m, r) => m + r.reconnects, 0),
      starveMs: Math.round(rs.reduce((m, r) => m + r.starveMs, 0)),
      jitterP95Max: Math.round(rs.reduce((m, r) => Math.max(m, r.jitterP95), 0)),
      netStallMax: Math.round(rs.reduce((m, r) => Math.max(m, r.netStallMax ?? 0), 0)),
      sendGapMax: Math.round(rs.reduce((m, r) => Math.max(m, r.sendGapMax ?? 0), 0)),
      texturesFailed: [...last.values()].reduce((m, r) => m + (r.textures?.fail ?? 0), 0),
      textureMsMax: Math.round(
        this.assets.reduce((m, a) => (a.kind === 'texture' ? Math.max(m, a.ms) : m), 0),
      ),
    };
    return {
      v: 1,
      ...this.meta,
      from: this.from,
      to: this.to,
      summary,
      windows: ws,
      assets: [...this.assets].sort((a, b) => a.t - b.t),
      browsers: rs,
    };
  }
}
