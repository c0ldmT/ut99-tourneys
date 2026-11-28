import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import type { LevelPreview, PosSample } from '@tourney/protocol';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { Icon } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import {
  between,
  dotsOf,
  fit,
  heightOf,
  ITEM_KINDS,
  mapGeometry,
  POWER_KINDS,
  trackAt,
  trackLength,
  type Dot,
  type MapGeometry,
  type StoredTrack,
} from '../core/live-map';
import type { Choice } from './choice';
import { Segment } from './choice';

/** Live samples are drawn this far behind the newest (smooth between two samples). */
const LIVE_LAG_MS = 350;
const SPEEDS: Choice<number>[] = [
  { value: 1, text: '1×' },
  { value: 2, text: '2×' },
  { value: 4, text: '4×' },
];

interface Colors {
  bgLow: number[];
  bgHigh: number[];
  a: string;
  b: string;
  none: string;
  monster: string;
  boss: string;
  item: string;
  power: string;
  text: string;
  ink: string;
  wall: string;
}

/**
 * Live map (experimental, decision 341): the top view of the map a match is played on, with the
 * players and bots (team colours, view direction, firing) and in Monster Hunt the monsters. Live:
 * the positions of the game in progress (held back like the live state while a human plays);
 * after the game: the stored track with play, speed and time. Shows nothing while the setting is
 * off.
 */
@Component({
  selector: 'na-live-map',
  imports: [TPipe, Segment, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- after the game: only with a stored track (games before the live map have none) -->
    @if (on() && state() !== 'notrack' && (live() || state() !== 'loading')) {
      <section class="card lmap">
        <header>
          <h3>{{ 'lmap.title' | t }}</h3>
          @if (experimental()) {
            <span class="badge exp" [title]="'lmap.expHint' | t">{{ 'lmap.exp' | t }}</span>
          }
          @if (geo(); as g) {
            <span class="muted small map">{{ g.title }}</span>
          }
          @if (!live() && runChoices().length > 1) {
            <na-segment
              [options]="runChoices()"
              [value]="run()"
              (valueChange)="pickRun($event)"
              label="lmap.run"
            />
          }
        </header>
        @switch (state()) {
          @case ('loading') {
            <p class="muted small">{{ 'lmap.loading' | t }}</p>
          }
          @case ('nomap') {
            <p class="muted small">{{ 'lmap.noMap' | t }}</p>
          }
          @default {
            <div class="stage" #stage>
              <canvas #cv [attr.aria-label]="'lmap.aria' | t" role="img"></canvas>
              @if (live() && !hasDots()) {
                <p class="wait muted small">{{ 'lmap.waiting' | t }}</p>
              }
            </div>
            @if (!live() && track(); as tr) {
              <div class="ctl">
                <button
                  type="button"
                  class="icon"
                  (click)="toggle()"
                  [attr.aria-label]="(playing() ? 'lmap.pause' : 'lmap.play') | t"
                >
                  <na-icon [name]="playing() ? 'pause' : 'play'" [size]="16" />
                </button>
                <input
                  type="range"
                  min="0"
                  [max]="length()"
                  step="0.5"
                  [value]="sec()"
                  (input)="seek($event)"
                  [attr.aria-label]="'lmap.time' | t"
                />
                <span class="mono small">{{ clock(sec()) }} / {{ clock(length()) }}</span>
                <na-segment
                  [options]="speeds"
                  [value]="speed()"
                  (valueChange)="speed.set($event)"
                  label="lmap.speed"
                />
              </div>
            }
            <p class="legend muted small">
              <span><i class="sw a"></i>{{ sideName(0) }}</span>
              <span><i class="sw b"></i>{{ sideName(1) }}</span>
              @if (monsters()) {
                <span><i class="sw m"></i>{{ 'lmap.monsters' | t }}</span>
              }
              <span><i class="sw it"></i>{{ 'lmap.items' | t }}</span>
              @if (live() && delayed() && delaySec()) {
                <span>{{ 'lmap.delayed' | t: { n: delaySec() } }}</span>
              }
            </p>
          }
        }
      </section>
    }
  `,
  styles: `
    .lmap header {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
      margin-bottom: 8px;
    }
    .lmap h3 {
      margin: 0;
    }
    .lmap .map {
      flex: 1 1 auto;
    }
    .stage {
      position: relative;
      width: 100%;
      aspect-ratio: var(--ar, 1.4);
      max-height: 560px;
      border-radius: var(--radius-sm);
      background: var(--well);
      overflow: hidden;
    }
    canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    .wait {
      position: absolute;
      inset: auto 0 8px;
      text-align: center;
      margin: 0;
    }
    .ctl {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-top: 8px;
      flex-wrap: wrap;
    }
    .ctl input[type='range'] {
      flex: 1 1 160px;
      min-width: 0;
    }
    .legend {
      display: flex;
      gap: 14px;
      flex-wrap: wrap;
      margin: 8px 0 0;
    }
    .sw {
      display: inline-block;
      width: 10px;
      height: 10px;
      border-radius: 50%;
      margin-right: 6px;
      vertical-align: -1px;
    }
    .sw.a {
      background: var(--side-a);
    }
    .sw.b {
      background: var(--side-b);
    }
    .sw.m {
      background: var(--chall);
    }
    .sw.it {
      background: var(--neuro);
      border-radius: var(--radius-xs);
    }
  `,
})
export class LiveMap {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  private readonly host = inject(ElementRef<HTMLElement>);

  readonly tournamentId = input.required<string>();
  readonly matchId = input.required<string>();
  /** The game shown; while it is played: the live positions, else its stored track. */
  readonly game = input<number | undefined>(undefined);
  readonly live = input(false);
  /** Entrant ids of side a and b, and their names (legend, colours). */
  readonly sides = input<readonly { id: string; name: string }[]>([]);
  readonly delaySec = input(0);

  protected readonly speeds = SPEEDS;
  protected readonly on = computed(() => !!this.auth.config().spectate?.enabled);
  protected readonly experimental = computed(() => !!this.auth.config().spectate?.experimental);
  protected readonly state = signal<'loading' | 'nomap' | 'notrack' | 'ready'>('loading');
  protected readonly geo = signal<MapGeometry | null>(null);
  protected readonly track = signal<StoredTrack | null>(null);
  protected readonly runs = signal<number[]>([]);
  protected readonly run = signal(0);
  protected readonly playing = signal(false);
  protected readonly speed = signal(1);
  protected readonly sec = signal(0);
  protected readonly hasDots = signal(false);
  protected readonly monsters = signal(false);
  protected readonly delayed = signal(false);
  protected readonly length = computed(() => {
    const t = this.track();
    return t ? Math.ceil(trackLength(t)) : 0;
  });
  protected readonly runChoices = computed<Choice<number>[]>(() =>
    this.runs().map((r) => ({ value: r, label: 'lmap.runN', params: { n: r } })),
  );

  private readonly cv = viewChild<ElementRef<HTMLCanvasElement>>('cv');
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private samples: { at: number; dots: Dot[] }[] = [];
  private source?: EventSource;
  private frame = 0;
  private lastFrame = 0;
  private floorsCache?: { key: string; canvas: HTMLCanvasElement };
  private colors?: Colors;
  private loadKey = '';

  constructor() {
    effect(() => {
      const key = `${this.on()}|${this.tournamentId()}|${this.matchId()}|${this.game()}|${this.live()}|${this.run()}`;
      if (key === this.loadKey) return;
      this.loadKey = key;
      untracked(() => void this.load());
    });
    effect(() => {
      // the canvas comes with the "ready" state: start drawing then
      if (this.cv()) untracked(() => this.startDrawing());
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private stop(): void {
    this.source?.close();
    this.source = undefined;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private async load(): Promise<void> {
    this.stop();
    this.samples = [];
    this.hasDots.set(false);
    if (!this.on()) return;
    const id = this.tournamentId();
    const match = this.matchId();
    const game = this.game();
    this.state.set('loading');
    this.geo.set(null);
    this.track.set(null);
    try {
      if (!this.live() && game !== undefined) {
        const list = await this.api.spectateTracks(id, match);
        const runs = list.filter((t) => t.game === game).map((t) => t.run);
        this.runs.set(runs);
        if (!runs.length) return this.state.set('notrack');
        const run = runs.includes(this.run()) ? this.run() : runs[0]!;
        if (run !== this.run()) this.run.set(run);
        const [tr, level] = await Promise.all([
          this.api.spectateTrack(id, match, game, run),
          this.api.spectateLevel(id, match, game, run),
        ]);
        this.track.set(tr);
        this.monsters.set(tr.monsters.length > 0);
        this.sec.set(0);
        this.setLevel(level);
      } else {
        this.setLevel(await this.api.spectateLevel(id, match));
        this.openStream(id, match);
      }
      this.state.set('ready');
    } catch {
      this.state.set('nomap');
    }
  }

  private setLevel(level: LevelPreview): void {
    const g = mapGeometry(level);
    this.geo.set(g);
    this.floorsCache = undefined;
    const ar = (g.box.x1 - g.box.x0) / Math.max(1, g.box.y1 - g.box.y0);
    this.host.nativeElement.style.setProperty('--ar', String(Math.min(2.2, Math.max(0.8, ar))));
  }

  private openStream(id: string, match: string): void {
    const es = new EventSource(
      `/api/tournaments/${encodeURIComponent(id)}/spectate/stream?match=${encodeURIComponent(match)}`,
      { withCredentials: true },
    );
    this.source = es;
    es.addEventListener('pos', (ev) => {
      try {
        const s = JSON.parse((ev as MessageEvent<string>).data) as PosSample;
        if (s.matchId !== this.matchId()) return;
        const now = performance.now();
        this.samples.push({ at: now, dots: dotsOf(s) });
        if (this.samples.length > 40) this.samples.splice(0, this.samples.length - 40);
        if (!this.hasDots()) this.hasDots.set(true);
        if (s.humans !== this.delayed()) this.delayed.set(s.humans);
        if (s.monsters?.length && !this.monsters()) this.monsters.set(true);
      } catch {
        // a broken line: the next one comes soon
      }
    });
  }

  protected pickRun(r: number): void {
    this.playing.set(false);
    this.run.set(r);
  }

  protected toggle(): void {
    if (!this.playing() && this.sec() >= this.length()) this.sec.set(0);
    this.playing.update((p) => !p);
  }

  protected seek(e: Event): void {
    this.sec.set(Number((e.target as HTMLInputElement).value));
  }

  protected clock(s: number): string {
    const t = Math.max(0, Math.floor(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  protected sideName(i: number): string {
    return this.sides()[i]?.name ?? this.i18n.t(i ? 'lmap.sideB' : 'lmap.sideA');
  }

  // --- drawing ----------------------------------------------------------------------------

  private startDrawing(): void {
    if (this.frame) return;
    const tick = (now: number) => {
      this.frame = requestAnimationFrame(tick);
      const dt = this.lastFrame ? (now - this.lastFrame) / 1000 : 0;
      this.lastFrame = now;
      if (document.hidden) return;
      if (this.playing() && !this.live()) {
        const next = this.sec() + dt * this.speed();
        if (next >= this.length()) {
          this.sec.set(this.length());
          this.playing.set(false);
        } else this.sec.set(next);
      }
      this.draw(now);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private dotsNow(now: number): Dot[] {
    if (!this.live()) {
      const tr = this.track();
      return tr ? trackAt(tr, this.sec()) : [];
    }
    const list = this.samples;
    if (!list.length) return [];
    const at = now - LIVE_LAG_MS;
    let i = list.length - 1;
    while (i > 0 && list[i]!.at > at) i--;
    const a = list[i]!;
    const b = list[i + 1];
    if (!b) return a.dots;
    return between(a.dots, b.dots, Math.min(1, Math.max(0, (at - a.at) / (b.at - a.at))));
  }

  private draw(now: number): void {
    const canvas = this.cv()?.nativeElement;
    const box = this.stage()?.nativeElement;
    const g = this.geo();
    if (!canvas || !box || !g) return;
    const w = box.clientWidth;
    const h = box.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const c = (this.colors ??= this.readColors());
    const tf = fit(g.box, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.floors(g, tf, w, h, dpr, c), 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x: number) => x * tf.scale + tf.ox;
    const Y = (y: number) => y * tf.scale + tf.oy;
    const r = Math.max(4, Math.min(9, 40 * tf.scale));
    const dots = this.dotsNow(now);
    if (dots.length && !this.hasDots()) this.hasDots.set(true);
    // lower ones first: the one on the upper floor is drawn on top
    dots.sort((a, b) => a.z - b.z);
    ctx.font = `600 11px ${getComputedStyle(this.host.nativeElement).fontFamily}`;
    ctx.textAlign = 'center';
    const sideA = this.sides()[0]?.id;
    for (const d of dots) {
      const x = X(d.x);
      const y = Y(d.y);
      const lift = heightOf(g, d.z);
      const col = d.monster
        ? d.boss
          ? c.boss
          : c.monster
        : d.side === null
          ? c.none
          : d.side === sideA
            ? c.a
            : c.b;
      const rr = d.monster ? (d.boss ? r * 1.2 : r * 0.75) : r;
      if (!d.monster) {
        // view cone
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.arc(x, y, rr * 3.2, d.angle - 0.45, d.angle + 0.45);
        ctx.closePath();
        ctx.globalAlpha = d.firing ? 0.55 : 0.22;
        ctx.fillStyle = col;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 1.5;
      // a lighter rim the higher it stands (floors are tinted the same way)
      ctx.globalAlpha = 0.25 + 0.6 * lift;
      ctx.strokeStyle = c.text;
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (!d.monster) {
        ctx.fillStyle = c.text;
        ctx.strokeStyle = c.ink;
        ctx.lineWidth = 3;
        const name = d.name.length > 14 ? `${d.name.slice(0, 13)}…` : d.name;
        ctx.strokeText(name, x, y - rr - 5);
        ctx.fillText(name, x, y - rr - 5);
      }
    }
  }

  /** Floors and items, drawn once per size (the dots move over them). */
  private floors(
    g: MapGeometry,
    tf: { scale: number; ox: number; oy: number },
    w: number,
    h: number,
    dpr: number,
    c: Colors,
  ): HTMLCanvasElement {
    const key = `${w}x${h}@${dpr}`;
    if (this.floorsCache?.key === key) return this.floorsCache.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const f of g.floors) {
      const t = heightOf(g, f.z);
      const rgb = c.bgLow.map((v, k) => Math.round(v + (c.bgHigh[k]! - v) * t));
      ctx.fillStyle = `rgb(${rgb.join(',')})`;
      ctx.beginPath();
      for (let k = 0; k < f.pts.length; k += 2) {
        const x = f.pts[k]! * tf.scale + tf.ox;
        const y = f.pts[k + 1]! * tf.scale + tf.oy;
        if (k) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      // seams between floor pieces would show as hairlines: stroke in the same colour
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
    // walls as lines over the floors (the higher, the lighter)
    ctx.lineWidth = 1;
    ctx.strokeStyle = c.wall;
    for (const f of g.walls) {
      ctx.globalAlpha = 0.35 + 0.45 * heightOf(g, f.z);
      ctx.beginPath();
      for (let k = 0; k < f.pts.length; k += 2) {
        const x = f.pts[k]! * tf.scale + tf.ox;
        const y = f.pts[k + 1]! * tf.scale + tf.oy;
        if (k) ctx.lineTo(x, y);
        else ctx.moveTo(x, y);
      }
      ctx.closePath();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    const s = Math.max(3, Math.min(6, 24 * tf.scale));
    for (const a of g.actors) {
      if (!ITEM_KINDS.has(a.kind)) continue;
      const x = a.x * tf.scale + tf.ox;
      const y = a.y * tf.scale + tf.oy;
      const power = POWER_KINDS.has(a.kind);
      ctx.fillStyle = power ? c.power : c.item;
      ctx.globalAlpha = power ? 0.95 : 0.55;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
      if (power) {
        ctx.strokeStyle = c.power;
        ctx.lineWidth = 1;
        ctx.strokeRect(x - s, y - s, s * 2, s * 2);
      }
      ctx.globalAlpha = 1;
    }
    this.floorsCache = { key, canvas };
    return canvas;
  }

  /** The site's colour tokens (the canvas cannot use CSS variables itself). */
  private readColors(): Colors {
    const cs = getComputedStyle(this.host.nativeElement);
    const v = (name: string) => cs.getPropertyValue(name).trim();
    return {
      bgLow: rgbOf(v('--panel-2')),
      // the highest floor: two thirds of the way to the muted grey (players stay readable)
      bgHigh: rgbOf(v('--panel-2')).map((x, k) => x + (rgbOf(v('--muted'))[k]! - x) * 0.6),
      a: v('--side-a'),
      b: v('--side-b'),
      none: v('--text-2'),
      monster: v('--chall'),
      boss: v('--danger-strong'),
      item: v('--neuro'),
      power: v('--neuro-text'),
      text: v('--text'),
      ink: v('--bg'),
      wall: v('--text-2'),
    };
  }
}

/** "#rrggbb" or "rgb(r, g, b)" as numbers. */
function rgbOf(css: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(css);
  if (hex) return [0, 2, 4].map((k) => parseInt(hex[1]!.slice(k, k + 2), 16));
  const m = css.match(/\d+(\.\d+)?/g);
  return m && m.length >= 3 ? m.slice(0, 3).map(Number) : [30, 34, 44];
}
