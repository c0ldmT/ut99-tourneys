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
import { copyText } from '../core/clipboard';
import { Toasts } from '../core/toast';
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
  trackBeams,
  trackLength,
  trackShotsAt,
  trackVitals,
  type Dot,
  type MapGeometry,
  type MonsterLook,
  type MoverPose,
  type MoverTrack,
  type Shot,
  type StoredTrack,
} from '../core/live-map';
import type { CamMode, Live3D, ModelParts, MonsterParts, ViewParts } from '../core/live-3d';
import { beamsAt, BeamTracker, singleShot, type Beam } from '../core/live-beams';
import { direct, type Reason } from '../core/live-director';
import {
  callAt,
  deathsOf,
  FeedClock,
  killsByName,
  outCount,
  recentKills,
  sideScore,
  thoughtsAt,
  traitsAt,
  type Call,
  type FeedEntry,
} from '../core/live-hud';
import { LabelLayer, type LabelSpec } from '../core/live-labels';
import { killNear, marksOf, type Mark } from '../core/live-markers';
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
import type { LivePlayer, LiveStateView, MeshPreview, ReplayView } from '../core/types';
import { hpColor, PU_AMP, PU_BELT, PU_BOOTS, PU_INVIS } from '../core/live';
import { traitByMod } from '@tourney/udt';
import type { Choice } from './choice';
import { Segment } from './choice';
import { DragScroll } from '../core/drag-scroll';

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
function vitals(
  p: Pick<LivePlayer, 'alive' | 'health' | 'armor' | 'powerups' | 'ampSec'> &
    Partial<Pick<LivePlayer, 'ammo' | 'traits'>>,
): Vitals {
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
  { value: 0.5, text: '0,5×' },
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
  { value: 'over', label: 'lmap.camOver' },
  { value: 'free', label: 'lmap.camFree' },
];

/** Decision 414: what the view shows over the picture (the settings menu), per browser. */
interface LmapOptions {
  names: boolean;
  outlines: boolean;
  thoughts: boolean;
  hud: boolean;
  mini: boolean;
}
const OPTIONS: { key: keyof LmapOptions; label: string }[] = [
  { key: 'names', label: 'lmap.o.names' },
  { key: 'outlines', label: 'lmap.o.outlines' },
  { key: 'thoughts', label: 'lmap.o.thoughts' },
  { key: 'hud', label: 'lmap.o.hud' },
  { key: 'mini', label: 'lmap.o.mini' },
];
const OPTIONS_DEFAULT: LmapOptions = {
  names: true,
  outlines: true,
  thoughts: true,
  hud: true,
  mini: true,
};

function readOptions(): LmapOptions {
  try {
    const raw = JSON.parse(localStorage.getItem('tourney.lmap.opts') ?? '{}') as Record<
      string,
      unknown
    >;
    const out = { ...OPTIONS_DEFAULT };
    for (const k of Object.keys(out) as (keyof LmapOptions)[])
      if (typeof raw[k] === 'boolean') out[k] = raw[k];
    return out;
  } catch {
    return { ...OPTIONS_DEFAULT };
  }
}

/**
 * Decision 417: a moment of a replay from the page's link: `t` (m:ss or seconds), `cam`, `p`
 * (a player's name); null without `t`, `cam` or `p`.
 */
function momentOfUrl(): { sec?: number; cam?: CamMode; player?: string } | null {
  const q = new URLSearchParams(window.location.search);
  const t = q.get('t');
  const cam = q.get('cam');
  const p = q.get('p');
  if (!t && !cam && !p) return null;
  const m = t ? /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(t) : null;
  const sec = m ? Number(m[1] ?? 0) * 60 + Number(m[2]) : undefined;
  const cams = ['auto', 'follow', 'ego', 'over', 'free'];
  return {
    ...(sec !== undefined && Number.isFinite(sec) ? { sec } : {}),
    ...(cam && cams.includes(cam) ? { cam: cam as CamMode } : {}),
    ...(p ? { player: p.toLowerCase() } : {}),
  };
}

/** The one the 3D camera follows (decisions 353, 416). */
interface Followed {
  name: string;
  colour: string;
  weapon: string;
  /** What it is up to (a bot's thought, decision 420), 'dead' while dead. */
  thought: string;
  target: string;
  targetColour: string;
}
/** Decision 415: the standing over the picture as parts (a side, a player, the clock). */
interface ScorePart {
  kind: 'side' | 'pl' | 'clock';
  name: string;
  value: string;
  colour?: string;
}
interface ScoreView {
  parts: ScorePart[];
}
interface KillView {
  key: string;
  killer: string;
  victim: string;
  weapon: string;
  hs: boolean;
  suicide: boolean;
  out: number;
  kColour: string;
  vColour: string;
}
interface RosterEntry {
  key: string;
  name: string;
  alive: boolean;
  colour: string;
}

/** Decision 417: the colours of the marks that are not kills (tokens). */
const MARK_COLOUR: Record<string, string> = {
  out: '--muted',
  item: '--neuro',
  trait: '--udt',
  objective: '--live',
};
/** The HUD over the picture is worked out this often (ms). */
const HUD_MS = 250;
/** Below this width (CSS px) the picture shows only the needed overlays (phones). */
const COMPACT_PX = 520;
/** The auto camera stays this long on one player (ms, decision 416). */
const AUTO_HOLD_MS = 4500;
/** Hits and kills the director looks back on (ms). */
const DIRECTOR_HITS_MS = 2500;
const STREAK_MS = 5000;
/** The killcam looks at the killer this long (ms). */
const KILLCAM_MS = 3200;
/** Labels farther than this (three's units = Unreal units) show only their bar. */
const FAR_LABEL = 2600;
/** Neuro Brawl: this many of the nearest bots are named (decision 414). */
const BRAWL_NAMES = 5;
/** Decision 420: the instant replay goes back this far; the samples kept for it (ms, count). */
const REWIND_MS = 10_000;
const REWIND_KEEP_MS = 130_000;
const SAMPLES_MAX = 1400;
/** Decision 421: trails (ms back), a 2D skull's life, floors this near the highlighted one. */
const TRAIL_STEPS = [500, 1000, 1500, 2000, 2500, 3000];
const SKULL_MS = 10_000;
const FLOOR_NEAR = 320;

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
 * off. Decisions 414-421 (the view's overhaul): single shots, full screen, settings, names with
 * health bars and rings in 3D, the standing, kills and UT's announcements over the picture, a
 * director for the auto camera, a killcam, a chase camera that keeps out of walls, an overview
 * camera, following by a click or a key, a time bar with marks, links to moments, what the bots
 * are up to, their traits, a minimap, an instant replay; in 2D signs for the items, zoom, trails.
 */
@Component({
  selector: 'na-live-map',
  imports: [TPipe, Segment, Icon, DragScroll],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- after the game: only with a stored track (games before the live map have none) -->
    @if (on() && state() !== 'notrack' && (live() || state() !== 'loading')) {
      <section
        class="card lmap"
        #card
        [class.fs]="fs()"
        [class.kino]="kino()"
        [class.compact]="compact()"
        [class.show]="ctlShown()"
        (pointermove)="poke()"
      >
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
        </header>
        @switch (state()) {
          @case ('loading') {
            <p class="muted small">{{ 'lmap.loading' | t }}</p>
          }
          @case ('nomap') {
            <p class="muted small">{{ 'lmap.noMap' | t }}</p>
          }
          @default {
            <div
              class="stage"
              #stage
              tabindex="0"
              [class.d3]="view() === '3d'"
              [class.grab]="view() === '2d' && zoomed()"
              (keydown)="key($event)"
            >
              @if (view() === '3d') {
                <canvas
                  #cv3
                  [attr.aria-label]="'lmap.aria3d' | t"
                  role="img"
                  (pointerdown)="down($event)"
                  (pointerup)="up($event)"
                ></canvas>
              } @else {
                <canvas
                  #cv
                  [attr.aria-label]="'lmap.aria' | t"
                  role="img"
                  (pointerdown)="down($event)"
                  (pointermove)="drag($event)"
                  (pointerup)="up($event)"
                  (wheel)="wheel($event)"
                ></canvas>
              }
              <div class="ov">
                <div class="lmap-labels" #labels></div>
                <!-- decision 414: live (held back while a human plays) or the replay -->
                <p class="mark small" [class.rep]="!live() || rewind()">
                  <i aria-hidden="true"></i>
                  @if (rewind()) {
                    {{ 'lmap.rewinding' | t }}
                  } @else if (live()) {
                    {{ 'lmap.live' | t }}
                    @if (delayed() && delaySec()) {
                      · {{ 'lmap.lateBy' | t: { n: delaySec() } }}
                    }
                  } @else {
                    {{ 'lmap.replay' | t }}
                  }
                </p>
                <!-- decision 415: the standing, the last kills and UT's announcements -->
                @if (opts().hud && score(); as sc) {
                  <div class="score">
                    @for (p of sc.parts; track $index) {
                      @if (p.kind === 'side') {
                        <span class="nm">{{ p.name }}</span>
                        <b class="sc" [style.color]="p.colour">{{ p.value }}</b>
                      } @else if (p.kind === 'clock') {
                        <span class="clk mono">{{ p.value }}</span>
                      } @else {
                        <span class="pl">
                          @if (p.colour) {
                            <i [style.background]="p.colour"></i>
                          }
                          {{ p.name }} <b>{{ p.value }}</b>
                        </span>
                      }
                    }
                  </div>
                }
                @if (opts().hud && kills().length) {
                  <ol class="kf small">
                    @for (k of kills(); track k.key) {
                      <li>
                        @if (k.out) {
                          <b [style.color]="k.kColour">{{ k.killer }}</b>
                          <span class="w">{{ 'lmap.outPlace' | t: { n: k.out } }}</span>
                        } @else if (k.suicide) {
                          <b [style.color]="k.vColour">{{ k.victim }}</b>
                          <span class="w">{{ 'feed.suicide' | t }}</span>
                        } @else {
                          <b [style.color]="k.kColour">{{ k.killer }}</b>
                          <span class="w">{{ k.weapon }}</span>
                          <b [style.color]="k.vColour">{{ k.victim }}</b>
                          @if (k.hs) {
                            <span class="tg">HS</span>
                          }
                        }
                      </li>
                    }
                  </ol>
                }
                @if (opts().hud && call(); as c) {
                  <p class="call" [class.go]="callGo()" [attr.data-k]="c.key">
                    {{ c.i18n ? (c.i18n.key | t: c.i18n.params) : c.text }}
                    @if (c.who) {
                      <small [style.color]="colourOfSide(c.side)">{{ c.who }}</small>
                    }
                  </p>
                }
                @if (live() && !hasDots()) {
                  <p class="wait muted small">{{ 'lmap.waiting' | t }}</p>
                }
                <!-- the one the camera follows: weapon, what it is up to, health, armour, ammo -->
                @if (
                  view() === '3d' && (cam() === 'auto' || cam() === 'follow' || cam() === 'ego')
                ) {
                  @if (followed(); as fw) {
                    <div class="hud small" [style.border-left-color]="fw.colour">
                      <p class="who">
                        <b>{{ fw.name }}</b>
                        @if (fw.weapon) {
                          <span>{{ 'lmap.w.' + fw.weapon | t }}</span>
                        }
                      </p>
                      @if (opts().thoughts && fw.thought) {
                        <p class="doing">
                          {{ 'lmap.th.' + fw.thought | t }}
                          @if (fw.target) {
                            <b [style.color]="fw.targetColour">{{ fw.target }}</b>
                          }
                        </p>
                      }
                      @if (vitals(); as v) {
                        <div class="vitals" [class.dead]="!v.alive">
                          <span class="v">
                            <span class="lbl">{{ 'live.health' | t }}</span>
                            <b>{{ v.alive ? v.health : '–' }}</b>
                            <i class="bar"
                              ><i [style.width.%]="v.hpW" [style.background]="v.hpC"></i
                            ></i>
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
                  }
                  <!-- decision 416: who killed the one followed (the camera looks at the killer) -->
                  @if (killcam(); as kc) {
                    <p class="kc small">
                      {{ 'lmap.killedBy' | t }}
                      <b [style.color]="kc.colour">{{ kc.killer }}</b>
                      @if (kc.weapon) {
                        · {{ kc.weapon }}
                      }
                    </p>
                  }
                }
                @if (view() === '3d' && cam() === 'ego' && !killcam()) {
                  <i class="xh" aria-hidden="true"></i>
                }
                <!-- decision 420: the map from above, the camera's view in it -->
                @if (view() === '3d' && opts().mini && !compact()) {
                  <canvas
                    class="mini"
                    #mini
                    [attr.aria-label]="'lmap.miniHint' | t"
                    (click)="miniPick($event)"
                  ></canvas>
                }
              </div>
            </div>
            <div class="ctl">
              <div class="row">
                @if (view() === '3d') {
                  <na-segment
                    class="fit"
                    [options]="cams"
                    [value]="cam()"
                    (valueChange)="pickCam($event)"
                    label="lmap.cam"
                  />
                  @if (cam() === 'auto' && reason(); as r) {
                    <span class="why small">{{ 'lmap.why.' + r | t }}</span>
                  }
                }
                <span class="sp"></span>
                @if (live() && view() === '3d') {
                  <button
                    type="button"
                    class="ib txt"
                    [class.on]="rewind()"
                    (click)="toggleRewind()"
                    [attr.aria-label]="(rewind() ? 'lmap.backLive' : 'lmap.rewind') | t"
                  >
                    {{ (rewind() ? 'lmap.backLive' : 'lmap.rewindShort') | t }}
                  </button>
                }
                <button
                  type="button"
                  class="ib"
                  [class.on]="menu()"
                  [attr.aria-expanded]="menu()"
                  (click)="menu.set(!menu())"
                  [attr.aria-label]="'lmap.settings' | t"
                >
                  <na-icon name="settings" [size]="18" />
                </button>
                <button
                  type="button"
                  class="ib"
                  (click)="toggleFull()"
                  [attr.aria-label]="(fs() ? 'lmap.fullOff' : 'lmap.full') | t"
                >
                  <na-icon [name]="fs() ? 'shrink' : 'expand'" [size]="18" />
                </button>
              </div>
              @if (roster().length) {
                <div class="whom" naDragScroll [attr.aria-label]="'lmap.whom' | t" role="group">
                  @for (g of roster(); track $index) {
                    <span class="grp">
                      @for (p of g; track p.key) {
                        <button
                          type="button"
                          class="pc"
                          [class.on]="p.key === target()"
                          [class.dead]="!p.alive"
                          [style.--c]="p.colour"
                          [attr.aria-pressed]="p.key === target()"
                          (click)="follow(p.key)"
                        >
                          <i></i>{{ p.name }}
                          @if (!p.alive) {
                            <span class="k">†</span>
                          }
                        </button>
                      }
                    </span>
                  }
                </div>
              }
              @if (!live() && track(); as tr) {
                <div class="tl">
                  <button
                    type="button"
                    class="ib"
                    (click)="jumpKill(-1)"
                    [attr.aria-label]="'lmap.prevKill' | t"
                  >
                    <na-icon name="prev" [size]="16" />
                  </button>
                  <button
                    type="button"
                    class="ib"
                    (click)="toggle()"
                    [attr.aria-label]="(playing() ? 'lmap.pause' : 'lmap.play') | t"
                  >
                    <na-icon [name]="playing() ? 'pause' : 'play'" [size]="16" />
                  </button>
                  <button
                    type="button"
                    class="ib"
                    (click)="jumpKill(1)"
                    [attr.aria-label]="'lmap.nextKill' | t"
                  >
                    <na-icon name="next" [size]="16" />
                  </button>
                  <!-- decision 417: kills, items, traits and objectives on the time bar -->
                  <div class="track">
                    <input
                      type="range"
                      min="0"
                      [max]="length()"
                      step="0.5"
                      [value]="sec()"
                      (input)="seek($event)"
                      [attr.aria-label]="'lmap.time' | t"
                    />
                    <div class="marks">
                      @for (m of marks(); track $index) {
                        <button
                          type="button"
                          [class]="'m ' + m.kind"
                          [style.left.%]="m.left"
                          [style.width.%]="m.width"
                          [style.--c]="m.colour"
                          [title]="m.title"
                          [attr.aria-label]="m.title"
                          (click)="jump(m.sec)"
                        ></button>
                      }
                    </div>
                  </div>
                  <span class="mono small tm">{{ clock(sec()) }} / {{ clock(length()) }}</span>
                  <na-segment
                    [options]="speeds"
                    [value]="speed()"
                    (valueChange)="speed.set($event)"
                    label="lmap.speed"
                  />
                  @if (runChoices().length > 1) {
                    <na-segment
                      [options]="runChoices()"
                      [value]="run()"
                      (valueChange)="pickRun($event)"
                      label="lmap.run"
                    />
                  }
                  <button
                    type="button"
                    class="ib txt"
                    (click)="share()"
                    [attr.aria-label]="'lmap.shareHint' | t"
                  >
                    {{ 'lmap.share' | t }}
                  </button>
                </div>
              }
              @if (menu()) {
                <div class="menu" role="group" [attr.aria-label]="'lmap.settings' | t">
                  <p class="mh">{{ 'lmap.settings' | t }}</p>
                  <div class="optrows">
                    @for (o of optionList; track o.key) {
                      <label class="switch optrow"
                        ><span class="ot">{{ o.label | t }}</span
                        ><input
                          type="checkbox"
                          [checked]="opts()[o.key]"
                          (change)="setOpt(o.key, $any($event.target).checked)" /><span
                          class="tr"
                        ></span
                      ></label>
                    }
                  </div>
                  <p class="hint small">{{ 'lmap.keys' | t }}</p>
                  <p class="hint small">{{ 'lmap.simple' | t }}</p>
                </div>
              }
            </div>
            <p class="legend muted small">
              @if (!ffa()) {
                <span><i class="sw a"></i>{{ sideName(0) }}</span>
                <span><i class="sw b"></i>{{ sideName(1) }}</span>
              }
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
                <span>{{ 'lmap.hint2d' | t }}</span>
              } @else {
                <span>{{ (cam() === 'free' ? 'lmap.freeHint' : 'lmap.hint3d') | t }}</span>
                @if (itemsKnown()) {
                  <span>{{ 'lmap.itemsAway3d' | t }}</span>
                }
              }
              @if (!live() && !shotsKept()) {
                <span>{{ 'lmap.replayNoShots' | t }}</span>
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
      flex: 1 1 160px;
    }
    .stage {
      position: relative;
      width: 100%;
      aspect-ratio: var(--ar, 1.4);
      max-height: 560px;
      max-width: calc(560px * var(--ar, 1.4));
      margin: 0 auto;
      border-radius: var(--radius-sm);
      background: var(--well);
      overflow: hidden;
      outline: none;
    }
    .stage:focus-visible {
      box-shadow: 0 0 0 2px var(--accent);
    }
    .stage > canvas {
      display: block;
      width: 100%;
      height: 100%;
    }
    .stage.d3 {
      aspect-ratio: 16 / 9;
      max-height: none;
      max-width: none;
      touch-action: none;
    }
    .stage.grab {
      cursor: grab;
      touch-action: none;
    }
    @media (orientation: landscape) and (max-height: 500px) {
      .stage.d3 {
        aspect-ratio: auto;
        height: calc(100svh - 16px);
      }
    }
    /* decision 414: phones upright a taller picture; full screen: the picture fills */
    .compact .stage.d3 {
      aspect-ratio: 4 / 3;
    }
    .lmap.fs header,
    .lmap.fs .legend {
      display: none;
    }
    .lmap.fs .stage {
      flex: 1;
      aspect-ratio: auto;
      max-height: none;
      max-width: none;
      height: auto;
      border-radius: 0;
    }
    .ov {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .wait {
      position: absolute;
      inset: auto 0 8px;
      text-align: center;
      margin: 0;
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
  private readonly toast = inject(Toasts);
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
  /** The game's live state (health, armour ...; mod 0.16.0), from the match page. */
  readonly liveState = input<LiveStateView | null>(null);
  /**
   * Decision 415: the game's feed (live the entries so far, Monster Hunt those of the run being
   * played) and, after the game, its replays (per run) for the standing, the kills and the
   * announcements over the picture.
   */
  readonly feed = input<readonly FeedEntry[]>([]);
  readonly replays = input<readonly ReplayView[]>([]);
  /** Monster Hunt (a race of runs) and Neuro Brawl's last man standing. */
  readonly race = input(false);
  readonly lms = input(false);
  /** Decision 417: jump the replay to a second of the game (the page's feed, chart, traits). */
  readonly seekTo = input<{ sec: number; run?: number; n: number } | null>(null);

  protected readonly speeds = SPEEDS;
  protected readonly views = VIEWS;
  protected readonly cams = CAMS;
  protected readonly optionList = OPTIONS;
  /** 2D top view or 3D (decision 342), remembered per browser. */
  protected readonly view = signal<'2d' | '3d'>(readView());
  protected readonly cam = signal<CamMode>('auto');
  /** The player the camera follows (and 2D highlights), `Dot.key`. */
  protected readonly target = signal('');
  /** Decision 414: what the view shows over the picture, remembered per browser. */
  protected readonly opts = signal<LmapOptions>(readOptions());
  protected readonly menu = signal(false);
  /** Full screen (decision 414), or the fixed "cinema" when the browser refuses it. */
  protected readonly fs = signal(false);
  protected readonly kino = signal(false);
  protected readonly ctlShown = signal(false);
  /** A small picture (phones): only the needed overlays. */
  protected readonly compact = signal(false);
  /** Live states as they came (local ms): the vitals play as far behind as the map. */
  private stateLog: { at: number; s: LiveStateView }[] = [];
  /** What the one followed has now (decision 362). */
  protected readonly vitals = signal<Vitals | null>(null);
  /** The one the 3D camera follows (decision 353; 416: colour, thought). */
  protected readonly followed = signal<Followed | null>(null);
  /** Decision 415: the standing, the last kills and the announcement playing. */
  protected readonly score = signal<ScoreView | null>(null);
  protected readonly kills = signal<KillView[]>([]);
  protected readonly call = signal<Call | null>(null);
  protected readonly callGo = signal(false);
  /** Decision 416: why the auto camera shows whom it shows; who killed the one followed. */
  protected readonly reason = signal<Reason | null>(null);
  protected readonly killcam = signal<{ killer: string; weapon: string; colour: string } | null>(
    null,
  );
  /** Decision 416: everybody of the game by side, to follow by a click. */
  protected readonly roster = signal<RosterEntry[][]>([]);
  /** Decision 420: the live map plays the last seconds again (instant replay). */
  protected readonly rewind = signal(false);
  /** 2D zoomed in (decision 421): the map can be dragged. */
  protected readonly zoomed = signal(false);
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
  /** A free for all (Neuro Brawl): a colour per bot, no sides. */
  protected readonly ffa = computed(() => !!this.palette());
  /** The replay keeps its shots (track v2, decision 419). */
  protected readonly shotsKept = computed(() => !!this.track()?.shots);
  protected readonly length = computed(() => {
    const t = this.track();
    return t ? Math.ceil(trackLength(t)) : 0;
  });
  protected readonly runChoices = computed<Choice<number>[]>(() =>
    this.runs().map((r) => ({ value: r, label: 'lmap.runN', params: { n: r } })),
  );
  /** The replay of the game (run) shown. */
  private readonly replay = computed(() => {
    const list = this.replays();
    if (this.live()) return null;
    return list.find((r) => (r.run ?? 0) === (this.race() ? this.run() : (r.run ?? 0))) ?? null;
  });
  /** Decision 415: the feed on the timeline the map plays. */
  private readonly feedClock = computed(
    () => new FeedClock(this.live() ? this.feed() : (this.replay()?.feed ?? []), this.live()),
  );
  /** Decision 417: the marks on the replay's time bar. */
  protected readonly marks = computed(() => {
    const len = this.length();
    if (this.live() || !len) return [];
    const objectives = (this.replay()?.objectives ?? [])
      .map((o) => o.at)
      .filter((x): x is number => x !== undefined);
    return marksOf(this.replay()?.feed ?? [], objectives).map((m) => ({
      ...m,
      left: Math.min(100, (m.sec / len) * 100),
      width: m.dur ? Math.max(0.6, (m.dur / len) * 100) : null,
      colour:
        m.kind === 'kill' || m.kind === 'big'
          ? this.colourOfSide(m.side)
          : `var(${MARK_COLOUR[m.kind]})`,
      title: this.markTitle(m),
    }));
  });

  private readonly cv = viewChild<ElementRef<HTMLCanvasElement>>('cv');
  private readonly cv3 = viewChild<ElementRef<HTMLCanvasElement>>('cv3');
  private readonly miniCv = viewChild<ElementRef<HTMLCanvasElement>>('mini');
  private readonly labelsEl = viewChild<ElementRef<HTMLElement>>('labels');
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');
  private level?: LevelPreview;
  private l3?: Live3D;
  private l3Canvas?: HTMLCanvasElement;
  private labels?: LabelLayer;
  private hudAt = 0;
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  /** Live samples on the bridge's timeline (decision 350). */
  private samples: { t: number; sec: number; dots: Dot[]; shots?: PosSample['shots'] }[] = [];
  private liveClock = new LiveClock();
  private diag = new LiveDiag(performance.now());
  /** Where the live map plays now (on the samples' timeline). */
  private playT = 0;
  /** Decision 420: where the instant replay plays (the samples' timeline). */
  private rwT = 0;
  private lastEvent = 0;
  private watchdog?: ReturnType<typeof setInterval>;
  /** Deaths and hits (decision 382) and where their hits were taken up to (timeline). */
  private readonly fx = new FxTracker();
  private hitT = Number.NEGATIVE_INFINITY;
  /** Decision 416: the hits of the last seconds for the director (timeline ms). */
  private hitLog: { t: number; key: string; amount: number }[] = [];
  /** Single shots (decision 414) and the sample whose counted shots were taken. */
  private readonly beams = new BeamTracker();
  private beamSample?: { t: number };
  /** A replay's shots (track v2, decision 419). */
  private replayBeams: Beam[] = [];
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
  /** Everybody seen in the game (decision 416): key → name and side. */
  private seen = new Map<string, { name: string; side: string | null }>();
  /** Auto camera (decision 416): whom it shows since when (local ms). */
  private autoAt = -Infinity;
  /** 2D (decision 421): zoom, the point of the map in the middle, a drag in progress. */
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private press?: { x: number; y: number; px: number; py: number; moved: boolean };
  private source?: EventSource;
  private frame = 0;
  private lastFrame = 0;
  private floorsCache?: { key: string; canvas: HTMLCanvasElement };
  private miniCache?: { key: string; canvas: HTMLCanvasElement };
  private colors?: Colors;
  private loadKey = '';
  /** Each load counts up: a load that a newer one overtook stops (decision 356). */
  private loadGen = 0;
  /** What the last load showed. */
  private shown?: { id: string; match: string; game: number | undefined; live: boolean };
  /** Decision 417: a moment asked for by the link (`?t=1:23&cam=follow&p=Xan`), used once. */
  private moment = momentOfUrl();
  private hideCtl?: ReturnType<typeof setTimeout>;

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
      const el = this.labelsEl()?.nativeElement;
      untracked(() => {
        this.labels?.clear();
        this.labels = el ? new LabelLayer(el, (k) => this.follow(k)) : undefined;
      });
    });
    effect(() => {
      this.target();
      this.roster();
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
    // decision 417: the page asks for a moment (a feed entry, the chart, a trait episode)
    effect(() => {
      const s = this.seekTo();
      if (!s || this.live()) return;
      untracked(() => {
        // Monster Hunt: a moment of the other run loads that run first
        if (s.run && s.run !== this.run() && this.runs().includes(s.run)) {
          this.moment = { sec: s.sec };
          this.pickRun(s.run);
        } else this.jump(s.sec);
        this.host.nativeElement.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      });
    });
    const onFull = () => {
      const on = document.fullscreenElement === this.card()?.nativeElement;
      if (!on && !this.kino()) this.fs.set(false);
      if (on) this.fs.set(true);
    };
    document.addEventListener('fullscreenchange', onFull);
    inject(DestroyRef).onDestroy(() => {
      document.removeEventListener('fullscreenchange', onFull);
      clearTimeout(this.hideCtl);
      this.labels?.clear();
      this.stop();
    });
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
    this.beams.reset();
    this.beamSample = undefined;
    this.replayBeams = [];
    this.hitLog = [];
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
    this.rewind.set(false);
    this.killcam.set(null);
    if (!keep) {
      this.hasDots.set(false);
      this.seen = new Map();
      this.roster.set([]);
    }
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
        this.replayBeams = trackBeams(tr);
        for (const l of tr.monsterLooks ?? []) this.monsterLooks.set(lookKey(l.cls, l.look), l);
        this.seen = new Map();
        for (const p of Object.values(tr.players))
          if (p.name) this.seen.set(this.keyOfName(tr, p.name), { name: p.name, side: p.side });
        this.applyMoment();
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

  /** The key (`p<slot>`) of a player of a stored track by name. */
  private keyOfName(tr: StoredTrack, name: string): string {
    for (const [i, p] of Object.entries(tr.players)) if (p.name === name) return `p${i}`;
    return '';
  }

  /** Decision 417: a moment of the link (time, camera, player), once, after the replay loaded. */
  private applyMoment(): void {
    const m = this.moment;
    if (!m) return;
    this.moment = null;
    if (m.sec !== undefined) {
      this.sec.set(Math.max(0, Math.min(m.sec, this.length())));
      this.playing.set(true);
    }
    if (m.cam) this.cam.set(m.cam);
    if (m.player) {
      const key = [...this.seen].find(([, p]) => p.name.toLowerCase() === m.player)?.[0];
      if (key) this.target.set(key);
    }
    this.l3?.setCamera(this.cam(), this.target());
  }

  private setLevel(level: LevelPreview): void {
    this.level = level;
    this.items = mapItems(level.actors);
    this.itemCache = new Map();
    this.close3d();
    const g = mapGeometry(level);
    this.geo.set(g);
    this.floorsCache = undefined;
    this.miniCache = undefined;
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.zoomed.set(false);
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
        const sample = {
          t,
          sec: s.sec,
          dots: dotsOf(s),
          ...(s.shots ? { shots: s.shots } : {}),
        };
        for (const d of sample.dots)
          if (!d.monster) this.seen.set(d.key, { name: d.name, side: d.side });
        // in order of the timeline (a late one goes where it belongs)
        let k = this.samples.length;
        while (k > 0 && this.samples[k - 1]!.t > t) k--;
        this.samples.splice(k, 0, sample);
        addMovers(this.moverTrack, s.movers, t, prevT, (name) => this.moverStart(name));
        // keep what the buffer and the instant replay (decision 420) may still play
        const keepFrom =
          Math.min(this.playT, this.rewind() ? this.rwT : this.playT) - REWIND_KEEP_MS;
        let drop = 0;
        while (drop < this.samples.length - 2 && this.samples[drop + 1]!.t < keepFrom) drop++;
        if (this.samples.length - drop > SAMPLES_MAX) drop = this.samples.length - SAMPLES_MAX;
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
      const first = this.roster()[0]?.[0]?.key ?? this.l3?.following ?? '';
      this.target.set(this.l3?.following || first);
    }
    this.l3?.setCamera(c, this.target());
  }

  /** Follow a player (decision 416): a chip, a name, a figure, the minimap or a key. */
  protected follow(key: string): void {
    if (!key) return;
    this.target.set(key);
    if (this.cam() === 'auto' || this.cam() === 'over' || this.cam() === 'free')
      this.cam.set('follow');
    this.l3?.setCamera(this.cam(), key);
  }

  /** Decision 414: what is shown over the picture, remembered per browser. */
  protected setOpt(key: keyof LmapOptions, on: boolean): void {
    this.opts.update((o) => ({ ...o, [key]: on }));
    this.l3?.setSilhouettes(this.opts().outlines);
    try {
      localStorage.setItem('tourney.lmap.opts', JSON.stringify(this.opts()));
    } catch {
      // private mode: not remembered
    }
  }

  /**
   * Health, armour, ammo, powerups and active traits of a player (decision 362), from the live
   * state that came as long ago as the map plays behind (else they would run ahead of it).
   */
  private stateNow(now: number): LiveStateView | null {
    const back = now - this.liveClock.buffer - (this.rewind() ? this.playT - this.rwT : 0);
    let entry = this.stateLog[0];
    for (const e of this.stateLog) if (e.at <= back) entry = e;
    return entry?.s ?? null;
  }

  private vitalsOf(name: string, now: number): Vitals | null {
    const key = name.toLowerCase();
    if (this.live()) {
      const p = this.stateNow(now)?.players.find((x) => x.name.toLowerCase() === key);
      return p ? vitals(p) : null;
    }
    // a replay with the players' health and armour (track v2, decision 419)
    const tr = this.track();
    const slot = tr ? this.keyOfName(tr, name).slice(1) : '';
    const v = tr && slot ? trackVitals(tr, Number(slot), this.sec()) : null;
    return v ? vitals({ ...v, alive: true }) : null;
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
      this.l3 = new Live3D(canvas, level, (name) => this.textureUrl(name), {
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
      });
      this.l3.setSilhouettes(this.opts().outlines);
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

  /** Decision 417: to a second of the replay (a mark: 3 s before it), playing on. */
  protected jump(sec: number): void {
    if (this.live()) return;
    this.sec.set(Math.max(0, Math.min(this.length(), sec)));
    this.playing.set(true);
  }

  /** Decision 417: the kill before or after (3 s before it). */
  protected jumpKill(dir: 1 | -1): void {
    const s = killNear(this.marks(), this.sec(), dir);
    if (s !== undefined) this.jump(s);
  }

  /** Decision 417: the link to this moment of the replay (time, camera, player) copied. */
  protected async share(): Promise<void> {
    const url = new URL(window.location.href);
    url.searchParams.set('t', this.clock(this.sec()));
    url.searchParams.set('cam', this.view() === '3d' ? this.cam() : '2d');
    const p = this.seen.get(this.target())?.name;
    if (p) url.searchParams.set('p', p);
    else url.searchParams.delete('p');
    url.searchParams.set('g', String(this.game() ?? 1));
    const ok = await copyText(url.toString());
    if (ok) this.toast.success(this.i18n.t('lmap.shared'));
    else this.toast.info(url.toString());
  }

  protected clock(s: number): string {
    const t = Math.max(0, Math.floor(s));
    return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  protected sideName(i: number): string {
    return this.sides()[i]?.name ?? this.i18n.t(i ? 'lmap.sideB' : 'lmap.sideA');
  }

  /** The colour of a side (Neuro Brawl: of the bot), a monster's or nobody's. */
  protected colourOfSide(side: string | null | undefined): string {
    const c = (this.colors ??= this.readColors());
    if (!side) return c.none;
    const own = this.palette()?.get(side);
    if (own) return own;
    return side === this.sides()[0]?.id ? c.a : side === this.sides()[1]?.id ? c.b : c.none;
  }

  private colourOf(d: Dot): string {
    const c = (this.colors ??= this.readColors());
    return d.monster ? (d.boss ? c.boss : c.monster) : this.colourOfSide(d.side);
  }

  private markTitle(m: Mark): string {
    const at = this.clock(m.sec);
    switch (m.kind) {
      case 'kill':
      case 'big':
        return `${at} ${m.who} → ${m.what}${m.call ? ` · ${m.call}` : ''}`;
      case 'out':
        return `${at} ${this.i18n.t('lmap.outOf', { name: m.who, n: m.what })}`;
      case 'item':
        return `${at} ${m.who}: ${this.i18n.t(`live.itemName.${m.what}`)}`;
      case 'trait': {
        const def = traitByMod(m.what);
        return `${at} ${m.who}: ${def ? this.i18n.t(`udt.trait.${def.code}`) : m.what}`;
      }
      default:
        return `${at} ${this.i18n.t('lmap.call.objective', { n: m.what, of: '' })}`;
    }
  }

  // --- full screen, keys, pointer ---------------------------------------------------------

  /** Decision 414: full screen, else (iOS, a frame that refuses it) the "cinema" over the page. */
  protected toggleFull(): void {
    const el = this.card()?.nativeElement;
    if (!el) return;
    if (this.fs()) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      this.kino.set(false);
      this.fs.set(false);
      return;
    }
    const go = el.requestFullscreen?.bind(el);
    const fallback = () => {
      this.kino.set(true);
      this.fs.set(true);
    };
    if (!go) fallback();
    else void go().then(() => this.fs.set(true), fallback);
    this.poke();
  }

  /** In full screen the controls show while the pointer moves (and 3 s after). */
  protected poke(): void {
    if (!this.fs()) return;
    this.ctlShown.set(true);
    clearTimeout(this.hideCtl);
    this.hideCtl = setTimeout(() => this.ctlShown.set(false), 3000);
  }

  /** Keys while the picture has the focus (decision 416). */
  protected key(e: KeyboardEvent): void {
    const people = this.roster().flat();
    const k = e.key;
    if (/^[1-9]$/.test(k)) this.follow(people[Number(k) - 1]?.key ?? '');
    else if (k === 'Tab' && !e.shiftKey && people.length) {
      const i = people.findIndex((p) => p.key === this.target());
      this.follow(people[(i + 1) % people.length]!.key);
    } else if ((k === 'c' || k === 'C') && this.view() === '3d') {
      const order = CAMS.map((c) => c.value);
      this.pickCam(order[(order.indexOf(this.cam()) + 1) % order.length]!);
    } else if (k === 'f' || k === 'F') this.toggleFull();
    else if (k === 'Escape' && this.kino()) this.toggleFull();
    else if (this.live()) return;
    else if (k === ' ') this.toggle();
    else if (k === 'ArrowLeft') this.sec.set(Math.max(0, this.sec() - 5));
    else if (k === 'ArrowRight') this.sec.set(Math.min(this.length(), this.sec() + 5));
    else if (k === ',') this.jumpKill(-1);
    else if (k === '.') this.jumpKill(1);
    else return;
    e.preventDefault();
    this.poke();
  }

  protected down(e: PointerEvent): void {
    this.press = { x: e.clientX, y: e.clientY, px: this.pan.x, py: this.pan.y, moved: false };
    if (this.view() === '2d' && this.zoom > 1)
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  /** 2D (decision 421): drag the zoomed map. */
  protected drag(e: PointerEvent): void {
    const p = this.press;
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (Math.hypot(dx, dy) > 5) p.moved = true;
    if (!p.moved || this.view() !== '2d' || this.zoom <= 1) return;
    const g = this.geo();
    const box = this.stage()?.nativeElement;
    if (!g || !box) return;
    const tf = fit(g.box, box.clientWidth, box.clientHeight);
    this.pan = {
      x: p.px - dx / (tf.scale * this.zoom),
      y: p.py - dy / (tf.scale * this.zoom),
    };
  }

  /** A click (not a drag) picks the player under it: followed in 3D, highlighted in 2D. */
  protected up(e: PointerEvent): void {
    const p = this.press;
    this.press = undefined;
    if (!p || p.moved) return;
    const el = e.target as HTMLElement;
    const r = el.getBoundingClientRect();
    if (this.view() === '3d') {
      const key = this.l3?.pick(
        ((e.clientX - r.left) / r.width) * 2 - 1,
        -((e.clientY - r.top) / r.height) * 2 + 1,
      );
      if (key && !key.startsWith('m')) this.follow(key);
      return;
    }
    const key = this.nearest2d(e.clientX - r.left, e.clientY - r.top);
    this.target.set(key === this.target() ? '' : key);
  }

  /** 2D (decision 421): zoom with the wheel around the pointer. */
  protected wheel(e: WheelEvent): void {
    if (this.view() !== '2d') return;
    e.preventDefault();
    const z = Math.max(1, Math.min(6, this.zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    if (z === this.zoom) return;
    const g = this.geo();
    const box = this.stage()?.nativeElement;
    if (!g || !box) return;
    const r = box.getBoundingClientRect();
    const before = this.unproject2d(e.clientX - r.left, e.clientY - r.top);
    this.zoom = z;
    const after = this.unproject2d(e.clientX - r.left, e.clientY - r.top);
    this.pan = { x: this.pan.x + before.x - after.x, y: this.pan.y + before.y - after.y };
    if (z === 1) this.pan = { x: 0, y: 0 };
    this.zoomed.set(z > 1);
  }

  /** Decision 420: the minimap's click follows the player nearest to it. */
  protected miniPick(e: MouseEvent): void {
    const g = this.geo();
    const el = e.target as HTMLElement;
    if (!g) return;
    const r = el.getBoundingClientRect();
    const tf = fit(g.box, r.width, r.height);
    const x = (e.clientX - r.left - tf.ox) / tf.scale;
    const y = (e.clientY - r.top - tf.oy) / tf.scale;
    let best = '';
    let bd = Infinity;
    for (const d of this.dotsNow())
      if (!d.monster) {
        const dist = Math.hypot(d.x - x, d.y - y);
        if (dist < bd) {
          bd = dist;
          best = d.key;
        }
      }
    this.follow(best);
  }

  /** Decision 420: the last seconds of the live game again, then back to live. */
  protected toggleRewind(): void {
    if (this.rewind()) {
      this.rewind.set(false);
      return;
    }
    const first = this.samples[0]?.t ?? this.playT;
    this.rwT = Math.max(first, this.playT - REWIND_MS);
    this.rewind.set(true);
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
        if (this.rewind()) {
          this.rwT += dt * 1000;
          if (this.rwT >= this.playT - 100) this.rewind.set(false);
        }
      }
      if (this.playing() && !this.live()) {
        const next = this.sec() + dt * this.speed();
        if (next >= this.length()) {
          this.sec.set(this.length());
          this.playing.set(false);
        } else this.sec.set(next);
      }
      this.draw(now, dt);
      if (now - this.hudAt > HUD_MS) {
        this.hudAt = now;
        this.hud(now);
      }
    };
    this.frame = requestAnimationFrame(tick);
  }

  /** Where the map plays now: live (or the instant replay) on the samples' timeline, else ms. */
  private nowT(): number {
    return this.live() ? (this.rewind() ? this.rwT : this.playT) : this.sec() * 1000;
  }

  /** Seconds of the game the map plays now. */
  private secNow(): number {
    if (!this.live()) return this.sec();
    const p = this.pairAt(this.nowT());
    return p ? p.a.sec + Math.max(0, this.nowT() - p.a.t) / 1000 : 0;
  }

  /** The live sample playing at `at` and the one after it (on the samples' timeline). */
  private pairAt(at: number) {
    const list = this.samples;
    if (!list.length) return undefined;
    let i = list.length - 1;
    while (i > 0 && list[i]!.t > at) i--;
    return { at, a: list[i]!, b: list[i + 1] };
  }

  /** Everybody at `t` (ms on the timeline the map plays). */
  private dotsAt(t: number): Dot[] {
    if (!this.live()) {
      const tr = this.track();
      return tr ? trackAt(tr, t / 1000) : [];
    }
    const p = this.pairAt(t);
    if (!p) return [];
    const { at, a, b } = p;
    if (!b) return a.dots;
    return between(a.dots, b.dots, Math.min(1, Math.max(0, (at - a.t) / Math.max(1, b.t - a.t))));
  }

  private dotsNow(): Dot[] {
    return this.dotsAt(this.nowT());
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

  /**
   * Projectiles in flight (mod 0.25.0): those of the sample playing, flown on - live, and in a
   * replay that keeps them (track v2, decision 419).
   */
  private shotsNow(dots: readonly Dot[]): Shot[] {
    const at = this.nowT();
    const p = this.live() ? this.pairAt(at) : trackShotsAt(this.track(), at);
    if (!p) return [];
    // a new sample plays: projectiles of the one before without a successor ended (decision 355)
    const prev = this.shotSample;
    if (prev?.t !== p.a.t) {
      if (prev && p.a.t > prev.t && p.a.t - prev.t < 2000) {
        const before = shotsAt(prev.shots, dots, 0);
        const after = shotsAt(p.a.shots, dots, 0);
        for (const e of ended(before, after, (p.a.t - prev.t) / 1000, dots))
          this.booms.push({ ...e, at: p.a.t });
      }
      this.shotSample = p.a;
      this.booms = this.booms.filter((b) => at - b.at < 2000 && b.at <= at).slice(-40);
    }
    return shotsAt(p.a.shots, dots, Math.max(0, at - p.a.t) / 1000);
  }

  /** The explosions with their age in seconds. */
  private boomsNow(): { k: string; x: number; y: number; z: number; age: number }[] {
    const at = this.nowT();
    return this.booms.map((b) => ({ ...b, age: (at - b.at) / 1000 }));
  }

  /**
   * Single shots of the frame (decision 414): counted by the mod (0.32.0) when a sample starts
   * to play, else at UT's pace while the trigger is down; a replay's from its track (v2).
   */
  private beamsNow(dots: readonly Dot[]): { beam: Beam; age: number }[] {
    const t = this.nowT();
    if (!this.live()) return beamsAt(this.replayBeams, t);
    const p = this.pairAt(t);
    if (p && this.beamSample !== p.a) {
      const prev = this.beamSample;
      this.beamSample = p.a;
      if (p.a.dots.some((d) => d.fired !== undefined))
        this.beams.sample(p.a.dots, p.a.t, prev ? Math.min(1000, p.a.t - prev.t) : 250);
    }
    this.beams.frame(dots, t);
    return this.beams.at(t);
  }

  /** The 2D transform (decision 421: zoomed around `pan`). */
  private tf2d(w: number, h: number, g: MapGeometry) {
    const tf = fit(g.box, w, h);
    const s = tf.scale * this.zoom;
    // the point of the map in the middle: the box's middle moved by the pan
    const cx = (g.box.x0 + g.box.x1) / 2 + this.pan.x;
    const cy = (g.box.y0 + g.box.y1) / 2 + this.pan.y;
    return { scale: s, ox: w / 2 - cx * s, oy: h / 2 - cy * s };
  }

  /** A point of the 2D canvas on the map (Unreal units). */
  private unproject2d(px: number, py: number): { x: number; y: number } {
    const g = this.geo();
    const box = this.stage()?.nativeElement;
    if (!g || !box) return { x: 0, y: 0 };
    const tf = this.tf2d(box.clientWidth, box.clientHeight, g);
    return { x: (px - tf.ox) / tf.scale, y: (py - tf.oy) / tf.scale };
  }

  /** The player nearest to a point of the 2D canvas, '' none near. */
  private nearest2d(px: number, py: number): string {
    const p = this.unproject2d(px, py);
    const g = this.geo();
    const box = this.stage()?.nativeElement;
    if (!g || !box) return '';
    const tf = this.tf2d(box.clientWidth, box.clientHeight, g);
    let best = '';
    let bd = 24 / tf.scale;
    for (const d of this.dotsNow()) {
      if (d.monster) continue;
      const dist = Math.hypot(d.x - p.x, d.y - p.y);
      if (dist < bd) {
        bd = dist;
        best = d.key;
      }
    }
    return best;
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
    this.setCompact(w);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const c = (this.colors ??= this.readColors());
    const tf = this.tf2d(w, h, g);
    const dots = this.dotsNow();
    if (dots.length && !this.hasDots()) this.hasDots.set(true);
    // decision 421: the floors far above or below the one highlighted are dimmed
    const focus = dots.find((d) => d.key === this.target());
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.floors(g, tf, w, h, dpr, c, focus?.z), 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x: number) => x * tf.scale + tf.ox;
    const Y = (y: number) => y * tf.scale + tf.oy;
    const r = Math.max(4, Math.min(9 * Math.sqrt(this.zoom), 40 * tf.scale));
    this.drawItems(ctx, X, Y, tf.scale, c);
    this.drawMovers(ctx, g, X, Y, c);
    // lower ones first: the one on the upper floor is drawn on top
    dots.sort((a, b) => a.z - b.z);
    this.drawTrails(ctx, dots, X, Y, r);
    this.drawShots(ctx, dots, this.shotsNow(dots), this.beamsNow(dots), X, Y, r, now, c);
    this.fxFrame(dots, now);
    ctx.font = `600 11px ${c.font}`;
    ctx.textAlign = 'center';
    const names: { x: number; y: number; w: number }[] = [];
    for (const d of dots) {
      const x = X(d.x);
      const y = Y(d.y);
      const lift = heightOf(g, d.z);
      const col = this.colourOf(d);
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
      ctx.lineWidth = d.key === this.target() ? 3 : 1.5;
      // a lighter rim the higher it stands (floors are tinted the same way)
      ctx.globalAlpha = d.key === this.target() ? 1 : 0.25 + 0.6 * lift;
      ctx.strokeStyle = c.text;
      ctx.stroke();
      ctx.globalAlpha = 1;
      if (!d.monster) {
        ctx.fillStyle = c.text;
        ctx.strokeStyle = c.ink;
        ctx.lineWidth = 3;
        const name = d.name.length > 14 ? `${d.name.slice(0, 13)}…` : d.name;
        // decision 421: a name that would cover another one goes below its dot
        const tw = ctx.measureText(name).width;
        let ny = y - rr - 5;
        if (names.some((o) => Math.abs(o.x - x) < (o.w + tw) / 2 && Math.abs(o.y - ny) < 12))
          ny = y + rr + 13;
        names.push({ x, y: ny, w: tw });
        ctx.strokeText(name, x, ny);
        ctx.fillText(name, x, ny);
      }
    }
    this.drawFx(ctx, X, Y, r, now, c);
  }

  /** Decision 421: where each player was in the last seconds, a fading trail. */
  private drawTrails(
    ctx: CanvasRenderingContext2D,
    dots: readonly Dot[],
    X: (x: number) => number,
    Y: (y: number) => number,
    r: number,
  ): void {
    const t = this.nowT();
    const back = TRAIL_STEPS.map((k) => new Map(this.dotsAt(t - k).map((d) => [d.key, d])));
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const d of dots) {
      if (d.monster) continue;
      let px = X(d.x);
      let py = Y(d.y);
      back.forEach((m, i) => {
        const p = m.get(d.key);
        if (!p || Math.hypot(p.x - d.x, p.y - d.y) > 2500) return;
        const x = X(p.x);
        const y = Y(p.y);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x, y);
        ctx.globalAlpha = 0.35 * (1 - i / TRAIL_STEPS.length);
        ctx.strokeStyle = this.colourOf(d);
        ctx.lineWidth = Math.max(1.5, r * 0.45);
        ctx.stroke();
        px = x;
        py = y;
      });
    }
    ctx.globalAlpha = 1;
  }

  /**
   * Deaths and hits of the frame (decision 382): the new ones since the frame before. Hits come
   * with the live samples that played since then, in a replay from the stored track. Decision
   * 416: the hits are kept a few seconds for the director.
   */
  private fxFrame(dots: readonly Dot[], now: number) {
    const t = this.nowT();
    const hits: { key: string; amount: number }[] = [];
    if (this.live()) {
      for (const s of this.samples) {
        if (s.t <= this.hitT || s.t > t) continue;
        for (const d of s.dots) if (d.dmg) hits.push({ key: d.key, amount: d.dmg });
      }
    } else {
      // only while it plays on (a seek or a stop shows nothing new)
      if (t > this.hitT && t - this.hitT < 2000)
        hits.push(...trackHits(this.track()?.damage, this.hitT / 1000, t / 1000));
    }
    if (t < this.hitT - 50) this.hitLog = [];
    this.hitT = t;
    for (const h of hits) this.hitLog.push({ t, ...h });
    while (this.hitLog.length && t - this.hitLog[0]!.t > DIRECTOR_HITS_MS) this.hitLog.shift();
    return this.fx.frame(dots, t, hits, now);
  }

  /** 2D: a skull where one died (decision 421: 10 s), hits rising as numbers over the name. */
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
      const a = fade(age, SKULL_MS, 0.2);
      if (a <= 0) continue;
      // pops in, then floats up a little and stays
      const pop = Math.min(1, age / 140);
      const size = Math.max(18, r * 2.6) * (d.boss ? 1.25 : 1) * (0.6 + 0.4 * pop);
      ctx.globalAlpha = a * (age > DEATH_MS ? 0.6 : 1);
      drawSkull(ctx, X(d.x), Y(d.y) - Math.min(1, age / DEATH_MS) * 6, size, c.text, c.ink);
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
      ? moversAt(this.moverTrack, this.nowT())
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
    beams: readonly { beam: Beam; age: number }[],
    X: (x: number) => number,
    Y: (y: number) => number,
    r: number,
    now: number,
    c: Colors,
  ): void {
    const team = (d: Dot | undefined) => (!d ? c.monster : this.colourOf(d));
    ctx.lineCap = 'round';
    // steady beams of the dots (minigun, enforcer, pulse), single shots fading (decision 414)
    const lines = [
      ...dots
        .filter((d) => d.firing && d.hit && !singleShot(d.weapon))
        .map((d) => ({ x: d.x, y: d.y, hit: d.hit!, w: d.weapon ?? '', life: -1 })),
      ...beams.map(({ beam: b, age }) => ({
        x: b.from.x,
        y: b.from.y,
        hit: b.to,
        w: b.w,
        life: 1 - age,
      })),
    ];
    for (const d of lines) {
      const flicker = d.life >= 0 ? d.life : 0.55 + 0.45 * Math.abs(Math.sin(now / 37));
      const w = d.w;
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

  private setCompact(w: number): void {
    const small = w < COMPACT_PX;
    if (small !== this.compact()) this.compact.set(small);
  }

  private draw3d(now: number, dt: number): void {
    const box = this.stage()?.nativeElement;
    if (!this.l3 || !box) return;
    this.setCompact(box.clientWidth);
    this.l3.resize(box.clientWidth, box.clientHeight);
    const dots = this.dotsNow();
    if (dots.length && !this.hasDots()) this.hasDots.set(true);
    this.l3.setMovers(this.moversNow());
    const items = this.itemStatesNow();
    this.l3.setItemStates(items.states, items.t);
    this.l3.setPowerups(this.powerupsNow(now));
    const shots = this.shotsNow(dots);
    const beams = this.beamsNow(dots);
    const ev = this.fxFrame(dots, now);
    for (const d of ev.deaths) this.l3.death(d.x, d.y, d.z, d.monster, d.boss);
    for (const h of ev.hits) this.l3.hit(h.x, h.y, h.z, h.amount, h.lean, now);
    this.l3.render(dots, now, dt, shots, this.boomsNow(), beams);
    this.labelsFrame(dots, now);
    this.drawMini(dots);
  }

  /** Each player's powerups now (decision 420): live from the state, a replay from track v2. */
  private powerupsNow(now: number): Map<string, number> {
    const out = new Map<string, number>();
    const byName = new Map([...this.seen].map(([k, p]) => [p.name.toLowerCase(), k]));
    if (this.live()) {
      for (const p of this.stateNow(now)?.players ?? []) {
        const k = byName.get(p.name.toLowerCase());
        if (k && p.alive && p.powerups) out.set(k, p.powerups);
      }
      return out;
    }
    const tr = this.track();
    if (!tr?.vitals) return out;
    for (const i of Object.keys(tr.players)) {
      const v = trackVitals(tr, Number(i), this.sec());
      if (v?.powerups) out.set(`p${i}`, v.powerups);
    }
    return out;
  }

  /**
   * The names over the figures (decision 414) with health bars, what the bots are up to and
   * their traits (decision 420); Neuro Brawl names only the nearest few and the one followed.
   */
  private labelsFrame(dots: readonly Dot[], now: number): void {
    const l3 = this.l3;
    const layer = this.labels;
    if (!l3 || !layer) return;
    if (!this.opts().names) return layer.update([]);
    const state = this.live() ? this.stateNow(now) : null;
    const byName = new Map(state?.players.map((p) => [p.name.toLowerCase(), p]) ?? []);
    const tr = this.live() ? null : this.track();
    const thoughts = this.opts().thoughts ? this.thoughtMap : null;
    const list: LabelSpec[] = [];
    for (const d of dots) {
      if ((d.monster && !d.boss) || (this.cam() === 'ego' && d.key === this.target())) continue;
      const head = d.monster ? (d.boss ? 150 : 90) : 62;
      const at = l3.project(d.x, d.y, d.z + head);
      if (!at) continue;
      list.push({
        key: d.key,
        name: d.name,
        colour: this.colourOf(d),
        x: at.x,
        y: at.y,
        far: at.dist > FAR_LABEL,
        hidden: false,
        me: d.key === this.target(),
        ...this.healthOf(d, byName, tr),
        ...(thoughts && !d.monster && thoughts.get(d.name.toLowerCase())
          ? {
              thought: this.i18n.t(`lmap.ths.${thoughts.get(d.name.toLowerCase())!.state}`),
              thoughtKind: thoughts.get(d.name.toLowerCase())!.state,
            }
          : {}),
        traits: this.traitsOf(d.name, byName),
      });
    }
    // Neuro Brawl: the nearest five and the one followed with their names
    if (this.ffa()) {
      const order = [...list].sort((a, b) => this.distOf(a, dots) - this.distOf(b, dots));
      const named = new Set(order.slice(0, BRAWL_NAMES).map((l) => l.key));
      for (const l of list) if (!named.has(l.key) && !l.me) l.far = true;
    }
    // the one followed and a few near ones: dimmed when a wall is between them and the camera
    for (const l of list.filter((x) => !x.far).slice(0, 8)) {
      const d = dots.find((x) => x.key === l.key)!;
      l.hidden = l3.hidden(d.x, d.y, d.z + 40);
    }
    layer.update(list);
  }

  private distOf(l: LabelSpec, dots: readonly Dot[]): number {
    const d = dots.find((x) => x.key === l.key);
    const v = this.l3?.camView;
    return d && v ? Math.hypot(d.x - v.x, d.y - v.y) : Infinity;
  }

  /** Health of a figure for its bar: live from the state, a replay from track v2, a boss's own. */
  private healthOf(
    d: Dot,
    byName: Map<string, LivePlayer>,
    tr: StoredTrack | null,
  ): { hp?: number; hpColour?: string } {
    let hp: number | undefined;
    if (d.monster) hp = this.bossHealth(d);
    else if (tr) {
      const v = trackVitals(tr, Number(d.key.slice(1)), this.sec());
      hp = v ? v.health / 100 : undefined;
    } else {
      const p = byName.get(d.name.toLowerCase());
      hp = p ? p.health / 100 : undefined;
    }
    if (hp === undefined) return {};
    return { hp: Math.min(1, hp), hpColour: hpColor(Math.round(hp * 100)) };
  }

  /** Decision 420: a boss's health against the most it was seen with (monsters send no maximum). */
  private bossMax = new Map<string, number>();
  private bossHealth(d: Dot): number | undefined {
    if (d.health === undefined) return undefined;
    const max = Math.max(this.bossMax.get(d.key) ?? 0, d.health);
    this.bossMax.set(d.key, max);
    return max > 0 ? Math.max(0, d.health) / max : undefined;
  }

  /** The traits playing for a player (decision 420): live from the state, a replay its feed. */
  private traitsOf(name: string, byName: Map<string, LivePlayer>): string[] | undefined {
    const codes = this.live()
      ? byName.get(name.toLowerCase())?.traits
      : this.traitMap.get(name.toLowerCase());
    if (!codes?.length) return undefined;
    return codes.map((code) => {
      const def = traitByMod(code);
      return def ? this.i18n.t(`udt.trait.${def.code}`) : code;
    });
  }

  /** What each bot is up to and the replay's traits, refreshed with the HUD. */
  private thoughtMap = new Map<string, { state: string; target: string }>();
  private traitMap = new Map<string, string[]>();

  /**
   * The HUD (decision 415/416), a few times a second: standing, last kills, announcement, the
   * director's pick and its reason, the killcam, whom to follow, the one followed.
   */
  private hud(now: number): void {
    const t = this.nowT();
    const clock = this.feedClock();
    const seen = clock.upTo(t);
    this.thoughtMap = thoughtsAt(seen);
    if (!this.live()) this.traitMap = traitsAt(clock.entries, t);
    // the standing
    this.score.set(this.scoreAt(seen));
    // the last kills
    const kills = recentKills(seen, t, this.compact() ? 1 : 4).map((x) => ({
      key: `${x.t}|${x.e.killer}|${x.e.victim}`,
      killer: x.e.killer,
      victim: x.e.victim,
      weapon: x.e.weapon,
      hs: x.e.headshot,
      suicide: x.e.suicide,
      out: x.e.kind === 'out' ? (x.e.place ?? 0) : 0,
      kColour: this.colourOfSide(x.e.killerSide),
      vColour: this.colourOfSide(x.e.victimSide),
    }));
    if (
      kills.map((k) => k.key).join() !==
      this.kills()
        .map((k) => k.key)
        .join()
    )
      this.kills.set(kills);
    // UT's announcements, Monster Hunt's objectives
    const obj = this.objectiveTimes();
    const call = callAt(seen, t, obj.at, obj.of);
    if (call?.key !== this.call()?.key) {
      this.callGo.set(false);
      this.call.set(call);
      if (call) setTimeout(() => this.callGo.set(true));
    }
    this.people(now);
  }

  /** Monster Hunt: when each objective was done on the map's timeline, and how many there are. */
  private objectiveTimes(): { at: number[]; of: number } {
    const list = this.live()
      ? (this.liveState()?.objectives ?? [])
      : (this.replay()?.objectives ?? []);
    const secs = list.map((o) => o.at).filter((x): x is number => x !== undefined);
    if (!this.live()) return { at: secs.map((s) => s * 1000), of: list.length };
    // live: the seconds of the run on the samples' timeline
    const p = this.pairAt(this.nowT());
    return {
      at: p ? secs.map((s) => p.a.t + (s - p.a.sec) * 1000) : [],
      of: list.length,
    };
  }

  /** The standing over the picture (decision 415), as the game counts it at that moment. */
  private scoreAt(seen: readonly { t: number; e: FeedEntry }[]): ScoreView | null {
    const sec = this.secNow();
    const clock: ScorePart = { kind: 'clock', name: '', value: this.clock(sec) };
    if (this.race()) {
      const side = this.sides().find((s) => seen.some((x) => x.e.killerSide === s.id));
      const done = this.objectiveTimes().at.filter((a) => a <= this.nowT()).length;
      const of = this.objectiveTimes().of;
      const parts: ScorePart[] = [clock];
      if (of)
        parts.push({ kind: 'pl', name: this.i18n.t('lmap.sc.objectives'), value: `${done}/${of}` });
      if (side)
        parts.push({
          kind: 'pl',
          name: this.i18n.t('lmap.sc.deaths'),
          value: String(deathsOf(seen, side.id)),
        });
      const alive = this.live()
        ? this.liveState()?.monsters?.alive
        : this.replay()
            ?.samples.filter((r) => r[0]! <= sec)
            .at(-1)?.[3];
      if (alive !== undefined)
        parts.push({ kind: 'pl', name: this.i18n.t('lmap.sc.monsters'), value: String(alive) });
      return { parts };
    }
    if (this.ffa()) {
      const kills = killsByName(seen);
      const sideOf = new Map(
        [...this.seen.values()].map((p) => [p.name.toLowerCase(), p.side] as const),
      );
      const top = [...kills]
        .sort((a, b) => b[1] - a[1])
        .slice(0, this.compact() ? 2 : 3)
        .map(([n, k], i) => {
          const name = [...this.seen.values()].find((p) => p.name.toLowerCase() === n)?.name ?? n;
          return {
            kind: 'pl' as const,
            name: `${i + 1}. ${name}`,
            value: String(k),
            colour: this.colourOfSide(sideOf.get(n)),
          };
        });
      const parts: ScorePart[] = [...top];
      if (this.lms()) {
        const left = Math.max(0, this.sides().length - outCount(seen));
        parts.push({ kind: 'pl', name: this.i18n.t('lmap.sc.left'), value: String(left) });
      }
      parts.push(clock);
      return { parts };
    }
    const [a, b] = this.sides();
    if (!a || !b) return null;
    return {
      parts: [
        {
          kind: 'side',
          name: a.name,
          value: String(sideScore(seen, a.id)),
          colour: this.colourOfSide(a.id),
        },
        clock,
        {
          kind: 'side',
          name: b.name,
          value: String(sideScore(seen, b.id)),
          colour: this.colourOfSide(b.id),
        },
      ],
    };
  }

  /**
   * Whom to follow (decision 416): everybody of the game by side; the auto camera's pick and its
   * reason; the killcam; what the one followed holds and is up to.
   */
  private people(now: number): void {
    const dots = this.dotsNow();
    const alive = new Set(dots.map((d) => d.key));
    const groups = new Map<string, RosterEntry[]>();
    for (const [key, p] of this.seen) {
      const g = this.ffa() ? '' : (p.side ?? '');
      const list = groups.get(g) ?? [];
      list.push({ key, name: p.name, alive: alive.has(key), colour: this.colourOfSide(p.side) });
      groups.set(g, list);
    }
    const order = this.sides().map((s) => s.id);
    const roster = [...groups]
      .sort((a, b) => ((order.indexOf(a[0]) + 99) % 100) - ((order.indexOf(b[0]) + 99) % 100))
      .map(([, l]) => l.sort((x, y) => x.name.localeCompare(y.name)));
    const sig = (r: RosterEntry[][]) =>
      r.map((g) => g.map((p) => `${p.key}${p.alive ? 1 : 0}`).join()).join('|');
    if (sig(roster) !== sig(this.roster())) this.roster.set(roster);
    if (!this.l3 || this.view() !== '3d') return;
    const t = this.nowT();
    // killcam: the one followed died a moment ago - the camera looks at the killer
    const target = this.target();
    let kc: { killer: string; weapon: string; colour: string } | null = null;
    let focus = '';
    if (target && !alive.has(target) && this.cam() !== 'over' && this.cam() !== 'free') {
      const name = this.seen.get(target)?.name.toLowerCase();
      const kill = this.feedClock()
        .upTo(t)
        .filter((x) => x.e.victim.toLowerCase() === name && (x.e.kind ?? 'kill') === 'kill')
        .at(-1);
      if (kill && t - kill.t < KILLCAM_MS && !kill.e.suicide) {
        const killer = [...this.seen].find(
          ([, p]) => p.name.toLowerCase() === kill.e.killer.toLowerCase(),
        );
        kc = {
          killer: kill.e.killer,
          weapon: kill.e.weapon,
          colour: this.colourOfSide(kill.e.killerSide),
        };
        if (killer && alive.has(killer[0])) focus = killer[0];
      }
    }
    if (JSON.stringify(kc) !== JSON.stringify(this.killcam())) this.killcam.set(kc);
    // the auto camera: the director picks, holds a while, leaves the dead at once
    if (this.cam() === 'auto') {
      if (kc && focus) {
        this.target.set(focus);
        this.autoAt = now;
        this.l3.setCamera('auto', focus);
      } else if (now - this.autoAt > AUTO_HOLD_MS || !alive.has(target)) {
        const kills = new Map<string, number>();
        for (const x of this.feedClock().upTo(t))
          if (t - x.t < STREAK_MS && (x.e.kind ?? 'kill') === 'kill' && !x.e.suicide)
            kills.set(x.e.killer.toLowerCase(), (kills.get(x.e.killer.toLowerCase()) ?? 0) + 1);
        const amps = new Set(
          [...this.powerupsNow(now)].filter(([, b]) => b & PU_AMP).map(([k]) => k),
        );
        const pick = direct(dots, target, { hits: this.hitLog, kills, amps });
        if (pick) {
          if (pick.key !== target) {
            this.target.set(pick.key);
            this.l3.setCamera('auto', pick.key);
          }
          this.autoAt = now;
          if (pick.reason !== this.reason()) this.reason.set(pick.reason);
        }
      }
      this.l3.focus = '';
    } else this.l3.focus = this.cam() === 'follow' || this.cam() === 'ego' ? focus : '';
    // the one followed: name, weapon, what it is up to, its vitals
    const key = this.target();
    const d = dots.find((x) => x.key === key && !x.monster);
    const p = this.seen.get(key);
    const th = p ? this.thoughtMap.get(p.name.toLowerCase()) : undefined;
    const tgt = th?.target ? [...this.seen.values()].find((x) => x.name === th.target) : undefined;
    const fw: Followed | null = p
      ? {
          name: p.name,
          colour: this.colourOfSide(p.side),
          weapon: d?.weapon ? (WEAPON_CODES.includes(d.weapon) ? d.weapon : 'o') : '',
          thought: d ? (th?.state ?? '') : 'dead',
          target: d ? (th?.target ?? '') : '',
          targetColour: tgt ? this.colourOfSide(tgt.side) : '',
        }
      : null;
    if (JSON.stringify(fw) !== JSON.stringify(this.followed())) this.followed.set(fw);
    const v = p && d ? this.vitalsOf(p.name, now) : null;
    if (JSON.stringify(v) !== JSON.stringify(this.vitals())) this.vitals.set(v);
  }

  /** Decision 420: the map from above in a corner, the players and the camera's view. */
  private drawMini(dots: readonly Dot[]): void {
    const canvas = this.miniCv()?.nativeElement;
    const g = this.geo();
    if (!canvas || !g || !this.l3) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const c = (this.colors ??= this.readColors());
    const tf = fit(g.box, w, h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(this.floors(g, tf, w, h, dpr, c, undefined, 'mini'), 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (x: number) => x * tf.scale + tf.ox;
    const Y = (y: number) => y * tf.scale + tf.oy;
    const v = this.l3.camView;
    ctx.beginPath();
    ctx.moveTo(X(v.x), Y(v.y));
    ctx.arc(X(v.x), Y(v.y), 34, v.angle - 0.6, v.angle + 0.6);
    ctx.closePath();
    ctx.fillStyle = c.mover;
    ctx.globalAlpha = 0.22;
    ctx.fill();
    ctx.globalAlpha = 1;
    for (const d of dots) {
      const me = d.key === this.target();
      ctx.beginPath();
      ctx.arc(X(d.x), Y(d.y), d.monster ? (d.boss ? 4 : 2) : me ? 4 : 3, 0, Math.PI * 2);
      ctx.fillStyle = this.colourOf(d);
      ctx.fill();
      if (me) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = c.text;
        ctx.stroke();
      }
    }
  }

  /** Every item's state now (decision 389); null: the mod sent none, all lie there. */
  private itemStatesNow(): { states: ItemStates | null; t: number } {
    if (this.live())
      return this.liveItems.known
        ? { states: this.liveItems.at(this.nowT()), t: this.nowT() }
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
      ctx.strokeStyle = it.power ? c.power : c.item;
      ctx.globalAlpha = away > 0 ? 0.2 : it.power ? 0.95 : 0.7;
      // decision 421: a sign per kind - weapon, health, armour, a power item's letter
      drawItemSign(ctx, it.kind, x, y, s, c);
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
    focusZ?: number,
    slot: 'map' | 'mini' = 'map',
  ): HTMLCanvasElement {
    // decision 421: floors far above or below the one highlighted are dimmed
    const near = focusZ === undefined ? '' : String(Math.round(focusZ / 64));
    const key = `${w}x${h}@${dpr}|${Math.round(tf.scale * 1e4)}|${Math.round(tf.ox)}|${Math.round(tf.oy)}|${near}`;
    const cache = slot === 'mini' ? this.miniCache : this.floorsCache;
    if (cache?.key === key) return cache.canvas;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const f of g.floors) {
      const t = heightOf(g, f.z);
      const rgb = c.bgLow.map((v, k) => Math.round(v + (c.bgHigh[k]! - v) * t));
      ctx.globalAlpha = focusZ !== undefined && Math.abs(f.z - focusZ) > FLOOR_NEAR ? 0.35 : 1;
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
    if (slot === 'mini') this.miniCache = { key, canvas };
    else this.floorsCache = { key, canvas };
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

/**
 * The sign of an item on the 2D map (decision 421): a weapon a diamond, health a cross, armour
 * a shield, ammo a small dot, power items their letter in a square.
 */
function drawItemSign(
  ctx: CanvasRenderingContext2D,
  kind: string,
  x: number,
  y: number,
  s: number,
  c: Colors,
): void {
  const letter = POWER_LETTER[kind];
  if (letter) {
    ctx.fillRect(x - s * 0.75, y - s * 0.75, s * 1.5, s * 1.5);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = c.ink;
    ctx.font = `800 ${Math.max(7, s * 1.3)}px ${c.display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, x, y + 0.5);
    ctx.restore();
    return;
  }
  ctx.beginPath();
  if (kind === 'weapon') {
    ctx.moveTo(x, y - s * 0.8);
    ctx.lineTo(x + s * 0.8, y);
    ctx.lineTo(x, y + s * 0.8);
    ctx.lineTo(x - s * 0.8, y);
    ctx.closePath();
    ctx.fill();
  } else if (kind === 'health') {
    const a = s * 0.25;
    const b = s * 0.75;
    ctx.fillRect(x - a, y - b, a * 2, b * 2);
    ctx.fillRect(x - b, y - a, b * 2, a * 2);
  } else if (kind === 'armor' || kind === 'pads') {
    ctx.moveTo(x - s * 0.7, y - s * 0.6);
    ctx.lineTo(x + s * 0.7, y - s * 0.6);
    ctx.lineTo(x + s * 0.6, y + s * 0.1);
    ctx.lineTo(x, y + s * 0.8);
    ctx.lineTo(x - s * 0.6, y + s * 0.1);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.arc(x, y, s * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** The letters of the power items on the 2D map (amp, belt, keg, armour, redeemer, invisible). */
const POWER_LETTER: Record<string, string> = {
  amp: 'A',
  belt: 'G',
  keg: 'K',
  armor: 'R',
  redeemer: 'X',
  invis: 'I',
};
