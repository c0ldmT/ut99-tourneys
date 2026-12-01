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
  mapGeometry,
  addMovers,
  moversAt,
  moverShapes,
  trackMovers,
  monsterSlots,
  lookKey,
  WEAPON_CODES,
  VIEW_MESHES,
  WEAPON_MESHES,
  SHOT_SIZE,
  shotsAt,
  trackAt,
  trackLength,
  type Dot,
  type MapGeometry,
  type MonsterLook,
  type MoverPose,
  type MoverTrack,
  type Shot,
  type StoredTrack,
} from '../core/live-map';
import type {
  CamMode,
  Lighting,
  Live3D,
  ModelParts,
  MonsterParts,
  ViewParts,
} from '../core/live-3d';
import { LiveClock, LiveDiag } from '../core/live-clock';
import {
  awayFor,
  itemEvents,
  itemsAt,
  LiveItems,
  mapItems,
  trackItemEvents,
  type ItemEvent,
  type ItemStates,
  type MapItem,
} from '../core/live-pickups';
import { DEATH_MS, fade, FxTracker, HIT_MS, trackHits } from '../core/live-fx';
import {
  BEAM_PLAIN,
  BEAM_STYLE,
  css,
  ended,
  FX_BOOM,
  FX_COLOUR,
  type Boom,
} from '../core/live-effects';
import type { LivePlayer, LiveStateView, MeshPreview } from '../core/types';
import { hpColor, PU_AMP, PU_BELT, PU_BOOTS, PU_INVIS } from '../core/live';
import { traitByMod } from '@tourney/udt';
import type { Choice } from './choice';
import { Segment } from './choice';

/** A live stream without any event (positions, pings every 10 s) this long is opened again. */
const STREAM_SILENT_MS = 25_000;
/** Live states kept to play the vitals behind like the map (ms). */
const STATE_KEEP_MS = 15_000;
/** Armour at its fullest (body armour 100, thigh pads 50, shield belt 100). */
const ARMOR_FULL = 250;

interface VitalsTag {
  key: string;
  cls: string;
  label: string;
  params?: Record<string, string | number>;
}
interface Vitals {
  alive: boolean;
  health: number;
  armor: number;
  ammo?: number;
  hpW: number;
  hpC: string;
  arW: number;
  tags: VitalsTag[];
}

/** What the vitals show of a live player (decision 362). */
function vitals(p: LivePlayer): Vitals {
  const tags: VitalsTag[] = [];
  if (p.alive) {
    if (p.powerups & PU_AMP)
      tags.push({
        key: 'amp',
        cls: 'lc-pu amp',
        label: p.ampSec ? 'live.pu.ampSec' : 'live.pu.amp',
        ...(p.ampSec ? { params: { n: p.ampSec } } : {}),
      });
    if (p.powerups & PU_BELT) tags.push({ key: 'belt', cls: 'lc-pu belt', label: 'live.pu.belt' });
    if (p.powerups & PU_INVIS) tags.push({ key: 'invis', cls: 'lc-pu', label: 'live.pu.invis' });
    if (p.powerups & PU_BOOTS) tags.push({ key: 'boots', cls: 'lc-pu', label: 'live.pu.boots' });
    for (const c of p.traits ?? []) {
      const def = traitByMod(c);
      if (def)
        tags.push({
          key: `t${c}`,
          cls: `udt-trait r-${def.rarity}`,
          label: `udt.trait.${def.code}`,
        });
    }
  }
  return {
    alive: p.alive,
    health: p.health,
    armor: p.armor,
    ...(p.alive && p.ammo !== undefined ? { ammo: p.ammo } : {}),
    hpW: p.alive ? Math.min(100, Math.max(0, p.health)) : 0,
    hpC: hpColor(p.health),
    arW: Math.min(100, Math.round((p.armor / ARMOR_FULL) * 100)),
    tags,
  };
}

/** A buffer longer than this is named under the map (decision 360). */
const BEHIND_MS = 3500;
/** Just after a live game the replay's track is asked for this often, this far apart. */
const TRACK_RETRIES = 8;
const TRACK_RETRY_MS = 2500;
/** The browser reports what it saw of a live map this often (decision 350). */
const REPORT_MS = 30_000;
const SPEEDS: Choice<number>[] = [
  { value: 1, text: '1×' },
  { value: 2, text: '2×' },
  { value: 4, text: '4×' },
];

/** Meshes of the models by class, stamp and animation (shared by every live map of the page). */
const MESHES = new Map<string, Promise<MeshPreview>>();

const VIEWS: Choice<'2d' | '3d'>[] = [
  { value: '2d', text: '2D' },
  { value: '3d', text: '3D' },
];
const CAMS: Choice<CamMode>[] = [
  { value: 'auto', label: 'lmap.camAuto' },
  { value: 'follow', label: 'lmap.camFollow' },
  { value: 'ego', label: 'lmap.camEgo' },
  { value: 'free', label: 'lmap.camFree' },
];

const LIGHTINGS: Choice<Lighting>[] = [
  { value: 'map', label: 'lmap.lightMap' },
  { value: 'even', label: 'lmap.lightEven' },
];

function readLighting(): Lighting {
  try {
    return localStorage.getItem('tourney.lmap.light') === 'even' ? 'even' : 'map';
  } catch {
    return 'map';
  }
}

function readView(): '2d' | '3d' {
  try {
    return localStorage.getItem('tourney.lmap.view') === '3d' ? '3d' : '2d';
  } catch {
    return '2d';
  }
}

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
  font: string;
  mover: string;
  /** Decision 382: hit numbers (big ones in their own colour), their font, the skull. */
  hit: string;
  hitBig: string;
  display: string;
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
          @if (state() === 'ready' && !no3d()) {
            <na-segment
              [options]="views"
              [value]="view()"
              (valueChange)="pickView($event)"
              label="lmap.view"
            />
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
            <div class="stage" #stage [class.d3]="view() === '3d'">
              @if (view() === '3d') {
                <canvas #cv3 [attr.aria-label]="'lmap.aria3d' | t" role="img"></canvas>
              } @else {
                <canvas #cv [attr.aria-label]="'lmap.aria' | t" role="img"></canvas>
              }
              @if (live() && !hasDots()) {
                <p class="wait muted small">{{ 'lmap.waiting' | t }}</p>
              }
              <!-- decision 353: whom the camera follows and the weapon held -->
              @if (view() === '3d' && cam() !== 'free' && followed(); as fw) {
                <p class="hud small" [class.a]="fw.side === 'a'" [class.b]="fw.side === 'b'">
                  <b>{{ fw.name }}</b>
                  @if (fw.weapon) {
                    <span>{{ 'lmap.w.' + fw.weapon | t }}</span>
                  }
                </p>
              }
              <!-- decision 362: health, armour, ammo, powerups and traits of the one followed -->
              @if (view() === '3d' && cam() !== 'free' && vitals(); as v) {
                <div class="vitals small" [class.dead]="!v.alive">
                  <span class="v">
                    <span class="lbl">{{ 'live.health' | t }}</span>
                    <b>{{ v.alive ? v.health : '–' }}</b>
                    <i class="bar"><i [style.width.%]="v.hpW" [style.background]="v.hpC"></i></i>
                  </span>
                  <span class="v">
                    <span class="lbl">{{ 'live.armor' | t }}</span>
                    <b>{{ v.armor }}</b>
                    <i class="bar"><i class="ar" [style.width.%]="v.arW"></i></i>
                  </span>
                  @if (v.ammo !== undefined) {
                    <span class="v">
                      <span class="lbl">{{ 'lmap.ammo' | t }}</span>
                      <b>{{ v.ammo }}</b>
                    </span>
                  }
                </div>
                @if (v.tags.length) {
                  <div class="tags">
                    @for (g of v.tags; track g.key) {
                      <span [class]="g.cls">{{ g.label | t: g.params }}</span>
                    }
                  </div>
                }
              }
            </div>
            @if (view() === '3d') {
              <div class="ctl cams">
                <na-segment
                  [options]="cams"
                  [value]="cam()"
                  (valueChange)="pickCam($event)"
                  label="lmap.cam"
                />
                <na-segment
                  [options]="lightings"
                  [value]="lighting()"
                  (valueChange)="pickLighting($event)"
                  label="lmap.light"
                />
                @if (cam() === 'follow' || cam() === 'ego') {
                  <na-segment
                    class="whom"
                    variant="chips"
                    [options]="people()"
                    [value]="target()"
                    (valueChange)="pickTarget($event)"
                    label="lmap.whom"
                  />
                }
              </div>
            }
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
              @if (view() === '2d') {
                <span><i class="sw it"></i>{{ 'lmap.items' | t }}</span>
                @if (itemsKnown()) {
                  <span>{{ 'lmap.itemsAway' | t }}</span>
                }
                @if (hasMovers()) {
                  <span><i class="sw mv"></i>{{ 'lmap.movers' | t }}</span>
                }
              } @else {
                <span>{{ (cam() === 'free' ? 'lmap.freeHint' : 'lmap.simple') | t }}</span>
                @if (itemsKnown()) {
                  <span>{{ 'lmap.itemsAway3d' | t }}</span>
                }
              }
              @if (live() && delayed() && delaySec()) {
                <span>{{ 'lmap.delayed' | t: { n: delaySec() } }}</span>
              }
              @if (live() && behind()) {
                <span>{{ 'lmap.behind' | t: { n: behind() } }}</span>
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
    .stage.d3 {
      aspect-ratio: 16 / 9;
      touch-action: none;
    }
    .hud {
      position: absolute;
      top: 8px;
      left: 8px;
      margin: 0;
      padding: 4px 10px;
      display: flex;
      gap: 8px;
      align-items: baseline;
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--bg) 72%, transparent);
      border-left: 3px solid var(--text-2);
      pointer-events: none;
      max-width: calc(100% - 16px);
      white-space: nowrap;
      overflow: hidden;
    }
    .hud b {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .hud.a {
      border-left-color: var(--side-a);
    }
    .hud.b {
      border-left-color: var(--side-b);
    }
    .hud span {
      color: var(--text-2);
    }
    /* decision 362: vitals of the one followed (bottom left) and powerups, traits (bottom right) */
    .vitals,
    .tags {
      position: absolute;
      bottom: 8px;
      margin: 0;
      pointer-events: none;
    }
    .vitals {
      left: 8px;
      display: flex;
      gap: 10px;
      padding: 4px 10px;
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--bg) 72%, transparent);
    }
    .vitals .v {
      display: grid;
      grid-template-columns: auto auto;
      column-gap: 6px;
      align-items: baseline;
    }
    .vitals .lbl {
      color: var(--text-2);
      font-size: var(--fs-2xs);
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .vitals b {
      font-family: var(--font-mono);
      font-size: var(--fs-md);
      justify-self: end;
    }
    .vitals .bar {
      grid-column: 1 / -1;
      display: block;
      height: 3px;
      margin-top: 2px;
      border-radius: var(--radius-xs);
      background: var(--panel-3);
      overflow: hidden;
    }
    .vitals .bar > i {
      display: block;
      height: 100%;
      transition: width 0.4s ease;
    }
    .vitals .bar > i.ar {
      background: linear-gradient(90deg, var(--info), var(--accent));
    }
    .vitals.dead b {
      color: var(--danger);
    }
    .tags {
      right: 8px;
      max-width: 50%;
      display: flex;
      flex-wrap: wrap-reverse;
      justify-content: flex-end;
      gap: 4px;
    }
    .tags .lc-pu {
      background-color: color-mix(in srgb, var(--bg) 72%, transparent);
    }
    @media (max-width: 520px) {
      .vitals {
        gap: 8px;
        padding: 3px 8px;
      }
      .vitals b {
        font-size: var(--fs-sm);
      }
      /* above the vitals: both fit next to each other only on wider screens */
      .tags {
        bottom: 50px;
        max-width: calc(100% - 16px);
      }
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
    /* decision 357: whom to follow, a strip that scrolls on phones (it pushed the page wide) */
    .ctl .whom {
      flex: 1 1 100%;
      min-width: 0;
      max-width: 100%;
      overflow-x: auto;
      scrollbar-width: none;
      overscroll-behavior-x: contain;
    }
    .ctl .whom::-webkit-scrollbar {
      display: none;
    }
    @media (min-width: 641px) {
      .ctl .whom {
        flex: 0 1 auto;
        flex-wrap: wrap;
        overflow: visible;
        border-radius: var(--radius);
      }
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
    .sw.mv {
      background: var(--panel-2);
      border: 1.5px solid var(--accent);
      border-radius: var(--radius-xs);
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
  /** Neuro Brawl (decision 399): a colour per entrant of a free for all (else sides a/b). */
  readonly palette = input<ReadonlyMap<string, string> | null>(null);
  readonly delaySec = input(0);

  protected readonly speeds = SPEEDS;
  protected readonly views = VIEWS;
  protected readonly cams = CAMS;
  /** 2D top view or 3D (decision 342), remembered per browser. */
  protected readonly view = signal<'2d' | '3d'>(readView());
  protected readonly cam = signal<CamMode>('auto');
  /** The map's light or an even one (decision 343), remembered per browser. */
  protected readonly lighting = signal<Lighting>(readLighting());
  protected readonly lightings = LIGHTINGS;
  protected readonly target = signal('');
  /** Players to follow (3D), refreshed twice a second. */
  protected readonly people = signal<Choice<string>[]>([]);
  /** The game's live state (health, armour ...; mod 0.16.0), from the match page. */
  readonly liveState = input<LiveStateView | null>(null);
  /** Live states as they came (local ms): the vitals play as far behind as the map. */
  private stateLog: { at: number; s: LiveStateView }[] = [];
  /** What the one followed has now (decision 362), live only. */
  protected readonly vitals = signal<Vitals | null>(null);
  /** The one the 3D camera follows: name, side (a, b, none) and weapon (decision 353). */
  protected readonly followed = signal<{ name: string; side: string; weapon: string } | null>(null);
  /** How monster classes look (mod 0.27.0, decision 354), from the looks and the live data. */
  private monsterLooks = new Map<string, MonsterLook>();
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
  /** Seconds the live map plays behind after stalls of the stream (decision 360), else 0. */
  protected readonly behind = signal(0);
  /** The browser has no WebGL: 3D is not offered. */
  protected readonly no3d = signal(false);
  protected readonly hasMovers = computed(() => !!this.geo()?.movers.length);
  protected readonly length = computed(() => {
    const t = this.track();
    return t ? Math.ceil(trackLength(t)) : 0;
  });
  protected readonly runChoices = computed<Choice<number>[]>(() =>
    this.runs().map((r) => ({ value: r, label: 'lmap.runN', params: { n: r } })),
  );

  private readonly cv = viewChild<ElementRef<HTMLCanvasElement>>('cv');
  private readonly cv3 = viewChild<ElementRef<HTMLCanvasElement>>('cv3');
  private level?: LevelPreview;
  private l3?: Live3D;
  private l3Canvas?: HTMLCanvasElement;
  private peopleAt = 0;
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  /** Live samples on the bridge's timeline (decision 350). */
  private samples: { t: number; dots: Dot[]; shots?: PosSample['shots'] }[] = [];
  private liveClock = new LiveClock();
  private diag = new LiveDiag(performance.now());
  /** Where the live map plays now (on the samples' timeline). */
  private playT = 0;
  private lastEvent = 0;
  private watchdog?: ReturnType<typeof setInterval>;
  /** Deaths and hits (decision 382) and where their hits were taken up to (timeline). */
  private readonly fx = new FxTracker();
  private hitT = Number.NEGATIVE_INFINITY;
  /** Explosions where projectiles ended (decision 355), on the samples' timeline. */
  private booms: Boom[] = [];
  /** The sample whose projectiles were compared last. */
  private shotSample?: { t: number; shots?: PosSample['shots'] };
  private reporter?: ReturnType<typeof setInterval>;
  /** Lifts and doors (decision 349) live; of the stored track in a replay (decision 351). */
  private moverTrack: MoverTrack = new Map();
  private replayMovers: MoverTrack = new Map();
  /** The map's items (decision 389), live whether they lie there, in a replay from the track. */
  private items: MapItem[] = [];
  private liveItems = new LiveItems();
  private itemCache = new Map<string, number>();
  private replayItems: ItemEvent[] = [];
  private rings = new Map<number, { back: number; total: number }>();
  /** The mod sends which items are away (mod 0.30.0): the legend says how they look. */
  protected readonly itemsKnown = signal(false);
  private source?: EventSource;
  private frame = 0;
  private lastFrame = 0;
  private floorsCache?: { key: string; canvas: HTMLCanvasElement };
  private colors?: Colors;
  private loadKey = '';
  /** Each load counts up: a load that a newer one overtook stops (decision 356). */
  private loadGen = 0;
  /** What the last load showed. */
  private shown?: { id: string; match: string; game: number | undefined; live: boolean };

  constructor() {
    effect(() => {
      const key = this.keyNow();
      if (key === this.loadKey) return;
      this.loadKey = key;
      untracked(() => void this.load());
    });
    effect(() => {
      // the canvas comes with the "ready" state: start drawing then
      if (this.cv() || this.cv3()) untracked(() => this.startDrawing());
    });
    effect(() => {
      const c = this.cv3()?.nativeElement;
      untracked(() => void this.open3d(c));
    });
    effect(() => {
      this.target();
      this.people();
      setTimeout(() => this.revealTarget());
    });
    effect(() => {
      const s = this.liveState();
      if (!s) return;
      const now = performance.now();
      this.stateLog.push({ at: now, s });
      while (this.stateLog.length > 1 && now - this.stateLog[0]!.at > STATE_KEEP_MS)
        this.stateLog.shift();
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** What is shown: a change loads it anew. */
  private keyNow(): string {
    return `${this.on()}|${this.tournamentId()}|${this.matchId()}|${this.game()}|${this.live()}|${this.run()}`;
  }

  private stop(): void {
    this.stopStream();
    this.close3d();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  /** Ends the live part: the stream, its watchdog and the reports. */
  private stopStream(): void {
    this.report();
    clearInterval(this.watchdog);
    clearInterval(this.reporter);
    this.watchdog = this.reporter = undefined;
    this.source?.close();
    this.source = undefined;
  }

  /** The tracks of a match; right after a live game ended they are retried for a while. */
  private async runsOf(id: string, match: string, game: number, retry: boolean, gen: number) {
    for (let i = 0; ; i++) {
      const list = await this.api.spectateTracks(id, match);
      const runs = list.filter((t) => t.game === game).map((t) => t.run);
      if (runs.length || !retry || i >= TRACK_RETRIES || gen !== this.loadGen) return runs;
      await new Promise((r) => setTimeout(r, TRACK_RETRY_MS));
    }
  }

  private async load(): Promise<void> {
    const gen = ++this.loadGen;
    const id = this.tournamentId();
    const match = this.matchId();
    const game = this.game();
    // decision 356: from the live game to its replay the view stays (3D with its textures and
    // models, the canvas); only the positions change from the stream to the stored track
    const before = this.shown;
    this.shown = { id, match, game, live: this.live() };
    const fromLive =
      !!before?.live &&
      !this.live() &&
      before.id === id &&
      before.match === match &&
      before.game === game;
    const keep = fromLive && this.state() === 'ready' && !!this.level;
    if (keep) this.stopStream();
    else this.stop();
    this.samples = [];
    this.booms = [];
    this.fx.reset();
    this.hitT = Number.NEGATIVE_INFINITY;
    this.shotSample = undefined;
    this.replayMovers = new Map();
    this.liveItems = new LiveItems();
    this.itemCache = new Map();
    this.replayItems = [];
    this.itemsKnown.set(false);
    this.liveClock = new LiveClock();
    this.diag = new LiveDiag(performance.now());
    this.moverTrack = new Map();
    if (!keep) this.hasDots.set(false);
    if (!this.on()) return;
    if (!keep) {
      this.state.set('loading');
      this.geo.set(null);
    }
    this.track.set(null);
    try {
      if (!this.live() && game !== undefined) {
        // the track is stored when the game ends: just after the live game it may take a moment
        const runs = await this.runsOf(id, match, game, fromLive, gen);
        if (gen !== this.loadGen) return;
        this.runs.set(runs);
        if (!runs.length) return this.state.set('notrack');
        // after a live race the run just played, else the one picked (or the first)
        const run = fromLive ? runs.at(-1)! : runs.includes(this.run()) ? this.run() : runs[0]!;
        if (run !== this.run()) {
          this.run.set(run);
          // picked here: no second load for it
          this.loadKey = this.keyNow();
          this.shown = { id, match, game, live: false };
        }
        const [tr, level] = await Promise.all([
          this.api.spectateTrack(id, match, game, run),
          keep ? undefined : this.api.spectateLevel(id, match, game, run),
        ]);
        if (gen !== this.loadGen) return;
        this.track.set(tr);
        this.monsters.set(tr.monsters.length > 0);
        this.sec.set(0);
        if (level) this.setLevel(level);
        this.replayMovers = trackMovers(tr, (name) => this.moverStart(name));
        this.replayItems = trackItemEvents(tr, this.items);
        this.itemsKnown.set(this.replayItems.length > 0);
      } else {
        const level = await this.api.spectateLevel(id, match, undefined, undefined, game ?? 0);
        if (gen !== this.loadGen) return;
        this.setLevel(level);
        this.openStream(id, match);
      }
      this.state.set('ready');
    } catch {
      if (gen === this.loadGen) this.state.set('nomap');
    }
  }

  private setLevel(level: LevelPreview): void {
    this.level = level;
    this.items = mapItems(level.actors);
    this.itemCache = new Map();
    this.close3d();
    const g = mapGeometry(level);
    this.geo.set(g);
    this.floorsCache = undefined;
    const ar = (g.box.x1 - g.box.x0) / Math.max(1, g.box.y1 - g.box.y0);
    this.host.nativeElement.style.setProperty('--ar', String(Math.min(2.2, Math.max(0.8, ar))));
  }

  private openStream(id: string, match: string): void {
    this.source?.close();
    const es = new EventSource(
      `/api/tournaments/${encodeURIComponent(id)}/spectate/stream?match=${encodeURIComponent(match)}`,
      { withCredentials: true },
    );
    this.source = es;
    this.lastEvent = performance.now();
    // a stream that fell silent (a proxy dropped it, the server restarted) is opened again
    this.watchdog ??= setInterval(() => {
      if (this.source && performance.now() - this.lastEvent > STREAM_SILENT_MS) {
        this.diag.reconnects++;
        this.openStream(id, match);
      }
    }, 5000);
    this.reporter ??= setInterval(() => this.report(), REPORT_MS);
    es.addEventListener('ping', () => (this.lastEvent = performance.now()));
    es.addEventListener('pos', (ev) => {
      try {
        const s = JSON.parse((ev as MessageEvent<string>).data) as PosSample & { st?: number };
        if (s.matchId !== this.matchId()) return;
        const now = performance.now();
        this.lastEvent = now;
        for (const l of s.monsterLooks ?? []) this.monsterLooks.set(lookKey(l.cls, l.look), l);
        this.diag.arrival(now, s.st);
        const { t, reset } = this.liveClock.push(s.at, now);
        if (reset) {
          this.samples = [];
          this.moverTrack = new Map();
          this.liveItems.reset();
        }
        // items away and back (mod 0.30.0, decision 389)
        this.liveItems.push(itemEvents(this.items, t, s.items, this.itemCache), !!s.items);
        if (this.liveItems.known && !this.itemsKnown()) this.itemsKnown.set(true);
        const prevT = this.samples.at(-1)?.t ?? 0;
        const sample = { t, dots: dotsOf(s), ...(s.shots ? { shots: s.shots } : {}) };
        // in order of the timeline (a late one goes where it belongs)
        let k = this.samples.length;
        while (k > 0 && this.samples[k - 1]!.t > t) k--;
        this.samples.splice(k, 0, sample);
        addMovers(this.moverTrack, s.movers, t, prevT, (name) => this.moverStart(name));
        // keep what the buffer may still play (and a little before)
        const keepFrom = this.playT - 3000;
        let drop = 0;
        while (drop < this.samples.length - 2 && this.samples[drop + 1]!.t < keepFrom) drop++;
        if (this.samples.length - drop > 300) drop = this.samples.length - 300;
        if (drop > 0) this.samples.splice(0, drop);
        if (!this.hasDots()) this.hasDots.set(true);
        if (s.humans !== this.delayed()) this.delayed.set(s.humans);
        if (s.monsters?.length && !this.monsters()) this.monsters.set(true);
      } catch {
        // a broken line: the next one comes soon
      }
    });
  }

  protected pickView(v: '2d' | '3d'): void {
    this.view.set(v);
    try {
      localStorage.setItem('tourney.lmap.view', v);
    } catch {
      // private mode: not remembered
    }
  }

  protected pickCam(c: CamMode): void {
    this.cam.set(c);
    if ((c === 'follow' || c === 'ego') && !this.target()) {
      const first = this.people()[0]?.value ?? this.l3?.following ?? '';
      this.target.set(this.l3?.following || first);
    }
    this.l3?.setCamera(c, this.target());
  }

  protected pickLighting(l: Lighting): void {
    this.lighting.set(l);
    this.l3?.setLighting(l);
    try {
      localStorage.setItem('tourney.lmap.light', l);
    } catch {
      // private mode: not remembered
    }
  }

  protected pickTarget(key: string): void {
    this.target.set(key);
    this.l3?.setCamera(this.cam(), key);
  }

  /**
   * Health, armour, ammo, powerups and active traits of a player (decision 362), from the live
   * state that came as long ago as the map plays behind (else they would run ahead of it).
   */
  private vitalsOf(name: string, now: number): Vitals | null {
    const back = now - this.liveClock.buffer;
    let entry = this.stateLog[0];
    for (const e of this.stateLog) if (e.at <= back) entry = e;
    const key = name.toLowerCase();
    const p = entry?.s.players.find((x) => x.name.toLowerCase() === key);
    return p ? vitals(p) : null;
  }

  /** The chip of the one followed is scrolled into the strip (phones), not the page. */
  private revealTarget(): void {
    const strip = this.host.nativeElement.querySelector('.whom') as HTMLElement | null;
    const on = strip?.querySelector('button.on') as HTMLElement | null;
    if (!strip || !on || strip.scrollWidth <= strip.clientWidth) return;
    const s = strip.getBoundingClientRect();
    const b = on.getBoundingClientRect();
    if (b.left < s.left + 24) strip.scrollLeft += b.left - s.left - 24;
    else if (b.right > s.right - 24) strip.scrollLeft += b.right - s.right + 24;
  }

  /** The 3D view on its canvas (three.js is loaded only now); 2D when WebGL is missing. */
  private async open3d(canvas: HTMLCanvasElement | undefined): Promise<void> {
    if (!canvas) return this.close3d();
    if (canvas === this.l3Canvas || !this.level) return;
    this.close3d();
    this.l3Canvas = canvas;
    const level = this.level;
    try {
      const { Live3D } = await import('../core/live-3d');
      if (this.l3Canvas !== canvas) return;
      const cs = getComputedStyle(this.host.nativeElement);
      const v = (n: string) => cs.getPropertyValue(n).trim();
      this.l3 = new Live3D(
        canvas,
        level,
        (name) => this.textureUrl(name),
        {
          a: v('--side-a'),
          b: v('--side-b'),
          none: v('--text-2'),
          monster: v('--chall'),
          boss: v('--danger-strong'),
          text: v('--text'),
          ink: v('--bg'),
          sky: v('--panel-3'),
          plain: v('--muted'),
          font: cs.fontFamily,
          hit: v('--neuro-text'),
          hitBig: v('--danger'),
          display: v('--font-display') || cs.fontFamily,
          item: v('--neuro'),
          power: v('--neuro-text'),
        },
        this.lighting(),
      );
      // the map's items with UT's pickup meshes (decision 389)
      this.l3.setItems(this.items, (name) => this.gibOf(name));
      this.l3.sideA = this.sides()[0]?.id ?? '';
      this.l3.palette = this.palette();
      this.l3.setCamera(this.cam(), this.target());
      // UT models (decision 344): the bots' looks of the tournament, players the standard one
      const looks = await this.api
        .spectateLooks(this.tournamentId())
        .catch(() => ({ team: false, bots: [], monsters: [] }));
      if (!this.l3 || this.l3Canvas !== canvas) return;
      const byName = new Map(looks.bots.map((b) => [b.name.toLowerCase(), b]));
      this.l3.teamGame = looks.team;
      this.l3.modelSource = (name, team) => this.modelOf(byName.get(name.toLowerCase()), team);
      // weapons in the hand (decision 353) and monsters (decision 354)
      for (const m of looks.monsters ?? []) this.monsterLooks.set(lookKey(m.cls, m.look), m);
      this.l3.weaponSource = (code) => this.weaponOf(code);
      this.l3.viewSource = (code) => this.viewOf(code);
      this.l3.monsterSource = (look) => this.monsterOf(look);
      this.l3.gibSource = (name) => this.gibOf(name);
    } catch {
      this.l3Canvas = undefined;
      this.no3d.set(true);
      this.pickView('2d');
    }
  }

  /** A model with its skin (the look preview's parts), the running animation if there is one. */
  private async modelOf(
    look: { cls: string; skin: string; face: string } | undefined,
    team: number | null,
  ): Promise<ModelParts | null> {
    const cls = look?.cls ?? '';
    const p = await this.api.lookPreview(cls, look?.skin ?? '', look?.face ?? '', team);
    const mesh = (anim: 'idle' | 'run') => {
      const key = `${cls.toLowerCase()}|${p.stamp}|${anim}`;
      let m = MESHES.get(key);
      if (!m) {
        m = this.api.lookMesh(cls, p.stamp, anim);
        MESHES.set(key, m);
        m.catch(() => MESHES.delete(key));
      }
      return m;
    };
    const [idle, run] = await Promise.all([mesh('idle'), mesh('run').catch(() => undefined)]);
    const url = (s: string) =>
      `/api/looks/texture/${encodeURIComponent(s)}?v=${encodeURIComponent(p.stamp)}`;
    return {
      idle,
      ...(run && run.seq !== idle.seq ? { run } : {}),
      slots: p.slots.map((s) => (s ? url(s) : null)),
    };
  }

  /** A weapon's third person model (decision 353), the stock weapons by their letter. */
  private async weaponOf(code: string) {
    const w = WEAPON_MESHES[code];
    if (!w) return null;
    const mesh = await namedMesh(this.api, w[0], 'idle');
    return { mesh, slots: textureUrls(mesh.textures), scale: w[1] };
  }

  /** A gib (decision 382) or pickup mesh (decision 389) of UT with its own textures. */
  private async gibOf(name: string) {
    const mesh = await namedMesh(this.api, name, 'idle');
    return { mesh, slots: textureUrls(mesh.textures) };
  }

  /** A first person weapon (decision 363): resting and firing, UT's offset and scale. */
  private async viewOf(code: string): Promise<ViewParts | null> {
    const v = VIEW_MESHES[code];
    if (!v) return null;
    const [still, fire] = await Promise.all([
      namedMesh(this.api, v[0], 'idle'),
      namedMesh(this.api, v[0], 'fire').catch(() => undefined),
    ]);
    return {
      still,
      ...(fire && fire.seq !== still.seq ? { fire } : {}),
      slots: textureUrls(still.textures),
      scale: v[1],
      offset: v[2],
    };
  }

  /**
   * A monster's model (decision 354) as the mod described its class; the look may come with a
   * later sample, so it is waited for a little.
   */
  private async monsterOf(key: string): Promise<MonsterParts | null> {
    // a look key (decision 367); a bare class name (replays) is its first look
    const k = key.includes('~') ? key : lookKey(key);
    let look = this.monsterLooks.get(k);
    for (let i = 0; !look && i < 20; i++) {
      await new Promise((r) => setTimeout(r, 500));
      look = this.monsterLooks.get(k);
    }
    if (!look) return null;
    const [idle, run] = await Promise.all([
      namedMesh(this.api, look.mesh, 'idle'),
      namedMesh(this.api, look.mesh, 'run').catch(() => undefined),
    ]);
    const slots = monsterSlots(look, idle.textures);
    return {
      idle,
      ...(run && run.seq !== idle.seq ? { run } : {}),
      slots: textureUrls(slots),
      scale: look.scale,
    };
  }

  private close3d(): void {
    this.l3?.dispose();
    this.l3 = undefined;
    this.l3Canvas = undefined;
  }

  /** Live and replay share the URL (decision 356): a texture comes from the browser's cache. */
  private textureUrl(name: string): string {
    const q = new URLSearchParams({ match: this.matchId(), name });
    return `/api/tournaments/${encodeURIComponent(this.tournamentId())}/spectate/texture?${q}`;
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
      this.diag.frame(dt * 1000, document.hidden);
      if (document.hidden) return;
      if (this.live()) {
        this.playT = this.liveClock.tick(now, dt * 1000);
        const b = this.liveClock.buffer > BEHIND_MS ? Math.round(this.liveClock.buffer / 1000) : 0;
        if (b !== this.behind()) this.behind.set(b);
      }
      if (this.playing() && !this.live()) {
        const next = this.sec() + dt * this.speed();
        if (next >= this.length()) {
          this.sec.set(this.length());
          this.playing.set(false);
        } else this.sec.set(next);
      }
      this.draw(now, dt);
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** The live sample the map plays now and the one after it (on the samples' timeline). */
  private pairAt() {
    const list = this.samples;
    if (!list.length) return undefined;
    const at = this.playT;
    let i = list.length - 1;
    while (i > 0 && list[i]!.t > at) i--;
    return { at, a: list[i]!, b: list[i + 1] };
  }

  private dotsNow(): Dot[] {
    if (!this.live()) {
      const tr = this.track();
      return tr ? trackAt(tr, this.sec()) : [];
    }
    const p = this.pairAt();
    if (!p) return [];
    const { at, a, b } = p;
    if (!b) return a.dots;
    return between(a.dots, b.dots, Math.min(1, Math.max(0, (at - a.t) / Math.max(1, b.t - a.t))));
  }

  /** Sends what this page saw of the live map since the last report (decision 350). */
  private report(): void {
    // live (also when nothing came: that is worth knowing) or the end of a live game
    if (!this.diag.arrivals && !(this.live() && this.diag.due)) return;
    const box = this.stage()?.nativeElement;
    const r = this.diag.take(
      performance.now(),
      this.liveClock,
      {
        match: this.matchId(),
        view: this.view(),
        dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
        ...(box ? { w: box.clientWidth, h: box.clientHeight } : {}),
        ua: navigator.userAgent.slice(0, 160),
        ...(proto() ? { proto: proto() } : {}),
      },
      this.l3?.stats,
    );
    this.api.spectateDiag(this.tournamentId(), r);
  }

  /** Where the game starts a mover (the level's), for the first glide of one. */
  private moverStart(name: string) {
    const m = this.level?.movers?.find((x) => x.name === name);
    return m
      ? { x: m.at[0], y: m.at[1], z: m.at[2], p: m.rot[0], yw: m.rot[1], r: m.rot[2] }
      : undefined;
  }

  /** Projectiles in flight (mod 0.25.0, live only): those of the sample, flown on. */
  private shotsNow(dots: readonly Dot[]): Shot[] {
    if (!this.live()) return [];
    const p = this.pairAt();
    if (!p) return [];
    // a new sample plays: projectiles of the one before without a successor ended (decision 355)
    const prev = this.shotSample;
    if (prev !== p.a) {
      if (prev && p.a.t > prev.t && p.a.t - prev.t < 2000) {
        const before = shotsAt(prev.shots, dots, 0);
        const after = shotsAt(p.a.shots, dots, 0);
        for (const e of ended(before, after, (p.a.t - prev.t) / 1000, dots))
          this.booms.push({ ...e, at: p.a.t });
      }
      this.shotSample = p.a;
      this.booms = this.booms.filter((b) => p.at - b.at < 2000).slice(-40);
    }
    return shotsAt(p.a.shots, dots, Math.max(0, p.at - p.a.t) / 1000);
  }

  /** The explosions with their age in seconds. */
  private boomsNow(): { k: string; x: number; y: number; z: number; age: number }[] {
    if (!this.live()) return [];
    return this.booms.map((b) => ({ ...b, age: (this.playT - b.at) / 1000 }));
  }

  private draw(now: number, dt = 0): void {
    if (this.view() === '3d') return this.draw3d(now, dt);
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
    this.drawItems(ctx, X, Y, tf.scale, c);
    this.drawMovers(ctx, g, X, Y, c);
    const dots = this.dotsNow();
    if (dots.length && !this.hasDots()) this.hasDots.set(true);
    // lower ones first: the one on the upper floor is drawn on top
    dots.sort((a, b) => a.z - b.z);
    this.drawShots(ctx, dots, this.shotsNow(dots), X, Y, r, now, c);
    this.fxFrame(dots, now);
    ctx.font = `600 11px ${c.font}`;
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
          : (this.palette()?.get(d.side) ?? (d.side === sideA ? c.a : c.b));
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
    this.drawFx(ctx, X, Y, r, now, c);
  }

  /**
   * Deaths and hits of the frame (decision 382): the new ones since the frame before. Hits come
   * with the live samples that played since then, in a replay from the stored track.
   */
  private fxFrame(dots: readonly Dot[], now: number) {
    let t: number;
    const hits: { key: string; amount: number }[] = [];
    if (this.live()) {
      t = this.playT;
      for (const s of this.samples) {
        if (s.t <= this.hitT || s.t > t) continue;
        for (const d of s.dots) if (d.dmg) hits.push({ key: d.key, amount: d.dmg });
      }
    } else {
      t = this.sec() * 1000;
      // only while it plays on (a seek or a stop shows nothing new)
      if (t > this.hitT && t - this.hitT < 2000)
        hits.push(...trackHits(this.track()?.damage, this.hitT / 1000, t / 1000));
    }
    this.hitT = t;
    return this.fx.frame(dots, t, hits, now);
  }

  /** 2D: a skull where one died (2.5 s), hits rising as numbers over the name (decision 382). */
  private drawFx(
    ctx: CanvasRenderingContext2D,
    X: (x: number) => number,
    Y: (y: number) => number,
    r: number,
    now: number,
    c: Colors,
  ): void {
    for (const d of this.fx.deaths) {
      const age = now - d.born;
      const a = fade(age, DEATH_MS, 0.35);
      if (a <= 0) continue;
      // pops in, then floats up a little
      const pop = Math.min(1, age / 140);
      const size = Math.max(18, r * 2.6) * (d.boss ? 1.25 : 1) * (0.6 + 0.4 * pop);
      ctx.globalAlpha = a;
      drawSkull(ctx, X(d.x), Y(d.y) - (age / DEATH_MS) * 6, size, c.text, c.ink);
    }
    ctx.textAlign = 'center';
    ctx.lineJoin = 'round';
    for (const h of this.fx.hits) {
      const age = now - h.born;
      const a = fade(age, HIT_MS, 0.5);
      if (a <= 0) continue;
      const k = age / HIT_MS;
      const big = h.amount >= 50;
      ctx.globalAlpha = a;
      ctx.font = `italic 800 ${big ? 17 : 14}px ${c.display}`;
      const x = X(h.x) + h.lean * 10;
      const y = Y(h.y) - r - 20 - 26 * (1 - (1 - k) * (1 - k));
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = c.ink;
      ctx.fillStyle = big ? c.hitBig : c.hit;
      ctx.strokeText(String(h.amount), x, y);
      ctx.fillText(String(h.amount), x, y);
    }
    ctx.globalAlpha = 1;
  }

  /** Where the lifts and doors are now: live, or in the replay (decision 351). */
  private moversNow(): Map<string, MoverPose> {
    return this.live()
      ? moversAt(this.moverTrack, this.playT)
      : moversAt(this.replayMovers, this.sec() * 1000);
  }

  /**
   * Lifts and doors from above (decision 351), where they are now: tinted by their height like
   * the floors, with a rim so they stand out as things that move.
   */
  private drawMovers(
    ctx: CanvasRenderingContext2D,
    g: MapGeometry,
    X: (x: number) => number,
    Y: (y: number) => number,
    c: Colors,
  ): void {
    if (!g.movers.length) return;
    const poses = this.moversNow();
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    for (const m of g.movers)
      for (const f of moverShapes(m, poses.get(m.name))) {
        const t = heightOf(g, f.z);
        const rgb = c.bgLow.map((v, k) => Math.round(v + (c.bgHigh[k]! - v) * t));
        ctx.beginPath();
        for (let k = 0; k + 1 < f.pts.length; k += 2) {
          if (k) ctx.lineTo(X(f.pts[k]!), Y(f.pts[k + 1]!));
          else ctx.moveTo(X(f.pts[k]!), Y(f.pts[k + 1]!));
        }
        ctx.closePath();
        ctx.fillStyle = `rgb(${rgb.join(',')})`;
        ctx.fill();
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = c.mover;
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
  }

  /**
   * Shots (mod 0.25.0) in the look of each weapon (decision 355): beams in the weapon's colour
   * (shock thick and violet with a ring, sniper thin, minigun and enforcer tracers, pulse
   * jagged and green), projectiles by kind with a tail, explosions where they ended. A thin rim
   * in the shooter's colour says whose they are.
   */
  private drawShots(
    ctx: CanvasRenderingContext2D,
    dots: readonly Dot[],
    shots: readonly Shot[],
    X: (x: number) => number,
    Y: (y: number) => number,
    r: number,
    now: number,
    c: Colors,
  ): void {
    const sideA = this.sides()[0]?.id;
    const team = (d: Dot | undefined) =>
      !d
        ? c.monster
        : d.side === null
          ? c.none
          : (this.palette()?.get(d.side) ?? (d.side === sideA ? c.a : c.b));
    ctx.lineCap = 'round';
    const flicker = 0.55 + 0.45 * Math.abs(Math.sin(now / 37));
    for (const d of dots) {
      if (!d.firing || !d.hit) continue;
      const w = d.weapon ?? '';
      const st = BEAM_STYLE[w] ?? BEAM_PLAIN;
      const col = FX_COLOUR[w] ?? FX_COLOUR['o']!;
      const x0 = X(d.x);
      const y0 = Y(d.y);
      const x1 = X(d.hit.x);
      const y1 = Y(d.hit.y);
      ctx.beginPath();
      if (st.zig) {
        ctx.moveTo(x0, y0);
        for (let i = 1; i < 8; i++)
          ctx.lineTo(
            x0 + ((x1 - x0) * i) / 8 + (Math.random() - 0.5) * 5,
            y0 + ((y1 - y0) * i) / 8 + (Math.random() - 0.5) * 5,
          );
        ctx.lineTo(x1, y1);
      } else {
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
      }
      if (st.tracers) ctx.setLineDash([6, 10]);
      if (st.tracers) ctx.lineDashOffset = -now / 8;
      ctx.strokeStyle = css(col, (st.glow ? 0.95 : 0.8) * flicker);
      ctx.lineWidth = Math.max(1, st.w);
      ctx.stroke();
      ctx.setLineDash([]);
      if (st.glow) {
        ctx.strokeStyle = css(col, 0.25 * flicker);
        ctx.lineWidth = st.w * 2.5;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(x1, y1, r * (w === 's' ? 0.7 : 0.35), 0, Math.PI * 2);
      ctx.fillStyle = css(col, flicker);
      ctx.fill();
    }
    for (const p of shots) {
      const x = X(p.x);
      const y = Y(p.y);
      const col = FX_COLOUR[p.k] ?? FX_COLOUR['o']!;
      const size = r * 0.4 * (SHOT_SIZE[p.k] ?? 0.8);
      // the tail: where it was a tenth of a second ago (smoke for rockets and grenades)
      ctx.beginPath();
      ctx.moveTo(X(p.x - p.vx * 0.1), Y(p.y - p.vy * 0.1));
      ctx.lineTo(x, y);
      ctx.strokeStyle = p.k === 'r' || p.k === 'g' || p.k === 'x' ? c.wall : css(col, 0.6);
      ctx.globalAlpha = 0.6;
      ctx.lineWidth = size * (p.k === 'x' ? 1.6 : 1);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      if (p.k === 'd') {
        // a ripper blade: a spinning star
        const a = now / 40;
        for (let i = 0; i < 6; i++) {
          const rr = i % 2 ? size * 0.5 : size * 1.4;
          const px = x + Math.cos(a + (i * Math.PI) / 3) * rr;
          const py = y + Math.sin(a + (i * Math.PI) / 3) * rr;
          if (i) ctx.lineTo(px, py);
          else ctx.moveTo(px, py);
        }
        ctx.closePath();
      } else ctx.arc(x, y, size * (p.k === 's' ? 1.4 : 1), 0, Math.PI * 2);
      ctx.fillStyle = css(col);
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = team(p.owner);
      ctx.stroke();
    }
    for (const b of this.boomsNow()) {
      const spec = FX_BOOM[b.k];
      if (!spec) continue;
      const t = b.age / spec[2];
      if (t < 0 || t >= 1) continue;
      ctx.beginPath();
      ctx.arc(
        X(b.x),
        Y(b.y),
        Math.max(3, (0.4 + t) * spec[1] * Math.abs(X(1) - X(0) || 0.05)),
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = css(spec[0], 0.35 * (1 - t));
      ctx.fill();
      ctx.strokeStyle = css(spec[0], 0.9 * (1 - t));
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private draw3d(now: number, dt: number): void {
    const box = this.stage()?.nativeElement;
    if (!this.l3 || !box) return;
    this.l3.resize(box.clientWidth, box.clientHeight);
    const dots = this.dotsNow();
    if (dots.length && !this.hasDots()) this.hasDots.set(true);
    this.l3.setMovers(this.moversNow());
    const items = this.itemStatesNow();
    this.l3.setItemStates(items.states, items.t);
    const shots = this.shotsNow(dots);
    const ev = this.fxFrame(dots, now);
    for (const d of ev.deaths) this.l3.death(d.x, d.y, d.z, d.monster, d.boss);
    for (const h of ev.hits) this.l3.hit(h.x, h.y, h.z, h.amount, h.lean, now);
    this.l3.render(dots, now, dt, shots, this.boomsNow());
    if (now - this.peopleAt > 500) {
      this.peopleAt = now;
      const list = dots
        .filter((d) => !d.monster)
        .map((d) => ({ value: d.key, text: d.name }))
        .sort((a, b) => a.text.localeCompare(b.text));
      const prev = this.people();
      if (list.length !== prev.length || list.some((o, i) => o.value !== prev[i]?.value))
        this.people.set(list);
      const follow = this.l3.following;
      if (this.cam() === 'auto' && follow !== this.target()) this.target.set(follow);
      const d = dots.find((x) => x.key === follow && !x.monster);
      const sideA = this.sides()[0]?.id;
      const fw = d
        ? {
            name: d.name,
            side: d.side === null ? '' : d.side === sideA ? 'a' : 'b',
            weapon: d.weapon ? (WEAPON_CODES.includes(d.weapon) ? d.weapon : 'o') : '',
          }
        : null;
      const before = this.followed();
      if (JSON.stringify(fw) !== JSON.stringify(before)) this.followed.set(fw);
      const v = d && this.live() ? this.vitalsOf(d.name, now) : null;
      if (JSON.stringify(v) !== JSON.stringify(this.vitals())) this.vitals.set(v);
    }
  }

  /** Every item's state now (decision 389); null: the mod sent none, all lie there. */
  private itemStatesNow(): { states: ItemStates | null; t: number } {
    if (this.live())
      return this.liveItems.known
        ? { states: this.liveItems.at(this.playT), t: this.playT }
        : { states: null, t: 0 };
    const t = this.sec() * 1000;
    return { states: this.replayItems.length ? itemsAt(this.replayItems, t) : null, t };
  }

  /**
   * The items (2D): a square, power items with a frame; one that was taken faded, power items
   * then with a ring running out and the seconds until they are back (decision 389); gone for
   * good not at all. Ammo is left out (too many to read).
   */
  private drawItems(
    ctx: CanvasRenderingContext2D,
    X: (x: number) => number,
    Y: (y: number) => number,
    scale: number,
    c: Colors,
  ): void {
    const { states, t } = this.itemStatesNow();
    const s = Math.max(3, Math.min(6, 24 * scale));
    ctx.font = `700 10px ${c.font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.items.forEach((it, i) => {
      if (it.ammo) return;
      const away = states ? awayFor(states, i, t) : 0;
      if (away < 0) return;
      const x = X(it.x);
      const y = Y(it.y);
      ctx.fillStyle = it.power ? c.power : c.item;
      ctx.globalAlpha = away > 0 ? 0.2 : it.power ? 0.95 : 0.55;
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
      if (it.power && away === 0) {
        ctx.strokeStyle = c.power;
        ctx.lineWidth = 1;
        ctx.strokeRect(x - s, y - s, s * 2, s * 2);
      }
      ctx.globalAlpha = 1;
      if (!it.power || away <= 0) return;
      // the ring runs out until it is back (UT's respawn times: at most 2 minutes)
      const total = this.ringTotal(i, states?.get(i) ?? 0, away, RESPAWN_GUESS[it.kind] ?? 30);
      const r = Math.max(8, s + 4);
      // the whole ring faint, the time left bright
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 2 * Math.PI);
      ctx.strokeStyle = c.power;
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (away / total));
      ctx.strokeStyle = c.power;
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      ctx.globalAlpha = 1;
      const label = String(Math.ceil(away));
      ctx.lineWidth = 3;
      ctx.strokeStyle = c.ink;
      ctx.strokeText(label, x, y + r + 8);
      ctx.fillStyle = c.power;
      ctx.fillText(label, x, y + r + 8);
    });
    ctx.textBaseline = 'alphabetic';
  }

  /**
   * The full ring of an item that is away: the time it had when first seen away, if that was
   * about when it was taken (game speed may make it shorter than UT's default); seen later (a
   * viewer who just came, a seek), UT's default.
   */
  private ringTotal(i: number, back: number, away: number, guess: number): number {
    let r = this.rings.get(i);
    if (r?.back !== back)
      this.rings.set(i, (r = { back, total: away >= guess * 0.75 ? away : guess }));
    return Math.max(r.total, away);
  }

  /** Floors and walls, drawn once per size (the items and dots are drawn over them). */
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
      font: cs.fontFamily,
      mover: v('--accent'),
      hit: v('--neuro-text'),
      hitBig: v('--danger'),
      display: v('--font-display') || cs.fontFamily,
    };
  }
}

/** UT's respawn times of the power items (seconds), for their ring when the start was missed. */
const RESPAWN_GUESS: Record<string, number> = {
  amp: 120,
  invis: 120,
  belt: 60,
  keg: 100,
  redeemer: 60,
  armor: 30,
};

/** Meshes by name (decisions 353, 354), shared by every live map of the page. */
const NAMED = new Map<string, Promise<MeshPreview>>();

/** How the page came over the network (h2, h3, http/1.1; decision 360), for the diagnostics. */
function proto(): string {
  const nav = performance.getEntriesByType('navigation')[0] as
    PerformanceNavigationTiming | undefined;
  return (nav?.nextHopProtocol ?? '').slice(0, 16);
}

function namedMesh(api: Api, name: string, anim: 'idle' | 'run' | 'fire'): Promise<MeshPreview> {
  const key = `${name.toLowerCase()}|${anim}`;
  let m = NAMED.get(key);
  if (!m) {
    m = api.namedMesh(name, anim);
    NAMED.set(key, m);
    m.catch(() => NAMED.delete(key));
  }
  return m;
}

/** Texture URLs of the look preview for texture names ('' none). */
function textureUrls(names: readonly string[]): (string | null)[] {
  return names.map((s) => (s ? `/api/looks/texture/${encodeURIComponent(s)}` : null));
}

/** "#rrggbb" or "rgb(r, g, b)" as numbers. */
function rgbOf(css: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(css);
  if (hex) return [0, 2, 4].map((k) => parseInt(hex[1]!.slice(k, k + 2), 16));
  const m = css.match(/\d+(\.\d+)?/g);
  return m && m.length >= 3 ? m.slice(0, 3).map(Number) : [30, 34, 44];
}

/**
 * A skull (decision 382) centred at x, y, `size` high: round cranium, cheeks, jaw with teeth,
 * dark eye sockets and nose - drawn, so it scales and takes the map's colours.
 */
function drawSkull(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  bone: string,
  ink: string,
): void {
  const s = size / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.beginPath();
  // cranium and cheeks
  ctx.moveTo(-9, 4);
  ctx.bezierCurveTo(-12, -2, -11, -12, 0, -12);
  ctx.bezierCurveTo(11, -12, 12, -2, 9, 4);
  // jaw
  ctx.lineTo(6, 6);
  ctx.lineTo(6, 10);
  ctx.quadraticCurveTo(0, 12.5, -6, 10);
  ctx.lineTo(-6, 6);
  ctx.closePath();
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.fillStyle = bone;
  ctx.fill();
  ctx.fillStyle = ink;
  // eye sockets
  ctx.beginPath();
  ctx.ellipse(-4.4, -2, 3.1, 3.5, 0.15, 0, Math.PI * 2);
  ctx.ellipse(4.4, -2, 3.1, 3.5, -0.15, 0, Math.PI * 2);
  ctx.fill();
  // nose
  ctx.beginPath();
  ctx.moveTo(0, 2);
  ctx.lineTo(-1.6, 5);
  ctx.lineTo(1.6, 5);
  ctx.closePath();
  ctx.fill();
  // teeth
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (const tx of [-3, 0, 3]) {
    ctx.moveTo(tx, 7);
    ctx.lineTo(tx, 10.5);
  }
  ctx.stroke();
  ctx.restore();
}
