import type { LivePlayer, ModToBridge, PosSample } from '@tourney/protocol';
import type { Clock, TimerHandle } from './clock.js';
import type { LiveContext } from './live-board.js';

/**
 * Live map (experimental, decision 341): the mod's position lines (mod 0.24.0, `pp` players and
 * bots, `mp` monsters) of one sample go to the website as one `match.pos`. The mod sends a sample
 * in one burst; the board waits a moment after its first line, or until a slot comes again.
 */
export type PosLine = Extract<ModToBridge, { t: 'pp' | 'mp' }>;

/** The burst of one sample is over after this many ms. */
export const POS_GATHER_MS = 60;

type Pawn = PosSample['pawns'][number];
type Monster = NonNullable<PosSample['monsters']>[number];

export class PosBoard {
  private key = '';
  private ctx?: LiveContext;
  private humans = false;
  private pawns = new Map<number, Pawn>();
  private monsters = new Map<string, Monster>();
  private timer?: TimerHandle;

  constructor(
    private readonly clock: Clock,
    private readonly emit: (sample: PosSample) => void,
  ) {}

  /** A new game (run) went live, or none is live any more: what waits is dropped. */
  reset(): void {
    this.key = '';
    this.ctx = undefined;
    this.pawns.clear();
    this.monsters.clear();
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
      });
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
    if (!ctx || (!this.pawns.size && !this.monsters.size)) return;
    const at = this.clock.now();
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
    };
    this.pawns.clear();
    this.monsters.clear();
    this.emit(sample);
  }
}
