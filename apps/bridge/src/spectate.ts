import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import type { LivePlayer, ModToBridge, PosSample } from '@tourney/protocol';
import type { Clock, TimerHandle } from './clock.js';
import type { LiveContext } from './live-board.js';

/**
 * Live map (experimental, decision 341): the mod's position lines (mod 0.24.0, `pp` players and
 * bots, `mp` monsters) of one sample go to the website as one `match.pos`. The mod sends a sample
 * in one burst; the board waits a moment after its first line, or until a slot comes again.
 */
export type PosLine = Extract<ModToBridge, { t: 'pp' | 'mp' | 'pj' | 'mv' | 'ml' | 'it' }>;

/** The burst of one sample is over after this many ms. */
export const POS_GATHER_MS = 60;

type Pawn = PosSample['pawns'][number];
type Monster = NonNullable<PosSample['monsters']>[number];
type Shot = NonNullable<PosSample['shots']>[number];
type MoverPos = NonNullable<PosSample['movers']>[number];
type MonsterLook = NonNullable<PosSample['monsterLooks']>[number];
type ItemState = NonNullable<PosSample['items']>[number];

/** Movers of a sample at most. */
export const MAX_MOVERS = 64;

/** Item entries of a sample at most (mod 0.30.0 sends 32). */
export const MAX_ITEMS = 128;

/** Projectiles of a sample at most (mod 0.25.0 sends 16). */
export const MAX_SHOTS = 32;

/** Diagnostics go with a sample about this often (decision 350). */
export const DIAG_EVERY_MS = 5000;

/**
 * What the bridge's process does besides the positions (decision 350): how long its event loop
 * was held up and the map/texture/model reads (the agent notes them). One per process; the
 * position board takes it with its diagnostics.
 */
class BridgeLoad {
  private histogram?: IntervalHistogram;
  private assets = 0;
  private assetMs = 0;
  private assetMax = 0;

  /** An asset read took `ms`. */
  noteAsset(ms: number): void {
    this.assets++;
    this.assetMs += ms;
    this.assetMax = Math.max(this.assetMax, ms);
  }

  /** Starts measuring the event loop (the first diagnostics window is partial). */
  watch(): void {
    if (this.histogram) return;
    this.histogram = monitorEventLoopDelay({ resolution: 20 });
    this.histogram.enable();
  }

  /** What was seen since the last call (then reset). */
  take(): Pick<
    NonNullable<PosSample['diag']>,
    'loopMax' | 'loopP99' | 'assets' | 'assetMs' | 'assetMax'
  > {
    const h = this.histogram;
    // the histogram measures the delay over its 20 ms timer
    const ms = (ns: number) => (Number.isFinite(ns) ? Math.max(0, Math.round(ns / 1e6 - 20)) : 0);
    const out = {
      loopMax: h && h.count ? ms(h.max) : 0,
      loopP99: h && h.count ? ms(h.percentile(99)) : 0,
      assets: this.assets,
      assetMs: Math.round(this.assetMs),
      assetMax: Math.round(this.assetMax),
    };
    h?.reset();
    this.assets = 0;
    this.assetMs = 0;
    this.assetMax = 0;
    return out;
  }
}

export const bridgeLoad = new BridgeLoad();

export class PosBoard {
  private key = '';
  private ctx?: LiveContext;
  private humans = false;
  private pawns = new Map<number, Pawn>();
  private monsters = new Map<string, Monster>();
  private shots: Shot[] = [];
  private shotLines = new Set<number>();
  private movers = new Map<string, MoverPos>();
  private moverLines = new Set<number>();
  /** Items that went away or came back (mod 0.30.0), by location; kept until a sample goes. */
  private items = new Map<string, ItemState>();
  private itemLines = new Set<number>();
  /** Monster classes described (mod 0.27.0) since the last sample. */
  private looks = new Map<string, MonsterLook>();
  private timer?: TimerHandle;
  /** Samples a second asked of the mod (for `burst` of the diagnostics). */
  hz = 0;
  private diagSince = 0;
  private lastFlush = 0;
  private dn = 0;
  private gapMax = 0;
  private burst = 0;
  private lines = 0;

  constructor(
    private readonly clock: Clock,
    private readonly emit: (sample: PosSample) => void,
  ) {}

  /** A new game (run) went live, or none is live any more: what waits is dropped. */
  reset(): void {
    this.key = '';
    this.lastFlush = 0;
    this.ctx = undefined;
    this.pawns.clear();
    this.monsters.clear();
    this.shots = [];
    this.shotLines.clear();
    this.movers.clear();
    this.moverLines.clear();
    this.items.clear();
    this.itemLines.clear();
    this.looks.clear();
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = undefined;
  }

  /**
   * A line of the game (run) in progress. `who`: the slot's name and side from the live roster
   * (a slot without one is skipped, its roster line comes first); `humans`: a human plays.
   */
  handle(
    msg: PosLine,
    ctx: LiveContext,
    who: (i: number) => Pick<LivePlayer, 'name' | 'side' | 'bot'> | undefined,
    humans: boolean,
  ): void {
    const key = `${msg.mid}/${msg.g}/${msg.n}`;
    if (key !== this.key) {
      this.reset();
      this.key = key;
    }
    this.ctx = ctx;
    this.humans = humans;
    this.lines++;
    if (msg.t === 'pp') {
      const w = who(msg.i);
      if (!w) return;
      if (this.pawns.has(msg.i)) this.flush(); // the next sample began
      this.pawns.set(msg.i, {
        i: msg.i,
        name: w.name,
        side: w.side,
        bot: w.bot,
        x: msg.x,
        y: msg.y,
        z: msg.z,
        yaw: msg.yw,
        pitch: msg.pi,
        vx: msg.vx,
        vy: msg.vy,
        vz: msg.vz,
        flags: msg.f,
        ...(msg.w ? { weapon: msg.w } : {}),
        ...(msg.hx !== undefined && msg.hy !== undefined && msg.hz !== undefined
          ? { hit: [msg.hx, msg.hy, msg.hz] as [number, number, number] }
          : {}),
        ...(msg.d ? { dmg: msg.d } : {}),
        // mod 0.32.0 (decision 418): single shots counted since the line before
        ...(msg.sh !== undefined ? { fired: msg.sh } : {}),
      });
    } else if (msg.t === 'ml') {
      // a monster class's look (mod 0.27.0; single monsters' own since 0.28.1): goes with the
      // next sample, does not start one
      if (this.looks.size < 32)
        this.looks.set(`${msg.c}~${msg.l ?? 0}`, {
          cls: msg.c,
          mesh: msg.m,
          skin: msg.s ?? '',
          multi: (msg.ms ?? '').split(';').slice(0, 8),
          scale: msg.d / 100,
          ...(msg.l ? { look: msg.l } : {}),
        });
      return;
    } else if (msg.t === 'mv') {
      // movers (mod 0.26.0, decision 349): the same line number again is the next sample
      if (this.moverLines.has(msg.k)) this.flush();
      this.moverLines.add(msg.k);
      for (const m of parseMovers(msg.m))
        if (this.movers.size < MAX_MOVERS) this.movers.set(m.id, m);
    } else if (msg.t === 'it') {
      // items (mod 0.30.0, decision 388): the same line number again is the next sample
      if (this.itemLines.has(msg.k)) this.flush();
      this.itemLines.add(msg.k);
      for (const it of parseItems(msg.i))
        if (this.items.size < MAX_ITEMS || this.items.has(itemKey(it)))
          this.items.set(itemKey(it), it);
    } else if (msg.t === 'pj') {
      // shots (mod 0.25.0): the same line number again is the next sample
      if (this.shotLines.has(msg.k)) this.flush();
      this.shotLines.add(msg.k);
      for (const shot of parseShots(msg.p))
        if (this.shots.length < MAX_SHOTS) this.shots.push(shot);
    } else {
      if (this.monsters.has(msg.id)) this.flush();
      this.monsters.set(msg.id, {
        id: msg.id,
        cls: msg.c,
        x: msg.x,
        y: msg.y,
        z: msg.z,
        yaw: msg.yw,
        boss: msg.b,
        health: msg.h,
        ...(msg.l ? { look: msg.l } : {}),
      });
    }
    this.timer ??= this.clock.setTimeout(() => {
      this.timer = undefined;
      this.flush();
    }, POS_GATHER_MS);
  }

  private flush(): void {
    if (this.timer) this.clock.clearTimeout(this.timer);
    this.timer = undefined;
    const ctx = this.ctx;
    this.itemLines.clear();
    if (!ctx || (!this.pawns.size && !this.monsters.size)) {
      // items stay for the next sample (a change must not get lost while nobody is alive)
      this.shots = [];
      this.shotLines.clear();
      this.movers.clear();
      this.moverLines.clear();
      return;
    }
    const at = this.clock.now();
    const diag = this.diagAt(at);
    const ms = ctx.ms?.() ?? (ctx.sec() ?? 0) * 1000;
    const sample: PosSample = {
      tournamentId: ctx.tournamentId,
      matchId: ctx.matchId,
      game: ctx.game,
      ...(ctx.run ? { run: ctx.run } : {}),
      at,
      sec: Math.max(0, Math.round(ms / 100) / 10),
      humans: this.humans,
      pawns: [...this.pawns.values()].sort((a, b) => a.i - b.i),
      ...(this.monsters.size ? { monsters: [...this.monsters.values()] } : {}),
      ...(this.shots.length ? { shots: this.shots } : {}),
      ...(this.movers.size ? { movers: [...this.movers.values()] } : {}),
      ...(this.items.size ? { items: [...this.items.values()] } : {}),
      ...(this.looks.size ? { monsterLooks: [...this.looks.values()] } : {}),
      ...(diag ? { diag } : {}),
    };
    this.looks.clear();
    this.items.clear();
    this.pawns.clear();
    this.monsters.clear();
    this.shots = [];
    this.shotLines.clear();
    this.movers.clear();
    this.moverLines.clear();
    this.emit(sample);
  }

  /**
   * Counts a sample sent at `at` and, about every 5 s, the diagnostics of the window that
   * ended (decision 350): with the sample, so they need no message of their own.
   */
  private diagAt(at: number): PosSample['diag'] {
    if (!this.diagSince) {
      bridgeLoad.watch();
      this.diagSince = at;
    }
    if (this.lastFlush) {
      const gap = at - this.lastFlush;
      this.gapMax = Math.max(this.gapMax, gap);
      if (this.hz > 0 && gap < 500 / this.hz) this.burst++;
    }
    this.lastFlush = at;
    this.dn++;
    if (at - this.diagSince < DIAG_EVERY_MS) return undefined;
    const out = {
      win: Math.round(at - this.diagSince),
      n: this.dn,
      gapMax: Math.round(this.gapMax),
      burst: this.burst,
      lines: this.lines,
      ...bridgeLoad.take(),
    };
    this.diagSince = at;
    this.dn = 0;
    this.gapMax = 0;
    this.burst = 0;
    this.lines = 0;
    return out;
  }
}

/** The projectiles of a pj line: "code slot x y z vx vy vz" separated by ";" (velocity / 10). */
export function parseShots(text: string): Shot[] {
  const out: Shot[] = [];
  for (const part of text.split(';')) {
    const f = part.trim().split(/\s+/);
    if (f.length !== 8 || !/^[a-z]$/.test(f[0]!)) continue;
    const n = f.slice(1).map(Number);
    if (!n.every(Number.isInteger)) continue;
    const [i, x, y, z, vx, vy, vz] = n as [number, number, number, number, number, number, number];
    out.push({
      k: f[0]!,
      i: Math.max(-1, Math.min(63, i)),
      x,
      y,
      z,
      vx: vx * 10,
      vy: vy * 10,
      vz: vz * 10,
    });
  }
  return out;
}

const itemKey = (it: ItemState) => `${it.x} ${it.y} ${it.z}`;

/**
 * The items of an it line (mod 0.30.0): "x y z r" separated by ";" (r 0 there, -1 gone, else
 * tenths of a second until back; here seconds).
 */
export function parseItems(text: string): ItemState[] {
  const out: ItemState[] = [];
  for (const part of text.split(';')) {
    const f = part.trim().split(/\s+/).map(Number);
    if (f.length !== 4 || !f.every(Number.isInteger)) continue;
    const [x, y, z, r] = f as [number, number, number, number];
    out.push({ x, y, z, r: r < 0 ? -1 : r / 10 });
  }
  return out;
}

/** The movers of an mv line: "name x y z pitch yaw roll" separated by ";". */
export function parseMovers(text: string): MoverPos[] {
  const out: MoverPos[] = [];
  for (const part of text.split(';')) {
    const f = part.trim().split(/\s+/);
    if (f.length !== 7 || !/^[\w.-]{1,32}$/.test(f[0]!)) continue;
    const n = f.slice(1).map(Number);
    if (!n.every(Number.isInteger)) continue;
    const [x, y, z, p, yw, r] = n as [number, number, number, number, number, number];
    out.push({ id: f[0]!, x, y, z, p: p & 0xffff, yw: yw & 0xffff, r: r & 0xffff });
  }
  return out;
}
