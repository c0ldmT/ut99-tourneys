import type { Choice } from '../components/choice';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { PageTitle } from '../core/page-title';
import { TournamentStream } from '../core/stream';
import { KillFeed, type FeedSection } from '../components/kill-feed';
import { LiveBoard, type LiveSide } from '../components/live-board';
import { MomentumChart, type RaceLine } from '../components/momentum-chart';
import { BrawlLive } from '../components/brawl-live';
import { brawlColor } from '../core/brawl';
import { DamageItems, type CompareRow, type SideTotals } from '../components/damage-items';
import { RacePanel } from '../components/race-panel';
import { ConnectBox } from '../components/connect-box';
import { LiveMap } from '../components/live-map';
import { Auth } from '../core/auth';
import { mmss, sideSum, withKills } from '../core/live';
import { SKILL_NAMES } from '../core/skill-names';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { botRoute } from '../core/bots';
import { Loading } from '../core/loading';
import { I18n, TPipe } from '../core/i18n';
import { MH_ADAPTER, raceTime } from '../core/race';
import { TraitLog } from '../components/trait-log';
import { playTime } from '../core/stats-format';
import { BetColumns } from '../components/bet-columns';
import { BetPanel } from '../components/bet-panel';
import { LiveBar } from '../components/live-bar';
import type { MiniSide } from '../components/live-mini';
import { type BoardMiddle, MatchBoard } from '../components/match-board';
import { MatchFacts } from '../components/match-facts';
import { MatchPath } from '../components/match-path';
import { Guide, Guides } from '../components/guide';
import { matchLabel, sideLabel } from '../core/match-path';
import { PlayerStats, type StatRow } from '../components/player-stats';
import type {
  BetMatchView,
  KillFeedEntry,
  LiveInfo,
  LiveSnapshot,
  MatchDetailView,
  MatchGameView,
  MatchPlayerView,
  MatchPreview,
  MatchRunView,
  ReplayView,
  TournamentDetail,
} from '../core/types';

/** A player row of the view: the stats plus share (percent of the side's frags) and MVP. */
type Row = StatRow;

/** What one tab shows: a game, or the whole series ("total"). */
interface View {
  key: string;
  game?: MatchGameView;
  players: MatchPlayerView[];
  runs: MatchRunView[];
}

const SUM_KEYS = [
  'kills',
  'deaths',
  'suicides',
  'teamKills',
  'headshots',
  'bestSpree',
  'sprees',
  'multi2',
  'multi3',
  'multi4',
  'multi5',
  'timeSec',
  'monsters',
  'monsterPoints',
] as const;

/** Match page: entrants, series score, every game with the players' statistics, bets. */
@Component({
  selector: 'app-match-page',
  imports: [
    Guide,
    TPipe,
    RouterLink,
    BetColumns,
    KillFeed,
    LiveBoard,
    MomentumChart,
    DamageItems,
    RacePanel,
    TraitLog,
    MatchBoard,
    MatchFacts,
    MatchPath,
    BetPanel,
    LiveBar,
    LiveMap,
    ConnectBox,
    PlayerStats,
    BrawlLive,
  ],
  providers: [TournamentStream],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (d(); as d) {
      @if (t(); as t) {
        <div class="mc-head" [class]="world()">
          <a class="kick" [routerLink]="['/t', t.id]"
            >← {{ t.name }}
            @for (k of kicker(); track $index) {
              <span class="sep">›</span> {{ k }}
            }
          </a>
          <span class="badge" [class]="badgeClass()">{{ 'match.state.' + state() | t }}</span>
          @if (serverName(); as s) {
            <span class="srv small">{{ s }}</span>
          }
          <na-guide page="match" />
        </div>
        <h1 class="sr">{{ heading() }}</h1>

        @if (ffa()) {
          <!-- Neuro Brawl (decision 399): the free for all's own stage, live and after the game. -->
          <na-brawl-live
            [field]="d.field ?? []"
            [palette]="palette()"
            [mode]="brawlMode()"
            [limit]="brawlLimit()"
            [target]="brawlTarget()"
            [map]="current()?.game?.map ?? null"
            [live]="!!current()?.game?.live"
            [clock]="current()?.game?.live ? clock() : null"
            [players]="liveState()?.players ?? null"
            [ranking]="d.ranking ?? null"
            [scores]="current()?.game?.scores ?? null"
            [stats]="current()?.players ?? []"
          />
        } @else {
          <na-match-board
            #board
            [detail]="d"
            [tournament]="t"
            [preview]="preview()?.sides ?? []"
            [middle]="middle()"
            [tabs]="mode() === 'pre' ? [] : boardTabs()"
            [tab]="current()?.key ?? ''"
            (tabChange)="tab.set($event)"
          />
        }
        @if (d.outcome && d.outcome !== 'played') {
          <p class="muted small outcome">{{ 'match.outcome.' + d.outcome | t }}</p>
        }

        <div class="mc-flow">
          <div class="mc-grid">
            <div class="mc-main">
              @if (mode() === 'pre') {
                @if (d.entrants.length === 2) {
                  <section
                    class="card"
                    [class.half]="bets()?.state === 'open'"
                    [style.order]="ord('duel')"
                  >
                    <div class="lc-head">
                      <h2>{{ 'match.duel' | t }}</h2>
                      @if (preview()?.season; as s) {
                        <span class="muted small">{{ 'match.duelSeason' | t: { n: s } }}</span>
                      }
                    </div>
                    @if (duelRows().length) {
                      <app-damage-items [rows]="duelRows()" />
                    } @else {
                      <p class="muted small">{{ 'match.duelNone' | t }}</p>
                    }
                  </section>
                }
                @if (udt() && lineups().length) {
                  <section
                    class="card"
                    [class.half]="pathMode() === 'from'"
                    [style.order]="ord('maps')"
                  >
                    <h2>{{ 'match.lineups' | t }}</h2>
                    <div class="lineups">
                      @for (s of lineups(); track s.id; let i = $index) {
                        <ul [class.b]="i === 1">
                          <li class="kpi">{{ s.name }}</li>
                          @for (b of s.bots; track b.name) {
                            <li>
                              @if (b.id) {
                                <a [routerLink]="botRoute(b.id, true)">{{ b.name }}</a>
                              } @else {
                                {{ b.name }}
                              }
                            </li>
                          }
                        </ul>
                      }
                    </div>
                  </section>
                } @else if (mapPool().length) {
                  <section
                    class="card"
                    [class.half]="pathMode() === 'from'"
                    [style.order]="ord('maps')"
                  >
                    <h2>{{ 'match.maps' | t }}</h2>
                    <div class="pool">
                      @for (m of mapPool(); track m) {
                        <span>{{ m }}</span>
                      }
                    </div>
                  </section>
                }
              }

              @if (mode() !== 'pre' && current(); as v) {
                @if (v.game?.live && race()) {
                  <app-race-panel
                    [style.order]="ord('map')"
                    [runs]="v.runs"
                    [race]="liveRace()"
                    [state]="liveState()"
                    [names]="names()"
                    [splits]="firstSplits()"
                    [record]="raceRecord()"
                  />
                }
                @if (mode() === 'done' && !ffa() && !race() && factPlayers().length) {
                  <na-match-facts
                    [style.order]="ord('facts')"
                    [players]="factPlayers()"
                    [feed]="factFeed()"
                    [sideA]="d.entrants[0]!.id"
                    [udt]="udt()"
                  />
                }
                @if (v.game && spectate()) {
                  <!-- Live map (experimental, decision 341): live, or the stored track of the game. -->
                  @defer (on viewport) {
                    <na-live-map
                      [style.order]="ord('map')"
                      [tournamentId]="t.id"
                      [matchId]="d.matchId"
                      [game]="v.game.game"
                      [live]="!!v.game.live"
                      [sides]="d.field ?? d.entrants"
                      [palette]="palette()"
                      [delaySec]="snapshot()?.delaySec ?? 0"
                      [liveState]="liveState()"
                      [feed]="mapFeed()"
                      [replays]="mapReplays()"
                      [race]="race()"
                      [lms]="ffa() && brawlMode() === 'lms'"
                      [seekTo]="mapSeek()"
                    />
                  } @placeholder {
                    <div class="lmap-ph" [style.order]="ord('map')"></div>
                  }
                }
                @if (race() && v.runs.length && !v.game?.live) {
                  <div class="runs" [style.order]="ord('stats')">
                    @for (s of d.entrants; track s.id; let i = $index) {
                      <div class="card" [class.b]="i === 1">
                        <h3>{{ s.name }}</h3>
                        @for (r of runsOf(v, s.id); track $index) {
                          <div class="run">
                            <b>{{ raceTime(r.timeMs + r.penaltyMs) }}</b>
                            <span class="muted small">
                              {{ raceTime(r.timeMs) }} + {{ raceTime(r.penaltyMs) }} ({{
                                'match.deaths' | t: { n: r.deaths }
                              }}) · {{ r.points }} {{ 'match.points' | t }}
                              @if (!r.finished) {
                                · <span class="lost">{{ 'match.notFinished' | t }}</span>
                              }
                            </span>
                          </div>
                        } @empty {
                          <span class="muted small">–</span>
                        }
                      </div>
                    }
                  </div>
                }
                @if (v.players.length && !ffa()) {
                  <section class="stats" [style.order]="ord('stats')">
                    <div class="lc-head">
                      <h2>
                        {{
                          (v.game?.live
                            ? 'match.statsDone'
                            : v.game
                              ? 'match.statsTitle'
                              : 'match.statsSeries'
                          ) | t
                        }}
                      </h2>
                      <button
                        type="button"
                        class="link small"
                        (click)="guides.open('match', 'mvp')"
                      >
                        {{ 'match.whatMvp' | t }}
                      </button>
                    </div>
                    @for (s of d.entrants; track s.id; let i = $index) {
                      <div class="card players" [class.b]="i === 1">
                        <na-player-stats
                          [rows]="rows(v, s.id)"
                          [race]="race()"
                          [share]="showShare()"
                          [udt]="udt()"
                          [empty]="
                            v.game?.live && liveRace()?.runner === s.id
                              ? 'match.statsRunning'
                              : 'match.noStats'
                          "
                        />
                      </div>
                    }
                  </section>
                }
                @if (!ffa() && (chart() || compareRows().length || raceCompare())) {
                  <div
                    class="grid2"
                    [class.one]="!chart() || (!compareRows().length && !raceCompare())"
                    [style.order]="ord('chart')"
                  >
                    @if (chart(); as c) {
                      <div class="card">
                        <div class="lc-head">
                          <h3>{{ c.title | t }}</h3>
                          <span class="muted small">{{ c.hint }}</span>
                        </div>
                        <app-momentum-chart
                          [samples]="c.samples"
                          [race]="c.race"
                          [duration]="c.duration"
                          [now]="c.now"
                          [label]="c.title | t"
                          [seekable]="seekable()"
                          (pick)="seekMap($event)"
                        />
                      </div>
                    }
                    @if (compareRows().length) {
                      <div class="card">
                        <div class="lc-head">
                          <h3>{{ (v.game?.live ? 'live.dmgItems' : 'match.compare') | t }}</h3>
                        </div>
                        <app-damage-items [rows]="compareRows()" />
                      </div>
                    } @else if (raceCompare(); as rc) {
                      <div class="card">
                        <div class="lc-head">
                          <h3>{{ 'live.compare' | t: { t: rc.at } }}</h3>
                        </div>
                        <app-damage-items [rows]="rc.rows" />
                        <p class="muted small">{{ 'live.compareHint' | t }}</p>
                      </div>
                    }
                  </div>
                }
                @if (v.game && v.players.length && !ffa()) {
                  <app-trait-log
                    [style.order]="ord('traits')"
                    [players]="v.players"
                    [sideA]="d.entrants[0]!.id"
                    [race]="race()"
                    [hint]="false"
                    [duration]="v.game.durationSec ?? 0"
                    [seekable]="seekable()"
                    (pick)="seekMap($event.sec, $event.run)"
                  />
                }
              }
            </div>

            <div class="mc-rail">
              @if (mode() === 'live' && !race() && !ffa()) {
                @if (liveState(); as st) {
                  <section class="plive" [style.order]="ord('players')">
                    <div class="lc-head">
                      <h2>{{ 'match.players' | t }}</h2>
                      @if (delayed(); as n) {
                        <span class="delay" [title]="'live.delayHint' | t">{{
                          'live.delayed' | t: { n }
                        }}</span>
                      }
                    </div>
                    <app-live-board [players]="st.players" [sides]="liveSides()" [bots]="!udt()" />
                  </section>
                }
              }
              @if (mode() !== 'pre' && current(); as v) {
                @if (sections().length) {
                  <app-kill-feed
                    [style.order]="ord('feed')"
                    [sections]="sections()"
                    [palette]="palette()"
                    [sideA]="d.entrants[0]!.id"
                    [live]="!!v.game?.live"
                    [title]="v.game?.live ? 'feed.title' : 'feed.titleDone'"
                    [thoughts]="fewBots()"
                    [seekable]="seekable()"
                    (pick)="seekMap($event.sec, sectionRun($event.section))"
                  />
                }
              }
              @if (!ffa()) {
                @if (bets()?.state === 'open') {
                  <app-bet-panel
                    class="half"
                    [style.order]="ord('bets')"
                    [tournament]="t"
                    [matchId]="d.matchId"
                  />
                } @else if (bets(); as b) {
                  <section class="card" [style.order]="ord('bets')">
                    <div class="lc-head">
                      <h2>{{ 'bets.title' | t }}</h2>
                      <span class="muted small">{{
                        (b.state === 'settled' ? 'match.betsSettled' : 'match.betsClosed') | t
                      }}</span>
                    </div>
                    @if (b.bettors) {
                      <app-bet-columns [match]="b" [names]="names()" />
                    } @else {
                      <p class="muted small">{{ 'bets.noBets' | t }}</p>
                    }
                  </section>
                }
              }
              @if (connect(); as c) {
                <!-- decision 365: the server that plays this match (extra servers too) -->
                <na-connect-box
                  class="card"
                  [style.order]="ord('connect')"
                  [address]="c.address"
                  [server]="c.server"
                />
              }
              @if (pathMode(); as pm) {
                <na-match-path
                  [class.half]="mode() === 'pre' && (mapPool().length > 0 || lineups().length > 0)"
                  [style.order]="ord('path')"
                  [tournament]="t"
                  [matchId]="d.matchId"
                  [mode]="pm"
                />
              }
            </div>
          </div>
        </div>
        @if (mode() !== 'pre' && !ffa()) {
          <na-live-bar
            [target]="boardEl()"
            [matchId]="barLabel()"
            [sides]="barSides()"
            [race]="race()"
            [live]="mode() === 'live'"
            [badge]="mode() === 'live' ? 'live.badge' : 'match.state.' + state()"
            [upLabel]="mode() === 'live' ? 'tp.bar.up' : 'match.toTop'"
            [clock]="mode() === 'live' ? clock() : null"
          />
        }
      }
    }
  `,
  styles: `
    .mc-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 14px;
      margin: 4px 0 14px;
    }
    .kick {
      flex: 1 1 auto;
      font: 700 var(--fs-xs) var(--font-display);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--accent);
    }
    .dt .kick {
      color: var(--udt);
    }
    .chall .kick {
      color: var(--chall);
    }
    .kick .sep {
      color: var(--muted);
      margin: 0 2px;
    }
    .srv {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--text-2);
    }
    .srv::before {
      content: '';
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--live);
    }
    .outcome {
      margin: -6px 0 14px;
    }
    /* One column (Mario 03.12., decision 425): every block the full width, small pairs side by side. */
    .mc-flow {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
      align-items: start;
      container-type: inline-size;
    }
    .mc-grid,
    .mc-main,
    .mc-rail {
      display: contents;
    }
    .mc-main > *,
    .mc-rail > * {
      grid-column: 1 / -1;
      margin: 0;
      min-width: 0;
    }
    .mc-main > .half,
    .mc-rail > .half {
      grid-column: auto;
    }
    @container (max-width: 760px) {
      .mc-main > .half,
      .mc-rail > .half {
        grid-column: 1 / -1;
      }
    }
    h2 {
      margin: 0;
    }
    .lc-head {
      margin-bottom: 10px;
    }
    .plive app-live-board {
      margin-bottom: -10px;
    }
    .lmap-ph {
      min-height: 240px;
    }
    .stats {
      display: grid;
      gap: 10px;
    }
    .stats .lc-head {
      margin: 0;
    }
    .players,
    .runs > .card {
      margin: 0;
      box-shadow: inset 0 3px 0 var(--side-a);
    }
    .players.b,
    .runs > .card.b {
      box-shadow: inset 0 3px 0 var(--side-b);
    }
    .runs {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .run {
      display: flex;
      flex-direction: column;
      margin-bottom: 4px;
    }
    .lost {
      color: var(--danger);
    }
    .grid2 {
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
      gap: 16px;
    }
    .grid2 > .card {
      margin: 0;
    }
    .grid2.one {
      grid-template-columns: minmax(0, 1fr);
    }
    .lineups {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-top: 10px;
    }
    .lineups ul {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 6px;
    }
    .lineups li:not(.kpi) {
      padding: 6px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      box-shadow: inset 3px 0 0 var(--side-a);
    }
    .lineups .b li:not(.kpi) {
      box-shadow: inset 3px 0 0 var(--side-b);
    }
    .pool {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 10px;
    }
    .pool span {
      padding: 4px 10px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--line);
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .delay {
      font-size: var(--fs-xs);
      color: var(--neuro-text);
      border: 1px solid color-mix(in srgb, var(--neuro) 40%, transparent);
      border-radius: var(--radius-pill);
      padding: 1px 10px;
    }
    @container (max-width: 560px) {
      .grid2,
      .runs,
      .lineups {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class MatchPage {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  readonly id = input.required<string>();
  readonly matchId = input.required<string>();
  protected readonly t = signal<TournamentDetail | null>(null);
  /** Live map (decision 341) switched on. */
  protected readonly spectate = computed(() => !!this.auth.config().spectate?.enabled);
  private readonly auth = inject(Auth);
  protected readonly d = signal<MatchDetailView | null>(null);
  protected readonly bets = signal<BetMatchView | null>(null);
  protected readonly tab = signal<string>('');
  protected readonly raceTime = (ms: number) => raceTime(ms);

  protected readonly race = computed(() => this.t()?.settings.game.adapter === MH_ADAPTER);
  /** Neuro Brawl (decision 399): a free for all of every entrant. */
  protected readonly ffa = computed(() => !!this.d()?.field?.length);
  protected readonly palette = computed<ReadonlyMap<string, string> | null>(() => {
    const f = this.d()?.field;
    return f?.length ? new Map(f.map((e, i) => [e.id, brawlColor(i)])) : null;
  });
  private readonly brawlRules = computed(
    () =>
      (this.t()?.settings.game.rules ?? {}) as { lastManStanding?: boolean; fragLimit?: number },
  );
  protected readonly brawlMode = computed(() =>
    this.brawlRules().lastManStanding ? ('lms' as const) : ('dm' as const),
  );
  protected readonly brawlLimit = computed(() => this.brawlRules().fragLimit ?? 0);
  protected readonly brawlTarget = computed(() => 40);
  /** Share of the side only matters with more than one player per side. */
  protected readonly showShare = computed(
    () => this.race() || (this.t()?.settings.teamSize ?? 1) > 1,
  );
  protected readonly names = computed(() =>
    Object.fromEntries((this.d()?.entrants ?? []).map((s) => [s.id, s.name])),
  );
  protected readonly state = computed(() => {
    const d = this.d();
    if (!d) return 'waiting';
    if (d.status === 'completed') return 'done';
    if (d.games.some((g) => g.live)) return 'live';
    return d.status === 'ready' ? 'ready' : 'waiting';
  });

  /** The numbers about both sides (decision 424): rating, form, season, head to head. */
  protected readonly preview = signal<MatchPreview | null>(null);
  private previewKey = '';
  protected readonly guides = inject(Guides);
  private readonly board = viewChild('board', { read: ElementRef<HTMLElement> });
  protected readonly boardEl = computed(() => this.board()?.nativeElement ?? null);

  /** pre: no game yet; live: the game (run) shown is on; done: a finished game or the series. */
  protected readonly mode = computed<'pre' | 'live' | 'done'>(() => {
    const d = this.d();
    const v = this.current();
    const played = d?.games.some((g) => g.live || g.winnerId || g.players.length || g.runs?.length);
    if (!v || !played) return 'pre';
    return v.game?.live ? 'live' : 'done';
  });
  /** The colour of the kicker: Dream Team violet, challenges orange (decision 337). */
  protected readonly world = computed(() =>
    this.t()?.challenge ? 'chall' : this.udt() ? 'dt' : '',
  );
  /** After the tournament's name: bracket side, round or stage, best of (decision 424). */
  protected readonly kicker = computed<string[]>(() => {
    const t = this.t();
    const d = this.d();
    const b = t?.projection?.bracket;
    if (!t || !d) return [];
    const out: string[] = [];
    if (b) {
      const side = sideLabel(b, d.matchId);
      if (side) out.push(this.i18n.t(side));
      // The round, numbered where it has several matches - no technical id (decision 432).
      const name = matchLabel(b, d.matchId, (k, p) => this.i18n.t(k, p));
      if (name) out.push(name);
    }
    if (d.bestOf > 1) out.push(`Bo${d.bestOf}`);
    return out;
  });
  protected readonly badgeClass = computed(
    () => ({ live: 'running', done: 'finished', ready: 'seeded', waiting: '' })[this.state()] ?? '',
  );
  protected readonly serverName = computed(() => this.connect()?.server ?? null);
  protected readonly heading = computed(() => {
    const d = this.d();
    if (!d) return '';
    if (this.ffa()) return this.t()?.name ?? d.matchId;
    return d.entrants.map((e) => e.name).join(' – ') || d.matchId;
  });

  /** The middle of the scoreboard: start, live score with clock, or the result. */
  protected readonly middle = computed<BoardMiddle>(() => {
    const d = this.d()!;
    const mode = this.mode();
    const [a, b] = [d.entrants[0]?.id ?? '', d.entrants[1]?.id ?? ''];
    const series = d.bestOf > 1 || this.race();
    const wins = [d.wins[a] ?? 0, d.wins[b] ?? 0] as const;
    const over = series ? this.i18n.t('match.seriesScore', { a: wins[0], b: wins[1] }) : undefined;
    if (mode === 'pre') {
      const t = this.t();
      const notYet = t && ['draft', 'registration', 'seeded', 'checkIn'].includes(t.phase);
      const big =
        notYet && t.scheduledAt
          ? this.i18n.when(t.scheduledAt, 'time')
          : this.i18n.t(d.status === 'ready' ? 'match.state.ready' : 'match.state.waiting');
      const map = d.games.at(-1)?.map;
      const tags = [
        notYet && t.scheduledAt ? this.i18n.when(t.scheduledAt, 'dayLong') : '',
        map ? this.i18n.t('match.mapChosen', { map }) : '',
        d.bestOf > 1 ? this.i18n.t('match.bestOf', { n: d.bestOf }) : '',
      ].filter(Boolean);
      return { mode, score: null, big, tags };
    }
    const g = this.current()?.game;
    if (mode === 'live') {
      const ls = this.liveScore();
      const r = this.liveRace();
      if (this.race())
        return {
          mode,
          score: wins,
          over: this.i18n.t('match.runsWon'),
          clock: r ? raceTime(r.timeMs, false) : null,
          tags: r
            ? [this.i18n.t('live.runOf', { n: r.run, team: this.names()[r.runner] ?? '?' })]
            : [],
        };
      return {
        mode,
        score: ls ?? [g?.scores?.[a] ?? 0, g?.scores?.[b] ?? 0],
        ...(over ? { over } : {}),
        clock: this.clock(),
        tags: [d.bestOf > 1 || !g?.map ? '' : g.map, ...this.limitList()].filter(Boolean),
      };
    }
    // Decided (or between the games of a series): a game's score, else the series.
    if (g && !series && g.scores)
      return {
        mode,
        score: [g.scores[a] ?? 0, g.scores[b] ?? 0],
        over: this.i18n.t(d.status === 'completed' ? 'match.final' : 'match.game', { n: g.game }),
        tags: [
          g.map ?? '',
          g.endReason ? this.i18n.t(`match.end.${g.endReason}`) : '',
          g.durationSec ? playTime(g.durationSec) : '',
        ].filter(Boolean),
      };
    return {
      mode,
      score: wins,
      over: this.i18n.t(this.race() ? 'match.runsWon' : 'match.series'),
      tags: [
        d.status === 'completed'
          ? this.i18n.t('match.afterGames', { n: d.games.length })
          : this.i18n.t(`match.state.${this.state()}`),
      ],
    };
  });

  /** A tile per game of a series (decision 424): map and score, the open games of a best of. */
  protected readonly boardTabs = computed<Choice[]>(() => {
    const d = this.d();
    if (!d) return [];
    const [a, b] = [d.entrants[0]?.id ?? '', d.entrants[1]?.id ?? ''];
    const out: Choice[] = this.views().map((v) => {
      const g = v.game;
      if (!g)
        return {
          value: v.key,
          label: 'match.total',
          sub: this.i18n.t('match.allGames'),
          score: `${d.wins[a] ?? 0} : ${d.wins[b] ?? 0}`,
        };
      const live = g.live ? this.liveScore() : null;
      const sc = live ?? (g.scores && !this.race() ? [g.scores[a] ?? 0, g.scores[b] ?? 0] : null);
      return {
        value: v.key,
        label: 'match.game',
        params: { n: g.game },
        live: !!g.live,
        sub: g.map ?? this.i18n.t('match.open'),
        ...(sc ? { score: `${sc[0]} : ${sc[1]}` } : {}),
      };
    });
    if (d.status !== 'completed' && d.bestOf > 1 && !this.race())
      for (let n = d.games.length + 1; n <= d.bestOf; n++)
        out.push({
          value: `g${n}`,
          label: 'match.game',
          params: { n },
          sub: this.i18n.t('match.open'),
          disabled: true,
        });
    return out;
  });

  /** Before the match: both sides compared (decision 424). */
  protected readonly duelRows = computed<CompareRow[]>(() => {
    const d = this.d();
    const p = this.preview();
    if (!d || !p || d.entrants.length < 2) return [];
    const [x, y] = d.entrants.map((e) => p.sides.find((s) => s.entrantId === e.id));
    if (!x || !y) return [];
    const rows: CompareRow[] = [];
    const num = (n: number | null, digits = 1) =>
      n === null ? '–' : n.toLocaleString(this.i18n.locale(), { maximumFractionDigits: digits });
    const pct = (won: number, all: number) => (all ? Math.round((won / all) * 100) : null);
    if (x.team || y.team) {
      if (x.team?.value || y.team?.value)
        rows.push({
          label: 'match.cmp.value',
          a: num(x.team?.value ?? null, 0),
          b: num(y.team?.value ?? null, 0),
          va: x.team?.value ?? 0,
          vb: y.team?.value ?? 0,
        });
      if (x.team?.cups || y.team?.cups)
        rows.push({
          label: 'match.cmp.cupPoints',
          a: x.team?.cups?.points ?? 0,
          b: y.team?.cups?.points ?? 0,
        });
    } else if (x.rating !== null || y.rating !== null)
      rows.push({
        label: 'match.rating',
        a: x.rating ?? '–',
        b: y.rating ?? '–',
        va: x.rating ?? 0,
        vb: y.rating ?? 0,
      });
    const wa = pct(x.matchesWon, x.matches);
    const wb = pct(y.matchesWon, y.matches);
    if (x.matches || y.matches)
      rows.push({
        label: 'match.cmp.winRate',
        a: wa === null ? '–' : `${wa} %`,
        b: wb === null ? '–' : `${wb} %`,
        va: wa ?? 0,
        vb: wb ?? 0,
      });
    if (x.fragsPerGame !== null || y.fragsPerGame !== null)
      rows.push({
        label: 'match.cmp.frags',
        a: num(x.fragsPerGame),
        b: num(y.fragsPerGame),
        va: x.fragsPerGame ?? 0,
        vb: y.fragsPerGame ?? 0,
      });
    if (x.kd !== null || y.kd !== null)
      rows.push({
        label: 'match.cmp.kd',
        a: num(x.kd, 2),
        b: num(y.kd, 2),
        va: x.kd ?? 0,
        vb: y.kd ?? 0,
      });
    if (x.headshotsPerGame !== null || y.headshotsPerGame !== null)
      rows.push({
        label: 'match.cmp.headshots',
        a: num(x.headshotsPerGame),
        b: num(y.headshotsPerGame),
        va: x.headshotsPerGame ?? 0,
        vb: y.headshotsPerGame ?? 0,
      });
    const h = p.h2h;
    if (h?.matches)
      rows.push({
        label: 'match.cmp.h2h',
        a: h.wins[d.entrants[0]!.id] ?? 0,
        b: h.wins[d.entrants[1]!.id] ?? 0,
      });
    if (!rows.length && x.skill !== undefined && y.skill !== undefined)
      rows.push({
        label: 'match.cmp.skill',
        a: SKILL_NAMES[x.skill] ?? x.skill,
        b: SKILL_NAMES[y.skill] ?? y.skill,
        va: x.skill + 1,
        vb: y.skill + 1,
      });
    return rows;
  });
  /** Dream Team before the match: the bots of both sides. */
  protected readonly lineups = computed(() =>
    (this.d()?.entrants ?? [])
      .filter((e) => e.bots.length)
      .map((e) => ({ id: e.id, name: e.name, bots: e.bots })),
  );
  protected readonly mapPool = computed(
    () => ((this.t()?.settings.game.rules ?? {}) as { mapPool?: string[] }).mapPool ?? [],
  );
  /** After a game: the players and feed of what the tab shows (one game or the series). */
  protected readonly factPlayers = computed(() =>
    (this.current()?.players ?? []).filter((p) => p.kills + p.deaths > 0),
  );
  protected readonly factFeed = computed(() => {
    const g = this.current()?.game;
    const reps = g ? this.gameReplays(g.game) : this.replays();
    return reps.flatMap((r) => r.feed);
  });
  /** Both sides compared: live damage and items, afterwards frags and headshots too. */
  protected readonly compareRows = computed<CompareRow[]>(() => {
    const tt = this.totals();
    const d = this.d();
    if (!tt || !d) return [];
    const rows: CompareRow[] = [];
    const v = this.current();
    if (v && !v.game?.live && v.players.length) {
      const sum = (id: string, f: (p: MatchPlayerView) => number) =>
        v.players.filter((p) => p.entrantId === id).reduce((n, p) => n + f(p), 0);
      const [a, b] = [d.entrants[0]!.id, d.entrants[1]!.id];
      const frags = (p: MatchPlayerView) => p.kills - p.suicides - p.teamKills;
      rows.push({ label: 'match.cmp.fragsTotal', a: sum(a, frags), b: sum(b, frags) });
      rows.push({
        label: 'match.cmp.hsTotal',
        a: sum(a, (p) => p.headshots),
        b: sum(b, (p) => p.headshots),
      });
    }
    rows.push(
      { label: 'live.damage', a: tt.a.damage, b: tt.b.damage },
      { label: 'live.item.amp', a: tt.a.items.amp, b: tt.b.items.amp },
      { label: 'live.item.belt', a: tt.a.items.belt, b: tt.b.items.belt },
      { label: 'live.item.armor', a: tt.a.items.armor, b: tt.b.items.armor },
      { label: 'live.item.keg', a: tt.a.items.keg, b: tt.b.items.keg },
    );
    return rows;
  });
  /** Bracket path (decision 424): before the match where open places come from, afterwards what is next. */
  protected readonly pathMode = computed<'from' | 'next' | null>(() => {
    const t = this.t();
    const d = this.d();
    const b = t?.projection?.bracket;
    if (!b || !d || this.ffa() || b.definition.format === 'fixtures') return null;
    if (d.status === 'completed') return 'next';
    if (this.mode() === 'pre' && b.byId[d.matchId]?.sources.some((s) => s.kind !== 'slot'))
      return 'from';
    return null;
  });
  /** The bar names the round (or the best of) instead of the match id. */
  protected readonly barLabel = computed(() => this.kicker().at(-2) ?? this.kicker().at(-1) ?? '');
  /** The slim bar under the header (na-live-bar) once the scoreboard scrolled away. */
  protected readonly barSides = computed<MiniSide[]>(() => {
    const m = this.middle();
    const d = this.d();
    if (!d || !m.score) return [];
    return d.entrants
      .slice(0, 2)
      .map((e, i) => ({ id: e.id, name: e.name, score: String(m.score![i]) }));
  });

  /** Order of the blocks in the one column of the page (decisions 424, 425). */
  protected ord(key: string): number {
    const order: Record<string, Record<string, number>> = {
      pre: { duel: 2, bets: 3, maps: 4, path: 5, connect: 6 },
      live: { map: 2, players: 3, feed: 4, chart: 5, stats: 6, traits: 7, bets: 8, connect: 9 },
      done: {
        facts: 1,
        map: 2,
        feed: 3,
        stats: 4,
        chart: 5,
        traits: 6,
        bets: 7,
        path: 8,
        connect: 9,
      },
    };
    return order[this.mode()]?.[key] ?? 10;
  }

  protected readonly views = computed<View[]>(() => {
    const d = this.d();
    if (!d || !d.games.length) return [];
    const games: View[] = d.games.map((g) => ({
      key: `g${g.game}`,
      game: g,
      players: g.players,
      runs: g.runs ?? [],
    }));
    if (d.games.length < 2) return games;
    return [
      {
        key: 'total',
        players: mergePlayers(d.games.flatMap((g) => g.players)),
        runs: d.games.flatMap((g) => g.runs ?? []),
      },
      ...games,
    ];
  });
  protected readonly current = computed(
    () => this.views().find((v) => v.key === this.tab()) ?? this.views()[0] ?? null,
  );

  private readonly title = inject(PageTitle);
  private readonly loading = inject(Loading);
  /** Dream Team tournament: bot names lead to their Dream Team page. */
  protected readonly udt = computed(() => this.t()?.kind === 'udt');
  protected readonly botRoute = botRoute;
  private readonly stream = inject(TournamentStream);
  /** Kills of the game in progress (live only). */
  protected readonly feed = signal<KillFeedEntry[]>([]);

  /** Telemetry of a match: from the stream, else from the detail (parallel matches: per match). */
  private liveOf(matchId: string | undefined): LiveInfo | null {
    if (!matchId) return null;
    const t = this.t();
    return (
      this.stream.lives()[matchId] ??
      t?.lives?.find((l) => l.matchId === matchId) ??
      (t?.live?.matchId === matchId ? t.live : null)
    );
  }
  /** Frags of the game in progress (telemetry). */
  protected readonly liveScore = computed(() => {
    const l = this.liveOf(this.d()?.matchId);
    const d = this.d();
    if (!l || !d || l.matchId !== d.matchId || !l.scores) return null;
    return [l.scores[d.entrants[0]!.id] ?? 0, l.scores[d.entrants[1]!.id] ?? 0] as const;
  });

  protected gameFeed(game: number): KillFeedEntry[] {
    return this.feed().filter((e) => e.game === game);
  }

  /** Live state and timeline when the page opened during a game (then the stream). */
  protected readonly snapshot = signal<LiveSnapshot | null>(null);
  /** Stored replays of the match's finished games (runs). */
  protected readonly replays = signal<ReplayView[]>([]);
  private replayKey = '';
  private liveKey = '';
  /** Monster Hunt: points of the run in progress from the telemetry, `[sec, points, deaths]`. */
  private readonly racePts = signal<number[][]>([]);

  /**
   * Where to connect for this match (decision 365): while it is called or played, on the server
   * that plays it (an extra server of parallel matches, else the tournament's), for whoever may
   * join the tournament's servers.
   */
  protected readonly connect = computed(() => {
    const t = this.t();
    const d = this.d();
    if (!t?.me.hasAccess || !d) return null;
    const cm = t.projection?.liveMatches?.[d.matchId];
    if (!cm) return null;
    if (!cm.server)
      return t.connectAddress ? { address: t.connectAddress, server: t.serverName } : null;
    const lane = t.lanes?.find((l) => l.agentId === cm.server);
    return lane?.connectAddress ? { address: lane.connectAddress, server: lane.name } : null;
  });

  /** The game of the open tab while it is played. */
  private readonly liveGame = computed(() => {
    const g = this.current()?.game;
    return g?.live ? g : null;
  });
  /** Monster Hunt: the finished run's objectives with their split times (decision 340). */
  protected readonly firstSplits = computed(() => {
    const g = this.liveGame();
    const lr = this.liveRace();
    if (!g || !lr) return [];
    return this.gameReplays(g.game).find((r) => r.run && r.run !== lr.run)?.objectives ?? [];
  });
  /** Monster Hunt: the season record of the map being run (decision 340). */
  protected readonly raceRecord = computed(() => {
    const map = this.liveGame()?.map?.toLowerCase();
    const r = map ? this.d()?.records?.find((x) => x.map.toLowerCase() === map) : undefined;
    return r ? { finalMs: r.finalMs, team: r.team } : null;
  });
  /** Monster Hunt: the run on the server (telemetry). */
  protected readonly liveRace = computed(() => {
    const l = this.liveOf(this.d()?.matchId);
    const d = this.d();
    return l?.race && d && l.matchId === d.matchId ? l.race : null;
  });
  /** Players of the game in progress (mod 0.16.0), newest of stream and snapshot. */
  protected readonly liveState = computed(() => {
    const g = this.liveGame();
    const d = this.d();
    if (!g || !d) return null;
    const a = this.stream.states()[d.matchId] ?? null;
    const b = this.snapshot()?.state ?? null;
    const s = !a ? b : !b ? a : a.at >= b.at ? a : b;
    if (!s || s.matchId !== d.matchId || s.game !== g.game) return null;
    const r = this.liveRace();
    if (this.race() && r && s.run !== r.run) return null;
    return s;
  });
  protected readonly liveSides = computed<LiveSide[]>(() => {
    const d = this.d();
    if (!d) return [];
    const all = d.entrants.map((e, index) => ({ id: e.id, name: e.name, index }));
    if (!this.race()) return all;
    const r = this.liveRace();
    return r ? all.filter((e) => e.id === r.runner) : [];
  });
  /**
   * Live map (decisions 415, 417): the feed of the game being played (Monster Hunt: of the run
   * being played) and the replays of the game shown; the page's feed, chart and trait episodes
   * show their moment on the map after the game.
   */
  protected readonly mapFeed = computed(() => {
    const g = this.liveGame();
    if (!g) return [];
    const run = this.liveRace()?.run;
    return this.gameFeed(g.game).filter((e) => !run || (e.run ?? 1) === run);
  });
  protected readonly mapReplays = computed(() => {
    const g = this.current()?.game;
    return g && !g.live ? this.gameReplays(g.game) : [];
  });
  protected readonly mapSeek = signal<{ sec: number; run?: number; n: number } | null>(null);
  protected readonly seekable = computed(() => !!this.spectate() && !this.current()?.game?.live);
  protected seekMap(sec: number, run?: number): void {
    this.mapSeek.set({ sec: Math.max(0, sec - 2), ...(run ? { run } : {}), n: Date.now() });
  }
  protected sectionRun(key: string): number | undefined {
    return key.startsWith('r') ? Number(key.slice(1)) || undefined : undefined;
  }

  /** Bot thoughts show by default with a few bots (more would fill the feed). */
  protected readonly fewBots = computed(() => {
    const g = this.current()?.game;
    const players = g?.live
      ? (this.liveState()?.players ?? [])
      : (this.gameReplays(g?.game ?? 0)[0]?.players ?? []);
    return players.filter((p) => p.bot).length <= 4;
  });
  /** The state is held back while a human plays (setting). */
  protected readonly delayed = computed(() =>
    this.liveState()?.humans ? (this.snapshot()?.delaySec ?? 0) : 0,
  );
  /**
   * Seconds of the game so far: the state's time plus its delay (it is that old), or the last
   * kill (kills are live), whichever is later.
   */
  private readonly nowSec = computed(() => {
    const s = this.liveState();
    const g = this.liveGame();
    if (!s || !g) return null;
    let sec = s.sec + this.delayed();
    for (const e of this.feed())
      if (e.game === g.game && e.sec !== undefined && (e.kind ?? 'kill') === 'kill')
        sec = Math.max(sec, e.sec);
    return sec;
  });
  protected readonly clock = computed(() => {
    const n = this.nowSec();
    return n === null ? null : mmss(n);
  });
  private readonly rules = computed(() => {
    const r = (this.t()?.settings.game.rules ?? {}) as {
      fragLimit?: number;
      timeLimitMin?: number;
    };
    // Missing values are the rules' defaults (20 frags, 10 minutes; 0 = none).
    return { frags: r.fragLimit ?? 20, timeSec: (r.timeLimitMin ?? 10) * 60 };
  });
  /** Frag and time limit, each its own tag (decision 425). */
  protected readonly limitList = computed(() => {
    const r = this.rules();
    const parts: string[] = [];
    if (r.frags) parts.push(this.i18n.t('live.fragLimit', { n: r.frags }));
    if (r.timeSec) parts.push(this.i18n.t('live.timeLimit', { t: mmss(r.timeSec) }));
    return parts;
  });

  private gameReplays(game: number): ReplayView[] {
    return this.replays().filter((r) => r.game === game);
  }

  /** Momentum: frag difference (deathmatch) or the runs' points (Monster Hunt). */
  protected readonly chart = computed(() => {
    const d = this.d();
    const g = this.current()?.game;
    if (!d || !g) return null;
    const a = d.entrants[0]!.id;
    const b = d.entrants[1]!.id;
    const reps = this.gameReplays(g.game);
    if (this.race()) {
      const lr = g.live ? this.liveRace() : null;
      const lines: RaceLine[] = [];
      for (const r of reps)
        if (r.run && r.run !== lr?.run && r.samples.length)
          lines.push({ samples: r.samples, side: r.sides[0] === a ? 'a' : 'b', dashed: true });
      if (lr) {
        const tl = this.snapshot()?.timeline;
        const base =
          tl && tl.matchId === d.matchId && tl.game === g.game && tl.run === lr.run
            ? tl.samples
            : [];
        const last = base.at(-1)?.[0] ?? -1;
        lines.push({
          samples: [...base, ...this.racePts().filter((p) => (p[0] ?? 0) > last)],
          side: lr.runner === a ? 'a' : 'b',
        });
      } else if (lines.length > 1) lines[lines.length - 1] = { ...lines.at(-1)!, dashed: false };
      if (!lines.some((l) => l.samples.length)) return null;
      const end = Math.max(...lines.map((l) => l.samples.at(-1)?.[0] ?? 0));
      return {
        title: 'live.racePoints',
        hint: this.i18n.t('live.raceHint'),
        samples: [] as number[][],
        race: lines,
        duration: Math.max(120, Math.round(end * 1.08)),
        now: lr ? lr.timeMs / 1000 : null,
      };
    }
    let samples: number[][];
    let now: number | null = null;
    if (g.live) {
      const tl = this.snapshot()?.timeline;
      const flip = tl?.sides[0] === b;
      const base =
        tl && tl.matchId === d.matchId && tl.game === g.game
          ? tl.samples.map((x) => [x[0] ?? 0, x[flip ? 2 : 1] ?? 0, x[flip ? 1 : 2] ?? 0])
          : [];
      samples = withKills(base, this.gameFeed(g.game), a, b);
      now = this.nowSec() ?? samples.at(-1)?.[0] ?? null;
    } else {
      const rep = reps[0];
      if (!rep) return null;
      const flip = rep.sides[0] === b;
      samples = rep.samples.map((x) => [x[0] ?? 0, x[flip ? 2 : 1] ?? 0, x[flip ? 1 : 2] ?? 0]);
    }
    if (!samples.length) return null;
    const end = samples.at(-1)![0] ?? 0;
    return {
      title: 'live.momentum',
      hint: this.i18n.t('live.momentumHint', { name: d.entrants[0]!.name }),
      samples,
      race: null,
      duration: g.live ? Math.max(this.rules().timeSec, (now ?? end) + 60) : Math.max(60, end),
      now,
    };
  });

  /** Damage and items per side: live from the state, afterwards from the statistics. */
  protected readonly totals = computed<{ a: SideTotals; b: SideTotals } | null>(() => {
    const d = this.d();
    const g = this.current()?.game;
    if (!d || !g || this.race()) return null;
    const [a, b] = [d.entrants[0]!.id, d.entrants[1]!.id];
    if (g.live) {
      const s = this.liveState();
      return s ? { a: sideSum(s.players, a), b: sideSum(s.players, b) } : null;
    }
    const stats = g.players.filter((p) => p.damageDealt !== undefined);
    if (stats.length) return { a: statSum(stats, a), b: statSum(stats, b) };
    const rep = this.gameReplays(g.game)[0];
    return rep?.players.length ? { a: sideSum(rep.players, a), b: sideSum(rep.players, b) } : null;
  });

  /** Monster Hunt: the finished run at the same time against the run on the server. */
  protected readonly raceCompare = computed<{ at: string; rows: CompareRow[] } | null>(() => {
    const d = this.d();
    const g = this.liveGame();
    const lr = this.liveRace();
    if (!this.race() || !d || !g || !lr) return null;
    const first = this.gameReplays(g.game).find((r) => r.run && r.run !== lr.run);
    if (!first?.samples.length) return null;
    const now = lr.timeMs / 1000;
    let then = first.samples[0]!;
    for (const x of first.samples) {
      if ((x[0] ?? 0) > now) break;
      then = x;
    }
    // left: side a's run, right: side b's run
    const firstIsA = first.sides[0] === d.entrants[0]!.id;
    const pair = (x: number, y: number) => (firstIsA ? { a: x, b: y } : { a: y, b: x });
    const rows: CompareRow[] = [
      { label: 'match.points', ...pair(then[1] ?? 0, lr.points) },
      { label: 'match.deathsShort', ...pair(then[2] ?? 0, lr.deaths) },
    ];
    return { at: raceTime(lr.timeMs, false), rows };
  });

  /** Feed: the game in progress, its runs (Monster Hunt), or the stored feed afterwards. */
  protected readonly sections = computed<FeedSection[]>(() => {
    const d = this.d();
    const v = this.current();
    const g = v?.game;
    if (!d || !g) return [];
    const reps = this.gameReplays(g.game);
    const byAt = (l: KillFeedEntry[]) => [...l].sort((x, y) => x.at - y.at);
    const side = (id: string | undefined) =>
      id === d.entrants[0]!.id ? 'a' : id === d.entrants[1]!.id ? 'b' : null;
    const name = (id: string | undefined) => (id ? (this.names()[id] ?? '?') : '?');
    if (this.race()) {
      const lr = g.live ? this.liveRace() : null;
      const out: FeedSection[] = [];
      for (const n of [2, 1]) {
        const rep = reps.find((r) => r.run === n);
        const live = lr?.run === n;
        const entries =
          live || !rep ? byAt(this.gameFeed(g.game).filter((e) => (e.run ?? 1) === n)) : rep.feed;
        if (!entries.length && !live) continue;
        const team = live ? lr.runner : (rep?.sides[0] ?? v.runs[n - 1]?.entrantId);
        out.push({
          key: `r${n}`,
          title: this.i18n.t('live.runOf', { n, team: name(team) }),
          side: side(team),
          sub: live ? this.i18n.t('match.live') : this.i18n.t('feed.count', { n: entries.length }),
          entries,
          open: live,
        });
      }
      return out;
    }
    if (g.live) return [{ key: 'g', entries: byAt(this.gameFeed(g.game)), open: true }];
    const rep = reps[0];
    if (!rep?.feed.length) return [];
    return [
      {
        key: 'all',
        title: this.i18n.t('feed.whole'),
        sub: this.i18n.t('feed.count', { n: rep.feed.length }),
        entries: rep.feed,
        open: true,
      },
    ];
  });

  constructor() {
    effect(() => this.title.set(this.d() ? `${this.heading()} · ${this.t()?.name ?? ''}` : null));
    inject(DestroyRef).onDestroy(() => this.title.set(null));
    effect(() => {
      const id = this.id();
      const m = this.matchId();
      void this.load(id, m, true);
      this.feed.set([]);
      this.previewKey = '';
      untracked(() => {
        this.preview.set(null);
        this.replays.set([]);
        this.snapshot.set(null);
      });
      this.replayKey = '';
      this.liveKey = '';
      this.api.killFeed(id, m).then(
        (l) => this.feed.set(l.filter((e) => e.matchId === m)),
        () => undefined,
      );
      this.stream.open(id, () => void this.load(this.id(), this.matchId(), false));
    });
    // New feed entries from the stream (all of them, also when several come at once).
    this.stream.onFeed = (k) => {
      if (k.matchId !== this.matchId()) return;
      this.feed.update((l) =>
        l.some(
          (x) =>
            x.at === k.at &&
            x.kind === k.kind &&
            x.killer === k.killer &&
            x.victim === k.victim &&
            x.chat === k.chat &&
            x.item === k.item &&
            x.thought?.state === k.thought?.state,
        )
          ? l
          : [...l, k].slice(-600),
      );
    };
    // A game (run) went live: its state and timeline so far.
    effect(() => {
      const g = this.liveGame();
      const r = this.liveRace();
      const key = g ? `${this.matchId()}/${g.game}/${r?.run ?? 0}` : '';
      if (key === this.liveKey) return;
      this.liveKey = key;
      this.racePts.set([]);
      if (!key) return;
      const id = this.id();
      this.api.liveState(id, this.matchId()).then(
        (s) => {
          if (this.liveKey === key) this.snapshot.set(s);
        },
        () => undefined,
      );
    });
    // Monster Hunt: the run's points over time from the telemetry.
    effect(() => {
      const r = this.liveRace();
      if (!r) return;
      const sec = r.timeMs / 1000;
      untracked(() =>
        this.racePts.update((l) =>
          (l.at(-1)?.[0] ?? -1) < sec ? [...l, [sec, r.points, r.deaths]].slice(-2000) : l,
        ),
      );
    });
    // While the match is not decided, refresh now and then (games end, stats arrive).
    const timer = setInterval(() => {
      if (this.d() && this.state() !== 'done')
        this.loading.background(() => void this.load(this.id(), this.matchId(), false));
    }, 15_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private async load(id: string, matchId: string, first: boolean) {
    try {
      const [t, d, b] = await Promise.all([
        first || !this.t() ? this.api.tournament(id) : Promise.resolve(this.t()!),
        this.api.matchDetail(id, matchId),
        this.api.tournamentBets(id, true).catch(() => null),
      ]);
      this.t.set(t);
      this.d.set(d);
      // Replays of the finished games (runs), again when one more is done.
      const key = d.games
        .map((g) => `${g.game}:${g.runs?.length ?? 0}:${g.winnerId ? 1 : 0}`)
        .join('|');
      if (key !== this.replayKey && d.games.some((g) => g.winnerId || g.runs?.length)) {
        this.replayKey = key;
        void this.api.matchReplays(id, matchId).then(
          (r) => this.replays.set(r),
          () => undefined,
        );
      }
      this.bets.set(b?.matches.find((m) => m.matchId === matchId) ?? null);
      // Numbers about the sides (decision 424): again when a place is filled or the match ends.
      const pk = `${id}/${matchId}/${d.entrants.map((e) => e.id).join(',')}/${d.status}`;
      if (pk !== this.previewKey && !d.field?.length) {
        this.previewKey = pk;
        void this.api.matchPreview(id, matchId).then(
          (p) => this.preview.set(p),
          () => undefined,
        );
      }
      if (first) {
        // Decided series: the total; else the game being played (or the last one).
        const live = d.games.find((g) => g.live);
        // decision 417: a link to a moment of a replay names its game (`?g=2&t=1:23`)
        const asked = Number(new URLSearchParams(window.location.search).get('g'));
        const linked = !live && d.games.some((g) => g.game === asked) ? asked : 0;
        this.tab.set(
          linked
            ? `g${linked}`
            : live
              ? `g${live.game}`
              : d.games.length > 1
                ? 'total'
                : `g${d.games.at(-1)?.game ?? 1}`,
        );
      }
    } catch {
      // the toast shows the error
    }
  }

  protected runsOf(v: View, entrantId: string): MatchRunView[] {
    return v.runs.filter((r) => r.entrantId === entrantId);
  }

  /** Players of a side with share and MVP (MVP across both sides of the view). */
  protected rows(v: View, entrantId: string): Row[] {
    const race = this.race();
    const value = (p: MatchPlayerView) =>
      race ? p.monsterPoints : p.kills - p.suicides - p.teamKills;
    const all = v.players;
    let mvp: MatchPlayerView | undefined;
    if (all.length > 2 || race)
      for (const p of all)
        if (!mvp || value(p) > value(mvp) || (value(p) === value(mvp) && p.deaths < mvp.deaths))
          mvp = p;
    const side = all.filter((p) => p.entrantId === entrantId);
    const total = side.reduce((s, p) => s + Math.max(0, race ? p.monsterPoints : p.kills), 0);
    return side
      .map((p) => {
        const fav = Object.entries(p.weapons ?? {}).sort((a, b) => b[1] - a[1])[0];
        return {
          ...p,
          share: total
            ? Math.round((Math.max(0, race ? p.monsterPoints : p.kills) / total) * 100)
            : 0,
          mvp: p === mvp && value(p) > 0,
          ...(fav ? { favWeapon: fav[0] } : {}),
        };
      })
      .sort((a, b) => value(b) - value(a) || a.deaths - b.deaths);
  }
}

/** Damage and items of a side from the statistics. */
function statSum(players: readonly MatchPlayerView[], side: string): SideTotals {
  const out: SideTotals = { damage: 0, items: { amp: 0, belt: 0, armor: 0, keg: 0 } };
  for (const p of players) {
    if (p.entrantId !== side) continue;
    out.damage += p.damageDealt ?? 0;
    for (const k of ['amp', 'belt', 'armor', 'keg'] as const) out.items[k] += p.items?.[k] ?? 0;
  }
  return out;
}

/** The series in total: one row per player and side, numbers added up. */
function mergePlayers(list: readonly MatchPlayerView[]): MatchPlayerView[] {
  const out = new Map<string, MatchPlayerView>();
  for (const p of list) {
    const k = `${p.entrantId}|${p.userId ?? p.botId ?? p.name.toLowerCase()}`;
    const x = out.get(k);
    if (!x) {
      const { run: _run, ...rest } = p;
      out.set(k, {
        ...rest,
        weapons: { ...p.weapons },
        ...(p.items ? { items: { ...p.items } } : {}),
      });
      continue;
    }
    for (const key of SUM_KEYS)
      x[key] = key === 'bestSpree' ? Math.max(x[key], p[key]) : x[key] + p[key];
    x.firstBlood ||= p.firstBlood;
    if (p.damageDealt !== undefined) {
      x.damageDealt = (x.damageDealt ?? 0) + p.damageDealt;
      x.damageTaken = (x.damageTaken ?? 0) + (p.damageTaken ?? 0);
    }
    if (p.items) {
      const it = (x.items ??= { amp: 0, belt: 0, armor: 0, keg: 0 });
      for (const k of ['amp', 'belt', 'armor', 'keg'] as const) it[k] += p.items[k];
    }
    for (const [w, n] of Object.entries(p.weapons)) x.weapons[w] = (x.weapons[w] ?? 0) + n;
  }
  return [...out.values()];
}
