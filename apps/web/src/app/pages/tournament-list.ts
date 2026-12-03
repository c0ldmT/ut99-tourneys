import { type Choice, Segment, Tabs } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MatchTile } from '../components/match-tile';
import { UdtPickDialog } from '../components/udt-pick-dialog';
import { brawlColor } from '../core/brawl';
import { challengeLabel } from '../core/live-items';
import { Api } from '../core/api';
import { Loading } from '../core/loading';
import { Auth } from '../core/auth';
import { UdtMark } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import { Guide } from '../components/guide';
import { scheduleText } from '../core/series-text';
import {
  beyond,
  byStart,
  forYou,
  inWorld,
  kindOfWorld,
  plannedEditions,
  readFilter,
  worldOf,
  type ForYou,
  type World,
} from '../core/start-page';
import type {
  MyBots,
  NowMatch,
  SeriesOverview,
  TournamentArchive,
  TournamentFilter,
  TournamentSummary,
  UdtBrawlView,
} from '../core/types';

/**
 * The games of one evening (one row of the list): the league's, or the challenges' of a day
 * (decision 340).
 */
interface Evening {
  id: string;
  at: string;
  label: string;
  type: 'league' | 'challenge';
  games: TournamentSummary[];
}

/** A row of the list: a tournament, an evening, or a planned edition of a series. */
type ListRow = { id: string; t?: TournamentSummary; ev?: Evening; plan?: SeriesOverview };

/** A live tile: a match, an evening, or a free for all. */
type LiveTile =
  | { id: string; kind: 'match'; t: TournamentSummary; n: NowMatch; mine: boolean }
  | { id: string; kind: 'evening'; ev: Evening }
  | { id: string; kind: 'ffa'; t: TournamentSummary; n: NowMatch };

/** One fact of a row: a label over its value (guideline 9); `opt`: hidden on phones. */
interface Fact {
  label: string;
  value: string;
  opt?: boolean;
  /** A fill meter under the value (percent). */
  meter?: number;
}

/** The filters are kept per browser (not search and series: those are a jump). */
const STORE = 'tourney.listFilter';
const RUNNING = ['running', 'paused'];
/** Result cards on the overview. */
const RESULTS = 4;

/**
 * The start page "Matches" (decisions 170, 426). Overview: for you, what is on now (a tile per
 * match), what comes up within a week (by day, planned series editions included), the last
 * results and the series. Archive: every finished and aborted tournament, by day, in pages. The
 * world (tournaments or Dream Team) and "only mine" hold for both; search, mode and outcome
 * only for the archive.
 */
@Component({
  selector: 'app-tournament-list',
  imports: [
    Guide,
    Segment,
    Tabs,
    EmptyState,
    RouterLink,
    TPipe,
    UdtMark,
    FormsModule,
    NgTemplateOutlet,
    MatchTile,
    UdtPickDialog,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="udt-head" [class.sx-dt]="world() === 'dt'">
      <div>
        <div class="kpi sx-kick">{{ 'list.kick.' + world() | t }}</div>
        <h1 class="disp">{{ 'list.title' | t }}</h1>
        <p class="muted sp-lead">{{ 'list.lead' | t }}</p>
      </div>
      @if (auth.me()?.isAdmin) {
        <a class="btn hide-sm" routerLink="/new">+ {{ 'list.new' | t }}</a>
      }
      <na-guide page="overview" />
    </div>

    <na-tabs [options]="viewTabs()" [value]="tab()" (valueChange)="go($event)" label="list.title" />

    <div class="sp-bar">
      @if (tab() === 'archive') {
        <input
          class="search"
          type="search"
          [ngModel]="qInput()"
          (ngModelChange)="typed($event)"
          [placeholder]="'list.search' | t"
          [attr.aria-label]="'list.search' | t"
        />
      }
      <!-- Without Dream Team every tournament is classic: no worlds. -->
      @if (auth.config().udt) {
        <na-segment
          variant="chips"
          class="fill"
          [options]="worldOptions"
          [value]="world()"
          (valueChange)="setWorld($event)"
          label="list.kind.label"
        />
      }
      @if (tab() === 'archive') {
        <span class="sp-more" [class.open]="moreOpen()">
          <na-segment
            variant="chips"
            class="fill"
            [options]="modeOptions"
            [value]="filter().mode ?? 'all'"
            (valueChange)="set({ mode: $event === 'all' ? undefined : $any($event) })"
            label="list.mode.label"
          />
          <na-segment
            variant="chips"
            class="fill"
            [options]="statusOptions"
            [value]="filter().status ?? 'all'"
            (valueChange)="set({ status: $event === 'all' ? undefined : $any($event) })"
            label="list.status.label"
          />
        </span>
        <button
          type="button"
          class="sp-morebtn"
          [attr.aria-expanded]="moreOpen()"
          (click)="moreOpen.set(!moreOpen())"
        >
          {{ 'list.moreFilters' | t }}
          @if (extraFilters()) {
            <span class="badge season">{{ extraFilters() }}</span>
          }
        </button>
      }
      <span class="grow"></span>
      <label class="switch"
        ><input
          type="checkbox"
          [checked]="!!filter().mine"
          (change)="set({ mine: $any($event.target).checked || undefined })"
        /><span class="tr"></span> {{ 'list.mine' | t }}</label
      >
    </div>

    <ng-template #badges let-t>
      @if (t.brawl) {
        <span class="badge brawl"
          ><span aria-hidden="true">⚡</span>{{ 'list.kind.brawl' | t }}</span
        >
      } @else if (t.challenge) {
        <span class="badge chall">{{ 'list.kind.challenge' | t }}</span>
      } @else if (t.league) {
        <span class="badge udt"><na-udt-mark [size]="14" />{{ 'list.kind.league' | t }}</span>
      } @else if (t.kind === 'udt') {
        <span class="badge udt"><na-udt-mark [size]="14" />{{ 'list.kind.cup' | t }}</span>
      }
      @if (t.game === 'mh') {
        <span class="badge mh">{{ 'list.mode.mh' | t }}</span>
      }
    </ng-template>

    <ng-template #facts let-list>
      <dl class="facts">
        @for (f of list; track f.label) {
          <div [class.opt]="f.opt">
            <dt>{{ f.label }}</dt>
            <dd>
              {{ f.value }}
              @if (f.meter !== undefined) {
                <span class="meter"><span [style.width.%]="f.meter"></span></span>
              }
            </dd>
          </div>
        }
      </dl>
    </ng-template>

    <ng-template #trophy>
      <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M7 4h10v5a5 5 0 0 1-10 0zM5 5H3v2a4 4 0 0 0 4 4M19 5h2v2a4 4 0 0 1-4 4M12 14v4M8 21h8"
          fill="none"
          stroke="var(--neuro)"
          stroke-width="2"
          stroke-linecap="round"
        />
      </svg>
    </ng-template>

    <!-- The viewer's part of a result: the place, or the own league game's outcome. -->
    <ng-template #me let-t>
      @if (meText(t); as m) {
        <span class="mep"
          ><span class="lg-chip me">{{ 'league.you' | t }}</span
          >{{ m }}</span
        >
      }
    </ng-template>

    <ng-template #result let-t>
      <div
        class="trow done"
        [class.udt]="t.kind === 'udt'"
        [class.chall]="!!t.challenge"
        [class.brawl]="!!t.brawl"
        [class.aborted]="t.phase === 'aborted'"
      >
        <span class="when"
          >{{ time(at(t)) }}<small>{{ shortDate(at(t)) }}</small></span
        >
        <span class="ttl"
          ><a class="nm" [routerLink]="['/t', t.id]">{{ rowName(t) }}</a
          ><ng-container *ngTemplateOutlet="badges; context: { $implicit: t }"
        /></span>
        <span class="res">
          @if (t.phase === 'aborted') {
            <span class="badge aborted">{{ 'phase.aborted' | t }}</span>
          } @else {
            @if (t.champion && !t.league && !t.challenge) {
              <span class="champ"><ng-container *ngTemplateOutlet="trophy" />{{ t.champion }}</span>
            }
            @if (finalText(t); as f) {
              <span class="fin"
                >{{ f.label }} <b>{{ f.score }}</b></span
              >
            }
          }
          <ng-container *ngTemplateOutlet="me; context: { $implicit: t }" />
        </span>
      </div>
    </ng-template>

    <ng-template #evening let-e let-done="done">
      <div class="tl-ev" [class.open]="isOpen(e.id)">
        <button
          type="button"
          class="trow tl-evhead udt"
          [class.chall]="e.type === 'challenge'"
          [class.done]="done"
          [attr.aria-expanded]="isOpen(e.id)"
          [attr.aria-controls]="e.id + '-list'"
          (click)="toggle(e.id)"
        >
          <span class="when"
            >{{ time(e.at) }}
            @if (done) {
              <small>{{ shortDate(e.at) }}</small>
            }
          </span>
          <span class="ttl"
            ><span class="nm">{{
              (e.type === 'challenge' ? 'list.ev.chTitle' : 'list.ev.title') | t
            }}</span>
            @if (e.type === 'challenge') {
              <span class="badge chall">{{ 'list.kind.challenge' | t }}</span>
            } @else {
              <span class="badge udt"><na-udt-mark [size]="14" />{{ 'list.kind.league' | t }}</span>
            }
          </span>
          <ng-container *ngTemplateOutlet="facts; context: { $implicit: eveningFacts(e) }" />
          <span class="act"
            >{{ 'list.ev.games' | t: { n: e.games.length } }}
            <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="m6 9 6 6 6-6"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              /></svg
          ></span>
        </button>
        <div class="tl-evlist" [id]="e.id + '-list'" [attr.inert]="isOpen(e.id) ? null : ''">
          <div>
            @for (g of e.games; track g.id) {
              <a class="h" [class.me]="vs(g).mine" [routerLink]="['/t', g.id]">
                <span class="d">{{ time(at(g)) }}</span>
                <span class="tl-evvs">{{ vs(g).home }} – {{ vs(g).away }}</span>
                @if (g.phase === 'aborted') {
                  <span class="badge aborted">{{ 'phase.aborted' | t }}</span>
                } @else if (finalText(g); as f) {
                  <span class="fin"
                    ><b>{{ f.score }}</b></span
                  >
                } @else if (vs(g).note; as n) {
                  <span class="muted">{{ n }}</span>
                }
              </a>
            }
            @if (!done) {
              @if (e.type === 'challenge') {
                <a class="all" routerLink="/udt/challenges/evenings">{{ 'list.ev.chAll' | t }} →</a>
              } @else {
                <a class="all" routerLink="/udt/league/day">{{ 'list.ev.conference' | t }} →</a>
              }
            }
          </div>
        </div>
      </div>
    </ng-template>

    @if (tab() === 'now') {
      @if (fyItems().length) {
        <section class="sp-sec" aria-labelledby="sp-fy">
          <div class="sp-h">
            <h2 id="sp-fy">{{ 'list.fy.title' | t }}</h2>
          </div>
          <div class="fy-cards">
            @for (i of fyShown(); track i.id; let first = $first) {
              <article class="fy-card" [class.urgent]="i.tone === 'hot'" [style.--ac]="tone(i)">
                <span class="fy-what">{{ i.what }}</span>
                <b class="fy-t">{{ i.title }}</b>
                @if (i.facts.length) {
                  <dl class="fy-facts">
                    @for (f of i.facts; track f.label) {
                      <div>
                        <dt>{{ f.label }}</dt>
                        <dd>{{ f.value }}</dd>
                      </div>
                    }
                  </dl>
                }
                <div class="fy-row">
                  @if (i.pick) {
                    <button
                      type="button"
                      [class.primary]="first"
                      [class.udt]="first"
                      (click)="pickFor(i)"
                    >
                      {{ i.action | t }}
                    </button>
                  } @else {
                    <a class="btn" [class.primary]="first" [routerLink]="i.link">{{
                      i.action | t
                    }}</a>
                  }
                </div>
              </article>
            }
          </div>
          @if (fyItems().length > fyMax) {
            <button type="button" class="link fy-more" (click)="fyAll.set(!fyAll())">
              {{
                fyAll() ? ('udt.fd.less' | t) : ('udt.fd.more' | t: { n: fyItems().length - fyMax })
              }}
            </button>
          }
        </section>
      }

      @if (liveTiles().length) {
        <section class="sp-sec" aria-labelledby="sp-live">
          <div class="sp-h">
            <span class="badge running">Live</span>
            <h2 id="sp-live">{{ 'list.liveTitle' | t }}</h2>
            <span class="n">{{ liveTiles().length }}</span>
          </div>
          <div class="sp-live">
            @for (x of liveTiles(); track x.id) {
              @switch (x.kind) {
                @case ('match') {
                  <na-match-tile [t]="$any(x).t" [now]="$any(x).n" [mine]="$any(x).mine" />
                }
                @case ('evening') {
                  @let e = $any(x).ev;
                  <div class="card ev-tile" [class.chall]="e.type === 'challenge'">
                    <div class="ev-top">
                      <a
                        [routerLink]="
                          e.type === 'challenge' ? '/udt/challenges/evenings' : '/udt/league/day'
                        "
                        >{{ (e.type === 'challenge' ? 'list.ev.chTitle' : 'list.ev.title') | t }}</a
                      >
                      <span class="badge running">{{ 'list.liveNow' | t }}</span>
                      @if (e.type === 'challenge') {
                        <span class="badge chall">{{ e.label }}</span>
                      } @else {
                        <span class="badge udt">{{ e.label }}</span>
                      }
                    </div>
                    @for (g of e.games; track g.id) {
                      <a
                        class="ev-row"
                        [class.me]="vs(g).mine"
                        [routerLink]="g.now ? ['/t', g.id, 'm', g.now.matchId] : ['/t', g.id]"
                      >
                        <span class="h"
                          >{{ vs(g).home }}
                          @if (vs(g).mine) {
                            <span class="lg-chip me">{{ 'league.you' | t }}</span>
                          }
                        </span>
                        <span class="s"
                          ><b class="a">{{ evScore(g, 0) }}</b> :
                          <b class="b">{{ evScore(g, 1) }}</b></span
                        >
                        <span class="w">{{ vs(g).away }}</span>
                      </a>
                    }
                  </div>
                }
                @case ('ffa') {
                  @let t = $any(x).t;
                  @let f = $any(x).n.ffa;
                  <!-- Neuro Brawl (decision 407): the standing of all, no pairing. -->
                  <a class="card ffa-tile" [routerLink]="['/t', t.id]">
                    <span class="mt-top">
                      <span class="mt-k">{{ t.name }}</span>
                      <span class="badge brawl"
                        ><span aria-hidden="true">⚡</span>{{ 'list.kind.brawl' | t }}</span
                      >
                    </span>
                    <span class="ffa">
                      <span class="ffa-in">
                        <b class="mono">{{
                          f.mode === 'lms' ? f.alive : (f.top[0]?.value ?? 0)
                        }}</b>
                        <span class="small">{{
                          f.mode === 'lms'
                            ? ('list.brawlAlive' | t: { n: f.size })
                            : ('list.brawlKills' | t: { n: f.limit })
                        }}</span>
                      </span>
                      <ol class="ffa-top">
                        @for (p of f.top; track p.id; let i = $index) {
                          <li>
                            <span class="mono pos">{{ i + 1 }}</span>
                            <i [style.background]="color(p.slot)" aria-hidden="true"></i>
                            <span class="fn">{{ p.name }}</span>
                            <b class="mono">{{ p.value }}</b>
                          </li>
                        }
                      </ol>
                    </span>
                    <span class="mt-ft">
                      <span class="tag">{{
                        (f.mode === 'lms' ? 'list.brawlLives' : 'list.brawlByKills') | t
                      }}</span>
                      @if ($any(x).n.live?.map ?? $any(x).n.map; as map) {
                        <span class="tag">{{ map }}</span>
                      }
                      <span class="mt-go">{{ 'list.toEvent' | t }} →</span>
                    </span>
                  </a>
                }
              }
            }
          </div>
        </section>
      }

      <section class="sp-sec" aria-labelledby="sp-next">
        <div class="sp-h">
          <h2 id="sp-next">{{ 'list.next' | t }}</h2>
          <span class="n">{{ upcomingCount() }}</span>
          <a class="go" routerLink="/calendar">{{ 'list.toCalendar' | t }} →</a>
        </div>
        <div class="tlist">
          @for (g of upcomingGroups(); track g.label) {
            <div class="gttl">{{ g.label }}</div>
            @for (r of g.items; track r.id) {
              @if (r.ev; as e) {
                <ng-container *ngTemplateOutlet="evening; context: { $implicit: e, done: false }" />
              } @else if (r.plan; as s) {
                <!-- A planned edition of a series: no tournament yet (decision 426). -->
                <div class="trow plan" [class.udt]="s.kind === 'udt'">
                  <span class="when">{{ time(s.next!.at) }}</span>
                  <span class="ttl"
                    ><span class="nm">{{ s.next!.name }}</span
                    ><ng-container
                      *ngTemplateOutlet="
                        badges;
                        context: { $implicit: { kind: s.kind, game: s.game } }
                      "
                  /></span>
                  <ng-container *ngTemplateOutlet="facts; context: { $implicit: planFacts(s) }" />
                  <span class="act"
                    ><span class="lg-chip">{{ 'list.planned' | t }}</span></span
                  >
                </div>
              } @else if (r.t; as t) {
                <div
                  class="trow"
                  [class.udt]="t.kind === 'udt'"
                  [class.chall]="!!t.challenge"
                  [class.brawl]="!!t.brawl"
                >
                  <span class="when">{{ t.scheduledAt ? time(t.scheduledAt) : '–' }}</span>
                  <span class="ttl"
                    ><a class="nm" [routerLink]="link(t)">{{ rowName(t) }}</a
                    ><ng-container *ngTemplateOutlet="badges; context: { $implicit: t }"
                  /></span>
                  <ng-container *ngTemplateOutlet="facts; context: { $implicit: rowFacts(t) }" />
                  <span class="act">
                    @switch (action(t)) {
                      @case ('register') {
                        <button type="button" [disabled]="busy()" (click)="register(t)">
                          {{ 'list.register' | t }}
                        </button>
                      }
                      @case ('in') {
                        <span class="lg-chip ok">✓ {{ inText(t) }}</span>
                      }
                      @case ('checkIn') {
                        <span class="lg-chip ci">{{ 'list.stateCheckIn' | t }}</span>
                      }
                      @case ('wait') {
                        <span class="lg-chip">{{ 'list.waitlist' | t }}</span>
                      }
                      @case ('closed') {
                        <span class="lg-chip">{{ closedText(t) }}</span>
                      }
                    }
                  </span>
                  @if (t.myBots; as mb) {
                    <!-- The team's bots for the cup (383, 393), picked here (decision 426). -->
                    <span class="tbots">
                      <span class="lbl">{{ 'udt.pick.plays' | t }}</span>
                      @for (n of mb.names; track $index) {
                        <span class="bchip" [class.tired]="mb.tired.includes(n)">{{ n }}</span>
                      }
                      <span class="src">{{
                        (mb.picked ? 'udt.pick.picked' : 'udt.pick.lineup') | t
                      }}</span>
                      @if (mb.tired.length) {
                        <span class="sta-tired">{{
                          'udt.pick.tired' | t: { n: mb.tired.length }
                        }}</span>
                      }
                      @if (mb.standing; as f) {
                        <span class="dchip" [class.in]="f.inNow">{{
                          f.inNow
                            ? ('udt.draw.in' | t: { n: f.rank, size: f.size })
                            : ('udt.draw.wait' | t: { n: f.rank - f.size })
                        }}</span>
                      }
                      @if (t.phase === 'draft') {
                        <button type="button" class="pick" (click)="pick(t, mb)">
                          {{ (mb.picked ? 'udt.pick.change' : 'udt.pick.open') | t }}
                        </button>
                      }
                    </span>
                  }
                </div>
              }
            }
          } @empty {
            <na-empty [text]="'list.nothingNext' | t" link="/calendar" action="nav.calendar" />
          }
        </div>
      </section>
      <udt-pick-dialog (saved)="repicked()" />

      <section class="sp-sec" aria-labelledby="sp-res">
        <div class="sp-h">
          <h2 id="sp-res">{{ 'list.recent' | t }}</h2>
          <a class="go" routerLink="/" [queryParams]="{ view: 'archive' }"
            >{{ 'list.toArchive' | t }} →</a
          >
        </div>
        @if (resultRows().length) {
          <div class="sp-results">
            @for (r of resultRows(); track r.id) {
              @if (r.ev; as e) {
                <a
                  class="card rc udt"
                  [routerLink]="
                    e.type === 'challenge'
                      ? '/udt/challenges/evenings'
                      : ['/t', (mineOf(e) ?? e.games[0]).id]
                  "
                >
                  <span class="rc-top"
                    ><span class="d">{{ dayTime(e.at) }}</span>
                    @if (e.type === 'challenge') {
                      <span class="badge chall">{{ 'list.kind.challenge' | t }}</span>
                    } @else {
                      <span class="badge udt"
                        ><na-udt-mark [size]="14" />{{ 'list.kind.league' | t }}</span
                      >
                    }
                  </span>
                  <span class="rc-nm"
                    >{{ (e.type === 'challenge' ? 'list.ev.chTitle' : 'list.ev.title') | t }}
                    {{ e.label }}</span
                  >
                  <span class="muted small">{{ 'list.ev.games' | t: { n: e.games.length } }}</span>
                  @if (mineOf(e); as m) {
                    @if (finalText(m); as f) {
                      <span class="fin"
                        >{{ 'list.yourGame' | t }}: {{ vs(m).home }} <b>{{ f.score }}</b>
                        {{ vs(m).away }}</span
                      >
                    }
                    <ng-container *ngTemplateOutlet="me; context: { $implicit: m }" />
                  }
                </a>
              } @else if (r.t; as t) {
                <a
                  class="card rc"
                  [class.udt]="t.kind === 'udt'"
                  [class.aborted]="t.phase === 'aborted'"
                  [routerLink]="['/t', t.id]"
                >
                  <span class="rc-top"
                    ><span class="d">{{ dayTime(at(t)) }}</span
                    ><ng-container *ngTemplateOutlet="badges; context: { $implicit: t }"
                  /></span>
                  <span class="rc-nm">{{ rowName(t) }}</span>
                  @if (t.phase === 'aborted') {
                    <span class="badge aborted">{{ 'phase.aborted' | t }}</span>
                  } @else if (t.champion) {
                    <span class="champ"
                      ><ng-container *ngTemplateOutlet="trophy" />{{ t.champion }}</span
                    >
                  }
                  @if (finalText(t); as f) {
                    <span class="fin"
                      >{{ f.label }} <b>{{ f.score }}</b> {{ f.vs }}</span
                    >
                  }
                  <ng-container *ngTemplateOutlet="me; context: { $implicit: t }" />
                </a>
              }
            }
          </div>
        } @else {
          <div class="tlist"><na-empty [text]="'list.nothingDone' | t" /></div>
        }
      </section>

      @if (seriesShown().length) {
        <section class="sp-sec" aria-labelledby="sp-series">
          <div class="sp-h">
            <h2 id="sp-series">{{ 'series.title' | t }}</h2>
            <span class="n">{{ seriesShown().length }}</span>
          </div>
          <div class="sp-series">
            @for (s of seriesShown(); track s.id) {
              <button
                type="button"
                class="sst"
                [class.udt]="s.kind === 'udt'"
                [title]="'list.seriesAll' | t: { n: s.finished + s.aborted }"
                (click)="openSeries(s)"
              >
                <b>{{ s.name }}</b>
                <span class="l"
                  ><em>{{ 'list.seriesWhen' | t }}</em
                  >{{ schedule(s) }}</span
                >
                <span class="l"
                  ><em>{{ 'list.seriesNext' | t }}</em
                  >{{ s.next ? dayTime(s.next.at) : '–' }}</span
                >
                <span class="l"
                  ><em>{{ 'list.seriesLast' | t }}</em
                  >{{ s.recent[0]?.champion ?? '–' }}</span
                >
              </button>
            }
          </div>
        </section>
      }
    } @else {
      <section class="sp-sec" aria-labelledby="sp-arch">
        <div class="sp-h">
          <h2 id="sp-arch">{{ 'list.view.archive' | t }}</h2>
          @if (archive(); as a) {
            <span class="n">{{ 'list.archiveTotal' | t: { n: a.total } }}</span>
            @if (a.aborted) {
              <span class="n">{{ 'list.archiveAborted' | t: { n: a.aborted } }}</span>
            }
          }
          @if (filter().series) {
            <button type="button" class="chip-x" (click)="set({ series: undefined })">
              {{ 'list.seriesFilter' | t: { name: seriesName() } }} ×
            </button>
          }
        </div>
        <div class="tlist">
          @for (g of archiveGroups(); track g.label) {
            <div class="gttl">{{ g.label }}</div>
            @for (r of g.items; track r.id) {
              @if (r.ev; as e) {
                <ng-container *ngTemplateOutlet="evening; context: { $implicit: e, done: true }" />
              } @else if (r.t; as t) {
                <ng-container *ngTemplateOutlet="result; context: { $implicit: t }" />
              }
            }
          } @empty {
            @if (archive()) {
              <na-empty [text]="'list.nothingFound' | t" />
            }
          }
          @if (archive()?.next) {
            <div class="foot">
              <button type="button" [disabled]="moreBusy()" (click)="more()">
                {{ 'list.moreN' | t: { n: archive()!.total - archiveItems().length } }}
              </button>
            </div>
          }
        </div>
      </section>
    }
  `,
  styles: `
    .sp-lead {
      margin-top: 8px;
    }
    na-tabs {
      margin-bottom: 14px;
    }
    .badge.mh {
      color: #ffb36b;
      border-color: rgba(255, 160, 80, 0.4);
      background: rgba(255, 160, 80, 0.08);
    }
    /* The free for all's standing on its live tile (decision 407). */
    .ffa {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 16px;
      align-items: center;
    }
    .ffa-in {
      display: grid;
      justify-items: center;
      gap: 2px;
      min-width: 74px;
      padding: 6px 10px;
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--brawl) 12%, transparent);
    }
    .ffa-in b {
      font-size: var(--fs-3xl);
      line-height: 1;
      color: var(--brawl);
    }
    .ffa-in span {
      color: var(--text-2);
      text-align: center;
    }
    .ffa-top {
      display: grid;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .ffa-top li {
      display: grid;
      grid-template-columns: 16px 10px minmax(0, 1fr) auto;
      gap: 8px;
      align-items: center;
    }
    .ffa-top .pos {
      color: var(--muted);
      font-size: var(--fs-sm);
    }
    .ffa-top i {
      width: 10px;
      height: 10px;
      border-radius: 50%;
    }
    .ffa-top .fn {
      overflow-wrap: anywhere;
      font-weight: 600;
    }
    .ffa-top li:first-child .fn {
      color: var(--brawl);
    }
    @media (max-width: 640px) {
      .hide-sm,
      .sp-lead {
        display: none;
      }
    }
  `,
})
export class TournamentListPage {
  protected readonly auth = inject(Auth);
  protected readonly i18n = inject(I18n);
  private readonly api = inject(Api);
  private readonly loading = inject(Loading);
  private readonly router = inject(Router);

  /** The query parameter `view` (archive), bound by the router. */
  readonly view = input<string | undefined>(undefined);
  protected readonly tab = computed(() => (this.view() === 'archive' ? 'archive' : 'now'));

  protected readonly worldOptions: Choice<World>[] = [
    { value: 'all', label: 'list.world.all' },
    { value: 't', label: 'list.world.t' },
    { value: 'dt', label: 'list.world.dt' },
  ];
  protected readonly modeOptions: Choice[] = ['all', '1v1', 'team', 'mh'].map((m) => ({
    value: m,
    label: 'list.mode.' + m,
  }));
  protected readonly statusOptions: Choice[] = ['all', 'finished', 'aborted'].map((x) => ({
    value: x,
    label: 'list.status.' + x,
  }));

  protected readonly filter = signal<TournamentFilter>(readFilter(stored()));
  /** The filter as it counts: without Dream Team there are no worlds. */
  private readonly serverFilter = computed(() =>
    this.auth.config().udt ? this.filter() : { ...this.filter(), kind: undefined },
  );
  protected readonly world = computed(() => worldOf(this.serverFilter()));
  /** Phones: mode and outcome of the archive behind "More filters". */
  protected readonly moreOpen = signal(false);
  protected readonly extraFilters = computed(
    () => Number(!!this.filter().mode) + Number(!!this.filter().status),
  );
  /** The search as typed (the filter follows after a short pause). */
  protected readonly qInput = signal('');
  private typing?: ReturnType<typeof setTimeout>;

  protected readonly active = signal<TournamentSummary[] | null>(null);
  protected readonly series = signal<SeriesOverview[]>([]);
  protected readonly recent = signal<TournamentSummary[]>([]);
  protected readonly doneTotal = signal<number | null>(null);
  protected readonly archive = signal<TournamentArchive | null>(null);
  protected readonly archiveItems = signal<TournamentSummary[]>([]);
  protected readonly moreBusy = signal(false);
  protected readonly busy = signal(false);
  private readonly opened = signal<ReadonlySet<string>>(new Set());
  /** Answers of older requests are dropped. */
  private req = 0;
  /** The clock for "within a week" and "within two days", ticking with the refresh. */
  private readonly nowMs = signal(Date.now());

  protected readonly viewTabs = computed((): Choice[] => [
    { value: 'now', label: 'list.view.now' },
    { value: 'archive', label: 'list.view.archive', badge: this.doneTotal() },
  ]);

  private readonly shownActive = computed(() =>
    [...(this.active() ?? []), ...this.plannedBrawl()].filter((t) =>
      this.matches(t, this.serverFilter()),
    ),
  );
  /** The week's Neuro Brawl (decision 404). */
  private readonly brawlView = signal<UdtBrawlView | null>(null);
  /**
   * The Neuro Brawl before its field is drawn: no tournament yet, so a row of its own under
   * "Coming up" that leads to the event page (from the lock on, its tournament takes over).
   */
  private readonly plannedBrawl = computed((): TournamentSummary[] => {
    const b = this.brawlView()?.brawl;
    if (!b || b.status !== 'open' || b.tournamentId) return [];
    return [
      {
        id: 'brawl-' + b.id,
        name: 'Neuro Brawl ' + b.week.replace(/^\d+-W/, 'KW '),
        phase: 'draft',
        format: 'ffa',
        size: b.size,
        teamSize: 1,
        game: 'dm',
        teams: 0,
        registered: b.players + b.aiTeams,
        registeredMe: b.entered,
        registrationOpen: true,
        scheduledAt: b.scheduledAt,
        createdAt: b.scheduledAt,
        kind: 'udt',
        brawl: {
          id: b.id,
          season: 0,
          week: b.week,
          mode: b.mode,
          size: b.size,
          mine: b.entered,
          planned: true,
          map: b.map,
        },
      },
    ];
  });

  /** "For you": the viewer's check-in, match and registrations (decision 426). */
  protected readonly fyItems = computed(() =>
    forYou(
      (this.active() ?? []).filter((t) => inWorld(t, this.serverFilter().kind)),
      this.nowMs(),
      (k, p) => this.i18n.t(k, p),
      (iso) => this.i18n.when(iso, 'relative'),
    ),
  );

  /** Cards shown before "n more" (as on the hub). */
  protected readonly fyMax = 3;
  protected readonly fyAll = signal(false);
  protected readonly fyShown = computed(() =>
    this.fyAll() ? this.fyItems() : this.fyItems().slice(0, this.fyMax),
  );

  /** Running tournaments. */
  protected readonly live = computed(() =>
    this.shownActive().filter((t) => RUNNING.includes(t.phase)),
  );
  /**
   * The live tiles: a tile per match being played (the viewer's first), a league or challenge
   * evening as one tile (294, 340), a free for all as its standing (407).
   */
  protected readonly liveTiles = computed((): LiveTile[] => {
    const own: LiveTile[] = [];
    const rest: LiveTile[] = [];
    for (const r of this.fold(this.live(), 'live')) {
      if (r.ev) {
        (this.mineOf(r.ev) ? own : rest).push({ id: r.id, kind: 'evening', ev: r.ev });
        continue;
      }
      const t = r.t!;
      for (const n of [t.now, ...(t.alsoNow ?? [])]) {
        if (!n) continue;
        if (n.ffa) {
          rest.push({ id: t.id + n.matchId, kind: 'ffa', t, n });
          continue;
        }
        const mine = t.myMatch?.matchId === n.matchId;
        (mine ? own : rest).push({ id: t.id + n.matchId, kind: 'match', t, n, mine });
      }
    }
    return [...own, ...rest];
  });

  /** A live evening game's frags (a dash before it starts). */
  protected evScore(g: TournamentSummary, i: 0 | 1): string | number {
    const n = g.now;
    return n?.live?.scores?.[n.entrants[i]] ?? '–';
  }

  /** The two teams of an evening's game, the user's own, and a note (league round, main fight). */
  protected vs(g: TournamentSummary): {
    home: string;
    away: string;
    mine: boolean;
    note: string | null;
  } {
    const tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    if (g.challenge) {
      const c = g.challenge;
      return {
        home: c.home,
        away: c.away,
        mine: c.mine,
        note: c.main || c.mode === 'mh' ? challengeLabel(c, tr) : null,
      };
    }
    const l = g.league!;
    return {
      home: l.home,
      away: l.away,
      mine: l.mine,
      note: l.kind !== 'league' ? tr(`league.kind.${l.kind}`) : null,
    };
  }

  /** Everything else not over yet within a week, by start (undated last, decision 426). */
  private readonly upcoming = computed(() =>
    byStart(this.shownActive().filter((t) => !RUNNING.includes(t.phase))).filter(
      (t) => !beyond(t.scheduledAt, this.nowMs()),
    ),
  );
  /** The planned editions of the series (no tournament yet) as rows (decision 426). */
  private readonly planned = computed(() =>
    // Only mine: a series edition without a tournament has nobody registered yet.
    this.filter().mine ? [] : plannedEditions(this.seriesShown(), this.nowMs()),
  );
  protected readonly upcomingCount = computed(() => this.upcoming().length + this.planned().length);
  protected readonly upcomingGroups = computed(() => {
    const rows: { at: string | null; row: ListRow }[] = [];
    for (const r of this.fold(this.upcoming(), 'next'))
      rows.push({ at: r.ev ? r.ev.at : (r.t!.scheduledAt ?? null), row: r });
    for (const s of this.planned())
      rows.push({ at: s.next!.at, row: { id: 'plan-' + s.id, plan: s } });
    // Dated by start, the undated last (in their order).
    const dated = rows
      .filter((x) => x.at)
      .sort((a, b) => (a.at! < b.at! ? -1 : a.at! > b.at! ? 1 : 0));
    const ordered = [...dated, ...rows.filter((x) => !x.at)];
    const out: { label: string; items: ListRow[] }[] = [];
    for (const x of ordered) {
      const label = x.at ? this.dayLabel(x.at) : this.i18n.t('list.noDate');
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(x.row);
      else out.push({ label, items: [x.row] });
    }
    return out;
  });
  /** The last results: four cards, an evening as one. */
  protected readonly resultRows = computed(() =>
    this.fold(this.recent(), 'recent').slice(0, RESULTS),
  );
  protected readonly archiveGroups = computed(() =>
    this.rowGroups(this.archiveItems(), (t) => this.at(t), ''),
  );
  protected readonly seriesShown = computed(() => {
    const f = this.serverFilter();
    return this.series().filter((s) => {
      if (f.kind === 'dt' && s.kind !== 'udt') return false;
      if (f.kind === 'classic' && s.kind === 'udt') return false;
      if (f.mine && !(s.next?.id && this.activeById().get(s.next.id)?.registeredMe)) return false;
      return true;
    });
  });
  protected readonly activeById = computed(
    () => new Map((this.active() ?? []).map((t) => [t.id, t])),
  );
  protected readonly seriesName = computed(
    () => this.series().find((s) => s.id === this.filter().series)?.name ?? '…',
  );

  constructor() {
    void this.loadActive();
    void this.loadSeries();
    // The server-side part: the last results (overview) or the archive's first page.
    effect(() => {
      const f = this.serverFilter();
      const tab = this.tab();
      untracked(() => void (tab === 'archive' ? this.loadArchive(f) : this.loadRecent(f)));
    });
    effect(() => {
      const { kind, mode, mine, status } = this.filter();
      try {
        localStorage.setItem(STORE, JSON.stringify({ kind, mode, mine, status }));
      } catch {
        // storage unavailable: the filters are not kept
      }
    });
    // While something runs or a check-in is on, scores and states change: refresh.
    const timer = setInterval(() => {
      this.nowMs.set(Date.now());
      const on = (this.active() ?? []).some(
        (t) => RUNNING.includes(t.phase) || t.phase === 'checkIn',
      );
      if (on) this.loading.background(() => void this.loadActive());
    }, 4000);
    const destroy = inject(DestroyRef);
    destroy.onDestroy(() => {
      clearInterval(timer);
      clearTimeout(this.typing);
    });
  }

  protected go(view: string) {
    void this.router.navigate(['/'], {
      queryParams: { view: view === 'archive' ? 'archive' : null },
      queryParamsHandling: 'merge',
    });
  }

  protected set(change: Partial<TournamentFilter>) {
    this.filter.update((f) => ({ ...f, ...change }));
  }

  protected setWorld(w: World) {
    this.set({ kind: kindOfWorld(w) });
  }

  protected typed(q: string) {
    this.qInput.set(q);
    clearTimeout(this.typing);
    this.typing = setTimeout(() => this.set({ q: q.trim() || undefined }), 250);
  }

  /** A series tile: its whole archive (not only the viewer's own). */
  protected openSeries(s: SeriesOverview) {
    this.set({ series: s.id, status: undefined, mine: undefined });
    this.go('archive');
  }

  protected isOpen(id: string) {
    return this.opened().has(id);
  }

  protected toggle(id: string) {
    this.opened.update((o) => {
      const n = new Set(o);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }

  protected async more() {
    const a = this.archive();
    if (!a?.next || this.moreBusy()) return;
    this.moreBusy.set(true);
    const req = this.req;
    try {
      const page = await this.api.archive(this.serverFilter(), 20, a.next);
      // Filters changed meanwhile (a new first page): this page belongs to the old list.
      if (req !== this.req || this.archive() !== a) return;
      this.archive.set(page);
      this.archiveItems.update((l) => [...l, ...page.items]);
    } catch {
      // the toast shows the error
    } finally {
      this.moreBusy.set(false);
    }
  }

  private readonly pickDlg = viewChild.required(UdtPickDialog);

  /** Picks the bots of a cup the team is in (decision 383). */
  protected pick(t: TournamentSummary, mb: MyBots): void {
    void this.pickDlg().open({
      kind: 'cup',
      id: t.id,
      title: t.name,
      teamSize: t.teamSize,
      mode: t.game === 'mh' ? 'mh' : 'dm',
      picks: mb.picked ? mb.ids : null,
    });
  }

  /** "For you": a cup's bots open the pick dialog. */
  protected pickFor(i: ForYou): void {
    const t = this.activeById().get(String(i.link[1]));
    if (t?.myBots) this.pick(t, t.myBots);
  }

  protected repicked(): void {
    void this.loadActive();
  }

  /** Registers from the row (decision 426); the toast says it worked or why not. */
  protected async register(t: TournamentSummary) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      await this.api.register(t.id);
      await this.loadActive();
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
    }
  }

  private async loadActive() {
    try {
      this.active.set(await this.api.tournaments());
    } catch {
      // the toast shows the error
    }
    if (this.auth.config().udtBrawl)
      this.api.udtBrawl(true).then(
        (v) => this.brawlView.set(v),
        () => this.brawlView.set(null),
      );
  }

  /** A bot's colour in a free for all: its place in the field, as on the live map. */
  protected color(slot: number): string {
    return brawlColor(slot);
  }

  protected tone(i: ForYou): string {
    return i.tone === 'hot'
      ? 'var(--hot)'
      : i.tone === 'dt'
        ? 'var(--udt)'
        : i.tone === 'chall'
          ? 'var(--chall)'
          : 'var(--accent)';
  }

  /** Where a row leads: the tournament, a planned Neuro Brawl to its event page. */
  protected link(t: TournamentSummary): unknown[] {
    return t.brawl?.planned ? ['/udt/brawl'] : ['/t', t.id];
  }

  private async loadSeries() {
    try {
      this.series.set(await this.api.seriesOverview());
    } catch {
      // the toast shows the error
    }
  }

  private async loadRecent(f: TournamentFilter) {
    const req = ++this.req;
    try {
      // An evening has many games: enough results for the cards with the evenings folded.
      const page = await this.api.archive(
        { ...f, q: undefined, mode: undefined, status: undefined, series: undefined },
        30,
      );
      if (req !== this.req) return;
      this.recent.set(page.items);
      this.doneTotal.set(page.total);
    } catch {
      // the toast shows the error
    }
  }

  private async loadArchive(f: TournamentFilter) {
    const req = ++this.req;
    try {
      const page = await this.api.archive(f, 20);
      if (req !== this.req) return;
      this.archive.set(page);
      this.archiveItems.set(page.items);
      this.doneTotal.set(page.total);
    } catch {
      // the toast shows the error
    }
  }

  /** The filters in the browser (the overview: its lists are complete). */
  private matches(t: TournamentSummary, f: TournamentFilter): boolean {
    if (!inWorld(t, f.kind)) return false;
    if (f.mine && !t.registeredMe) return false;
    return true;
  }

  /** When a tournament was (or is) played: its start, else its creation. */
  protected at(t: TournamentSummary): string {
    return t.scheduledAt ?? t.createdAt;
  }

  /** A row's name: a league game or challenge by its pairing (their names carry dotted lines). */
  protected rowName(t: TournamentSummary): string {
    if (t.league) return `${t.league.home} – ${t.league.away}`;
    if (t.challenge) return `${t.challenge.home} – ${t.challenge.away}`;
    return t.name;
  }

  /** The facts of a row coming up: mode, format, places (guideline 9: label over value). */
  protected rowFacts(t: TournamentSummary): Fact[] {
    const tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    if (t.brawl) {
      const b = t.brawl;
      return [
        {
          label: tr('list.f.mode'),
          value: tr(b.mode === 'lms' ? 'udt.brawl.mode.lms' : 'udt.brawl.mode.dm'),
        },
        { label: tr('list.f.field'), value: tr('list.brawlBots', { n: b.size }) },
        ...(b.map ? [{ label: tr('list.f.map'), value: b.map, opt: true }] : []),
      ];
    }
    if (t.league || t.challenge) {
      const out: Fact[] = [];
      if (t.league)
        out.push({
          label: tr('list.f.round'),
          value: t.league.matchday
            ? tr('list.ev.matchday', { n: t.league.matchday })
            : tr(`league.kind.${t.league.kind}`),
        });
      if (t.challenge) {
        const c = t.challenge;
        out.push({ label: tr('list.f.mode'), value: this.modeText(c.mode, c.teamSize) });
        if (c.bestOf > 1) out.push({ label: tr('list.f.format'), value: 'Bo' + c.bestOf });
      }
      return out;
    }
    const n = t.teamSize > 1 ? t.teams : t.registered;
    return [
      { label: tr('list.f.mode'), value: this.modeText(t.game, t.teamSize) },
      { label: tr('list.f.format'), value: tr('format.' + t.format), opt: true },
      {
        label: tr('list.f.places'),
        value: tr(t.teamSize > 1 ? 'list.placesTeams' : 'list.places', { n, size: t.size }),
        meter: Math.min(100, (100 * n) / Math.max(1, t.size)),
      },
    ];
  }

  /** A planned series edition: the series, mode and places. */
  protected planFacts(s: SeriesOverview): Fact[] {
    const tr = (k: string) => this.i18n.t(k);
    return [
      { label: tr('list.f.series'), value: s.name },
      { label: tr('list.f.mode'), value: this.modeText(s.game, s.teamSize) },
    ];
  }

  /** An evening row: its matchdays (or main fight) and the viewer's game. */
  protected eveningFacts(e: Evening): Fact[] {
    const out: Fact[] = [
      {
        label: this.i18n.t(e.type === 'league' ? 'list.f.round' : 'list.f.main'),
        value: e.label,
      },
    ];
    const m = this.mineOf(e);
    if (m) {
      const v = this.vs(m);
      const f = this.finalText(m);
      out.push({
        label: this.i18n.t('list.yourGame'),
        value: f ? `${v.home} ${f.score} ${v.away}` : `${v.home} – ${v.away}`,
      });
    }
    return out;
  }

  private modeText(game: string | undefined, teamSize: number): string {
    const tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    const mode = teamSize > 1 ? tr('team.mode', { k: teamSize }) : '1v1';
    return game === 'mh' ? `${tr('list.mode.mh')} ${mode}` : mode;
  }

  /** What the row offers: register, registered, check-in, waiting list, closed. */
  protected action(t: TournamentSummary): 'register' | 'in' | 'checkIn' | 'wait' | 'closed' | '' {
    if (t.phase === 'checkIn') return 'checkIn';
    if (t.brawl) return t.brawl.mine ? 'in' : t.brawl.planned ? '' : 'closed';
    if (t.registeredMe) return 'in';
    if (t.league || t.challenge) return '';
    if (t.phase === 'draft' && t.registrationOpen) {
      const n = t.teamSize > 1 ? t.teams : t.registered;
      // Dream Team cups take more teams than places and draw (decision 393).
      return n >= t.size && t.kind === 'udt' ? 'wait' : 'register';
    }
    return 'closed';
  }

  protected inText(t: TournamentSummary): string {
    return this.i18n.t(t.brawl ? 'list.brawlIn' : t.kind === 'udt' ? 'list.youEntered' : 'list.in');
  }

  protected closedText(t: TournamentSummary): string {
    return this.i18n.t(
      t.phase === 'seeded' ? 'phase.seeded' : t.brawl ? 'list.brawlSet' : 'list.closed',
    );
  }

  /** The final of a result: "Final 3 : 1 against Tim" (fixtures: the score). */
  protected finalText(t: TournamentSummary): { label: string; score: string; vs: string } | null {
    const f = t.final;
    if (!f?.score) return null;
    const fixture = !!(t.league || t.challenge);
    const win = t.champion
      ? f.names[0] === t.champion
        ? 0
        : f.names[1] === t.champion
          ? 1
          : 0
      : 0;
    const lose = 1 - win;
    // The winner's score first ("3 : 1 against the loser"); fixtures as played (home first).
    const [a, b] = fixture ? f.score : [f.score[win]!, f.score[lose]!];
    return {
      label: this.i18n.t(fixture ? 'list.score' : 'list.final'),
      score: `${a} : ${b}`,
      vs: fixture ? '' : this.i18n.t('list.against', { name: f.names[lose]! }),
    };
  }

  /** The viewer's part of a result: the place, or the own game won or lost. */
  protected meText(t: TournamentSummary): string | null {
    if (t.phase !== 'finished') return null;
    if (t.league || t.challenge) {
      const f = t.final;
      if (f?.mine === undefined || !f.score) return null;
      const mine = f.score[f.mine]!;
      const other = f.score[1 - f.mine]!;
      return this.i18n.t(
        mine > other ? 'list.me.won' : mine < other ? 'list.me.lost' : 'list.me.draw',
      );
    }
    if (!t.myPlace) return null;
    return t.myPlace === 1
      ? this.i18n.t(t.kind === 'udt' ? 'list.me.teamWon' : 'list.me.won1')
      : this.i18n.t(t.kind === 'udt' ? 'list.me.teamPlace' : 'list.me.place', { n: t.myPlace });
  }

  /**
   * The day groups as rows: the league's games of an evening become one row (opened, it shows
   * them), everything else stays a row of its own.
   */
  private rowGroups(
    list: TournamentSummary[],
    when: (t: TournamentSummary) => string | null,
    none: string,
  ): { label: string; items: ListRow[] }[] {
    const out: { label: string; items: TournamentSummary[] }[] = [];
    for (const t of list) {
      const w = when(t);
      const label = w ? this.dayLabel(w) : none;
      const last = out[out.length - 1];
      if (last?.label === label) last.items.push(t);
      else out.push({ label, items: [t] });
    }
    return out.map((g) => ({ label: g.label, items: this.fold(g.items, g.label) }));
  }

  /** The tournaments as rows, the games of an evening folded into one (see rowGroups). */
  private fold(list: TournamentSummary[], scope: string): ListRow[] {
    // Ids without spaces (aria-controls refers to them).
    const scopeKey = scope.replace(/[^a-z0-9]+/gi, '_');
    const rows: ListRow[] = [];
    const evenings = new Map<string, Evening>();
    for (const t of list) {
      // A league game, or a challenge (its evening is the day, decision 340).
      const tag = t.league ?? t.challenge;
      const type = t.league ? 'league' : 'challenge';
      if (!tag) {
        rows.push({ id: t.id, t });
        continue;
      }
      const key = `${type}:${tag.season}:${tag.day}`;
      let e = evenings.get(key);
      if (!e) {
        const id = `${type === 'league' ? 'ev' : 'cev'}-${tag.season}-${tag.day}-${scopeKey}`;
        e = { id, at: this.at(t), label: '', type, games: [] };
        evenings.set(key, e);
        rows.push({ id: e.id, ev: e });
      }
      e.games.push(t);
    }
    for (const e of evenings.values()) {
      e.games.sort((a, b) => this.at(a).localeCompare(this.at(b)));
      e.at = this.at(e.games[0]!);
      e.label = e.type === 'league' ? this.eveningLabel(e.games) : this.chEveningLabel(e.games);
    }
    // An evening of one game is that game.
    return rows.map((r) =>
      r.ev?.games.length === 1 ? { id: r.ev.games[0]!.id, t: r.ev.games[0] } : r,
    );
  }

  /** The user's own game of an evening. */
  protected mineOf(e: Evening): TournamentSummary | null {
    return e.games.find((g) => this.vs(g).mine) ?? null;
  }

  /** "Main fight: Nexus – Iron" (or the number of challenges). */
  private chEveningLabel(games: TournamentSummary[]): string {
    const main = games.find((g) => g.challenge?.main) ?? null;
    return main
      ? `${main.challenge!.home} – ${main.challenge!.away}`
      : this.i18n.t('udt.ch.ev.games', { n: games.length });
  }

  /** "Matchday 12", "Matchdays 12–13", or the round of the play-offs. */
  private eveningLabel(games: TournamentSummary[]): string {
    const days = games.map((g) => g.league!.matchday).filter((d): d is number => d !== null);
    if (days.length) {
      const a = Math.min(...days);
      const b = Math.max(...days);
      return a === b
        ? this.i18n.t('list.ev.matchday', { n: a })
        : this.i18n.t('list.ev.matchdays', { a, b });
    }
    const kinds = [...new Set(games.map((g) => g.league!.kind))];
    return kinds.map((k) => this.i18n.t(`league.kind.${k}`)).join(', ');
  }

  /** "Today", "Tomorrow", "Yesterday", a weekday within a week, else the date. */
  protected dayLabel(iso: string): string {
    return this.i18n.when(iso, 'relDay');
  }

  protected time(iso: string): string {
    return this.i18n.when(iso, 'time');
  }

  protected shortDate(iso: string): string {
    return this.i18n.when(iso, 'dayMonth');
  }

  protected dayTime(iso: string): string {
    return this.i18n.when(iso, 'relative');
  }

  protected schedule(s: SeriesOverview): string {
    return scheduleText(this.i18n, s);
  }
}

function stored(): string | null {
  try {
    return localStorage.getItem(STORE);
  } catch {
    return null;
  }
}
