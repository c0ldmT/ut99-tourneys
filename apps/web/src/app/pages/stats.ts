import { type Choice, Segment } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { Avatar, NameTag } from '../core/looks';
import { NgTemplateOutlet } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { BetBoardView } from '../components/bet-board';
import { I18n, TPipe, WhenPipe } from '../core/i18n';
import { Guide } from '../components/guide';
import { StatsRecords } from '../components/stats-records';
import { StatsDt, type DtTab } from './stats-dt';
import { raceTime } from '../core/race';
import { defaultScope, parseScope, startedSeasons } from '../core/season';
import { percent, playerLink, playTime } from '../core/stats-format';
import type {
  MapRecord,
  RatingRow,
  SeasonsOverview,
  StatMode,
  StatScope,
  StatsPlayerRow,
  StatsRecord,
} from '../core/types';
import { DragScroll } from '../core/drag-scroll';

/** The worlds of the statistics (decision 423): tournaments, Dream Team, bets. */
export type World = 't' | 'dt' | 'bets';
type Tab = 'ratings' | 'players' | 'records';
type Preset = 'overview' | 'combat' | 'mh' | 'items';
type SortKey = keyof StatsPlayerRow | 'name';

interface Column {
  key: SortKey;
  label: string;
  value: (r: StatsPlayerRow) => string | number;
}

const TABS: readonly Tab[] = ['ratings', 'players', 'records'];
const DT_TABS: readonly DtTab[] = ['overview', 'bots', 'teams', 'traits', 'records'];

/** The worlds as Dream Team area pills (the area colours, decision 228). */
const WORLDS = [
  {
    id: 't' as const,
    label: 'stats.world.t',
    color: 'var(--accent)',
    rgb: '34,211,238',
    icon: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 1v5M12 18v5M1 12h5M18 12h5',
  },
  {
    id: 'dt' as const,
    label: 'stats.world.dt',
    color: 'var(--udt)',
    rgb: '178,107,255',
    icon: 'M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z',
  },
  {
    id: 'bets' as const,
    label: 'stats.world.bets',
    color: 'var(--neuro)',
    rgb: '245,184,61',
    icon: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM10 8v8l4-8v8',
  },
];

/** Normalised text for the search (case and accents ignored). */
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Statistics (decision 423): three worlds under one head - the tournaments (ranking, players,
 * records), the Dream Team (its own component) and the bets. `/stats` opens the world shown last.
 */
@Component({
  selector: 'app-stats',
  imports: [
    NgTemplateOutlet,
    Guide,
    Segment,
    EmptyState,
    TPipe,
    WhenPipe,
    RouterLink,
    BetBoardView,
    NameTag,
    Avatar,
    StatsRecords,
    StatsDt,
    DragScroll,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div [class.sx-dt]="world() === 'dt'">
      <div class="udt-head">
        <!-- A guide registers its page once (static, like on every page). -->
        @if (world() === 'dt') {
          <na-guide page="statsDt" />
        } @else {
          <na-guide page="stats" />
        }
        <div>
          <div class="kpi sx-kick">
            {{ 'stats.world.' + world() | t }}
            @if (seasonNo(); as n) {
              · {{ 'season.label' | t: { n } }}
            } @else if (world() === 't') {
              · {{ 'season.lifetime' | t }}
            }
          </div>
          <h1 class="disp">{{ 'stats.title' | t }}</h1>
          <p class="muted">{{ 'stats.lead.' + world() | t }}</p>
        </div>
        @if (seasons().length) {
          <select
            class="auto"
            [attr.aria-label]="'season.scope' | t"
            [value]="scope()"
            (change)="setScope($any($event.target).value)"
          >
            @for (s of seasons(); track s.number) {
              <option [value]="s.number">
                {{ 'season.label' | t: { n: s.number } }}
                @if (s.status === 'running') {
                  ({{ 'season.running' | t }})
                }
              </option>
            }
            @if (world() === 't') {
              <option value="lifetime">{{ 'season.lifetime' | t }}</option>
            }
          </select>
        }
      </div>

      <nav class="udt-nav sx-worlds" [attr.aria-label]="'stats.title' | t">
        <div class="udt-areas">
          @for (w of worlds(); track w.id) {
            <a
              class="udt-area"
              [routerLink]="w.link"
              [class.on]="w.id === world()"
              [attr.aria-current]="w.id === world() ? 'true' : null"
              [style.--ac]="w.color"
              [style.--acr]="w.rgb"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path [attr.d]="w.icon" />
              </svg>
              <span class="l">{{ w.label | t }}</span
              ><span class="s">{{ w.label | t }}</span>
            </a>
          }
        </div>
        @if (subTabs().length) {
          <div
            class="udt-tabs"
            naDragScroll
            [style.--ac]="world() === 'dt' ? 'var(--udt)' : 'var(--accent)'"
          >
            @for (x of subTabs(); track x.id) {
              <a
                [routerLink]="x.link"
                [class.active]="x.id === activeTab()"
                [attr.aria-current]="x.id === activeTab() ? 'page' : null"
                >{{ x.label | t }}</a
              >
            }
          </div>
        }
      </nav>

      @if (!seasons().length) {
        <p class="muted small">{{ 'season.noneYet' | t }}</p>
      }

      @switch (world()) {
        @case ('dt') {
          <app-stats-dt [season]="seasonNo() ?? null" [tab]="dtTab()" />
        }
        @case ('bets') {
          <app-bet-board [season]="seasonNo()" [meId]="auth.me()?.id ?? null" />
        }
        @default {
          <ng-container *ngTemplateOutlet="filters" />
          @if (tab() !== 'players' && scope() === 'lifetime') {
            <div class="card">
              <na-empty [text]="'stats.seasonOnly' | t" />
            </div>
          } @else if (tab() === 'ratings') {
            @if (me(); as m) {
              <div class="card sx-you">
                <div class="who">
                  <na-avatar [name]="m.name" [id]="auth.me()?.id" [size]="44" />
                  <div>
                    <div class="kpi">{{ 'stats.you' | t }} · {{ modeLabel(ratingMode()) | t }}</div>
                    <b>{{ m.name }}</b>
                  </div>
                </div>
                <div>
                  <div class="kpi">{{ 'rating.col.rating' | t }}</div>
                  <div class="v">
                    {{ m.rating
                    }}<small [class]="trendClass(m.delta7d)">{{ trend(m.delta7d) }}</small>
                  </div>
                </div>
                <div>
                  <div class="kpi">{{ 'stats.place' | t }}</div>
                  <div class="v">
                    {{ m.rank ?? '–'
                    }}<small class="muted">{{ 'stats.placeOf' | t: { n: ranked() } }}</small>
                  </div>
                </div>
                <div>
                  <div class="kpi">{{ 'rating.col.winRate' | t }}</div>
                  <div class="v">{{ pct(m.wins / m.games) }}</div>
                </div>
                <div>
                  <div class="kpi">{{ 'stats.form' | t }}</div>
                  <ng-container *ngTemplateOutlet="form; context: { $implicit: m.form }" />
                </div>
                <a class="go" [routerLink]="link(m.key)" [queryParams]="{ season: scope() }"
                  >{{ 'stats.myPage' | t }} →</a
                >
              </div>
            }
            @if (podium().length === 3) {
              <div class="sx-podium">
                @for (r of podium(); track r.key; let i = $index) {
                  <div class="card sx-pod" [class.p1]="i === 0">
                    <span class="rk">{{ i + 1 }}</span>
                    <div>
                      <a [routerLink]="link(r.key)" [queryParams]="{ season: scope() }"
                        ><na-name [name]="r.name" [id]="userOf(r.key)"
                      /></a>
                      <div class="big">{{ r.rating }}</div>
                      <div class="small muted">
                        {{ 'stats.gamesN' | t: { n: r.games } }} ·
                        <span [class]="trendClass(r.delta7d)">{{ trend(r.delta7d) }}</span>
                      </div>
                    </div>
                  </div>
                }
              </div>
            }
            @if (meShown()) {
              <div class="sx-jump">
                <button type="button" class="link" (click)="jumpToMe()">
                  ↓ {{ 'stats.toMe' | t: { n: me()?.rank ?? '–' } }}
                </button>
              </div>
            }
            <div class="card sx-wrap">
              @if (ratingView().length === 0) {
                <na-empty
                  [text]="(ratingRows().length ? 'stats.noMatch' : 'rating.empty') | t"
                  [link]="ratingRows().length ? null : '/calendar'"
                  action="nav.calendar"
                />
              } @else {
                <table class="sx">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th class="stick">{{ 'stats.col.name' | t }}</th>
                      <th class="r">{{ 'rating.col.rating' | t }}</th>
                      <th class="r">{{ 'stats.col.trend' | t }}</th>
                      <th class="r opt">{{ 'stats.col.games' | t }}</th>
                      <th class="opt">{{ 'rating.col.winRate' | t }}</th>
                      <th class="opt">{{ 'stats.form' | t }}</th>
                      <th class="r opt">{{ 'rating.col.last' | t }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of ratingView(); track r.key) {
                      @let mine = r.key === meKey();
                      <tr
                        [class.provisional]="r.provisional"
                        [class.prov]="r.provisional"
                        [class.me]="mine"
                        [attr.id]="mine ? 'sx-me' : null"
                      >
                        <td class="muted">{{ r.rank ?? '–' }}</td>
                        <td class="stick">
                          <a [routerLink]="link(r.key)" [queryParams]="{ season: scope() }"
                            ><na-name [name]="r.name" [id]="userOf(r.key)"
                          /></a>
                          @if (mine) {
                            <span class="lg-chip me sx-me">{{ 'league.you' | t }}</span>
                          }
                          @if (r.bot) {
                            <span class="badge bot">{{ 'stats.bot' | t }}</span>
                          }
                          @if (r.provisional) {
                            <span class="badge bot">{{ 'rating.provisional' | t }}</span>
                          }
                        </td>
                        <td class="r strong">{{ r.rating }}</td>
                        <td class="r" [class]="trendClass(r.delta7d)">{{ trend(r.delta7d) }}</td>
                        <td class="r opt">{{ r.wins }}–{{ r.games - r.wins }}</td>
                        <td class="opt">
                          <span class="sx-wr"
                            ><i><b [style.width.%]="(100 * r.wins) / r.games"></b></i
                            >{{ pct(r.wins / r.games) }}</span
                          >
                        </td>
                        <td class="opt">
                          <ng-container *ngTemplateOutlet="form; context: { $implicit: r.form }" />
                        </td>
                        <td class="r opt muted">{{ r.lastAt | when: 'date' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              }
            </div>
            <p class="muted small sx-hint">{{ 'rating.hint' | t }}</p>
          } @else if (tab() === 'players') {
            <div class="sx-bar">
              <span class="kpi">{{ 'stats.columns' | t }}</span>
              <na-segment
                class="fit"
                [options]="presetOptions"
                [value]="preset()"
                (valueChange)="setPreset($event)"
                label="stats.columns"
              />
              <span class="grow"></span>
              <select
                class="auto sx-sortsel"
                [attr.aria-label]="'stats.sortBy' | t"
                [value]="sortKey()"
                (change)="sortBy($any($event.target).value)"
              >
                @for (c of columns(); track c.key) {
                  <option [value]="c.key">{{ 'stats.sortBy' | t }}: {{ c.label | t }}</option>
                }
              </select>
            </div>
            <div class="card sx-wrap">
              @if (sorted().length === 0) {
                <na-empty
                  [text]="(rows().length ? 'stats.noMatch' : 'stats.empty') | t"
                  [link]="rows().length ? null : '/calendar'"
                  action="nav.calendar"
                />
              } @else {
                <table class="sx">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th
                        class="stick sort"
                        [class.on]="sortKey() === 'name'"
                        (click)="sortBy('name')"
                      >
                        {{ 'stats.col.name' | t }}{{ arrow('name') }}
                      </th>
                      @for (c of columns(); track c.key) {
                        <th class="sort r" [class.on]="sortKey() === c.key" (click)="sortBy(c.key)">
                          {{ c.label | t }}{{ arrow(c.key) }}
                        </th>
                      }
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of sorted(); track r.key; let i = $index) {
                      @let mine = r.key === meKey();
                      <tr [class.me]="mine">
                        <td class="muted">{{ i + 1 }}</td>
                        <td class="stick">
                          <a [routerLink]="link(r.key)" [queryParams]="{ season: scope() }"
                            ><na-name [name]="r.name" [id]="userOf(r.key)"
                          /></a>
                          @if (mine) {
                            <span class="lg-chip me sx-me">{{ 'league.you' | t }}</span>
                          }
                          @if (r.bot) {
                            <span class="badge bot">{{ 'stats.bot' | t }}</span>
                          }
                        </td>
                        @for (c of columns(); track c.key; let first = $first) {
                          <td class="r" [class.strong]="c.key === sortKey()">{{ c.value(r) }}</td>
                        }
                      </tr>
                    }
                  </tbody>
                </table>
              }
            </div>
            <p class="muted small sx-hint">
              {{ 'stats.playersHint' | t }}
              {{ (scope() === 'lifetime' ? 'stats.lifetimeHint' : 'stats.seasonHint') | t }}
            </p>
          } @else {
            @if (records().length === 0 && maps().length === 0) {
              <div class="card">
                <na-empty [text]="'stats.noRecords' | t" />
              </div>
            }
            <na-stats-records [records]="records()" [mine]="mineKeys()" [link]="recordLink" />
            @if (maps().length && mode() !== 'dm' && mode() !== 'tdm') {
              <section class="sx-maps">
                <h2>{{ 'stats.mapRecords' | t }}</h2>
                <p class="muted small">{{ 'stats.mapRecordsHint' | t }}</p>
                <div class="sx-bar">
                  @if (mapSkillOptions().length > 1) {
                    <span class="kpi">{{ 'stats.col.skill' | t }}</span>
                    <na-segment
                      variant="chips"
                      [options]="mapSkillOptions()"
                      [value]="mapSkill()"
                      (valueChange)="mapSkill.set($event)"
                      label="stats.col.skill"
                    />
                  }
                  <input
                    type="search"
                    [value]="mapQuery()"
                    (input)="mapQuery.set($any($event.target).value)"
                    [attr.aria-label]="'stats.searchMap' | t"
                    [placeholder]="'stats.searchMap' | t"
                  />
                </div>
                <div class="card sx-wrap">
                  @if (mapView().length === 0) {
                    <na-empty [text]="'stats.noMatch' | t" />
                  } @else {
                    <table class="sx">
                      <thead>
                        <tr>
                          <th class="stick">{{ 'stats.col.map' | t }}</th>
                          <th class="r">{{ 'stats.col.final' | t }}</th>
                          <th class="r opt">{{ 'stats.col.runTime' | t }}</th>
                          <th class="r opt">{{ 'stats.col.deaths' | t }}</th>
                          <th>{{ 'stats.col.team' | t }}</th>
                          <th class="opt">{{ 'stats.col.tournament' | t }}</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (m of mapView(); track m.map) {
                          <tr>
                            <td class="stick">{{ m.map }}</td>
                            <td class="r strong">{{ time(m.finalMs) }}</td>
                            <td class="r opt">{{ time(m.timeMs) }}</td>
                            <td class="r opt">{{ m.deaths }}</td>
                            <td>
                              {{ m.team }}
                              <div class="small muted">
                                @for (h of m.members; track h.key; let last = $last) {
                                  <a
                                    [routerLink]="link(h.key)"
                                    [queryParams]="{ season: scope() }"
                                    >{{ h.name }}</a
                                  >{{ last ? '' : ', ' }}
                                }
                              </div>
                            </td>
                            <td class="opt">
                              <a [routerLink]="['/t', m.tournamentId]">{{ m.tournamentName }}</a>
                              <div class="small muted">{{ m.at | when: 'date' }}</div>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  }
                </div>
              </section>
            }
          }
        }
      }
    </div>

    <ng-template #filters>
      <div class="sx-bar">
        <na-segment
          class="fit"
          [options]="modeOptions()"
          [value]="tab() === 'ratings' ? ratingMode() : mode()"
          (valueChange)="setMode($event)"
          label="stats.mode"
        />
        @if (tab() !== 'records') {
          <input
            type="search"
            [attr.aria-label]="'stats.search' | t"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
            [placeholder]="'stats.searchPlayer' | t"
          />
        }
        @if (tab() === 'players') {
          <span class="kpi">{{ 'stats.minGames' | t }}</span>
          <na-segment
            variant="chips"
            [options]="minOptions()"
            [value]="minGames()"
            (valueChange)="minGames.set($event)"
            label="stats.minGames"
          />
        }
        <span class="grow"></span>
        @if (tab() !== 'records') {
          <label class="switch filter"
            ><input
              type="checkbox"
              [checked]="bots()"
              (change)="setBots($any($event.target).checked)"
            /><span class="tr"></span> {{ 'stats.showBots' | t }}</label
          >
        }
        @if (tab() === 'ratings') {
          <label class="switch filter"
            ><input
              type="checkbox"
              [checked]="settledOnly()"
              (change)="settledOnly.set($any($event.target).checked)"
            /><span class="tr"></span> {{ 'rating.settledOnly' | t }}</label
          >
        }
      </div>
    </ng-template>

    <ng-template #form let-f>
      <span class="lg-form">
        @for (w of f; track $index) {
          <span [class]="w ? 'f-W' : 'f-L'" [title]="(w ? 'league.form.W' : 'league.form.L') | t">{{
            (w ? 'league.formShort.W' : 'league.formShort.L') | t
          }}</span>
        }
      </span>
    </ng-template>
  `,
  styles: `
    .udt-head select {
      width: auto;
    }
    .sx-maps {
      margin-top: 32px;
    }
    .sx-sortsel {
      display: none;
    }
    button.link {
      background: none;
      border: 0;
      padding: 0;
      color: var(--accent);
      cursor: pointer;
      font: inherit;
    }
    @media (max-width: 700px) {
      .sx-sortsel {
        display: block;
        width: 100%;
      }
    }
  `,
})
export class StatsPage {
  private readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly i18n = inject(I18n);
  protected readonly auth = inject(Auth);
  /** Route data and parameter (decision 423): the world and its tab. */
  readonly worldIn = input<string | undefined>(undefined, { alias: 'world' });
  readonly tabIn = input<string | undefined>(undefined, { alias: 'tab' });

  protected readonly overview = signal<SeasonsOverview | null>(null);
  protected readonly scope = signal<StatScope>('lifetime');
  protected readonly mode = signal<StatMode | ''>((readPref('mode') as StatMode | '') ?? '');
  protected readonly bots = signal(readPref('bots') === '1');
  protected readonly query = signal('');
  protected readonly settledOnly = signal(false);
  protected readonly minGames = signal(0);
  protected readonly preset = signal<Preset>(
    (['overview', 'combat', 'mh', 'items'] as const).find((p) => p === readPref('preset')) ??
      'overview',
  );
  protected readonly mapSkill = signal(5);
  protected readonly mapQuery = signal('');
  protected readonly rows = signal<StatsPlayerRow[]>([]);
  protected readonly ratingRows = signal<RatingRow[]>([]);
  protected readonly records = signal<StatsRecord[]>([]);
  protected readonly maps = signal<MapRecord[]>([]);
  protected readonly sortKey = signal<SortKey>('titles');
  protected readonly sortDesc = signal(true);
  /** Loaded for this scope, mode and bots (the tournaments' data loads on its world only). */
  private loadedFor = '';

  protected readonly world = computed<World>(() => {
    const w = this.worldIn();
    if (w === 'dt' && !this.auth.config().udt) return 't';
    return w === 'dt' || w === 'bets' ? w : 't';
  });
  protected readonly tab = computed<Tab>(
    () =>
      TABS.find((t) => t === this.tabIn()) ?? TABS.find((t) => t === readPref('tab')) ?? 'ratings',
  );
  protected readonly dtTab = computed<DtTab>(
    () => DT_TABS.find((t) => t === this.tabIn()) ?? 'overview',
  );
  protected readonly activeTab = computed(() =>
    this.world() === 'dt' ? this.dtTab() : this.tab(),
  );

  protected readonly worlds = computed(() =>
    WORLDS.filter((w) => w.id !== 'dt' || this.auth.config().udt).map((w) => ({
      ...w,
      link: w.id === 't' ? `/stats/t/${this.tab()}` : w.id === 'dt' ? '/stats/dt' : '/stats/bets',
    })),
  );
  protected readonly subTabs = computed(() => {
    if (this.world() === 'dt')
      return DT_TABS.map((id) => ({ id, label: `stats.dt.tab.${id}`, link: `/stats/dt/${id}` }));
    if (this.world() === 'bets') return [];
    return TABS.map((id) => ({
      id,
      label: id === 'ratings' ? 'rating.list' : `stats.${id}`,
      link: `/stats/t/${id}`,
    }));
  });

  protected readonly seasonNo = computed(() => {
    const s = this.scope();
    return s === 'lifetime' ? undefined : s;
  });
  protected readonly seasons = computed(() => startedSeasons(this.overview()));
  /** Ratings exist per mode only: "all modes" shows 1 on 1. */
  protected readonly ratingMode = computed<StatMode>(() => this.mode() || 'dm');

  protected readonly modeOptions = computed<Choice<StatMode | ''>[]>(() => [
    ...(this.tab() === 'ratings' ? [] : [{ value: '' as const, label: 'stats.modeAll' }]),
    { value: 'dm', label: 'stats.modeDm' },
    { value: 'tdm', label: 'stats.modeTdmShort' },
    { value: 'mh', label: 'stats.modeMh' },
  ]);
  protected readonly minOptions = computed<Choice<number>[]>(() =>
    [0, 3, 5, 10, 25].map((n) => ({
      value: n,
      text: n ? `≥ ${n}` : this.i18n.t('stats.dt.compAll'),
    })),
  );
  protected readonly presetOptions: Choice<Preset>[] = [
    { value: 'overview', label: 'stats.preset.overview' },
    { value: 'combat', label: 'stats.preset.combat' },
    { value: 'mh', label: 'stats.modeMh' },
    { value: 'items', label: 'stats.preset.items' },
  ];

  protected readonly meKey = computed(() => {
    const id = this.auth.me()?.id;
    return id ? `u:${id}` : '';
  });
  protected readonly mineKeys = computed(() => new Set([this.meKey()]));
  /** The viewer's row in the ranking (the "you" strip, decision 423). */
  protected readonly me = computed(
    () => this.ratingRows().find((r) => r.key === this.meKey()) ?? null,
  );
  protected readonly ranked = computed(() => this.ratingRows().filter((r) => r.rank).length);
  protected readonly ratingView = computed(() => {
    const q = norm(this.query().trim());
    return this.ratingRows().filter(
      (r) => (!q || norm(r.name).includes(q)) && (!this.settledOnly() || !r.provisional),
    );
  });
  protected readonly meShown = computed(() =>
    this.ratingView().some((r) => r.key === this.meKey() && (r.rank ?? 0) > 3),
  );
  /** The top three of the full list (no podium while searching). */
  protected readonly podium = computed(() =>
    this.query().trim()
      ? []
      : this.ratingRows()
          .filter((r) => r.rank && r.rank <= 3)
          .slice(0, 3),
  );

  /** Monster skills that have map records. */
  protected readonly mapSkillOptions = computed<Choice<number>[]>(() =>
    [...new Set(this.maps().map((m) => m.monsterSkill))]
      .sort((a, b) => a - b)
      .map((s) => ({ value: s, text: String(s) })),
  );
  protected readonly mapView = computed(() => {
    const q = norm(this.mapQuery().trim());
    return this.maps().filter(
      (m) => m.monsterSkill === this.mapSkill() && (!q || norm(m.map).includes(q)),
    );
  });

  /** The columns of the chosen set (decision 423: sets instead of 17 columns at once). */
  protected readonly columns = computed<Column[]>(() => {
    const dash = (r: StatsPlayerRow, v: number | undefined) => (r.damageGames ? (v ?? 0) : '–');
    const all: Record<string, Column> = {
      tournaments: {
        key: 'tournaments',
        label: 'stats.col.tournaments',
        value: (r) => r.tournaments,
      },
      titles: { key: 'titles', label: 'stats.col.titles', value: (r) => r.titles },
      matchesWon: {
        key: 'matchesWon',
        label: 'stats.col.matches',
        value: (r) => `${r.matchesWon}–${r.matches - r.matchesWon}`,
      },
      gamesWon: {
        key: 'gamesWon',
        label: 'stats.col.games',
        value: (r) => `${r.gamesWon}–${r.games - r.gamesWon}`,
      },
      frags: { key: 'frags', label: 'stats.col.frags', value: (r) => r.frags },
      kills: { key: 'kills', label: 'stats.col.kills', value: (r) => r.kills },
      deaths: { key: 'deaths', label: 'stats.col.deaths', value: (r) => r.deaths },
      kd: { key: 'kd', label: 'stats.col.kd', value: (r) => r.kd.toFixed(2) },
      efficiency: {
        key: 'efficiency',
        label: 'stats.col.efficiency',
        value: (r) => percent(r.efficiency),
      },
      headshots: { key: 'headshots', label: 'stats.col.headshots', value: (r) => r.headshots },
      bestSpree: { key: 'bestSpree', label: 'stats.col.bestSpree', value: (r) => r.bestSpree },
      multiKills: { key: 'multiKills', label: 'stats.col.multiKills', value: (r) => r.multiKills },
      firstBloods: {
        key: 'firstBloods',
        label: 'stats.col.firstBloods',
        value: (r) => r.firstBloods,
      },
      favoriteWeapon: {
        key: 'favoriteWeapon',
        label: 'stats.col.weapon',
        value: (r) => r.favoriteWeapon?.name ?? '–',
      },
      timeSec: { key: 'timeSec', label: 'stats.col.time', value: (r) => playTime(r.timeSec) },
      runsFinished: {
        key: 'runsFinished',
        label: 'stats.col.runs',
        value: (r) => `${r.runsFinished}/${r.runs}`,
      },
      monsters: { key: 'monsters', label: 'stats.col.monsters', value: (r) => r.monsters },
      monsterPoints: {
        key: 'monsterPoints',
        label: 'stats.col.monsterPoints',
        value: (r) => r.monsterPoints,
      },
      damageDealt: {
        key: 'damageDealt',
        label: 'stats.col.damage',
        value: (r) => dash(r, r.damageDealt),
      },
      amps: { key: 'amps', label: 'stats.col.amps', value: (r) => dash(r, r.amps) },
      belts: { key: 'belts', label: 'stats.col.belts', value: (r) => dash(r, r.belts) },
      armors: { key: 'armors', label: 'stats.col.armors', value: (r) => dash(r, r.armors) },
      kegs: { key: 'kegs', label: 'stats.col.kegs', value: (r) => dash(r, r.kegs) },
    };
    const sets: Record<Preset, string[]> = {
      overview: [
        'titles',
        'tournaments',
        'matchesWon',
        'gamesWon',
        'frags',
        'kd',
        'favoriteWeapon',
        'timeSec',
      ],
      combat: [
        'frags',
        'kills',
        'deaths',
        'kd',
        'efficiency',
        'headshots',
        'bestSpree',
        'multiKills',
        'firstBloods',
      ],
      mh: ['runsFinished', 'monsters', 'monsterPoints', 'matchesWon', 'timeSec'],
      items: ['damageDealt', 'amps', 'belts', 'armors', 'kegs'],
    };
    return sets[this.preset()].map((k) => all[k]!);
  });

  protected readonly sorted = computed(() => {
    const key = this.sortKey();
    const dir = this.sortDesc() ? -1 : 1;
    const q = norm(this.query().trim());
    const min = this.minGames();
    const val = (r: StatsPlayerRow): number | string => {
      if (key === 'favoriteWeapon') return r.favoriteWeapon?.name ?? '';
      const v = r[key as keyof StatsPlayerRow];
      return typeof v === 'number' || typeof v === 'string' ? v : 0;
    };
    return this.rows()
      .filter((r) => (!q || norm(r.name).includes(q)) && r.games >= min)
      .sort((a, b) => {
        const x = val(a);
        const y = val(b);
        const c = typeof x === 'string' ? x.localeCompare(String(y)) : x - (y as number);
        return c * dir || a.name.localeCompare(b.name);
      });
  });

  constructor() {
    void this.init();
    // `/stats` opens the world shown last (decision 423); a world's page remembers itself.
    effect(() => {
      const w = this.worldIn();
      const t = this.tabIn();
      untracked(() => {
        if (!w) {
          const last = readPref('world');
          const to =
            last === 'dt' && this.auth.config().udt
              ? ['/stats/dt']
              : last === 'bets'
                ? ['/stats/bets']
                : ['/stats/t', this.tab()];
          void this.router.navigate(to, { replaceUrl: true });
          return;
        }
        writePref('world', this.world());
        if (this.world() === 't' && t && TABS.includes(t as Tab)) writePref('tab', t);
        // Dream Team and bets live in seasons: lifetime falls back to the default season.
        if (this.world() !== 't' && this.scope() === 'lifetime' && this.overview())
          this.scope.set(defaultScope(this.overview()!));
        this.loadIfNeeded();
      });
    });
  }

  protected link = playerLink;
  /** Holders of the tournaments' records link to their statistics page. */
  protected readonly recordLink = (key: string) => ({
    path: playerLink(key),
    query: { season: String(this.scope()) },
  });
  /** The user id of a statistics key ("u:<id>"), for the shop look. */
  protected userOf(key: string): string | null {
    return key.startsWith('u:') ? key.slice(2) : null;
  }
  protected pct = percent;
  protected time = (ms: number) => raceTime(ms);

  protected trend(d: number): string {
    return d > 0 ? `▲ ${d}` : d < 0 ? `▼ ${-d}` : '±0';
  }
  protected trendClass(d: number): string {
    return d > 0 ? 'sx-up' : d < 0 ? 'sx-down' : 'muted';
  }
  protected modeLabel(m: StatMode): string {
    return m === 'dm' ? 'stats.modeDm' : m === 'tdm' ? 'stats.modeTdmShort' : 'stats.modeMh';
  }

  protected jumpToMe() {
    document.getElementById('sx-me')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  private async init() {
    try {
      const o = await this.api.seasons();
      this.overview.set(o);
      const pref = readPref('scope');
      const known = pref === 'lifetime' || startedSeasons(o).some((s) => String(s.number) === pref);
      const scope = known && pref ? parseScope(pref) : defaultScope(o);
      this.scope.set(scope === 'lifetime' && this.world() !== 't' ? defaultScope(o) : scope);
      this.loadIfNeeded();
    } catch {
      // the toast shows the error
    }
  }

  protected setScope(v: string) {
    this.scope.set(parseScope(v));
    writePref('scope', v);
    this.loadIfNeeded();
  }

  protected setMode(m: StatMode | '') {
    this.mode.set(m);
    writePref('mode', m);
    this.loadIfNeeded();
  }

  protected setBots(on: boolean) {
    this.bots.set(on);
    writePref('bots', on ? '1' : '0');
    this.loadIfNeeded();
  }

  protected setPreset(p: Preset) {
    this.preset.set(p);
    writePref('preset', p);
    const keys = this.columns().map((c) => c.key);
    if (this.sortKey() !== 'name' && !keys.includes(this.sortKey())) {
      this.sortKey.set(keys[0]!);
      this.sortDesc.set(true);
    }
  }

  protected sortBy(key: SortKey) {
    if (this.sortKey() === key) this.sortDesc.set(!this.sortDesc());
    else {
      this.sortKey.set(key);
      this.sortDesc.set(key !== 'name');
    }
  }

  protected arrow(key: SortKey): string {
    return this.sortKey() === key ? (this.sortDesc() ? ' ▼' : ' ▲') : '';
  }

  /** The tournaments' data, once per scope, mode and bots, and only in their world. */
  private loadIfNeeded() {
    if (this.world() !== 't' || !this.overview()) return;
    const key = `${this.scope()}|${this.mode()}|${this.bots()}`;
    if (key === this.loadedFor) return;
    this.loadedFor = key;
    void this.load();
  }

  private async load() {
    const scope = this.scope();
    try {
      const season = scope === 'lifetime' ? null : scope;
      const [rows, rec, ratings] = await Promise.all([
        this.api.statsPlayers(scope, this.mode(), this.bots()),
        season ? this.api.statsRecords(season, this.mode()) : { records: [], maps: [] },
        season ? this.api.statsRatings(season, this.ratingMode(), this.bots()) : [],
      ]);
      this.rows.set(rows);
      this.ratingRows.set(ratings);
      this.records.set(rec.records);
      this.maps.set(rec.maps);
      const skills = [...new Set(rec.maps.map((m) => m.monsterSkill))];
      if (skills.length && !skills.includes(this.mapSkill())) this.mapSkill.set(skills[0]!);
    } catch {
      this.loadedFor = '';
    }
  }
}

function readPref(k: string): string | null {
  try {
    return localStorage.getItem(`tourney.stats.${k}`);
  } catch {
    return null;
  }
}

function writePref(k: string, v: string) {
  try {
    localStorage.setItem(`tourney.stats.${k}`, v);
  } catch {
    // storage blocked: the filter only lasts until the page is left
  }
}
