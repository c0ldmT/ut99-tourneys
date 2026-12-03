import { type Choice, Tabs } from '../components/choice';
import { Confirm } from '../components/confirm-dialog';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Looks, NameTag } from '../core/looks';
import { Coin, Icon, UdtMark } from '../core/brand';
import { PageTitle } from '../core/page-title';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { BetPanel } from '../components/bet-panel';
import { BrawlOverview } from '../components/brawl-overview';
import { LiveMini, type MiniSide } from '../components/live-mini';
import { LiveList, type LiveListItem } from '../components/live-list';
import { LiveBar } from '../components/live-bar';
import { Guide } from '../components/guide';
import { formatNeuro, NeuroPipe, NeuroStore } from '../core/neuro';
import { UDT_AREAS } from '../core/udt-areas';
import { eveningItem } from '../core/live-items';
import { BracketView } from '../bracket/bracket-view';
import { TournamentResult } from '../components/tournament-result';
import { matchScore } from '../bracket/grid';
import { matchLabel } from '../core/match-path';
import { SeedingEditor } from '../components/seeding-editor';
import { TeamPanel } from '../components/team-panel';
import { TeamRoster } from '../components/team-roster';
import { UdtPickDialog } from '../components/udt-pick-dialog';
import { UdtDrawHelp } from '../components/udt-draw-help';
import { UdtCupAnalysisCard } from '../components/udt-cup-analysis';
import { Api } from '../core/api';
import { Toasts } from '../core/toast';
import { Loading } from '../core/loading';
import { copyText, selectText } from '../core/clipboard';
import { isLocalAddress, joinUrl, linuxStartCommand } from '../core/connect';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { TournamentStream } from '../core/stream';
import { finalMs, isRace, raceTime, type RunView } from '../core/race';
import { botRoute } from '../core/bots';
import { mmss } from '../core/live';
import type {
  BetMatchView,
  ChallengeTag,
  LiveInfo,
  LiveSnapshot,
  MyBots,
  RatedGame,
  TournamentDetail,
  TournamentEventView,
} from '../core/types';

const ACTIVE = ['checkIn', 'running', 'paused'];

@Component({
  selector: 'app-tournament-page',
  imports: [
    Tabs,
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    TPipe,
    BracketView,
    TournamentResult,
    SeedingEditor,
    TeamPanel,
    TeamRoster,
    BetPanel,
    BrawlOverview,
    Coin,
    LiveMini,
    LiveList,
    LiveBar,
    Guide,
    Icon,
    NameTag,
    UdtMark,
    NeuroPipe,
    UdtPickDialog,
    UdtDrawHelp,
    UdtCupAnalysisCard,
  ],
  providers: [TournamentStream],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (t(); as t) {
      <!-- The head as on the start page and the statistics (decision 434): a kicker in the
           colour of its world with the way back, the name with its phase, the facts as labelled
           values instead of a dotted line. -->
      <div class="udt-head tp-head">
        <div>
          <div class="kpi tp-kick" [class]="'kpi tp-kick ' + world()">
            <a routerLink="/">← {{ 'list.title' | t }}</a>
            @for (k of kicker(); track $index) {
              <span class="sep" aria-hidden="true">›</span>
              @if (k.link) {
                <a [routerLink]="k.link">{{ k.text }}</a>
              } @else {
                <span>{{ k.text }}</span>
              }
            }
          </div>
          <h1>
            {{ heading() }}
            <span class="badge" [class]="t.phase">{{ 'phase.' + t.phase | t }}</span>
          </h1>
          <dl class="tp-facts">
            @for (f of facts(); track f.label) {
              <div [class.opt]="f.opt">
                <dt>{{ f.label | t }}</dt>
                <dd>
                  {{ f.value }}
                  @if (f.meter !== undefined) {
                    <span class="meter"><b [style.width.%]="f.meter"></b></span>
                  }
                </dd>
              </div>
            }
          </dl>
        </div>
        <!-- na-guide has no box of its own: the wrapper is what a phone places top right. -->
        <span class="tp-guide">
          @if (t.brawl) {
            <na-guide page="brawl" />
          } @else {
            <na-guide page="tournament" [params]="guideParams()" />
          }
        </span>
      </div>

      @if (t.challenge; as ch) {
        <!-- The challenge: its teams, format and what is at stake (decision 340). -->
        <div class="card ch-strip" [class.mine]="ch.mine">
          <div class="ch-vs">
            <b>{{ ch.home }}</b> <span class="muted">vs</span> <b>{{ ch.away }}</b>
          </div>
          <div class="ch-facts">
            <span
              ><span class="kpi">{{ 'tp.ch.format' | t }}</span
              >{{ chFormat(ch) }}</span
            >
            <span
              ><span class="kpi">{{ 'tp.ch.map' | t }}</span
              >{{ ch.map ?? ('tp.ch.vote' | t) }}</span
            >
            @if (ch.stake > 0) {
              <span
                ><span class="kpi">{{ 'tp.ch.stake' | t }}</span
                ><b class="nv">{{ ch.stake | neuro }}</b></span
              >
              <span
                ><span class="kpi">{{ 'tp.ch.prize' | t }}</span
                ><b class="nv">{{ ch.prize | neuro }}</b>
                <small class="muted">{{ 'tp.ch.pot' | t: { n: (ch.pot | neuro) } }}</small></span
              >
            } @else {
              <span
                ><span class="kpi">{{ 'tp.ch.stake' | t }}</span
                >{{ 'udt.ch.friendly' | t }}</span
              >
            }
          </div>
          @if (ch.mine) {
            <p class="small ch-mine">{{ 'tp.ch.mine' | t }}</p>
          }
        </div>
      }
      @if (t.phase === 'paused' && t.projection?.pausedReason) {
        <p class="notice">{{ 'tp.paused' | t: { reason: t.projection!.pausedReason! } }}</p>
      }
      @if (t.phase === 'aborted') {
        <p class="error">{{ 'tp.aborted' | t: { reason: t.projection?.abortedReason ?? '' } }}</p>
      }
      @if (t.brawl ? null : result(); as r) {
        <na-tournament-result [result]="r" [tournamentId]="t.id" [size]="t.settings.size" />
      }

      @if (teamMode() && !udtMode() && t.phase === 'draft') {
        <div class="card">
          <app-team-panel
            [tournament]="t"
            [isAdmin]="isAdmin()"
            [myUserId]="auth.me()?.id ?? null"
            [joinCode]="join() ?? null"
            (changed)="reload()"
          />
        </div>
      }

      <!-- The taking-part card: in the grid before the start, in the side column while live. -->
      <ng-template #partCard>
        <div class="card" [class.udt-signup]="udtMode() && t.phase === 'draft'">
          @if (t.challenge && (t.phase === 'draft' || t.phase === 'seeded')) {
            <!-- A challenge: both lineups are fixed at the lock, it starts by itself (340). -->
            <h2>{{ 'tp.ch.title' | t }}</h2>
            <p class="small">
              {{ (t.challenge.mine ? 'tp.ch.textMine' : 'tp.ch.text') | t }}
            </p>
            @if (t.scheduledAt) {
              <p class="muted small">{{ 'tp.ch.start' | t: { at: i18n.date(t.scheduledAt) } }}</p>
            }
            <div class="row">
              @if (t.challenge.mine) {
                <a class="btn" routerLink="/udt/team">{{ 'tp.udtLineup' | t }}</a>
              }
              <a class="btn" routerLink="/udt/challenges/evenings">{{ 'tp.ch.toEvening' | t }}</a>
            </div>
          } @else if (leagueMode() && (t.phase === 'draft' || t.phase === 'seeded')) {
            <!-- League games: the league sets both clubs, draws and starts (decision 234). -->
            <h2><na-udt-mark [size]="24" /> {{ 'tp.league.title' | t }}</h2>
            @if (t.league; as lg) {
              <p class="lg-vs">
                <b>{{ lg.home }}</b> <span class="muted">vs</span> <b>{{ lg.away }}</b>
              </p>
              <p class="muted small">
                @if (lg.matchday) {
                  {{ 'league.matchday' | t: { n: lg.matchday } }} ·
                }
                {{ 'league.kind.' + lg.kind | t }}
                @if (t.scheduledAt) {
                  · {{ i18n.date(t.scheduledAt) }}
                }
              </p>
              <p class="small">
                {{ (lg.mine ? 'tp.league.mine' : 'tp.league.text') | t }}
              </p>
            } @else {
              <p class="small">{{ 'tp.league.text' | t }}</p>
            }
            <div class="row">
              @if (t.league?.mine) {
                <a class="btn primary udt" routerLink="/udt/team">{{ 'tp.udtLineup' | t }}</a>
              }
              <a class="btn" routerLink="/udt/league/day">{{ 'tp.league.toDay' | t }}</a>
            </div>
          } @else if (t.phase === 'draft' && udtMode()) {
            <h2><na-udt-mark [size]="24" /> {{ 'tp.udtSignup' | t }}</h2>
            <p class="muted small">{{ 'tp.udtHint' | t }}</p>
            @if (t.udt?.finale) {
              <p>{{ 'tp.udtFinale' | t }}</p>
            } @else {
              <p class="muted small">
                {{ 'tp.udtRegistered' | t: { n: t.registrations.length, size: t.settings.size } }}
              </p>
              @if (t.signup?.myBots?.standing; as f) {
                <!-- Decision 393: the standing in a cup with more players than places. -->
                <div class="draw">
                  <span class="dchip" [class.in]="f.inNow">{{
                    f.inNow
                      ? ('udt.draw.in' | t: { n: f.rank, size: f.size })
                      : ('udt.draw.wait' | t: { n: f.rank - f.size })
                  }}</span>
                  <udt-draw-help />
                  <p class="small muted">
                    {{ 'udt.draw.inHint' | t }}
                    @if (!f.inNow) {
                      {{ 'udt.draw.waitHint' | t }}
                    }
                  </p>
                </div>
              }
              @if (
                !t.me.registered && t.registrations.length >= t.settings.size && aiTeams(t) > 0
              ) {
                <p class="small">{{ 'tp.udtAiFull' | t }}</p>
              }
              @if (t.udt?.ticket) {
                <p class="small">{{ 'tp.udtTicket' | t }}</p>
              }
              @if (t.signup?.busyIn?.length) {
                <p class="small" style="color: var(--hot-text)">
                  {{ 'udt.events.busyIn' | t: { list: t.signup!.busyIn!.join(', ') } }}
                </p>
              }
              @if (t.me.registered) {
                <p>{{ 'tp.udtIn' | t }}</p>
                @if (t.signup?.myBots; as mb) {
                  <!-- Who plays (decision 383): picked bots, else the lineup. -->
                  <div class="plays small">
                    <span class="muted">{{ 'udt.pick.plays' | t }}:</span>
                    @for (n of mb.names; track $index) {
                      <span class="bchip" [class.tired]="mb.tired.includes(n)">{{ n }}</span>
                    }
                    <span class="muted">{{
                      (mb.picked ? 'udt.pick.picked' : 'udt.pick.lineup') | t
                    }}</span>
                  </div>
                  @if (mb.tired.length) {
                    <p class="small pwarn">
                      {{ 'udt.pick.tiredShort' | t: { list: mb.tired.join(', ') } }}
                    </p>
                  }
                }
                <div class="row">
                  <button (click)="act(api.unregister(t.id))" [disabled]="busy()">
                    {{ 'tp.udtWithdraw' | t }}
                  </button>
                  @if (t.signup?.myBots; as mb) {
                    <button (click)="pickBots(t, mb)">
                      {{ (mb.picked ? 'udt.pick.change' : 'udt.pick.open') | t }}
                    </button>
                  } @else {
                    <a class="btn" routerLink="/udt/team">{{ 'tp.udtLineup' | t }}</a>
                  }
                </div>
              } @else if (t.registrationOpen) {
                <!-- Decision 392: players may enter a full cup, the draw gives the places. -->
                <div class="row">
                  <button class="primary udt" (click)="act(api.register(t.id))" [disabled]="busy()">
                    {{ 'tp.udtEnter' | t }}
                  </button>
                  <a class="btn" routerLink="/udt/team">{{ 'tp.udtLineup' | t }}</a>
                </div>
              } @else {
                <p class="muted">{{ 'tp.registrationClosed' | t }}</p>
              }
            }
          } @else if (t.phase === 'draft') {
            <h2>{{ 'tp.registration' | t }}</h2>
            <p class="muted small">
              {{ 'tp.registered' | t: { n: t.registrations.length, size: t.settings.size } }}
            </p>
            @if (t.me.registered) {
              <p>{{ 'tp.youAreIn' | t }}</p>
              <button (click)="act(api.unregister(t.id))" [disabled]="busy()">
                {{ 'tp.withdraw' | t }}
              </button>
            } @else if (t.registrationOpen && t.registrations.length < t.settings.size) {
              <button class="primary" (click)="act(api.register(t.id))" [disabled]="busy()">
                {{ 'tp.register' | t }}
              </button>
            } @else {
              <p class="muted">{{ 'tp.registrationClosed' | t }}</p>
            }
          } @else {
            <h2>{{ 'tp.join' | t }}</h2>
            <ng-container
              *ngTemplateOutlet="joinBody; context: { addr: t.connectAddress, lanes: true }"
            />
          }
        </div>
      </ng-template>

      <!-- Joining the server (decision 378): the part card before the start, under the live
           match while live (its own server's address, one box for single and parallel servers). -->
      <ng-template #joinBody let-addr="addr" let-lanes="lanes">
        @if (t.me.hasAccess) {
          @if (addr) {
            @if (isLocal(addr)) {
              <p class="error small">{{ 'tp.localAddress' | t: { addr } }}</p>
            }
            <p class="muted small jhint">{{ 'tp.connectHint' | t }}</p>
            <div class="connect">
              <code #cmd>{{ laneCommand(addr) }}</code>
              <button
                class="icon"
                (click)="copy('cmd', laneCommand(addr), cmd)"
                [title]="copyLabel('cmd') | t"
                [attr.aria-label]="copyLabel('cmd') | t"
              >
                <na-icon [name]="copyLabel('cmd') === 'common.copied' ? 'check' : 'copy'" />
              </button>
            </div>
            @if (longToken()) {
              <p class="muted small">
                {{ 'tp.longToken' | t }} <a routerLink="/profile">{{ 'tp.toProfile' | t }}</a>
              </p>
            }
            <details class="linux">
              <summary>{{ 'tp.linuxTitle' | t }}</summary>
              <p class="muted small">{{ 'tp.linuxHint' | t }}</p>
              <label class="small"
                >{{ 'tp.linuxDir' | t }}
                <input
                  class="mono"
                  [value]="utDir()"
                  (input)="setUtDir($any($event.target).value)"
                  placeholder="~/Games/UT99/System"
              /></label>
              <div class="connect">
                <code #lin>{{ linuxCommand(addr) }}</code>
                <button
                  class="icon"
                  (click)="copy('linux', linuxCommand(addr), lin)"
                  [title]="copyLabel('linux') | t"
                  [attr.aria-label]="copyLabel('linux') | t"
                >
                  <na-icon [name]="copyLabel('linux') === 'common.copied' ? 'check' : 'copy'" />
                </button>
              </div>
              <p class="muted small">{{ 'tp.linuxNote' | t }}</p>
            </details>
            @if (lanes && t.lanes?.length) {
              <!-- Parallel matches (decision 291): spectators join the extra servers too. -->
              <details class="linux">
                <summary>{{ 'tp.lanesTitle' | t: { n: t.lanes!.length } }}</summary>
                <p class="muted small">{{ 'tp.lanesHint' | t }}</p>
                @for (l of t.lanes!; track l.agentId) {
                  <p class="small">
                    <span class="dot" [class.on]="l.online"></span> <b>{{ l.name }}</b>
                    @if (laneMatch(l.agentId); as m) {
                      · {{ m }}
                    }
                  </p>
                  @if (l.connectAddress) {
                    <div class="connect">
                      <code #lc>{{ laneCommand(l.connectAddress) }}</code>
                      <button
                        class="icon"
                        (click)="copy('lane-' + l.agentId, laneCommand(l.connectAddress), lc)"
                        [title]="copyLabel('lane-' + l.agentId) | t"
                        [attr.aria-label]="copyLabel('lane-' + l.agentId) | t"
                      >
                        <na-icon
                          [name]="
                            copyLabel('lane-' + l.agentId) === 'common.copied' ? 'check' : 'copy'
                          "
                        />
                      </button>
                    </div>
                  }
                }
              </details>
            }
            <div class="jfoot">
              <p class="muted small">
                {{ (t.me.entrantId ? 'tp.asPlayer' : 'tp.asSpectator') | t }}
              </p>
              @if (t.me.watching) {
                <button class="link small" (click)="act(api.unwatch(t.id))">
                  {{ 'tp.unwatch' | t }}
                </button>
              }
            </div>
          } @else {
            <p class="muted">{{ 'tp.noAddress' | t }}</p>
          }
        } @else {
          <p class="muted small">{{ 'tp.watchHint' | t }}</p>
          <button class="primary" (click)="act(api.watch(t.id))" [disabled]="busy()">
            {{ 'tp.watch' | t }}
          </button>
        }
      </ng-template>

      @if (t.brawl; as br) {
        <!-- Neuro Brawl (decision 406): an event page of its own - no bracket, table or bets. -->
        <na-brawl-overview
          [tournament]="t"
          [brawl]="br"
          [live]="brawlLive()"
          [myEntrantId]="t.me.entrantId ?? null"
        />
        @if (t.phase !== 'finished' && t.phase !== 'aborted') {
          <div class="card bo-join">
            <h2>{{ 'tp.join' | t }}</h2>
            <ng-container
              *ngTemplateOutlet="joinBody; context: { addr: t.connectAddress, lanes: true }"
            />
          </div>
        }
      }
      @if (liveLayout()) {
        @if (current(); as cm) {
          <!-- Live: the matches being played (a list with parallel matches, decision 291) and
               the chosen one with its bets and its server. -->
          <section #lhub class="lhub" [class.multi]="listItems().length > 1">
            @if (listItems().length > 1) {
              <!-- Parallel matches, or the games of the league evening (decision 294). -->
              <div class="card lh-list">
                <na-live-list
                  [items]="listItems()"
                  [selected]="listSelected()"
                  [title]="listTitle()"
                  [label]="'tp.parallelTabs' | t"
                  (pick)="selected.set($event)"
                />
              </div>
            }
            <div class="lh-live">
              <app-live-mini
                [link]="['/t', t.id, 'm', cm.matchId]"
                [matchId]="cm.matchId"
                [gameText]="
                  bestOfCurrent() > 1 ? ('tp.game' | t: { n: cm.game, of: bestOfCurrent() }) : ''
                "
                [sides]="miniSides()"
                [status]="liveStatus()"
                [clock]="liveClock()"
                [limits]="race() ? '' : liveLimits()"
                [players]="liveState()?.players ?? null"
                [race]="race()"
                [live]="liveNow()?.phase === 'live' || liveNow()?.phase === 'overtime'"
                [delayed]="liveDelay()"
              />
              @if (betsOf(cm.matchId); as m) {
                <!-- The bets of the match being played are closed: the pot here, who bet what
                     on the match page (decision 433). -->
                <div class="lh-pot">
                  <span class="lh-tag neuro"
                    ><na-coin [size]="13" />{{ 'tp.pot' | t: { amount: (pot(m) | neuro) } }}</span
                  >
                  <span class="lh-tag">{{ 'tp.potBets' | t: { n: m.bets.length } }}</span>
                  <a class="small" [routerLink]="['/t', t.id, 'm', m.matchId]"
                    >{{ 'tp.potMore' | t }} →</a
                  >
                </div>
              }
              <!-- The server of the match shown (378): open for who plays, a fold for who
                   watches - the bracket follows right below (decision 433). -->
              <details class="card lh-join" [open]="!!t.me.entrantId">
                <summary class="jhead">
                  <h3>{{ 'tp.join' | t }}</h3>
                  @if (serverOf(cm); as sv) {
                    <span class="jsrv small"
                      ><span class="dot" [class.on]="serverOnline(cm)"></span>{{ sv }}</span
                    >
                  }
                </summary>
                <ng-container
                  *ngTemplateOutlet="joinBody; context: { addr: addressOf(cm), lanes: false }"
                />
              </details>
            </div>
          </section>
          <na-live-bar
            [target]="lhub"
            [matchId]="cm.matchId"
            [sides]="miniSides()"
            [race]="race()"
            [live]="liveNow()?.phase === 'live' || liveNow()?.phase === 'overtime'"
            [clock]="liveClock()"
            [items]="listItems()"
            [selected]="listSelected()"
            [label]="'tp.parallelTabs' | t"
            [connect]="barConnect()"
            (pick)="selected.set($event)"
          />
        }
      } @else if (!t.brawl && t.phase !== 'seeded') {
        <ng-container *ngTemplateOutlet="preCards" />
      }

      <!-- Taking part and the check-in before the start. Once drawn the bracket comes first and
           these follow it (decision 433). -->
      <ng-template #preCards>
        <div class="grid two">
          @if (
            t.phase !== 'finished' &&
            t.phase !== 'aborted' &&
            !(teamMode() && !udtMode() && t.phase === 'draft')
          ) {
            <ng-container *ngTemplateOutlet="partCard" />
          }
          @if (t.phase === 'checkIn') {
            <div class="card">
              <h2>{{ 'tp.checkIn' | t }}</h2>
              @if (teamMode()) {
                <p class="small">
                  {{
                    'tp.checkedInTeams'
                      | t: { n: t.projection?.checkedIn?.length ?? 0, total: humans().length }
                  }}
                </p>
              } @else {
                <p class="small">
                  {{
                    'tp.checkedIn'
                      | t: { n: t.projection?.checkedIn?.length ?? 0, total: humans().length }
                  }}
                </p>
              }
              <ul class="small">
                @for (h of humans(); track h.id) {
                  <li>
                    {{ h.displayName }}
                    @if (t.projection?.checkedIn?.includes(h.id)) {
                      ✓
                    }
                  </li>
                }
              </ul>
            </div>
          }
        </div>
      </ng-template>

      @if (t.brawl ? null : t.projection?.bracket; as b) {
        <!-- One column (decisions 432, 433): the bracket as wide as the page right below what is
             live, then the next matches with their bets, then the table. -->
        <div class="tp-body">
          @if (fixture(); as f) {
            <!-- A league game: one result card instead of a bracket of two (decision 308). -->
            <button
              type="button"
              class="card fx"
              [disabled]="!f.ready"
              (click)="router.navigate(['/t', t.id, 'm', f.matchId])"
            >
              <span class="fx-team" [class.win]="f.winner === 0">{{ f.names[0] }}</span>
              <span class="fx-mid">
                @if (f.score; as sc) {
                  <b class="mono">{{ sc[0] }} : {{ sc[1] }}</b>
                } @else {
                  <b class="disp">vs</b>
                }
                @if (f.map) {
                  <small class="muted">{{ f.map }}</small>
                }
              </span>
              <span class="fx-team r" [class.win]="f.winner === 1">{{ f.names[1] }}</span>
            </button>
          } @else if (b.definition.format === 'ffa') {
            <!-- Neuro Brawl (decision 399): one free for all, its stage is the match page. -->
            <a class="card brawl-card" [routerLink]="['/t', t.id, 'm', 'W1-1']">
              <span class="bn">Neuro Brawl</span>
              <span class="muted">{{ 'udt.brawl.cardLine' | t: { n: b.definition.size } }}</span>
              <span class="go">{{
                (liveNow() ? 'udt.brawl.toLive' : 'udt.brawl.toMatch') | t
              }}</span>
            </a>
          } @else {
            <div class="card" id="bracket">
              <app-bracket
                [bracket]="b"
                [botMarks]="!udtMode()"
                [crests]="udtMode()"
                [entrants]="t.projection!.entrants"
                [games]="t.projection!.games"
                [currentMatchId]="current()?.matchId"
                [liveMatchIds]="liveMatchIds()"
                [live]="liveNow()"
                [lives]="livesById()"
                [myEntrantId]="myEntrant()"
                [race]="race()"
                [currentRuns]="current()?.runs ?? []"
                [ratings]="t.projection!.seedRatings"
                [betOpen]="betOpen()"
                [base]="['/t', t.id, 'm']"
                [focus]="m()"
              />
            </div>
          }
          @if (cupAnalysis()) {
            <!-- The analysis room (decision 385): the next opponent's lineup. -->
            <udt-cup-analysis
              [tournamentId]="t.id"
              [version]="t.projection?.results?.length ?? 0"
            />
          }
          @if (t.phase === 'seeded') {
            <ng-container *ngTemplateOutlet="preCards" />
          }
          <!-- The next matches and their bets, below the bracket (decision 433). -->
          <aside class="tp-bets" [class.off]="!sideActive()">
            <app-bet-panel
              [tournament]="t"
              (openIds)="betOpen.set($event)"
              (running)="runningBets.set($event)"
              (active)="sideActive.set($event)"
            />
          </aside>
          @if (race() && raceRows().length) {
            <div class="card">
              <h2>{{ 'race.results' | t }}</h2>
              <p class="muted small">{{ 'race.resultsHint' | t: { s: penaltySec() } }}</p>
              <div class="scroll">
                <table class="races">
                  <thead>
                    <tr>
                      <th>{{ 'race.match' | t }}</th>
                      <th>{{ 'race.map' | t }}</th>
                      <th>{{ 'tp.team' | t }}</th>
                      <th class="num">{{ 'race.raw' | t }}</th>
                      <th class="num">{{ 'race.deaths' | t }}</th>
                      <th class="num">{{ 'race.penalty' | t }}</th>
                      <th class="num">{{ 'race.total' | t }}</th>
                      <th class="num">{{ 'race.points' | t }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (row of raceRows(); track $index) {
                      <tr [class.win]="row.won" [class.first]="row.first">
                        <td>
                          @if (row.first) {
                            {{ row.matchId }} G{{ row.game }}
                          }
                        </td>
                        <td>
                          @if (row.first) {
                            {{ row.map }}
                          }
                        </td>
                        <td>
                          {{ name(row.run.entrantId) }}
                          @if (row.won) {
                            🏁
                          }
                        </td>
                        <td class="num">{{ raceTime(row.run.timeMs) }}</td>
                        <td class="num">{{ row.run.deaths }}</td>
                        <td class="num">+{{ raceTime(row.run.penaltyMs) }}</td>
                        <td class="num">
                          <b>{{
                            row.run.finished
                              ? raceTime(finalMs(row.run))
                              : ((row.run.forfeit ? 'race.forfeit' : 'race.dnf') | t)
                          }}</b>
                        </td>
                        <td class="num">{{ row.run.points }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </div>
          }
          @if (!fixture()) {
            <!-- Rows instead of a table (decision 434): the entrants before the start, who is
                 still in while it runs, the places at the end; nothing wraps on a phone. -->
            <div class="card tp-st" [class.rated]="rated()">
              <h2>{{ tableTitle() | t }}</h2>
              <div class="st-h" aria-hidden="true">
                <span>{{ t.phase === 'finished' ? ('tp.st.place' | t) : '' }}</span>
                <span>{{ (teamMode() || udtMode() ? 'tp.team' : 'tp.player') | t }}</span>
                <span></span>
                <span class="num">{{ started() ? ('tp.st.record' | t) : '' }}</span>
                @if (rated()) {
                  <span class="num">{{ 'tp.rating' | t }}</span>
                }
              </div>
              @for (r of rows(); track r.id) {
                <div class="st-r" [class.me]="r.me" [class.out]="r.out">
                  <span class="st-p mono">
                    @if (r.place !== null) {
                      {{ r.place }}
                    } @else if (started()) {
                      <i [title]="'tp.st.in' | t"></i>
                    }
                  </span>
                  <span class="st-n">
                    @if (libraryBotId(r.id); as bid) {
                      <a [routerLink]="botRoute(bid, udtMode())">{{ name(r.id) }}</a>
                    } @else if (humanUserId(r.id); as uid) {
                      <a [routerLink]="['/stats/p', 'u:' + uid]"
                        ><na-name [name]="name(r.id)" [id]="uid"
                      /></a>
                    } @else {
                      <span>{{ name(r.id) }}</span>
                    }
                    <!-- In the Dream Team every entrant is bots: no badge. -->
                    @if (isBot(r.id) && !udtMode()) {
                      <span class="badge bot">BOT</span>
                    }
                    @if (r.me) {
                      <span class="lg-chip me">{{ 'league.you' | t }}</span>
                    }
                  </span>
                  <span class="st-s">
                    @if (r.status) {
                      <span class="st-tag" [class]="'st-tag ' + r.tone">{{ r.status | t }}</span>
                    }
                  </span>
                  <span class="st-w num mono">
                    @if (started()) {
                      {{ r.wins }} : {{ r.losses }}
                    }
                  </span>
                  @if (rated()) {
                    <span class="st-rt num">
                      @for (x of ratingSums().get(r.id) ?? []; track x.key) {
                        <span class="rt">
                          @if (teamMode()) {
                            <span class="muted small rn">{{ x.name }}</span>
                          }
                          <span class="mono">{{ x.after }}</span>
                          <b class="mono" [class.up]="x.delta > 0" [class.down]="x.delta < 0">{{
                            signed(x.delta)
                          }}</b>
                        </span>
                      }
                    </span>
                  }
                </div>
              }
              @if (rated()) {
                <p class="muted small st-hint">{{ 'tp.tableHint' | t }}</p>
              }
            </div>
          }
          @if (teamMode() && t.projection) {
            <div class="card">
              <app-team-roster
                [tournament]="t"
                [isAdmin]="isAdmin()"
                [myUserId]="auth.me()?.id ?? null"
                (changed)="reload()"
              />
            </div>
          }
        </div>
      }

      @if (t.phase === 'draft' && (!teamMode() || udtMode()) && !t.udt?.finale && !leagueMode()) {
        <div class="card">
          <h2 class="regs">
            {{ (udtMode() ? 'tp.udtTeams' : 'tp.players') | t }} ({{ t.registrations.length }})
            @if (drawLine(t) > 0) {
              <udt-draw-help />
            }
          </h2>
          @if (!t.registrations.length) {
            <p class="muted">{{ (udtMode() ? 'tp.udtNoTeams' : 'tp.noPlayers') | t }}</p>
          }
          <ul class="players" [class.drawn]="drawLine(t) > 0">
            @for (r of t.registrations; track r.userId; let i = $index) {
              @if (i === drawLine(t)) {
                <!-- Decision 393: players below the line wait (a draw now gives them no place). -->
                <li class="dline" aria-hidden="true">
                  <span>{{ 'udt.draw.line' | t }}</span>
                </li>
              }
              <li [class.wait]="r.inNow === false">
                @if (r.label) {
                  <b>{{ r.label }}</b
                  ><span class="muted small">&nbsp;· {{ r.displayName }}</span>
                  @if (r.inNow) {
                    <span class="dchip in sm">{{ 'udt.draw.inShort' | t }}</span>
                  }
                  @if (r.ai) {
                    <span class="udt-mark" style="margin-left: 6px">{{ 'udt.ai' | t }}</span>
                    @if (drawLine(t) > 0) {
                      <span class="muted small">&nbsp;{{ 'udt.draw.aiFills' | t }}</span>
                    }
                  }
                } @else {
                  {{ r.displayName }}
                }
                @if (isAdmin()) {
                  <button
                    class="icon"
                    (click)="act(api.kick(t.id, r.userId))"
                    [title]="'tp.kick' | t"
                    [attr.aria-label]="('tp.kick' | t) + ' ' + r.displayName"
                  >
                    <na-icon name="close" [size]="15" />
                  </button>
                }
              </li>
            }
          </ul>
        </div>
      }

      @if (udtMode() && t.phase === 'draft') {
        <udt-pick-dialog (saved)="reload()" />
      }

      @if (isAdmin()) {
        <div class="card admin">
          <div class="adm-h">
            <h2>{{ 'admin.title' | t }}</h2>
            <span class="srv small">
              <span class="dot" [class.on]="t.agent.online"></span>
              {{ t.serverName || t.agentId }}
            </span>
            @for (l of t.lanes ?? []; track l.agentId) {
              <!-- Parallel matches (decision 291): its extra servers. -->
              <span class="srv small">
                <span class="dot" [class.on]="l.online"></span> + {{ l.name || l.agentId }}
              </span>
            }
          </div>
          <na-tabs [options]="adminTabs()" [value]="tab()" (valueChange)="pickAdminTab($event)" />

          @if (tab() === 'control') {
            <div class="stack">
              <div class="row">
                <!-- League matchdays (fixtures) are made and changed by the league only, the
                     Neuro Brawl by its own settings (decision 406). -->
                @if (t.settings.format !== 'fixtures' && !t.brawl) {
                  <a class="btn" [routerLink]="['/t', t.id, 'edit']">{{ 'admin.edit' | t }}</a>
                  <a class="btn" routerLink="/new" [queryParams]="{ mode: 'series', from: t.id }">{{
                    'series.makeFrom' | t
                  }}</a>
                }
                @if (t.phase === 'draft' && !leagueMode()) {
                  <button
                    (click)="
                      act(api.updateTournament(t.id, { registrationOpen: !t.registrationOpen }))
                    "
                  >
                    {{
                      (t.registrationOpen ? 'admin.closeRegistration' : 'admin.openRegistration')
                        | t
                    }}
                  </button>
                }
                <!-- League games stay (the league owns them) unless over, aborted or orphaned. -->
                @if (
                  !isActive() &&
                  (!leagueMode() || !t.league || t.phase === 'aborted' || t.phase === 'finished')
                ) {
                  <button class="danger" (click)="remove()">{{ 'common.delete' | t }}</button>
                }
              </div>
              @if (leagueMode() && (t.phase === 'draft' || t.phase === 'seeded')) {
                <p class="muted small">
                  {{ (t.challenge ? 'tp.ch.admin' : 'tp.league.admin') | t }}
                </p>
              }
              @if (t.brawl) {
                <p class="muted small">
                  {{ 'tp.brawlAdmin' | t }}
                  <a routerLink="/admin/settings" [queryParams]="{ tab: 'brawl' }">{{
                    'tp.brawlAdminLink' | t
                  }}</a>
                </p>
              }
              @if (
                (t.phase === 'draft' || t.phase === 'seeded') &&
                udtMode() &&
                !leagueMode() &&
                !t.brawl
              ) {
                <div class="udt-seed">
                  <b><na-udt-mark [size]="18" /> {{ 'tp.udtSeedTitle' | t }}</b>
                  <ul class="small">
                    @if (t.udt?.finale) {
                      <li>{{ 'tp.udtSeedFinale' | t }}</li>
                    } @else {
                      <li>
                        {{
                          'tp.udtSeedTeams'
                            | t: { humans: humanTeams(t), ai: aiTeams(t), size: t.settings.size }
                        }}
                      </li>
                      <li>
                        @if (t.signup?.aiOn) {
                          {{ 'tp.udtSeedAiOn' | t: { n: t.signup?.aiCount ?? 0 } }}
                        } @else {
                          {{ 'tp.udtSeedAiOff' | t }}
                        }
                      </li>
                      <li>{{ 'tp.udtSeedBusy' | t }}</li>
                    }
                    <li>{{ 'tp.udtSeedFill' | t }}</li>
                    @if (t.udt?.ticket) {
                      <li>{{ 'tp.udtSeedTicket' | t: { n: t.udt?.minTeams ?? 2 } }}</li>
                    }
                    @if (t.phase === 'seeded') {
                      <li>{{ 'tp.seedAgainBets' | t }}</li>
                    }
                  </ul>
                  <div class="row">
                    <button class="primary udt" (click)="udtSeed(t.id)" [disabled]="busy()">
                      {{ (t.phase === 'seeded' ? 'tp.udtSeedAgain' : 'tp.udtSeed') | t }}
                    </button>
                    @if (t.phase === 'seeded') {
                      <button (click)="act(api.reset(t.id))" [disabled]="busy()">
                        {{ 'admin.reset' | t }}
                      </button>
                    }
                  </div>
                </div>
              }
              @if ((t.phase === 'draft' || t.phase === 'seeded') && !udtMode() && !leagueMode()) {
                <div class="row">
                  <button
                    (click)="act(api.seed(t.id, { mode: 'auto', humanOrder: 'random' }))"
                    [disabled]="busy()"
                  >
                    {{ 'admin.seedRandom' | t }}
                  </button>
                  <button
                    (click)="act(api.seed(t.id, { mode: 'auto', humanOrder: 'seeded' }))"
                    [disabled]="busy()"
                  >
                    {{ 'admin.seedOrder' | t }}
                  </button>
                  <button
                    (click)="act(api.seed(t.id, { mode: 'auto', humanOrder: 'rating' }))"
                    [disabled]="busy()"
                    [title]="'admin.seedRatingHint' | t"
                  >
                    {{ 'admin.seedRating' | t }}
                  </button>
                  @if (t.phase === 'seeded') {
                    <button (click)="act(api.reset(t.id))" [disabled]="busy()">
                      {{ 'admin.reset' | t }}
                    </button>
                  }
                </div>
              }
              @if (t.phase === 'seeded') {
                <div class="row">
                  <button
                    class="primary"
                    (click)="act(api.run(t.id))"
                    [disabled]="busy() || !t.agent.online"
                  >
                    {{ 'admin.run' | t }}
                  </button>
                  @if (!t.agent.online) {
                    <span class="muted small">{{
                      'admin.agentOffline' | t: { id: t.agentId }
                    }}</span>
                  }
                </div>
                <p class="muted small">
                  {{ 'admin.runHint' | t: { min: t.settings.checkInWindowMin } }}
                </p>
              }
              @if (isActive()) {
                <div class="row">
                  @if (t.phase === 'checkIn') {
                    <button
                      class="primary"
                      (click)="command({ kind: 'forceStart' })"
                      [disabled]="busy()"
                    >
                      {{ 'admin.forceStart' | t }}
                    </button>
                  }
                  @if (t.phase === 'paused') {
                    <button
                      class="primary"
                      (click)="command({ kind: 'resume' })"
                      [disabled]="busy()"
                    >
                      {{ 'admin.resume' | t }}
                    </button>
                  } @else {
                    <button (click)="pause()" [disabled]="busy()">{{ 'admin.pause' | t }}</button>
                  }
                  @if (current()?.map && t.phase === 'running') {
                    <button (click)="restart()" [disabled]="busy()">
                      {{ (race() ? 'admin.restartRun' : 'admin.restartGame') | t }}
                    </button>
                  }
                  @if (race() && current()?.map && t.phase === 'running') {
                    <button (click)="forfeitRun()" [disabled]="busy()">
                      {{ 'admin.forfeitRun' | t }}
                    </button>
                  }
                  <button class="danger" (click)="abort()" [disabled]="busy()">
                    {{ 'admin.abort' | t }}
                  </button>
                </div>
                @if (t.phase === 'running' || t.phase === 'paused') {
                  <div class="override">
                    <b>{{ 'admin.override' | t }}</b>
                    <p class="muted small">{{ 'admin.overrideHint' | t }}</p>
                    <div class="row">
                      <select
                        name="ovm"
                        [ngModel]="overrideMatch()"
                        (ngModelChange)="overrideMatch.set($event)"
                      >
                        <option value="">{{ 'admin.overridePick' | t }}</option>
                        @for (m of decidable(); track m.id) {
                          <option [value]="m.id">{{ m.label }}</option>
                        }
                      </select>
                      @if (decidableMatch(); as m) {
                        @for (e of m.entrants; track e) {
                          <button (click)="overrideWinner(m.id, e)" [disabled]="busy()">
                            {{ 'admin.overrideWins' | t: { name: name(e) } }}
                          </button>
                        }
                      }
                    </div>
                  </div>
                }
                <form class="row" (ngSubmit)="announce()">
                  <input
                    name="msg"
                    [(ngModel)]="message"
                    maxlength="200"
                    [placeholder]="'admin.announcePlaceholder' | t"
                  />
                  <button type="submit" [disabled]="busy() || !message.trim()">
                    {{ 'admin.announce' | t }}
                  </button>
                </form>
              }
              <p class="muted small">{{ 'admin.watchers' | t: { n: t.watchers } }}</p>
            </div>
          }
          @if (tab() === 'seeding') {
            <app-seeding-editor
              [tournament]="t"
              [busy]="busy()"
              (saveManual)="act(api.seed(t.id, { mode: 'manual', slots: $event }))"
            />
          }
          @if (tab() === 'events') {
            <div class="events">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{{ 'admin.time' | t }}</th>
                    <th>{{ 'admin.type' | t }}</th>
                    <th>{{ 'admin.actor' | t }}</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  @for (e of events(); track e.seq) {
                    <tr>
                      <td>{{ e.seq }}</td>
                      <td class="small">{{ i18n.date(e.at) }}</td>
                      <td>{{ e.type }}</td>
                      <td class="small muted">
                        {{ e.actor.kind }}
                        @if (e.actor.id) {
                          : {{ e.actor.id }}
                        }
                      </td>
                      <td class="small mono">{{ eventSummary(e) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </div>
      }
    }
  `,
  styles: `
    /* Live (decisions 291/293/322/378): the list of the matches being played, the chosen one
       with its server below it, and its bets under both, as wide as the hub. */
    .lhub {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 14px;
      margin-bottom: 18px;
      scroll-margin-top: 84px;
    }
    .lhub > .card {
      margin: 0;
    }
    .lh-live {
      display: flex;
      flex-direction: column;
      gap: 12px;
      min-width: 0;
    }
    .lh-live app-live-mini {
      flex: 1;
    }
    .lh-live > .card {
      margin: 0;
    }
    .lh-list {
      padding: 14px;
    }
    .jhead {
      display: flex;
      align-items: baseline;
      gap: 6px 12px;
      flex-wrap: wrap;
      margin-bottom: 6px;
    }
    .jhead h3 {
      margin: 0;
      font-family: var(--font-display);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-size: var(--fs-lg);
    }
    .jsrv {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--text-2);
      font-weight: 600;
    }
    .jmore {
      margin-left: auto;
    }
    .lh-join {
      padding: 14px 18px;
    }
    .lh-join .jhint {
      margin: 0;
    }
    .lh-join .connect {
      margin: 6px 0;
    }
    .jfoot {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 12px;
    }
    .jfoot p {
      margin: 0;
    }
    .lh-pot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
    }
    .lh-tag {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 24px;
      padding: 0 10px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .lh-tag.neuro {
      color: var(--neuro-text);
    }
    summary.jhead {
      cursor: pointer;
      margin: 0;
    }
    details[open] > summary.jhead {
      margin-bottom: 6px;
    }
    @media (min-width: 1100px) {
      .lhub.multi {
        grid-template-columns: 230px minmax(0, 1fr);
      }
    }
    .plays {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
      margin: 0 0 10px;
    }
    .pwarn {
      color: var(--hot-text);
    }
    .lg-vs {
      font-size: var(--fs-lg);
      margin: 6px 0 2px;
    }
    .up {
      color: var(--live);
    }
    .down {
      color: var(--danger);
    }
    .tp-kick a {
      color: inherit;
    }
    .tp-kick {
      color: var(--accent);
    }
    .tp-kick.dt {
      color: var(--udt);
    }
    .tp-kick.chall {
      color: var(--chall);
    }
    .tp-kick.brawl {
      color: var(--brawl);
    }
    .tp-kick .sep {
      margin: 0 4px;
      color: var(--muted);
    }
    .tp-head h1 {
      overflow-wrap: anywhere;
    }
    .tp-head h1 .badge {
      font-style: normal;
    }
    .tp-facts {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 28px;
      margin: 14px 0 0;
    }
    .tp-facts > div {
      display: grid;
      gap: 1px;
    }
    .tp-facts dt {
      font-family: var(--font-display);
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .tp-facts dd {
      margin: 0;
      font-size: var(--fs-md);
      font-weight: 600;
    }
    .meter {
      display: block;
      min-width: 96px;
      height: 4px;
      margin-top: 5px;
      overflow: hidden;
      border-radius: var(--radius-xs);
      background: var(--line);
    }
    .meter b {
      display: block;
      height: 100%;
      background: var(--accent);
    }
    .adm-h {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;
      margin-bottom: 12px;
    }
    .adm-h h2 {
      flex: 1;
      margin: 0;
    }
    .tp-body {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
    }
    .tp-bets.off {
      display: none;
    }
    #bracket {
      scroll-margin-top: 84px;
    }
    .rt {
      display: flex;
      align-items: baseline;
      gap: 8px;
      white-space: nowrap;
    }
    .rn {
      min-width: 70px;
    }
    .srv {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      font-weight: 600;
      color: var(--text-2);
    }
    /* The standings as rows. */
    .tp-st {
      --cols: 44px minmax(0, 1.6fr) minmax(0, 1fr) 84px;
    }
    .tp-st.rated {
      --cols: 44px minmax(0, 1.6fr) minmax(0, 1fr) 84px minmax(132px, auto);
    }
    .st-h,
    .st-r {
      display: grid;
      grid-template-columns: var(--cols);
      gap: 4px 16px;
      align-items: center;
    }
    .st-h {
      min-height: 34px;
      border-bottom: 1px solid var(--border);
      font-family: var(--font-display);
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .st-r {
      min-height: 46px;
      padding: 4px 0;
      border-top: 1px solid var(--border);
    }
    .st-h + .st-r {
      border-top: 0;
    }
    .st-r.me {
      background: var(--me-bg);
      box-shadow: inset 3px 0 0 var(--accent);
    }
    .st-r.out {
      color: var(--text-2);
    }
    .st-p {
      padding-left: 10px;
      font-weight: 700;
    }
    .st-p i {
      display: block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--live);
    }
    .st-n {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .st-tag {
      display: inline-block;
      padding: 2px 10px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .st-tag.w {
      color: var(--accent);
    }
    .st-tag.l {
      color: var(--neuro-text);
    }
    .st-w {
      white-space: nowrap;
    }
    .st-rt {
      display: grid;
      justify-items: end;
    }
    .st-hint {
      margin: 10px 0 0;
    }
    .num {
      text-align: right;
    }
    @media (max-width: 700px) {
      .tp-head {
        position: relative;
      }
      .tp-guide {
        position: absolute;
        top: -4px;
        right: 0;
      }
      .tp-kick,
      .tp-head h1 {
        padding-right: 48px;
      }
      .tp-facts {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px 16px;
      }
      .tp-facts .opt {
        display: none;
      }
      .st-h {
        display: none;
      }
      .tp-st,
      .tp-st.rated {
        --cols: 30px minmax(0, 1fr) auto;
      }
      .st-p {
        grid-row: 1 / span 2;
        padding-left: 6px;
      }
      .st-s {
        grid-column: 2;
        grid-row: 2;
      }
      .st-s:empty,
      .st-rt:empty {
        display: none;
      }
      .st-w {
        grid-column: 3;
        grid-row: 1;
      }
      .st-rt {
        grid-column: 3;
        grid-row: 2;
      }
    }
    .connect {
      display: flex;
      gap: 8px;
      align-items: center;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 8px 10px;
      margin: 8px 0;
    }
    /* Long commands end in "…" (no scrollbar); the button copies all of it. */
    .connect code {
      flex: 1;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .connect button {
      flex: none;
    }
    .linux {
      margin: 8px 0;
    }
    .linux summary {
      cursor: pointer;
    }
    .linux input {
      width: 100%;
      margin-top: 4px;
    }
    .scroll {
      overflow-x: auto;
    }
    table.races td.num,
    table.races th.num {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    table.races tr.first td {
      border-top: 1px solid var(--border);
    }
    table.races tr.win td {
      color: var(--accent);
    }
    .brawl-card {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;
      border-color: color-mix(in srgb, var(--brawl) 45%, transparent);
      color: var(--text);
      text-decoration: none;
    }
    .brawl-card .bn {
      font:
        italic 800 var(--fs-3xl) 'Barlow Condensed',
        sans-serif;
      text-transform: uppercase;
      color: var(--brawl);
    }
    .brawl-card .go {
      margin-left: auto;
      font-weight: 700;
      color: var(--brawl);
    }
    .players {
      columns: 3 180px;
      padding-left: 18px;
    }
    .players.drawn {
      columns: auto;
    }
    .players .wait {
      color: var(--text-2);
    }
    .dline {
      list-style: none;
      margin: 6px 0 6px -18px;
      border-top: 1px dashed var(--line);
      color: var(--muted);
      font-size: var(--fs-xs);
      text-transform: uppercase;
    }
    .dchip.sm {
      min-height: 0;
      margin-left: 6px;
      padding: 0 8px;
      font-size: var(--fs-2xs);
    }
    .draw {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 6px;
    }
    .draw p {
      flex-basis: 100%;
      margin: 2px 0 0;
    }
    h2.regs {
      display: flex;
      align-items: center;
      gap: 4px;
    }
    .events {
      max-height: 420px;
      overflow: auto;
    }
    .admin .row input {
      max-width: 420px;
    }
    .override {
      border-top: 1px solid var(--border);
      padding-top: 8px;
    }
    .override select {
      max-width: 420px;
    }
  `,
})
export class TournamentPage {
  private readonly confirm = inject(Confirm);
  readonly id = input.required<string>();
  /** Invite code of a team (link "?join=…"). */
  readonly join = input<string | undefined>(undefined);
  /** A match to show in the bracket (link "?m=…", decision 432). */
  readonly m = input<string | undefined>(undefined);
  protected readonly api = inject(Api);
  protected readonly auth = inject(Auth);
  protected readonly i18n = inject(I18n);
  private readonly toasts = inject(Toasts);
  private readonly stream = inject(TournamentStream);
  private readonly looks = inject(Looks);
  /** Matches that take bets now (from the bets panel). */
  protected readonly betOpen = signal<string[]>([]);
  /** Bets of the match being played (closed, from the bet panel). */
  protected readonly runningBets = signal<BetMatchView[]>([]);
  /** Neuro staked on a match whose bets are closed. */
  protected pot(m: BetMatchView): number {
    return m.bets.reduce((n, b) => n + b.amount, 0);
  }
  /** The side column has something to show (bets, next matches). */
  protected readonly sideActive = signal(false);
  protected readonly router = inject(Router);
  private readonly neuroStore = inject(NeuroStore);
  /** The guide's numbers: the rescue floor while a season runs (decision 328). */
  protected readonly guideParams = computed((): Record<string, string> => {
    const w = this.neuroStore.wallet();
    return w?.running && w.floor ? { floor: formatNeuro(w.floor, this.i18n.lang()) } : {};
  });

  protected readonly t = signal<TournamentDetail | null>(null);
  protected readonly busy = signal(false);
  protected readonly copied = signal<{ which: string; state: '' | 'ok' | 'manual' }>({
    which: '',
    state: '',
  });
  protected readonly tab = signal<'control' | 'seeding' | 'events'>('control');
  protected readonly events = signal<TournamentEventView[]>([]);
  protected message = '';
  private readonly now = signal(Date.now());

  protected readonly isAdmin = computed(() => !!this.auth.me()?.isAdmin);
  protected readonly isActive = computed(() => ACTIVE.includes(this.t()?.phase ?? ''));
  /**
   * The matches being played: the main server's first, then those on extra servers (parallel
   * matches, decision 291).
   */
  protected readonly playing = computed(() => {
    const p = this.t()?.projection;
    if (!p) return [];
    const all = Object.values(p.liveMatches ?? {});
    if (!all.length && p.currentMatch) return [p.currentMatch];
    return all.sort(
      (a, b) => Number(!!a.server) - Number(!!b.server) || a.matchId.localeCompare(b.matchId),
    );
  });
  /** The match shown in the live panel (tabs with parallel matches). */
  protected readonly selected = signal<string | null>(null);
  protected readonly current = computed(() => {
    const list = this.playing();
    return list.find((m) => m.matchId === this.selected()) ?? list[0] ?? null;
  });
  protected readonly liveMatchIds = computed(() => this.playing().map((m) => m.matchId));
  /** Running (or paused) with a bracket: the live layout (live at the top, joining at the side). */
  protected readonly liveLayout = computed(() => {
    const t = this.t();
    // A Neuro Brawl has its own page: its live link is in the overview (decision 406).
    return !!t?.projection?.bracket && !t.brawl && (t.phase === 'running' || t.phase === 'paused');
  });
  /** The Neuro Brawl's match is being played. */
  protected readonly brawlLive = computed(() => {
    const t = this.t();
    return !!t?.brawl && (t.phase === 'running' || t.phase === 'paused');
  });
  /** The closed bets of a match being played (from the bet panel). */
  protected betsOf(matchId: string): BetMatchView | null {
    return this.runningBets().find((m) => m.matchId === matchId) ?? null;
  }
  /**
   * The live list (decision 294): a league game lists the games of its evening (each its own
   * page), a tournament with parallel matches its matches (picked in place).
   */
  protected readonly listItems = computed<LiveListItem[]>(() => {
    const t = this.t();
    const tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    if (t?.evening && t.evening.length > 1) return t.evening.map((g) => eveningItem(g, tr));
    return this.playing().map((m) => ({
      key: m.matchId,
      label: m.matchId,
      names: [this.name(m.entrants[0]), this.name(m.entrants[1])] as [string, string],
      score: this.tabScore(m) || null,
      server: this.serverOf(m),
      live: this.isLive(m.matchId),
      status: tr(`list.phase.${this.liveOf(m.matchId)?.phase ?? 'waiting'}`),
    }));
  });
  /** The row of the match shown (a league game: its own). */
  protected readonly listSelected = computed(() =>
    this.t()?.evening && this.t()!.evening!.length > 1
      ? this.t()!.id
      : (this.current()?.matchId ?? null),
  );
  protected readonly listTitle = computed(() => {
    const n = this.listItems().length;
    return this.t()?.evening && n > 1
      ? this.i18n.t(this.t()?.challenge ? 'tp.chEveningLive' : 'tp.eveningLive', { n })
      : this.i18n.t('tp.liveCount', { n });
  });
  /** A game of the match is live right now (its dot in the list). */
  protected isLive(matchId: string): boolean {
    const p = this.liveOf(matchId)?.phase;
    return p === 'live' || p === 'overtime';
  }
  /** Where a match is played: an extra server's address, else the tournament's. */
  protected addressOf(m: { server?: string }): string | null {
    const t = this.t();
    if (!m.server) return t?.connectAddress ?? null;
    return t?.lanes?.find((l) => l.agentId === m.server)?.connectAddress ?? null;
  }
  protected readonly livesById = computed(() => {
    const out: Record<string, LiveInfo> = {};
    for (const m of this.playing()) {
      const l = this.liveOf(m.matchId);
      if (l) out[m.matchId] = l;
    }
    return out;
  });
  /** Telemetry of a match: from the stream, else from the detail. */
  protected liveOf(matchId: string | undefined): LiveInfo | null {
    if (!matchId) return null;
    const t = this.t();
    return (
      this.stream.lives()[matchId] ??
      t?.lives?.find((l) => l.matchId === matchId) ??
      (t?.live?.matchId === matchId ? t.live : null)
    );
  }
  protected readonly liveNow = computed(() => this.liveOf(this.current()?.matchId));
  /**
   * The live bar's connect command (decision 322): only for a player of the match shown, on the
   * server that plays it; spectators have theirs in the side column.
   */
  protected readonly barConnect = computed(() => {
    const t = this.t();
    const cm = this.current();
    const me = t?.me.entrantId;
    if (!t?.me.hasAccess || !me || !cm?.entrants.includes(me)) return null;
    const addr = this.addressOf(cm);
    return addr ? this.laneCommand(addr) : null;
  });
  /** The server playing a match (parallel matches): its name; the tournament's own: ''. */
  protected serverOf(m: { server?: string }): string {
    if (!m.server) return this.t()?.serverName ?? '';
    return this.t()?.lanes?.find((l) => l.agentId === m.server)?.name ?? m.server;
  }
  /** Tab label of a match being played: its pairing and frags. */
  protected tabScore(m: { matchId: string; entrants: [string, string] }): string {
    const l = this.liveOf(m.matchId);
    if (!l?.scores || this.race()) return '';
    return `${l.scores[m.entrants[0]] ?? 0}:${l.scores[m.entrants[1]] ?? 0}`;
  }
  protected readonly secondsLeft = computed(() => {
    const d = this.liveNow()?.deadline;
    return d ? Math.max(0, Math.round((d - this.now()) / 1000)) : null;
  });
  /** State and delay when the live game was first seen (the stream brings the next ones). */
  private readonly snapshot = signal<LiveSnapshot | null>(null);
  private snapKey = '';
  /** Players of the game in progress (mod 0.16.0), newest of stream and snapshot. */
  protected readonly liveState = computed(() => {
    const cm = this.current();
    const l = this.liveNow();
    if (!cm || !l) return null;
    const a = this.stream.states()[cm.matchId] ?? null;
    const b = this.snapshot()?.state ?? null;
    const s = !a ? b : !b ? a : a.at >= b.at ? a : b;
    if (!s || s.tournamentId !== this.id() || s.matchId !== cm.matchId || s.game !== l.game)
      return null;
    if (l.race && s.run !== l.race.run) return null;
    return s;
  });
  /** The state is held back while a human plays (setting). */
  protected readonly liveDelay = computed(() =>
    this.liveState()?.humans ? (this.snapshot()?.delaySec ?? 0) : 0,
  );
  /** Game time: the state's time plus its delay (deathmatch; a race shows its run time). */
  protected readonly liveClock = computed(() => {
    const s = this.liveState();
    return s && !this.race() ? mmss(s.sec + this.liveDelay()) : null;
  });
  protected readonly liveLimits = computed(() => {
    const r = (this.t()?.settings.game.rules ?? {}) as {
      fragLimit?: number;
      timeLimitMin?: number;
    };
    // Missing values are the rules' defaults (20 frags, 10 minutes; 0 = none).
    const frags = r.fragLimit ?? 20;
    const min = r.timeLimitMin ?? 10;
    const parts: string[] = [];
    if (frags) parts.push(this.i18n.t('live.fragLimit', { n: frags }));
    if (min) parts.push(this.i18n.t('live.timeLimit', { t: mmss(min * 60) }));
    return parts.join(' · ');
  });
  /** Both sides for the live panel: frags, or a race's times. */
  protected readonly miniSides = computed<MiniSide[]>(() => {
    const cm = this.current();
    if (!cm) return [];
    return cm.entrants.map((id) =>
      this.race()
        ? {
            id,
            name: this.name(id),
            score: this.raceScore(id),
            detail: this.raceDetail(id),
            running: this.runnerNow() === id,
          }
        : { id, name: this.name(id), score: this.liveScore(id) },
    );
  });
  /** Phase, map, the run and the countdown – or the call before the game. */
  protected readonly liveStatus = computed(() => {
    const cm = this.current();
    if (!cm) return '';
    const l = this.liveNow();
    if (!l) return this.i18n.t(cm.map ? 'tp.mapSelected' : 'tp.called', { map: cm.map ?? '' });
    const parts = [this.i18n.t(`live.${l.phase}`)];
    if (l.map || cm.map) parts.push(l.map || cm.map || '');
    const r = this.runnerNow();
    if (this.race() && r)
      parts.push(this.i18n.t('race.runOf', { n: (cm.runs?.length ?? 0) + 1, team: this.name(r) }));
    const left = this.secondsLeft();
    if (left !== null) parts.push(this.i18n.t('tp.secondsLeft', { s: left }));
    return parts.join(' · ');
  });
  protected readonly bestOfCurrent = computed(() => {
    const cm = this.current();
    return cm ? (this.t()?.projection?.bracket?.byId[cm.matchId]?.bestOf ?? 1) : 1;
  });
  protected readonly teamMode = computed(() => (this.t()?.settings.teamSize ?? 1) > 1);
  /** Dream Team: managers enter their teams, the lineups play. */
  protected readonly udtMode = computed(() => this.t()?.kind === 'udt');
  /** A game of the Dream Team league: no sign-up, no draw, no start by hand (decision 234). */
  /** The crossed swords of the challenges area (decision 340). */
  protected readonly swords = UDT_AREAS.find((a) => a.id === 'chall')!.icon;
  /** "3v3 Deathmatch · Bo3", "Monster Hunt 5v5 · Hard". */
  protected chFormat(c: ChallengeTag): string {
    const tr = (k: string) => this.i18n.t(k);
    return c.mode === 'mh'
      ? `${tr('udt.ch.mode.mh')} 5v5 · ${tr(`udt.ch.hard.${c.hardness ?? 'normal'}`)}`
      : `${c.teamSize}v${c.teamSize} ${tr('udt.ch.mode.dm')} · Bo${c.bestOf}`;
  }
  protected readonly leagueMode = computed(
    () => !!this.t()?.league || this.t()?.settings.format === 'fixtures',
  );
  protected readonly botRoute = botRoute;
  /** A league game (one match of two teams): its result for the result card (decision 308). */
  protected readonly fixture = computed(() => {
    const t = this.t();
    const b = t?.projection?.bracket;
    if (!t || !b || !this.leagueMode()) return null;
    const ms = Object.values(b.byId);
    if (ms.length !== 1) return null;
    const m = ms[0]!;
    const [a, z] = m.entrants;
    const last = m.result?.games?.at(-1);
    // Frags of the (last) game; without game scores (simulated, forfeit) the match result 1 : 0.
    const score: [number, number] | null =
      last && a && z
        ? [last.scores[a] ?? 0, last.scores[z] ?? 0]
        : m.winnerId
          ? m.winnerId === a
            ? [1, 0]
            : [0, 1]
          : null;
    return {
      matchId: m.id,
      names: [this.name(a), this.name(z)] as const,
      winner: m.winnerId ? (m.winnerId === a ? 0 : 1) : null,
      score,
      map: last?.map ?? null,
      ready: !!a && !!z,
    };
  });

  protected humanTeams(t: TournamentDetail): number {
    return t.registrations.filter((r) => !r.ai).length;
  }

  /**
   * Decision 393: index of the first player a draw now leaves out (the "next in line" line of
   * the list); -1 when every player has a place.
   */
  protected drawLine(t: TournamentDetail): number {
    return t.registrations.findIndex((r) => r.inNow === false);
  }

  protected aiTeams(t: TournamentDetail): number {
    return t.registrations.filter((r) => r.ai).length;
  }
  /** Monster Hunt time race. */
  protected readonly race = computed(() => isRace(this.t()?.settings));
  protected readonly penaltySec = computed(
    () => ((this.t()?.settings.game.rules as { penaltySec?: number }).penaltySec ?? 5) as number,
  );
  protected readonly raceTime = raceTime;
  protected readonly finalMs = finalMs;
  /** The team running right now (live telemetry, else the projection). */
  protected readonly runnerNow = computed(() => {
    const cm = this.current();
    if (!cm || !this.race()) return null;
    return this.liveNow()?.race?.runner ?? cm.runner ?? null;
  });
  /** Every finished run, grouped by game (newest game first), current game included. */
  protected readonly raceRows = computed(() => {
    const p = this.t()?.projection;
    if (!p) return [];
    type Row = {
      matchId: string;
      game: number;
      map: string;
      run: RunView;
      won: boolean;
      first: boolean;
    };
    const groups: Row[][] = [];
    for (const [matchId, games] of Object.entries(p.games)) {
      for (const g of games) {
        if (!g.runs?.length) continue;
        groups.push(
          g.runs.map((run, i) => ({
            matchId,
            game: g.game,
            map: g.map,
            run,
            won: run.entrantId === g.winnerId,
            first: i === 0,
          })),
        );
      }
    }
    // The matches being played (parallel matches: all of them).
    for (const cm of this.playing()) {
      if (!cm.runs?.length) continue;
      groups.push(
        cm.runs.map((run, i) => ({
          matchId: cm.matchId,
          game: cm.game,
          map: cm.map ?? run.map,
          run,
          won: false,
          first: i === 0,
        })),
      );
    }
    return groups.reverse().flat();
  });
  /** Entrants with people: players in 1v1, teams with members in team tournaments. */
  protected readonly humans = computed(() =>
    Object.values(this.t()?.projection?.entrants ?? {}).filter(
      (e) => e.kind === 'human' || (e.kind === 'team' && e.members.length > 0),
    ),
  );
  /** The winner; `fanfare` when they bought the victory fanfare in the Neuro shop. */
  protected readonly champion = computed(() => {
    const p = this.t()?.projection;
    const e = p?.championId ? p.entrants[p.championId] : undefined;
    if (!e) return null;
    const userId = e.kind === 'human' ? e.userId : null;
    const look = this.looks.of(userId);
    return { name: e.displayName, userId, fanfare: !!look?.fanfare, title: look?.title };
  });

  /**
   * The result of a tournament that is over (decision 434): the winner, the match that decided
   * it as two lines (the winner first), the places behind and the viewer's own place.
   */
  protected readonly result = computed(() => {
    const c = this.champion();
    const t = this.t();
    const p = t?.projection;
    const b = p?.bracket;
    if (!c || !t || !p || !b) return null;
    const tr = (k: string, x?: Record<string, string | number>) => this.i18n.t(k, x);
    // The deciding match: the champion's last one (the grand final or its decider, the final).
    const last = [...b.matches]
      .reverse()
      .find((m) => m.status === 'completed' && m.winnerId === p.championId);
    const bracketed = b.definition.format === 'single' || b.definition.format === 'double';
    const sc = last ? matchScore(last, p.games[last.id] ?? [], null, this.race()) : null;
    const final =
      last && sc && bracketed
        ? {
            matchId: last.id,
            label:
              (matchLabel(b, last.id, tr) ?? '') +
              (last.bestOf > 1 ? `, ${tr('tp.res.bestOf', { n: last.bestOf })}` : ''),
            lines: last.entrants
              .map((id, i) => ({ name: this.name(id), score: sc[i]!, win: id === last.winnerId }))
              .sort((x, y) => Number(y.win) - Number(x.win)),
          }
        : null;
    const podium = bracketed
      ? b.standings
          .filter((s) => s.placement !== null && s.placement > 1 && s.placement <= 4)
          .sort((x, y) => x.placement! - y.placement!)
          .slice(0, 3)
          .map((s) => ({ id: s.entrantId, place: s.placement!, name: this.name(s.entrantId) }))
      : [];
    const own = b.standings.find((s) => s.entrantId === this.myEntrant());
    const mine =
      own && own.placement !== null
        ? { place: own.placement, wins: own.wins, losses: own.losses }
        : null;
    return { ...c, final, podium, mine };
  });

  /** The colour of the head's kicker: the world the tournament belongs to. */
  protected readonly world = computed(() => {
    const t = this.t();
    return t?.challenge ? 'chall' : t?.brawl ? 'brawl' : this.udtMode() ? 'dt' : '';
  });

  /** After "Matches": what kind of tournament it is, with the way to its area, and the season. */
  protected readonly kicker = computed<{ text: string; link?: string }[]>(() => {
    const t = this.t();
    if (!t) return [];
    const tr = (k: string, x?: Record<string, string | number>) => this.i18n.t(k, x);
    const out: { text: string; link?: string }[] = [];
    if (t.challenge) {
      out.push({ text: tr('udt.title'), link: '/udt' });
      out.push({ text: tr('tp.ch.badge'), link: '/udt/challenges/evenings' });
      if (t.challenge.main) out.push({ text: tr('udt.ch.ev.main') });
      else if (t.challenge.mode === 'mh') out.push({ text: tr('udt.ch.showcase') });
    } else if (this.leagueMode()) {
      out.push({ text: tr('league.title'), link: '/udt/league/day' });
      if (t.league?.matchday) out.push({ text: tr('league.matchday', { n: t.league.matchday }) });
      if (t.league) out.push({ text: tr(`league.kind.${t.league.kind}`) });
    } else if (t.brawl) {
      out.push({ text: tr('udt.title'), link: '/udt' });
      out.push({ text: tr('list.kind.brawl'), link: '/udt/brawl' });
    } else if (this.udtMode()) {
      out.push({ text: tr('udt.title'), link: '/udt/events' });
      out.push({ text: tr(t.udt?.finale ? 'tp.udtFinaleBadge' : 'list.kind.cup') });
    } else out.push({ text: tr(this.race() ? 'race.mode' : 'list.kind.tournament') });
    if (t.season) out.push({ text: tr('season.label', { n: t.season }) });
    return out;
  });

  /** A league game or a challenge is named by its two teams, everything else by its name. */
  protected readonly heading = computed(() => {
    const t = this.t();
    const pair = t?.challenge ?? t?.league;
    return pair ? `${pair.home} – ${pair.away}` : (t?.name ?? '');
  });

  /** The facts under the name: label over value (guideline 9), the less needed ones `opt`. */
  protected readonly facts = computed(() => {
    const t = this.t();
    if (!t) return [];
    const tr = (k: string, x?: Record<string, string | number>) => this.i18n.t(k, x);
    const out: { label: string; value: string; opt?: boolean; meter?: number }[] = [];
    const start = t.scheduledAt ? this.i18n.when(t.scheduledAt, 'dayTime') : '';
    if (t.brawl) {
      const br = t.brawl;
      out.push({
        label: 'tp.f.mode',
        value: tr(`udt.brawl.mode.${br.mode === 'lms' ? 'lms' : 'dm'}`),
      });
      out.push({ label: 'tp.f.field', value: tr('udt.brawl.bots', { n: t.settings.size }) });
      out.push({
        label: 'tp.f.limits',
        value: `${
          br.mode === 'lms'
            ? tr('udt.brawl.lives', { n: br.lives })
            : tr('udt.brawl.frags', { n: br.fragLimit })
        }, ${tr('udt.brawl.tp.timeLimit', { n: br.timeLimit })}`,
      });
      if (br.map) out.push({ label: 'tp.f.map', value: br.map, opt: true });
      if (start) out.push({ label: 'tp.f.start', value: start });
      return out;
    }
    const team = this.teamMode();
    const mode = team ? tr('team.mode', { k: t.settings.teamSize }) : '1v1';
    out.push({ label: 'tp.f.mode', value: this.race() ? `${tr('race.mode')}, ${mode}` : mode });
    out.push({
      label: 'tp.f.format',
      value: tr(t.challenge ? 'tp.ch.badge' : `format.${t.settings.format}`),
    });
    const bo = t.settings.bestOf;
    out.push({
      label: 'tp.f.bestOf',
      value: bo.grandFinal
        ? tr('tp.f.boGrand', { n: bo.default, gf: bo.grandFinal })
        : String(bo.default),
      opt: true,
    });
    out.push({ label: 'tp.f.limits', value: this.rulesText(t), opt: true });
    if (start) out.push({ label: 'tp.f.start', value: start });
    const places = team || this.udtMode() ? 'tp.f.teams' : 'tp.f.places';
    const b = t.projection?.bracket;
    const ladder = b?.definition.format === 'single' || b?.definition.format === 'double';
    if (t.phase === 'draft' && !this.leagueMode()) {
      const n = team && !this.udtMode() ? t.teams.length : t.registrations.length;
      out.push({
        label: places,
        value: tr('tp.f.placesOf', { n, size: t.settings.size }),
        meter: Math.min(100, Math.round((n / t.settings.size) * 100)),
      });
    } else if (b && ladder && (t.phase === 'running' || t.phase === 'paused')) {
      const all = b.matches.filter((m) => m.status !== 'void');
      const n = all.filter((m) => m.status === 'completed').length;
      out.push({
        label: 'tp.f.progress',
        value: tr('tp.f.matchesOf', { n, total: all.length }),
        meter: Math.round((n / all.length) * 100),
      });
    } else if (!this.leagueMode()) out.push({ label: places, value: String(t.settings.size) });
    return out;
  });

  /** Matches were played: the standings count wins and losses. */
  protected readonly started = computed(() =>
    ['running', 'paused', 'finished', 'aborted'].includes(this.t()?.phase ?? ''),
  );
  /** The rating column: a season tournament with rated games. */
  protected readonly rated = computed(() => !!this.t()?.seasonal && this.ratedGames().length > 0);
  protected readonly tableTitle = computed(() =>
    this.t()?.phase === 'finished'
      ? 'tp.list.final'
      : this.started()
        ? 'tp.list.now'
        : 'tp.list.entrants',
  );
  /**
   * The standings as rows: at the end by place, while it runs who is still in first (with the
   * side of a double elimination), before the start the entrants as drawn.
   */
  protected readonly rows = computed(() => {
    const t = this.t();
    const b = t?.projection?.bracket;
    if (!t || !b) return [];
    const over = t.phase === 'finished' || t.phase === 'aborted';
    const double = b.definition.format === 'double';
    const me = this.myEntrant();
    const list = b.standings.map((s, i) => ({ s, i }));
    if (!over)
      list.sort(
        (x, y) => Number(x.s.placement !== null) - Number(y.s.placement !== null) || x.i - y.i,
      );
    return list.map(({ s }) => {
      const out = !over && s.placement !== null;
      const alive = this.started() && !over && s.placement === null;
      return {
        id: s.entrantId,
        place: s.placement,
        wins: s.wins,
        losses: s.losses,
        me: s.entrantId === me,
        out,
        status: out
          ? 'tp.st.out'
          : alive && double
            ? s.losses
              ? 'bracket.losers'
              : 'bracket.winners'
            : '',
        tone: out ? '' : s.losses ? 'l' : 'w',
      };
    });
  });

  /** Admin: match picked in "set result". */
  protected readonly overrideMatch = signal('');
  /** Matches an organizer can decide: both entrants known, not void (current, coming, played). */
  protected readonly decidable = computed(() => {
    const b = this.t()?.projection?.bracket;
    if (!b) return [];
    const cm = this.current()?.matchId;
    return b.matches
      .filter(
        (m) => m.entrants[0] && m.entrants[1] && (m.status === 'ready' || m.status === 'completed'),
      )
      .map((m) => {
        const state =
          m.id === cm
            ? this.i18n.t('admin.matchNow')
            : m.status === 'completed'
              ? this.i18n.t('admin.matchWon', { name: this.name(m.winnerId) })
              : this.i18n.t('admin.matchOpen');
        return {
          id: m.id,
          entrants: [m.entrants[0], m.entrants[1]] as string[],
          label: `${m.id}: ${this.name(m.entrants[0])} vs ${this.name(m.entrants[1])} (${state})`,
        };
      });
  });
  protected readonly decidableMatch = computed(
    () => this.decidable().find((m) => m.id === this.overrideMatch()) ?? null,
  );

  private loading = false;
  private again = false;
  private jumped = false;

  private readonly title = inject(PageTitle);
  private readonly loadState = inject(Loading);

  constructor() {
    effect(() => this.title.set(this.t()?.name));
    // A link to the bracket ("#bracket", decision 432): the page scrolls there once it has it.
    effect(() => {
      if (!this.t()?.projection?.bracket || this.jumped || location.hash !== '#bracket') return;
      this.jumped = true;
      setTimeout(() => document.getElementById('bracket')?.scrollIntoView());
    });
    inject(DestroyRef).onDestroy(() => this.title.set(null));
    effect(() => {
      const id = this.id();
      void this.load(id);
      this.stream.open(id, () => void this.load(id, true));
    });
    // A game (run) went live: its state so far and the delay (the stream brings the rest).
    effect(() => {
      const l = this.liveNow();
      const id = this.id();
      const key = l ? `${id}/${l.matchId}/${l.game}/${l.race?.run ?? 0}` : '';
      if (key === this.snapKey) return;
      this.snapKey = key;
      this.snapshot.set(null);
      if (!key) return;
      this.api.liveState(id, l?.matchId).then(
        (s) => {
          if (this.snapKey === key) this.snapshot.set(s);
        },
        () => undefined,
      );
    });
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  /**
   * Coalesces bursts of change notifications into sequential reloads. Live updates
   * (`background`) and the reloads after the first show no loading display.
   */
  private async load(id: string, background = false) {
    if (this.loading) {
      this.again = true;
      return;
    }
    this.loading = true;
    let quiet = background;
    const call = <T>(f: () => Promise<T>) => (quiet ? this.loadState.background(f) : f());
    try {
      do {
        this.again = false;
        const t = await call(() => this.api.tournament(id));
        this.t.set(t);
        if (t.seasonal && t.headSeq !== this.ratingsHead) {
          this.ratingsHead = t.headSeq;
          this.ratings.set(await call(() => this.api.tournamentRatings(id)));
        }
        if (this.tab() === 'events') this.events.set(await call(() => this.api.events(id)));
        quiet = true;
      } while (this.again);
    } catch {
      // the Api shows the error as a toast
    } finally {
      this.loading = false;
    }
  }

  private ratingsHead = -1;
  protected readonly ratings = signal<RatedGame[]>([]);
  /** Per entrant its players' rating after the tournament's games and the change in it. */
  protected readonly ratingSums = computed(() => {
    const out = new Map<string, { key: string; name: string; after: number; delta: number }[]>();
    for (const g of this.ratings())
      for (const c of g.changes) {
        const l = out.get(c.entrantId) ?? [];
        const r = l.find((x) => x.key === c.key);
        if (r) {
          r.delta += c.delta;
          r.after = c.after;
        } else l.push({ key: c.key, name: c.name, after: c.after, delta: c.delta });
        out.set(c.entrantId, l);
      }
    return out;
  });
  /** Rated games, newest first, winners first. */
  protected readonly ratedGames = computed(() =>
    [...this.ratings()].reverse().map((g) => ({
      ...g,
      sides: [...new Set(g.changes.map((c) => c.entrantId))]
        .sort((a, b) => Number(b === g.winnerEntrantId) - Number(a === g.winnerEntrantId))
        .map((entrantId) => ({
          entrantId,
          changes: g.changes.filter((c) => c.entrantId === entrantId),
        })),
    })),
  );

  protected signed(n: number): string {
    return n > 0 ? `+${n}` : String(n);
  }

  protected skillName(skill: number): string {
    return `skill.${Math.max(0, Math.min(7, Math.round(skill)))}`;
  }

  protected name(id: string | null | undefined): string {
    if (!id) return this.i18n.t('bracket.tbd');
    return this.t()?.projection?.entrants[id]?.displayName ?? id;
  }

  /** Bot of the control center: its profile is linked by id (names can change). */
  protected libraryBotId(id: string): string | null {
    const e = this.t()?.projection?.entrants[id];
    return e?.kind === 'bot' ? (e.bot.id ?? null) : null;
  }

  /** A player's user id (link to the player page). */
  protected humanUserId(id: string): string | null {
    const e = this.t()?.projection?.entrants[id];
    return e?.kind === 'human' ? e.userId : null;
  }

  protected isBot(id: string): boolean {
    const e = this.t()?.projection?.entrants[id];
    return e?.kind === 'bot' || (e?.kind === 'team' && e.members.length === 0);
  }

  private readonly pickDlg = viewChild(UdtPickDialog);

  /**
   * The viewer's entrant in the bracket and the table: the player or their team, in the Dream
   * Team the manager's lineup (`me.entrantId` is for those who play on the server themselves).
   */
  protected readonly myEntrant = computed(() => {
    const t = this.t();
    if (!t) return null;
    if (t.me.entrantId) return t.me.entrantId;
    const own = `udt-${this.auth.me()?.id ?? ''}`;
    return t.kind === 'udt' && t.projection?.entrants[own] ? own : null;
  });

  /** A drawn cup the own team plays (decision 385): the analysis card above the bracket. */
  protected readonly cupAnalysis = computed(() => {
    const t = this.t();
    if (!t || !this.udtMode() || t.league || t.challenge || !t.me.registered) return false;
    return ['seeded', 'checkIn', 'running', 'paused'].includes(t.phase);
  });

  /** Picks the bots of this cup (decision 383). */
  protected pickBots(t: TournamentDetail, mb: MyBots): void {
    void this.pickDlg()?.open({
      kind: 'cup',
      id: t.id,
      title: t.name,
      teamSize: t.settings.teamSize,
      mode: t.settings.game.adapter === 'ut99-mh' ? 'mh' : 'dm',
      picks: mb.picked ? mb.ids : null,
      starLimit: t.udt?.starLimit ?? null,
      skillCap: t.udt?.skillCap ?? null,
    });
  }

  protected reload() {
    void this.load(this.id());
  }

  private memberName(entrantId: string, userId: string): string {
    const e = this.t()?.projection?.entrants[entrantId];
    return (
      (e?.kind === 'team' && e.members.find((m) => m.userId === userId)?.displayName) || userId
    );
  }

  protected liveScore(id: string): string {
    const s = this.liveNow()?.scores?.[id];
    return s === undefined ? '–' : String(s);
  }

  /** Monster Hunt: final time of a finished run, the running time, or a dash. */
  protected raceScore(id: string): string {
    const cm = this.current();
    const done = cm?.runs?.find((r) => r.entrantId === id);
    if (done)
      return done.finished
        ? raceTime(finalMs(done), false)
        : this.i18n.t(done.forfeit ? 'race.forfeit' : 'race.dnf');
    const r = this.liveNow()?.race;
    if (r && r.runner === id) return raceTime(r.timeMs + r.penaltyMs, false);
    return '–';
  }

  protected raceDetail(id: string): string {
    const cm = this.current();
    const done = cm?.runs?.find((r) => r.entrantId === id);
    const r = this.liveNow()?.race;
    const run = done ?? (r && r.runner === id ? r : undefined);
    if (!run) return '';
    return this.i18n.t('race.detail', {
      raw: raceTime(run.timeMs),
      d: run.deaths,
      pen: raceTime(run.penaltyMs),
    });
  }

  protected rulesText(t: TournamentDetail): string {
    const r = t.settings.game.rules as {
      fragLimit?: number;
      timeLimitMin?: number;
      smartStockBots?: boolean;
      penaltySec?: number;
      monsterSkill?: number;
      lives?: number;
    };
    if (isRace(t.settings)) {
      const text = this.i18n.t('race.rules', {
        min: r.timeLimitMin ?? 20,
        s: r.penaltySec ?? 5,
        skill: r.monsterSkill ?? 5,
      });
      return r.lives ? `${text} / ${this.i18n.t('race.lives', { n: r.lives })}` : text;
    }
    const text = this.i18n.t('tp.rules', { frags: r.fragLimit ?? 20, min: r.timeLimitMin ?? 10 });
    return r.smartStockBots ? `${text} · SmartStockBots` : text;
  }

  /** Parallel matches: the console command for an extra server. */
  protected laneCommand(address: string): string {
    return `open ${joinUrl(address, this.auth.me()?.joinToken ?? '')}`;
  }

  /** The match an extra server plays now ("M5 · A – B"), or ''. */
  protected laneMatch(agentId: string): string {
    const m = this.playing().find((x) => x.server === agentId);
    return m ? `${m.matchId} · ${this.name(m.entrants[0])} – ${this.name(m.entrants[1])}` : '';
  }

  protected linuxCommand(address: string): string {
    return linuxStartCommand(this.utDir(), address, this.auth.me()?.joinToken ?? '');
  }

  protected isLocal(address: string): boolean {
    return isLocalAddress(address);
  }

  /** Whether the server of a match is online (the tournament's own or an extra one). */
  protected serverOnline(m: { server?: string }): boolean {
    const t = this.t();
    if (!m.server) return !!t?.agent.online;
    return !!t?.lanes?.find((l) => l.agentId === m.server)?.online;
  }

  /** Tokens from before the short join codes are hard to type in the UT console. */
  protected readonly longToken = computed(() => (this.auth.me()?.joinToken.length ?? 0) > 12);

  /** The player's UT folder for the Linux start command, remembered in this browser only. */
  protected readonly utDir = signal(readUtDir());

  protected setUtDir(dir: string) {
    this.utDir.set(dir);
    try {
      localStorage.setItem(UT_DIR_KEY, dir);
    } catch {
      // storage blocked: the folder is only kept until the page is left
    }
  }

  protected copyLabel(which: string): string {
    const c = this.copied();
    if (c.which !== which || !c.state) return 'common.copy';
    return c.state === 'ok' ? 'common.copied' : 'common.copyManual';
  }

  protected async copy(which: string, text: string, el: Element) {
    const ok = await copyText(text);
    if (!ok) selectText(el);
    this.copied.set({ which, state: ok ? 'ok' : 'manual' });
    setTimeout(() => this.copied.set({ which: '', state: '' }), ok ? 1500 : 5000);
  }

  /** Dream Team draw: tells the organizer which teams are not in the bracket and why. */
  protected udtSeed(id: string) {
    return this.act(
      this.api.seed(id, { mode: 'auto', humanOrder: 'random' }).then((d) => {
        // One toast for all of them (the stack keeps only the latest few).
        const out = (d.dropped ?? []).map((x) =>
          this.i18n.t(`tp.udtDropped.${x.reason}`, {
            name: x.name,
            list: (x.busyIn ?? []).join(', '),
          }),
        );
        if (out.length) this.toasts.info(this.i18n.t('tp.udtDropped', { list: out.join(' · ') }));
      }),
    );
  }

  protected async act(p: Promise<unknown>) {
    this.busy.set(true);
    try {
      await p;
      await this.load(this.id());
    } catch {
      // the Api shows the error as a toast
    } finally {
      this.busy.set(false);
    }
  }

  protected command(body: Record<string, unknown>) {
    return this.act(this.api.command(this.id(), body));
  }

  protected async pause() {
    const reason = await this.confirm.prompt(this.i18n.t('admin.pauseReason'), {
      value: this.i18n.t('admin.pauseDefault'),
      maxLength: 200,
    });
    if (reason?.trim()) void this.command({ kind: 'pause', reason: reason.trim() });
  }

  /** Monster Hunt: the running team gives up its run (bots stuck); the other team runs next. */
  protected async forfeitRun() {
    const cm = this.current();
    const runner = this.runnerNow() ?? cm?.runOrder?.[cm.runs?.length ?? 0];
    if (!cm || !runner) return;
    if (
      await this.confirm.ask(
        this.i18n.t('admin.forfeitRunConfirm', { team: this.name(runner), match: cm.matchId }),
        { danger: true },
      )
    )
      void this.command({ kind: 'forfeitRun', matchId: cm.matchId });
  }

  protected async restart() {
    const cm = this.current();
    if (!cm) return;
    const key = this.race() ? 'admin.restartRunConfirm' : 'admin.restartGameConfirm';
    if (await this.confirm.ask(this.i18n.t(key, { match: cm.matchId, map: cm.map ?? '' })))
      void this.command({ kind: 'restart', matchId: cm.matchId });
  }

  protected async overrideWinner(matchId: string, winnerId: string) {
    const m = this.t()?.projection?.bracket?.byId[matchId];
    const key =
      m?.status === 'completed'
        ? 'admin.overrideConfirmPlayed'
        : matchId === this.current()?.matchId
          ? 'admin.overrideConfirmNow'
          : 'admin.overrideConfirm';
    if (!(await this.confirm.ask(this.i18n.t(key, { match: matchId, name: this.name(winnerId) }))))
      return;
    this.overrideMatch.set('');
    void this.act(this.api.override(this.id(), matchId, winnerId));
  }

  protected async abort() {
    const reason = await this.confirm.prompt(this.i18n.t('admin.abortReason'), {
      danger: true,
      maxLength: 200,
    });
    if (reason?.trim()) void this.command({ kind: 'abort', reason: reason.trim() });
  }

  protected announce() {
    const message = this.message.trim();
    if (!message) return;
    this.message = '';
    void this.command({ kind: 'announce', message });
  }

  protected async remove() {
    if (
      !(await this.confirm.ask(this.i18n.t('admin.confirmDelete', { name: this.t()?.name ?? '' }), {
        danger: true,
        ok: 'common.delete',
      }))
    )
      return;
    try {
      await this.api.deleteTournament(this.id());
      await this.router.navigateByUrl('/');
    } catch {
      // the Api shows the error as a toast
    }
  }

  protected readonly adminTabs = computed<Choice<'control' | 'seeding' | 'events'>[]>(() => {
    const t = this.t();
    const seeding =
      !!t && (t.phase === 'draft' || t.phase === 'seeded') && !this.udtMode() && !this.leagueMode();
    return [
      { value: 'control', label: 'admin.control' },
      ...(seeding ? [{ value: 'seeding' as const, label: 'admin.seeding' }] : []),
      { value: 'events', label: 'admin.events' },
    ];
  });

  protected pickAdminTab(v: 'control' | 'seeding' | 'events') {
    if (v === 'events') void this.openEvents();
    else this.tab.set(v);
  }

  protected async openEvents() {
    this.tab.set('events');
    try {
      this.events.set(await this.api.events(this.id()));
    } catch {
      // the Api shows the error as a toast
    }
  }

  protected eventSummary(e: TournamentEventView): string {
    const d = e.data;
    switch (e.type) {
      case 'match.result': {
        const r = d['result'] as { matchId: string; winnerId: string; outcome: string };
        const how = r.outcome === 'override' ? this.i18n.t('admin.byOrganizer') : r.outcome;
        return `${r.matchId}: ${this.name(r.winnerId)} (${how})`;
      }
      case 'match.gameFinished':
        return `${d['matchId']} G${d['game']} ${d['map']}: ${this.name(d['winnerId'] as string)}`;
      case 'match.runFinished': {
        const run = d as unknown as RunView;
        const time = run.finished
          ? `${raceTime(run.timeMs)} + ${raceTime(run.penaltyMs)} = ${raceTime(finalMs(run))}`
          : `${this.i18n.t(run.forfeit ? 'race.forfeit' : 'race.dnf')} (${run.points})`;
        return `${d['matchId']} G${d['game']} ${this.name(run.entrantId)}: ${time}`;
      }
      case 'match.mapSelected':
        return `${d['matchId']} G${d['game']}: ${d['map']} (${d['method']})`;
      case 'match.playerStats': {
        const players = d['players'] as { name: string; kills: number; monsters: number }[];
        const run = d['run'] ? ` R${d['run']}` : '';
        const top = players
          .map((p) => `${p.name} ${p.monsters ? `${p.monsters}M` : p.kills}`)
          .join(', ');
        return `${d['matchId']} G${d['game']}${run}: ${top}`;
      }
      case 'match.called':
        return `${d['matchId']}: ${(d['entrants'] as string[]).map((x) => this.name(x)).join(' vs ')}`;
      case 'entrant.checkedIn':
        return d['userId']
          ? `${this.name(d['entrantId'] as string)}: ${this.memberName(d['entrantId'] as string, d['userId'] as string)}`
          : this.name(d['entrantId'] as string);
      case 'match.started': {
        const lineups = d['lineups'] as Record<string, { name: string }[]> | undefined;
        const who = lineups
          ? Object.entries(lineups)
              .map(([id, l]) => `${this.name(id)}: ${l.map((x) => x.name).join(', ')}`)
              .join(' | ')
          : '';
        const runner = d['runner'] ? ` ▶ ${this.name(d['runner'] as string)}` : '';
        return `${d['matchId']} G${d['game']}${runner}${who ? ` – ${who}` : ''}`;
      }
      case 'team.lineupSet':
        return `${this.name(d['entrantId'] as string)}: ${(d['starters'] as string[])
          .map((u) => this.memberName(d['entrantId'] as string, u))
          .join(', ')}`;
      case 'entrant.replaced':
        return `${this.name(d['entrantId'] as string)} → bot`;
      case 'tournament.paused':
      case 'tournament.aborted':
        return String(d['reason'] ?? '');
      default:
        return '';
    }
  }
}

const UT_DIR_KEY = 'tourney.utDir';

function readUtDir(): string {
  try {
    return localStorage.getItem(UT_DIR_KEY) ?? '';
  } catch {
    return '';
  }
}
