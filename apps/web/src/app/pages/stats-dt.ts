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
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { type Choice, Segment } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import { StatsRecords } from '../components/stats-records';
import { UdtCrestMark } from '../components/udt-crest';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import { percent } from '../core/stats-format';
import type { UdtComp, UdtStatBot, UdtStatTeam, UdtStats, UdtTraitMetaRow } from '../core/types';

export type DtTab = 'overview' | 'bots' | 'teams' | 'traits' | 'records';
type BotSort = 'frags' | 'kd' | 'games' | 'gamesWon' | 'efficiency' | 'headshots' | 'bestSpree';

/** Bots with fewer games stay out of the K/D board (one lucky game is no form). */
const KD_MIN_GAMES = 3;
const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;

/**
 * The Dream Team world of the statistics (decision 423): the season in numbers and boards, the
 * managers' bots and teams, the trait meta and the records - league, cups and challenges
 * together or apart. Bots never show their potential.
 */
@Component({
  selector: 'app-stats-dt',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    Segment,
    EmptyState,
    StatsRecords,
    UdtCrestMark,
    TPipe,
    NeuroPipe,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="sx-bar">
      <na-segment
        class="fit"
        [options]="compOptions"
        [value]="comp()"
        (valueChange)="setComp($event)"
        label="stats.dt.comp"
      />
      @if (tab() === 'bots') {
        <na-segment
          [options]="whoOptions"
          [value]="who()"
          (valueChange)="who.set($event)"
          label="stats.dt.who"
        />
        <input
          type="search"
          [attr.aria-label]="'stats.search' | t"
          [value]="query()"
          (input)="query.set($any($event.target).value)"
          [placeholder]="'stats.dt.searchBot' | t"
        />
      }
      @if (tab() === 'traits') {
        <na-segment
          variant="chips"
          [options]="rarityOptions"
          [value]="rarity()"
          (valueChange)="rarity.set($event)"
          label="stats.dt.rarity"
        />
      }
      <span class="grow"></span>
      @if (tab() === 'teams') {
        <label class="switch filter"
          ><input
            type="checkbox"
            [checked]="aiTeams()"
            (change)="aiTeams.set($any($event.target).checked)"
          /><span class="tr"></span> {{ 'stats.dt.aiTeams' | t }}</label
        >
      }
      @if (tab() === 'traits') {
        <label class="switch filter"
          ><input
            type="checkbox"
            [checked]="lab()"
            (change)="lab.set($any($event.target).checked)"
          /><span class="tr"></span> {{ 'stats.dt.lab' | t }}</label
        >
      }
    </div>

    @if (data(); as d) {
      @switch (tab()) {
        @case ('bots') {
          <div class="card sx-wrap">
            @if (botView().length === 0) {
              <na-empty [text]="(d.bots.length ? 'stats.noMatch' : 'stats.dt.empty') | t" />
            } @else {
              <table class="sx">
                <thead>
                  <tr>
                    <th>#</th>
                    <th class="stick">{{ 'stats.dt.bot' | t }}</th>
                    <th class="opt">{{ 'stats.col.team' | t }}</th>
                    <th class="opt">{{ 'stats.dt.rarity' | t }}</th>
                    @for (c of botCols; track c.key) {
                      <th
                        class="sort r"
                        [class.opt]="c.opt"
                        [class.on]="botSort() === c.key"
                        (click)="sortBots(c.key)"
                      >
                        {{ c.label | t }}{{ botSort() === c.key ? ' ▼' : '' }}
                      </th>
                    }
                    <th class="opt">{{ 'stats.col.weapon' | t }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of botView(); track b.key; let i = $index) {
                    <tr [class.me]="isMine(b)">
                      <td class="muted">{{ i + 1 }}</td>
                      <td class="stick">
                        <ng-container *ngTemplateOutlet="bot; context: { $implicit: b }" />
                      </td>
                      <td class="opt">
                        @if (b.team; as t) {
                          {{ t.name }}
                        }
                      </td>
                      <td class="opt">
                        <span class="sx-rar" [class]="'r-' + b.rarity">{{
                          'udt.rarity.' + b.rarity | t
                        }}</span>
                      </td>
                      <td class="r opt">{{ b.games }}</td>
                      <td class="r opt">{{ b.gamesWon }}–{{ b.games - b.gamesWon }}</td>
                      <td class="r" [class.strong]="botSort() === 'frags'">{{ b.frags }}</td>
                      <td class="r" [class.strong]="botSort() === 'kd'">{{ kd(b.kd) }}</td>
                      <td class="r opt">{{ pct(b.efficiency) }}</td>
                      <td class="r opt">{{ b.headshots }}</td>
                      <td class="r opt">{{ b.bestSpree }}</td>
                      <td class="opt">{{ b.favoriteWeapon?.name ?? '–' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
          <p class="muted small sx-hint">{{ 'stats.dt.botsHint' | t }}</p>
        }
        @case ('teams') {
          <div class="card sx-wrap">
            @if (teamView().length === 0) {
              <na-empty [text]="'stats.dt.empty' | t" />
            } @else {
              <table class="sx">
                <thead>
                  <tr>
                    <th>#</th>
                    <th class="stick">{{ 'stats.col.team' | t }}</th>
                    <th class="opt">{{ 'league.manager' | t }}</th>
                    <th class="opt">{{ 'stats.dt.league' | t }}</th>
                    <th class="r opt">{{ 'stats.dt.cups' | t }}</th>
                    <th class="r opt">{{ 'stats.dt.challenges' | t }}</th>
                    <th class="r">{{ 'stats.col.matches' | t }}</th>
                    <th class="r opt">{{ 'stats.col.games' | t }}</th>
                    <th class="r opt">{{ 'stats.col.frags' | t }}</th>
                    <th class="r">{{ 'stats.dt.avgKd' | t }}</th>
                    <th class="opt">{{ 'stats.form' | t }}</th>
                    <th class="r opt">{{ 'stats.dt.value' | t }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (t of teamView(); track t.userId; let i = $index) {
                    <tr [class.me]="t.userId === meId()">
                      <td class="muted">{{ i + 1 }}</td>
                      <td class="stick">
                        <ng-container *ngTemplateOutlet="team; context: { $implicit: t }" />
                      </td>
                      <td class="opt">
                        {{ t.manager }}
                        <span
                          class="lg-chip"
                          [class.me]="t.userId === meId()"
                          [class.mgr]="!t.ai && t.userId !== meId()"
                          >{{
                            (t.userId === meId()
                              ? 'league.you'
                              : t.ai
                                ? 'league.ai'
                                : 'league.manager'
                            ) | t
                          }}</span
                        >
                      </td>
                      <td class="opt">
                        {{
                          t.league ? tierName(t.league.tier) + ' · ' + t.league.place + '.' : '–'
                        }}
                      </td>
                      <td class="r opt">
                        {{ t.cups ? t.cups.points + ' · ' + t.cups.titles : '–' }}
                      </td>
                      <td class="r opt">
                        {{
                          t.challenges
                            ? t.challengesWon + '–' + (t.challenges - t.challengesWon)
                            : '–'
                        }}
                      </td>
                      <td class="r strong">{{ t.matchesWon }}–{{ t.matches - t.matchesWon }}</td>
                      <td class="r opt">{{ t.gamesWon }}–{{ t.games - t.gamesWon }}</td>
                      <td class="r opt">{{ t.frags }}</td>
                      <td class="r">{{ t.games ? kd(t.kd) : '–' }}</td>
                      <td class="opt">
                        <ng-container *ngTemplateOutlet="form; context: { $implicit: t.form }" />
                      </td>
                      <td class="r opt mono">{{ t.value === null ? '–' : (t.value | neuro) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
          <p class="muted small sx-hint">{{ 'stats.dt.teamsHint' | t }}</p>
        }
        @case ('traits') {
          @let m = lab() ? d.labTraits : d.traits;
          <div class="card sx-wrap">
            @if (traitView().length === 0) {
              <na-empty [text]="'stats.dt.noTraits' | t: { n: m.min }" />
            } @else {
              <table class="sx">
                <thead>
                  <tr>
                    <th class="stick">{{ 'stats.dt.trait' | t }}</th>
                    <th class="opt">{{ 'stats.dt.rarity' | t }}</th>
                    <th class="r opt">{{ 'stats.dt.bots' | t }}</th>
                    <th class="r opt">{{ 'stats.dt.games' | t }}</th>
                    <th class="r opt">{{ 'rating.col.winRate' | t }}</th>
                    <th class="opt">{{ 'stats.dt.vsBase' | t }}</th>
                    <th class="r">Δ</th>
                    <th class="r opt">{{ 'stats.dt.killsDelta' | t }}</th>
                    <th class="r opt">{{ 'stats.dt.uses' | t }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (x of traitView(); track x.trait) {
                    @let dl = delta(x);
                    <tr>
                      <td class="stick">
                        <b>{{ 'udt.trait.' + x.trait | t }}</b>
                      </td>
                      <td class="opt">
                        <span class="sx-rar" [class]="'r-' + x.rarity">{{
                          'udt.rarity.' + x.rarity | t
                        }}</span>
                      </td>
                      <td class="r opt">{{ x.bots }}</td>
                      <td class="r opt">{{ x.games }}</td>
                      <td class="r opt">{{ pct(x.winRate) }}</td>
                      <td class="opt">
                        <span class="dv" [attr.aria-hidden]="true"
                          ><b class="neg" [style.width.px]="dl < 0 ? bar(dl) : 0"></b
                          ><b class="pos" [style.width.px]="dl > 0 ? bar(dl) : 0"></b
                        ></span>
                      </td>
                      <td class="r" [class.sx-up]="dl > 0" [class.sx-down]="dl < 0">
                        <b>{{ pp(dl) }}</b>
                      </td>
                      <td class="r opt">{{ signed(x.kills - x.expectedKills) }}</td>
                      <td class="r opt">{{ one(x.uses) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
          <p class="muted small sx-hint">
            {{ 'stats.dt.traitsHint' | t: { n: m.min } }}
            @if (m.hidden) {
              {{ 'stats.dt.traitsHidden' | t: { n: m.hidden } }}
            }
          </p>
        }
        @case ('records') {
          @if (d.records.length === 0) {
            <div class="card"><na-empty [text]="'stats.noRecords' | t" /></div>
          }
          <na-stats-records class="dt" [records]="d.records" [mine]="mineKeys()" [link]="botLink" />
          <section class="more">
            <h2>{{ 'stats.dt.more' | t }}</h2>
            <div class="links">
              <a routerLink="/udt/challenges/record">{{ 'udt.nav.chRecord' | t }}</a>
              <a routerLink="/udt/brawl">{{ 'udt.nav.brawl' | t }}</a>
              <a routerLink="/udt/table">{{ 'udt.nav.table' | t }}</a>
              <a routerLink="/udt/yearbook">{{ 'udt.nav.yearbook' | t }}</a>
            </div>
          </section>
        }
        @default {
          @if (myTeam(); as t) {
            <div class="card sx-you">
              <div class="who">
                <ng-container *ngTemplateOutlet="crest; context: { $implicit: t, size: 40 }" />
                <div>
                  <div class="kpi">{{ 'stats.dt.yourClub' | t }}</div>
                  <b>{{ t.name }}</b>
                </div>
              </div>
              <div>
                <div class="kpi">{{ 'stats.dt.league' | t }}</div>
                <div class="v">
                  @if (t.league; as l) {
                    {{ l.place }}.<small class="muted">{{ tierName(l.tier) }}</small>
                  } @else {
                    –
                  }
                </div>
              </div>
              <div>
                <div class="kpi">{{ 'udt.nav.table' | t }}</div>
                <div class="v">
                  {{ t.cups?.points ?? 0 }}<small class="muted">{{ 'stats.dt.points' | t }}</small>
                </div>
              </div>
              <div>
                <div class="kpi">{{ 'stats.col.matches' | t }}</div>
                <div class="v">{{ t.matchesWon }}–{{ t.matches - t.matchesWon }}</div>
              </div>
              <div>
                <div class="kpi">{{ 'stats.form' | t }}</div>
                <ng-container *ngTemplateOutlet="form; context: { $implicit: t.form }" />
              </div>
              <a class="go" routerLink="/udt/team">{{ 'stats.dt.mySquad' | t }} →</a>
            </div>
          }
          <div class="kpis">
            @for (k of totals(); track k.label) {
              <div class="card">
                <div class="kpi">{{ k.label | t }}</div>
                <div class="v">{{ k.value }}</div>
              </div>
            }
          </div>
          @if (!d.bots.length) {
            <div class="card">
              <na-empty [text]="'stats.dt.empty' | t" link="/udt/events" action="udt.nav.events" />
            </div>
          } @else {
            <div class="boards">
              @for (bd of boards(); track bd.title) {
                @if (bd.list.length) {
                  <div class="card board">
                    <div class="bt">
                      <h3>{{ bd.title | t }}</h3>
                      <a
                        class="small"
                        [routerLink]="['/stats/dt/bots']"
                        (click)="botSort.set(bd.sort)"
                        >{{ 'stats.dt.all' | t }} →</a
                      >
                    </div>
                    <ol>
                      @for (b of bd.list; track b.key; let i = $index) {
                        <li [class.me]="isMine(b)">
                          <span class="p">{{ i + 1 }}</span>
                          <span class="n"
                            ><ng-container *ngTemplateOutlet="bot; context: { $implicit: b }"
                          /></span>
                          <span class="x">{{ bd.value(b) }}</span>
                        </li>
                      }
                    </ol>
                  </div>
                }
              }
            </div>
            <div class="two">
              <div>
                <h2>{{ 'stats.dt.topTeams' | t }}</h2>
                <div class="card sx-wrap">
                  <table class="sx">
                    <tbody>
                      @for (t of teamView().slice(0, 5); track t.userId; let i = $index) {
                        <tr [class.me]="t.userId === meId()">
                          <td class="muted">{{ i + 1 }}</td>
                          <td class="stick">
                            <ng-container *ngTemplateOutlet="team; context: { $implicit: t }" />
                          </td>
                          <td class="r">{{ t.matchesWon }}–{{ t.matches - t.matchesWon }}</td>
                          <td>
                            <ng-container
                              *ngTemplateOutlet="form; context: { $implicit: t.form }"
                            />
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <h2>{{ 'stats.dt.tab.traits' | t }}</h2>
                <div class="card board">
                  <div class="bt">
                    <span class="small muted">{{ 'stats.dt.vsBase' | t }}</span>
                    <a class="small" routerLink="/stats/dt/traits">{{ 'stats.dt.all' | t }} →</a>
                  </div>
                  @if (d.traits.rows.length) {
                    <ol>
                      @for (x of d.traits.rows.slice(0, 5); track x.trait) {
                        <li>
                          <span class="sx-rar" [class]="'r-' + x.rarity">{{
                            'udt.rarity.' + x.rarity | t
                          }}</span>
                          <span class="n">{{ 'udt.trait.' + x.trait | t }}</span>
                          <span
                            class="x"
                            [class.sx-up]="delta(x) > 0"
                            [class.sx-down]="delta(x) < 0"
                            >{{ pp(delta(x)) }}</span
                          >
                        </li>
                      }
                    </ol>
                  } @else {
                    <p class="muted small">{{ 'stats.dt.noTraits' | t: { n: d.traits.min } }}</p>
                  }
                </div>
              </div>
            </div>
          }
        }
      }
    } @else if (loaded()) {
      <div class="card"><na-empty [text]="'season.noneYet' | t" /></div>
    }

    <ng-template #bot let-b>
      <span class="sx-bot"
        ><span class="sx-face" [class]="'r-' + b.rarity" [title]="'udt.rarity.' + b.rarity | t">{{
          b.skill
        }}</span
        ><span>
          @if (b.team?.tag) {
            <span class="sx-tag">{{ shortTag(b.team.tag) }}</span>
          }
          <a [routerLink]="['/udt/bot', b.botId]">{{ b.name }}</a></span
        ></span
      >
    </ng-template>
    <ng-template #crest let-t let-size="size">
      @if (t.crest) {
        <udt-crest [crest]="t.crest" [tag]="t.tag" [size]="size" />
      } @else {
        <span class="lg-tag" [class.me]="t.userId === meId()">{{ shortTag(t.tag) }}</span>
      }
    </ng-template>
    <ng-template #team let-t>
      <span class="lg-team">
        <ng-container *ngTemplateOutlet="crest; context: { $implicit: t, size: 22 }" />
        @if (t.value !== null) {
          <a class="nm" [routerLink]="['/udt/squads', t.userId]">{{ t.name }}</a>
        } @else {
          <span class="nm">{{ t.name }}</span>
        }
      </span>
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
    :host {
      display: block;
    }
    .kpis {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .kpis .card {
      margin: 0;
      padding: 12px 14px;
    }
    .kpis .v {
      font: 700 var(--fs-2xl) / 1.2 var(--font-mono);
    }
    .boards {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 22px;
    }
    .board {
      margin: 0;
    }
    .bt {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
    }
    .board ol {
      list-style: none;
      margin: 10px 0 0;
      padding: 0;
    }
    .board li {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 0;
      border-top: 1px solid var(--border);
    }
    .board li:first-child {
      border-top: 0;
    }
    .board li.me {
      background: var(--me-bg);
      margin: 0 -8px;
      padding: 7px 8px;
      border-radius: var(--radius-sm);
    }
    .p {
      width: 18px;
      color: var(--muted);
      font: 700 var(--fs-sm) var(--font-mono);
    }
    .n {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .x {
      font: 700 var(--fs-md) var(--font-mono);
    }
    .two {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
      gap: 14px;
    }
    .dv {
      position: relative;
      display: inline-grid;
      grid-template-columns: 60px 60px;
      width: 120px;
      height: 10px;
      vertical-align: middle;
    }
    .dv::after {
      content: '';
      position: absolute;
      left: 60px;
      top: -3px;
      bottom: -3px;
      width: 1px;
      background: var(--text-2);
    }
    .dv b {
      display: block;
      height: 100%;
    }
    .dv .neg {
      justify-self: end;
      background: var(--danger);
      border-radius: var(--radius-xs) 0 0 var(--radius-xs);
    }
    .dv .pos {
      background: var(--live);
      border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
    }
    .more {
      margin-top: 28px;
    }
    .links {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
    }
    .links a {
      border: 1px solid var(--line);
      border-radius: var(--radius-pill);
      padding: 6px 12px;
      font-size: var(--fs-sm);
    }
    @media (max-width: 900px) {
      .kpis {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .boards,
      .two {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    @media (max-width: 520px) {
      .kpis {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class StatsDt {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  readonly season = input<number | null>(null);
  readonly tab = input<DtTab>('overview');

  protected readonly data = signal<UdtStats | null>(null);
  protected readonly loaded = signal(false);
  protected readonly comp = signal<UdtComp | ''>((readPref('comp') as UdtComp | '') ?? '');
  protected readonly who = signal<'all' | 'mine'>('all');
  protected readonly query = signal('');
  protected readonly aiTeams = signal(true);
  protected readonly lab = signal(false);
  protected readonly rarity = signal<string>('');
  protected readonly botSort = signal<BotSort>('frags');

  protected readonly compOptions: Choice<UdtComp | ''>[] = [
    { value: '', label: 'stats.dt.compAll' },
    { value: 'league', label: 'udt.area.league' },
    { value: 'cup', label: 'udt.area.cups' },
    { value: 'challenge', label: 'udt.area.chall' },
  ];
  protected readonly whoOptions: Choice<'all' | 'mine'>[] = [
    { value: 'all', label: 'stats.dt.allBots' },
    { value: 'mine', label: 'stats.dt.mySquad' },
  ];
  protected readonly rarityOptions: Choice<string>[] = [
    { value: '', label: 'stats.dt.compAll' },
    ...RARITIES.map((r) => ({ value: r, label: `udt.rarity.${r}` })),
  ];
  protected readonly botCols: { key: BotSort; label: string; opt: boolean }[] = [
    { key: 'games', label: 'stats.dt.games', opt: true },
    { key: 'gamesWon', label: 'stats.dt.wl', opt: true },
    { key: 'frags', label: 'stats.col.frags', opt: false },
    { key: 'kd', label: 'stats.col.kd', opt: false },
    { key: 'efficiency', label: 'stats.col.efficiency', opt: true },
    { key: 'headshots', label: 'stats.col.headshots', opt: true },
    { key: 'bestSpree', label: 'stats.col.bestSpree', opt: true },
  ];

  protected readonly meId = computed(() => this.auth.me()?.id ?? '');
  protected readonly myTeam = computed(
    () => this.data()?.teams.find((t) => t.userId === this.meId()) ?? null,
  );
  /** The statistics keys of the viewer's bots (their last team was the viewer's). */
  protected readonly mineKeys = computed(
    () =>
      new Set(
        (this.data()?.bots ?? []).filter((b) => b.team?.userId === this.meId()).map((b) => b.key),
      ),
  );

  protected readonly botView = computed(() => {
    const q = this.query().trim().toLowerCase();
    const key = this.botSort();
    return (this.data()?.bots ?? [])
      .filter((b) => (this.who() === 'all' || this.isMine(b)) && (!q || matches(b, q)))
      .sort((a, b) => b[key] - a[key] || b.frags - a.frags || a.name.localeCompare(b.name));
  });
  protected readonly teamView = computed(() =>
    (this.data()?.teams ?? [])
      .filter((t) => this.aiTeams() || !t.ai)
      .sort(
        (a, b) =>
          rate(b) - rate(a) ||
          b.matchesWon - a.matchesWon ||
          b.gamesWon - a.gamesWon ||
          a.name.localeCompare(b.name),
      ),
  );
  protected readonly traitView = computed(() => {
    const d = this.data();
    if (!d) return [];
    const rows = this.lab() ? d.labTraits.rows : d.traits.rows;
    return rows.filter((x) => !this.rarity() || x.rarity === this.rarity());
  });
  protected readonly totals = computed(() => {
    const t = this.data()?.totals;
    if (!t) return [];
    const n = (v: number) => v.toLocaleString(this.i18n.locale());
    return [
      { label: 'stats.dt.games', value: n(t.games) },
      { label: 'stats.col.frags', value: n(t.frags) },
      { label: 'udt.area.cups', value: n(t.cups) },
      { label: 'stats.dt.leagueDays', value: n(t.leagueDays) },
      { label: 'udt.area.chall', value: n(t.challenges) },
      { label: 'stats.dt.botsPlayed', value: n(t.bots) },
    ];
  });
  protected readonly boards = computed(() => {
    const bots = this.data()?.bots ?? [];
    const top = (list: UdtStatBot[], key: BotSort) =>
      [...list].sort((a, b) => b[key] - a[key] || b.frags - a.frags).slice(0, 5);
    return [
      {
        title: 'stats.dt.board.frags',
        sort: 'frags' as const,
        list: top(bots, 'frags'),
        value: (b: UdtStatBot) => b.frags,
      },
      {
        title: 'stats.dt.board.kd',
        sort: 'kd' as const,
        list: top(
          bots.filter((b) => b.games >= KD_MIN_GAMES),
          'kd',
        ),
        value: (b: UdtStatBot) => this.kd(b.kd),
      },
      {
        title: 'stats.dt.board.wins',
        sort: 'gamesWon' as const,
        list: top(bots, 'gamesWon'),
        value: (b: UdtStatBot) => b.gamesWon,
      },
      {
        title: 'stats.dt.board.headshots',
        sort: 'headshots' as const,
        list: top(bots, 'headshots'),
        value: (b: UdtStatBot) => b.headshots,
      },
      {
        title: 'stats.dt.board.spree',
        sort: 'bestSpree' as const,
        list: top(bots, 'bestSpree'),
        value: (b: UdtStatBot) => b.bestSpree,
      },
      {
        title: 'stats.dt.board.rookies',
        sort: 'frags' as const,
        list: top(
          bots.filter((b) => b.phase === 'rookie'),
          'frags',
        ),
        value: (b: UdtStatBot) => b.frags,
      },
    ];
  });

  constructor() {
    effect(() => {
      const season = this.season();
      const comp = this.comp();
      untracked(() => void this.load(season, comp || null));
    });
  }

  /** Holders of the Dream Team records link to the bots' pages. */
  protected readonly botLink = (key: string) => {
    const b = this.data()?.bots.find((x) => x.key === key);
    return b ? { path: ['/udt/bot', b.botId] } : null;
  };

  protected isMine(b: UdtStatBot): boolean {
    return !!b.team && b.team.userId === this.meId();
  }
  protected setComp(c: UdtComp | '') {
    this.comp.set(c);
    writePref('comp', c);
  }
  protected sortBots(k: BotSort) {
    this.botSort.set(k);
  }
  protected pct = percent;
  protected kd(v: number): string {
    return v.toLocaleString(this.i18n.locale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  protected one(v: number): string {
    return v.toLocaleString(this.i18n.locale(), { maximumFractionDigits: 1 });
  }
  protected signed(v: number): string {
    const s = this.one(Math.abs(v));
    return v > 0.05 ? `+${s}` : v < -0.05 ? `−${s}` : '±0';
  }
  /** Win rate against the expectation in percentage points. */
  protected delta(x: UdtTraitMetaRow): number {
    return Math.round((x.winRate - x.expected) * 1000) / 10;
  }
  protected pp(d: number): string {
    return `${d > 0 ? '+' : d < 0 ? '−' : '±'}${this.one(Math.abs(d))} pp`;
  }
  /** Half the bar (60 px) is 15 percentage points. */
  protected bar(d: number): number {
    return Math.min(60, Math.round(Math.abs(d) * 4));
  }
  protected shortTag(tag: string): string {
    return tag.replace(/[[\]]/g, '').slice(0, 3);
  }
  protected tierName(t: number): string {
    return t === 0 ? 'Pro Series' : this.i18n.t('league.division', { n: t });
  }

  private async load(season: number | null, comp: UdtComp | null) {
    try {
      this.data.set(await this.api.statsUdt(season, comp));
    } catch {
      this.data.set(null);
    }
    this.loaded.set(true);
  }
}

const rate = (t: UdtStatTeam) => (t.matches ? t.matchesWon / t.matches : -1);
const matches = (b: UdtStatBot, q: string) =>
  b.name.toLowerCase().includes(q) || (b.team?.name.toLowerCase().includes(q) ?? false);

function readPref(k: string): string | null {
  try {
    return localStorage.getItem(`tourney.stats.dt.${k}`);
  } catch {
    return null;
  }
}

function writePref(k: string, v: string) {
  try {
    localStorage.setItem(`tourney.stats.dt.${k}`, v);
  } catch {
    // storage blocked: the filter only lasts until the page is left
  }
}
