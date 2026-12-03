import { type Choice, Segment, Tabs } from './choice';
import { Confirm } from './confirm-dialog';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  type ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ANLAGE_LEVEL,
  BREAKTHROUGH_LEVEL,
  BREAKTHROUGH_VALUE,
  breakthroughStep,
  breakthroughValues,
  cannotBreakthrough,
  cannotDevelop,
  DEFAULT_ECONOMY,
  DEVELOP_COST,
} from '@tourney/udt';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { formatNeuro, NeuroPipe } from '../core/neuro';
import type { UdtCamp, UdtRosterBot, UdtStaminaView, UdtTraitOnBot } from '../core/types';
import {
  rosterCard,
  rosterSalary,
  SCRAP,
  staminaColor,
  UdtCard,
  xpStep,
  type CardBot,
} from '../core/udt';
import { lookBody, lookFromBot, UdtBotLook, type LookDraft, type UdtLooks } from './udt-bot-look';
import { UdtPotential } from './udt-potential';
import { UdtValuesHelp } from './udt-values-help';
import { UdtPrestigeBox } from './udt-prestige';
import { UdtSignatureBox } from './udt-signature';
import { UdtRename } from './udt-rename';
import { UdtStaminaLog } from './udt-stamina-log';
import { UdtStaminaMeter } from './udt-stamina-meter';

type Stat = 'accuracy' | 'alertness' | 'strafing' | 'skill';
const STATS: readonly Stat[] = ['accuracy', 'alertness', 'strafing', 'skill'];
const SHORT: Readonly<Record<Stat, string>> = {
  accuracy: 'ACC',
  alertness: 'ALT',
  strafing: 'STR',
  skill: 'Skill',
};

export type PanelTab = 'dev' | 'traits' | 'stamina' | 'use' | 'admin';

/**
 * A roster bot's details (a dialog, decision 326): the card and its facts on the left; level,
 * stamina and form always on top; then tabs – development (experience, training camp, points
 * with a preview of each step, breakthrough, prestige, settling in), traits (slots, signature),
 * stamina (meter, forecast, rest with Neuro, the bot's log – decision 373), use (lineup place,
 * Monster Hunt focus) and manage (loan, renaming, look, selling). A dot marks a tab with something to do; the dialog opens on the first such tab.
 * `view`: another team's bot, read only – potential but no points, no manage tab. Every action
 * reloads the page (`changed`).
 */
@Component({
  selector: 'udt-bot-panel',
  imports: [
    Segment,
    Tabs,
    FormsModule,
    RouterLink,
    TPipe,
    NeuroPipe,
    UdtCard,
    UdtBotLook,
    UdtRename,
    UdtStaminaLog,
    UdtStaminaMeter,
    UdtPotential,
    UdtValuesHelp,
    UdtPrestigeBox,
    UdtSignatureBox,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog
      #dlg
      class="panel"
      [class.inline]="inline()"
      aria-labelledby="udt-panel-title"
      (close)="closed.emit()"
      (keydown.escape)="inline() && close()"
    >
      @if (bot(); as b) {
        <div class="head">
          <div class="ht">
            <h2 id="udt-panel-title" class="disp">{{ b.gameName }}</h2>
            @if (team(); as tm) {
              <span class="muted small"
                >{{ tm.tag }} {{ tm.name }} ·
                {{ 'udt.squads.managedBy' | t: { name: tm.manager } }}</span
              >
            }
          </div>
          @if (inline() && !view()) {
            <!-- Always in view next to the lineup: the tab Use may be scrolled out of the row. -->
            <button type="button" class="movebtn" (click)="changePlace(b)">
              {{ 'udt.panel.move' | t }}
            </button>
          }
          <button type="button" class="x" [attr.aria-label]="'toast.close' | t" (click)="close()">
            ×
          </button>
        </div>
        <div class="body">
          <div class="left">
            @if (!inline()) {
              <udt-card [bot]="card(b)" [small]="narrow()" />
            }
            <div class="facts small">
              @if (b.starter) {
                <span class="muted">{{ 'udt.starter' | t }}</span>
              } @else if (b.own) {
                <span class="muted">{{ 'udt.academy.origin.' + b.own.origin | t }}</span>
              } @else if (b.loan) {
                <span class="muted"
                  >{{ 'udt.loan.feePaid' | t }} {{ b.loan.fee | neuro }} ·
                  {{ 'udt.loan.until' | t: { at: dayText(b.loan.until) } }}</span
                >
              } @else if (!view()) {
                <span class="muted">{{ 'udt.paid' | t }} {{ b.price | neuro }}</span>
              }
              @if (!view() && salary(b); as sal) {
                <span class="muted">
                  {{ 'udt.bot.salary' | t: { amount: (sal | neuro) } }}
                  @if (b.own?.origin === 'blueprint') {
                    {{ 'udt.bot.salaryBlueprint' | t: { pct: blueprintPct } }}
                  }
                </span>
              }
              @if (b.own?.keptFrom; as kf) {
                <span
                  ><span class="udt-mark own">{{ 'udt.keep.badge' | t }}</span>
                  {{ 'udt.keep.kept' | t: { n: kf } }}</span
                >
              }
              @if (!view() && b.own?.anlage) {
                <span
                  ><span class="udt-mark anlage">{{ 'udt.scout.anlageShort' | t }}</span>
                  {{ 'udt.scout.anlageAt' | t: { n: anlageLevel } }}</span
                >
              }
              @if (!view() && b.own?.mentor; as mt) {
                <span [class.muted]="!mt.here">
                  {{
                    (mt.here ? 'udt.academy.mentorHere' : 'udt.academy.mentorAway')
                      | t: { name: mt.name }
                  }}
                </span>
              }
              <a [routerLink]="['/udt/bot', b.botId]" (click)="close()">{{
                'udt.bot.statsLink' | t
              }}</a>
            </div>
          </div>
          <div class="right">
            <!-- Always on top (decision 326): level, stamina, form. -->
            <div class="kpis3">
              <div>
                <span class="kl">{{ 'udt.level' | t }}</span
                ><b>{{ b.level }}</b>
                @if (xp(); as x) {
                  <div class="udt-bar xp"><i [style.width.%]="x.pct"></i></div>
                }
              </div>
              <div>
                <span class="kl">{{ 'udt.stamina' | t }}</span>
                <span class="kv"
                  ><b [class.tired]="tiredNow(b)">{{ b.stamina }}</b>
                  @if (!view() && b.stamina < 100 && tab() !== 'stamina') {
                    <button type="button" class="restbtn" (click)="pickTab('stamina')">
                      {{ 'udt.sta.restNow' | t }}
                    </button>
                  }
                </span>
                <div class="udt-bar">
                  <i [style.width.%]="b.stamina" [style.background]="color(b.stamina)"></i>
                </div>
              </div>
              <div [title]="'udt.form.title.' + form(b) | t">
                <span class="kl">{{ 'udt.career.form' | t }}</span
                ><b class="fm {{ form(b) }}">{{ 'udt.panel.form.' + form(b) | t }}</b>
              </div>
            </div>
            <na-tabs
              class="ptabs"
              [options]="tabOptions()"
              [value]="tab()"
              (valueChange)="pickTab($event)"
              label="udt.panel.tabs"
              ids="bp"
              panel="bp-panel"
            />
            <div id="bp-panel" class="tp" role="tabpanel" [attr.aria-labelledby]="'bp-' + tab()">
              @switch (tab()) {
                @case ('dev') {
                  @if (view()) {
                    <!-- Another team's bot: values and potential, no points (decisions 326, 331). -->
                    @if (b.own; as own) {
                      <udt-potential [skill]="b.skill" [potential]="own.potential" />
                    }
                    <div class="vals">
                      @for (s of stats; track s) {
                        <div [title]="'udt.vh.' + s + '.d' | t">
                          <span class="kl">{{
                            s === 'skill' ? 'Skill' : ('udt.academy.stat.' + s | t)
                          }}</span
                          ><b>{{ stepOf(b, s).now }}</b>
                        </div>
                      }
                    </div>
                    <udt-values-help [skill]="b.skill" [values]="b.traits" [name]="b.name" />
                    @if (b.prestige; as pr) {
                      <p class="small">
                        <span class="udt-mark star">★{{ pr.stars }}</span>
                        {{ 'udt.pres.stage.' + pr.stage | t }}
                      </p>
                    }
                  } @else {
                    @if (b.playing) {
                      <!-- Decision 431: no upgrade while the bot plays, rest stays open. -->
                      <p class="locked small" role="note">
                        <span>{{ 'udt.points.why.playing' | t }}</span>
                        <button type="button" class="link" (click)="pickTab('stamina')">
                          {{ 'udt.panel.rest' | t }}
                        </button>
                      </p>
                    }
                    @if (xp(); as x) {
                      <p class="muted small">
                        {{
                          'udt.points.xpLine'
                            | t: { xp: x.in, need: x.need, left: x.need - x.in, lv: b.level + 1 }
                        }}
                      </p>
                    }
                    @if (camp(); as c) {
                      <div class="camp">
                        <span class="small"
                          ><b>{{ 'udt.camp.title' | t }}</b> ·
                          <span class="muted">{{ 'udt.camp.hint' | t: { xp: c.xp } }}</span></span
                        >
                        @if (c.done.includes(b.botId)) {
                          <span class="muted small">{{ 'udt.camp.done' | t }}</span>
                        } @else {
                          <button
                            type="button"
                            [disabled]="
                              b.playing ||
                              busy() ||
                              (spendable() !== null && c.price > spendable()!)
                            "
                            [attr.title]="b.playing ? ('udt.points.why.playing' | t) : null"
                            (click)="train(b)"
                          >
                            {{ 'udt.camp.go' | t: { xp: c.xp } }} · {{ c.price | neuro }}
                          </button>
                        }
                      </div>
                    }
                    @if (b.own; as own) {
                      <section class="dev" [class.has]="own.points > 0">
                        <div class="row between">
                          <h3>{{ 'udt.academy.points' | t }}</h3>
                          <span class="pts" [class.zero]="own.points === 0">{{ own.points }}</span>
                        </div>
                        <udt-potential
                          [skill]="b.skill"
                          [potential]="own.potential"
                          [next]="bt(b)?.to ?? null"
                        />
                        <p class="muted small">{{ 'udt.points.explain' | t }}</p>
                        <udt-values-help [skill]="b.skill" [values]="b.traits" [name]="b.name" />
                        <!-- Development steps as tiles like the prestige menu (decision 268). -->
                        <div class="steps">
                          @for (s of stats; track s) {
                            @let why = whyNot(b, s);
                            @let st = stepOf(b, s);
                            <div
                              class="dtile"
                              [class.capped]="why === 'potential'"
                              [class.ready]="why === null"
                            >
                              <div class="dhead" [title]="'udt.vh.' + s + '.d' | t">
                                <b>{{ s === 'skill' ? 'Skill' : ('udt.academy.stat.' + s | t) }}</b>
                                @if (why !== 'potential') {
                                  <span class="dcost">{{
                                    'udt.points.cost' | t: { n: cost[s] }
                                  }}</span>
                                }
                              </div>
                              <div class="dvals" aria-hidden="true">
                                <span class="dnow">{{ st.now }}</span>
                                @if (why !== 'potential') {
                                  <svg class="darr" viewBox="0 0 16 16">
                                    <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
                                  </svg>
                                  <span class="dnext">{{ st.next }}</span>
                                }
                              </div>
                              <div class="dbar" aria-hidden="true">
                                <i class="have" [style.width.%]="st.pctNow"></i>
                                @if (why !== 'potential') {
                                  <i
                                    class="gain"
                                    [style.left.%]="st.pctNow"
                                    [style.width.%]="st.pctNext - st.pctNow"
                                  ></i>
                                }
                              </div>
                              <button
                                type="button"
                                class="add"
                                [class.primary]="why === null"
                                [disabled]="busy() || why !== null"
                                [title]="why ? ('udt.points.why.' + why | t) : ''"
                                [attr.aria-label]="
                                  (s === 'skill' ? 'Skill' : ('udt.academy.stat.' + s | t)) +
                                  ' ' +
                                  (why === 'potential'
                                    ? ('udt.points.skillMax' | t)
                                    : preview(b, s))
                                "
                                (click)="develop(b, s)"
                              >
                                {{
                                  why === 'potential'
                                    ? ('udt.points.skillMax' | t)
                                    : why === 'playing'
                                      ? ('udt.points.playingShort' | t)
                                      : st.add
                                }}
                              </button>
                            </div>
                          }
                        </div>
                        @if (bt(b); as x) {
                          <div class="udt-bt" [class.ready]="x.why === null">
                            <div class="udt-bt-head">
                              <b>{{ 'udt.bt.title' | t: { from: x.from, to: x.to } }}</b>
                              <span class="udt-bt-cost">{{
                                'udt.points.cost' | t: { n: x.cost }
                              }}</span>
                            </div>
                            <p class="muted small">{{ 'udt.bt.explain' | t: { cut: x.cut } }}</p>
                            <ul class="udt-bt-req small">
                              <li [class.ok]="x.levelOk">
                                {{ 'udt.bt.reqLevel' | t: { n: x.level, now: b.level } }}
                              </li>
                              <li [class.ok]="x.valuesOk">
                                {{ 'udt.bt.reqValues' | t: { n: x.valueMin } }}
                                @if (!x.valuesOk) {
                                  <span class="mono">({{ x.missing }})</span>
                                }
                              </li>
                              <li [class.ok]="x.pointsOk">
                                {{ 'udt.bt.reqPoints' | t: { n: x.cost, have: own.points } }}
                              </li>
                            </ul>
                            <p class="mono small udt-bt-vals">{{ x.preview }}</p>
                            <button
                              type="button"
                              class="primary"
                              [disabled]="b.playing || busy() || x.why !== null"
                              [attr.title]="b.playing ? ('udt.points.why.playing' | t) : null"
                              (click)="breakthrough(b, x)"
                            >
                              {{ 'udt.bt.button' | t: { to: x.to } }}
                            </button>
                          </div>
                        } @else if (own.maxed) {
                          <p class="udt-bt-maxed small">
                            {{ 'udt.bt.maxed' | t }}
                            @if (own.banked) {
                              {{ 'udt.bt.banked' | t: { n: own.banked } }}
                            }
                          </p>
                        }
                        @if (own.breakthrough) {
                          <p class="small">
                            <span class="udt-mark star">{{ 'udt.bt.done' | t }}</span>
                          </p>
                        }
                      </section>
                      @if (own.prestige; as pr) {
                        <udt-prestige
                          [bot]="b"
                          [prestige]="pr"
                          [spendable]="spendable()"
                          (changed)="changed.emit()"
                        />
                      }
                    } @else {
                      @if (b.settle; as st) {
                        @if (st.prestige; as pr) {
                          <udt-prestige
                            [bot]="b"
                            [prestige]="pr"
                            [spendable]="spendable()"
                            (changed)="changed.emit()"
                          />
                        } @else {
                          <!-- Settling in (decision 269): 2 prestige points after its games. -->
                          <section class="settle">
                            <div class="row between">
                              <h3>{{ 'udt.settle.title' | t }}</h3>
                              <b class="mono">{{
                                'udt.settle.games' | t: { n: st.games, need: st.need }
                              }}</b>
                            </div>
                            <div class="udt-bar settlebar">
                              <i [style.width.%]="(100 * st.games) / st.need"></i>
                            </div>
                            <p class="muted small">
                              {{ 'udt.settle.text' | t: { need: st.need } }}
                            </p>
                          </section>
                        }
                      }
                      <p class="muted small">{{ 'udt.points.bought' | t }}</p>
                    }
                  }
                }
                @case ('traits') {
                  @if (!view() && b.playing) {
                    <p class="locked small" role="note">
                      <span>{{ 'udt.points.why.playing' | t }}</span>
                    </p>
                  }
                  <div class="slots">
                    @for (i of slotList(b); track i) {
                      @if (b.udtTraits[i]; as tr) {
                        <div class="tslot r-{{ tr.rarity }}">
                          <span class="udt-trait r-{{ tr.rarity }}">{{
                            'udt.trait.' + tr.code | t
                          }}</span>
                          <span class="muted small">{{ 'udt.traitE.' + tr.code | t }}</span>
                          @if (!view()) {
                            <button
                              type="button"
                              class="tx"
                              [attr.aria-label]="'udt.traits.remove' | t"
                              [title]="
                                (b.playing ? 'udt.points.why.playing' : 'udt.traits.remove') | t
                              "
                              [disabled]="b.playing || busy()"
                              (click)="unassign(tr)"
                            >
                              ×
                            </button>
                          }
                        </div>
                      } @else {
                        <div class="tslot free muted small">
                          {{ 'udt.panel.slotFree' | t: { n: i + 1 } }}
                        </div>
                      }
                    }
                  </div>
                  @if (!view() && !b.playing && b.udtTraits.length < b.slots) {
                    <p class="muted small">{{ 'udt.points.noTraits' | t }}</p>
                  }
                  @if (b.signature; as sg) {
                    <udt-signature [signature]="sg" [inherited]="!!b.own" />
                  } @else {
                    <p class="muted small">{{ 'udt.panel.noSignature' | t }}</p>
                  }
                }
                @case ('stamina') {
                  <!-- Stamina (decision 373): meter with the rest previewed, forecast, rest, log. -->
                  <section class="sta">
                    <div class="mt">
                      <b class="mono" [class.tired]="tiredNow(b)">{{ b.stamina }}</b>
                      @if (tiredNow(b)) {
                        <span class="sta-tired">{{ 'udt.tired' | t }}</span>
                      }
                      @if (outlook(b); as o) {
                        <span class="small o {{ o.tone }}">{{ o.key | t: { n: o.n } }}</span>
                      }
                    </div>
                    <udt-stamina-meter
                      [big]="true"
                      [value]="b.stamina"
                      [limit]="staLimit()"
                      [to]="b.stamina < 100 ? b.stamina + restPoints() : null"
                    />
                    @if (staBot(); as sb) {
                      <p class="muted small">
                        {{ 'udt.sta.facts' | t: { loss: sb.loss, gain: sb.gain, lim: staLimit() } }}
                      </p>
                    }
                  </section>
                  @if (b.stamina < 100) {
                    <section>
                      <h3>{{ 'udt.panel.rest' | t }}</h3>
                      <label class="restslider"
                        ><span>{{ 'udt.sta.slider' | t }}</span>
                        <input
                          type="range"
                          name="rest"
                          min="1"
                          [max]="100 - b.stamina"
                          step="1"
                          [ngModel]="restPoints()"
                          (ngModelChange)="restPoints.set(+$event)"
                        />
                        <span class="mono"
                          >+{{ restPoints() }} → {{ b.stamina + restPoints() }}</span
                        >
                      </label>
                      <button
                        type="button"
                        class="primary buyrest"
                        [disabled]="
                          busy() ||
                          (spendable() !== null &&
                            restPoints() * (b.restPrice ?? restPrice) > spendable()!)
                        "
                        (click)="rest(b)"
                      >
                        {{ 'udt.rest.buy' | t }} ·
                        {{ restPoints() * (b.restPrice ?? restPrice) | neuro }}
                      </button>
                    </section>
                  }
                  <section>
                    <h3>{{ 'udt.sta.botLog' | t }}</h3>
                    <udt-stamina-log [entries]="staLog()" [limit]="6" />
                  </section>
                }
                @case ('use') {
                  <section>
                    <h3>{{ 'udt.panel.lineup' | t }}</h3>
                    <p class="small">{{ lineupText(b) }}</p>
                    @if (!view()) {
                      <!-- Without dragging (decision 441): the board takes the next tap. -->
                      <button type="button" class="movebtn" (click)="changePlace(b)">
                        {{ 'udt.panel.move' | t }}
                      </button>
                    }
                  </section>
                  <section>
                    <h3>{{ 'udt.mhFocus.title' | t }}</h3>
                    @if (view()) {
                      <p class="small">{{ 'udt.mhFocus.' + (b.mhFocus ?? 0) | t }}</p>
                    } @else {
                      <na-segment
                        [options]="focusOptions"
                        [value]="b.mhFocus ?? 0"
                        (valueChange)="setFocus(b, $event)"
                        [disabled]="busy()"
                        label="udt.mhFocus.title"
                      />
                    }
                    <p class="muted small">{{ 'udt.mhFocus.hint.' + (b.mhFocus ?? 0) | t }}</p>
                  </section>
                }
                @case ('admin') {
                  @if (b.loan; as ln) {
                    <!-- A loaned bot (decision 270): until when, buying it now. -->
                    <section class="loan">
                      <b>{{ 'udt.loan.until' | t: { at: dayText(ln.until) } }}</b>
                      <span class="muted small grow">{{ 'udt.loan.text' | t }}</span>
                      <button
                        type="button"
                        class="primary"
                        [disabled]="busy() || tooDear(ln.price)"
                        (click)="buyLoaned(b, ln.price)"
                      >
                        {{ 'udt.loan.buy' | t: { price: (ln.price | neuro) } }}
                      </button>
                    </section>
                  }
                  @if (b.own) {
                    <section>
                      @if (b.own.canRename) {
                        <udt-rename [botId]="b.botId" [name]="b.name" (renamed)="changed.emit()" />
                      } @else {
                        <p class="muted small">{{ 'udt.points.renamed' | t }}</p>
                      }
                    </section>
                    <section>
                      @if (look(); as ld) {
                        <app-udt-bot-look [draft]="ld" [looks]="looks()" />
                        <span class="row">
                          <button
                            type="button"
                            class="primary"
                            [disabled]="busy()"
                            (click)="saveLook(b)"
                          >
                            {{ 'common.save' | t }}
                          </button>
                          <button type="button" (click)="look.set(null)">
                            {{ 'common.cancel' | t }}
                          </button>
                        </span>
                      } @else {
                        <button type="button" [disabled]="busy()" (click)="openLook(b)">
                          {{ 'udt.look.button' | t }}
                        </button>
                      }
                    </section>
                  } @else if (!b.starter && !b.loan) {
                    <section>
                      <button type="button" class="danger" [disabled]="busy()" (click)="sell(b)">
                        {{ 'udt.sell' | t }} · {{ sellPrice(b) | neuro }}
                      </button>
                      <p class="muted small">{{ 'udt.panel.sellHint' | t }}</p>
                    </section>
                  } @else if (b.starter) {
                    <p class="muted small">{{ 'udt.panel.starterKeep' | t }}</p>
                  }
                }
              }
            </div>
          </div>
        </div>
      }
    </dialog>
  `,
  styles: `
    .panel {
      width: min(820px, calc(100vw - 16px));
      max-height: min(92vh, 1000px);
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      color: var(--text);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.6);
    }
    /* Next to the lineup (decision 441): a block of its column, no card on the left. */
    .panel.inline {
      position: static;
      width: 100%;
      max-height: none;
      margin: 0;
      box-shadow: none;
    }
    .inline .body {
      flex-direction: column-reverse;
      flex-wrap: nowrap;
      gap: 14px;
      padding: 12px 14px 16px;
    }
    .inline .left {
      margin: 0;
      align-items: flex-start;
    }
    .inline .facts {
      max-width: none;
      align-items: flex-start;
      text-align: left;
    }
    .inline .right {
      flex: none;
      width: 100%;
    }
    .inline .kpis3 > div {
      padding: 8px;
    }
    .inline .fm {
      font-size: var(--fs-sm);
      line-height: 1.3;
    }
    .inline .ptabs {
      margin: 0 -6px;
    }
    .inline .head h2 {
      font-size: var(--fs-xl);
    }
    .movebtn {
      align-self: flex-start;
    }
    .head .movebtn {
      align-self: center;
      margin-left: auto;
      height: 32px;
      padding: 0 10px;
      font-size: var(--fs-sm);
    }
    .panel::backdrop {
      background: rgba(4, 6, 10, 0.72);
    }
    .head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 14px 18px 8px;
      border-bottom: 1px solid var(--border);
    }
    .head h2 {
      margin: 0;
      font-size: var(--fs-2xl);
    }
    .x {
      background: none;
      border: none;
      color: var(--muted);
      font-size: var(--fs-2xl);
      cursor: pointer;
    }
    .body {
      display: flex;
      flex-wrap: wrap;
      gap: 20px;
      padding: 16px 18px 20px;
    }
    .left {
      flex: 0 0 auto;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 6px;
      margin: 0 auto;
    }
    .right {
      flex: 1 1 340px;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    section {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    h3 {
      margin: 0;
      font-size: var(--fs-base);
    }
    .between {
      justify-content: space-between;
      align-items: center;
    }
    .ht {
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 0;
    }
    .facts {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      text-align: center;
      max-width: 200px;
    }
    /* Level, stamina, form: on top of every tab (decision 326). */
    .kpis3,
    .vals {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 8px;
    }
    .vals {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
    .kpis3 > div,
    .vals > div {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .kpis3 b,
    .vals b {
      font-family: var(--font-mono);
      font-size: var(--fs-lg);
    }
    .kl {
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .kpis3 b.fm {
      font-family: var(--font);
      font-size: var(--fs-base);
      white-space: nowrap;
    }
    .fm.hot {
      color: var(--live);
    }
    .fm.cold {
      color: var(--danger);
    }
    .ptabs {
      margin-bottom: 0;
    }
    .tp {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .tp p {
      margin: 0;
    }
    .slots {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .tslot {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 10px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .tslot.free {
      border: 1px dashed var(--line);
      background: none;
    }
    .tslot .tx {
      margin-left: auto;
      height: 28px;
      width: 28px;
      font-size: var(--fs-lg);
    }
    .loan {
      display: flex;
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 14px;
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      border: 1px dashed var(--info);
      background: color-mix(in srgb, var(--info) 7%, transparent);
    }
    .loan b {
      color: var(--info);
    }
    .loan .grow {
      flex: 1 1 240px;
    }
    .settle {
      padding: 12px;
      border-radius: var(--radius-sm);
      border: 1px dashed var(--line);
      background: var(--panel-2);
    }
    .settle h3 {
      margin: 0;
    }
    .settlebar i {
      background: var(--neuro-text);
    }
    .dev {
      padding: 12px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--line);
      background: var(--panel-2);
    }
    .dev.has {
      border-color: color-mix(in srgb, var(--neuro) 60%, transparent);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--neuro) 10%, transparent);
    }
    .pts {
      min-width: 40px;
      height: 40px;
      padding: 0 10px;
      border-radius: var(--radius-pill);
      display: grid;
      place-items: center;
      font-weight: 800;
      font-size: var(--fs-xl);
      color: #2a1a00;
      background: linear-gradient(135deg, #ffe08a, var(--neuro) 60%, #d98e1c);
    }
    .pts.zero {
      color: var(--muted);
      background: var(--panel-3);
    }
    .steps {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: 8px;
    }
    .dtile {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--line);
      background: var(--panel);
    }
    .dtile.ready {
      border-color: color-mix(in srgb, var(--accent) 45%, transparent);
      background: color-mix(in srgb, var(--accent) 5%, transparent);
    }
    .dtile.capped {
      border-style: dashed;
    }
    .dhead {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 6px;
    }
    .dcost {
      font-size: var(--fs-xs);
      color: var(--neuro-text);
      white-space: nowrap;
    }
    .dvals {
      display: flex;
      align-items: center;
      gap: 6px;
      font-family: var(--font-display);
      font-weight: 700;
      font-size: var(--fs-xl);
      line-height: 1;
    }
    .dnow {
      color: var(--text-2);
    }
    .dtile.capped .dnow {
      color: var(--live);
    }
    .dnext {
      color: var(--accent);
    }
    .darr {
      width: 16px;
      height: 16px;
      fill: none;
      stroke: var(--muted);
      stroke-width: 1.8;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    .dbar {
      position: relative;
      height: 5px;
      border-radius: var(--radius-xs);
      background: var(--panel-3);
      overflow: hidden;
    }
    .dbar i {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
    }
    .dbar .have {
      background: var(--text-2);
      opacity: 0.6;
    }
    .dbar .gain {
      background: var(--accent);
    }
    .dtile .add {
      min-height: 34px;
    }
    .tx {
      min-height: 0;
      padding: 0 2px;
      border: 0;
      background: transparent;
      color: inherit;
      line-height: 1;
    }
    /* A playing bot (decision 431): why the upgrades wait, with the way to rest. */
    .locked {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 10px;
      align-items: center;
      justify-content: space-between;
      margin: 0 0 10px;
      padding: 8px 10px;
      border: 1px solid var(--line);
      border-left: 3px solid var(--info);
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .camp {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 10px;
      align-items: center;
      justify-content: space-between;
      margin-top: 8px;
    }
    .restslider {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .restslider input {
      flex: 1;
    }
    .buyrest {
      align-self: flex-start;
    }
    .kv {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 6px;
    }
    .restbtn {
      padding: 2px 8px;
      min-height: 0;
      font-size: var(--fs-xs);
    }
    b.tired {
      color: var(--danger);
    }
    .sta {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .sta .mt {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 4px 10px;
    }
    .sta .mt b {
      font-size: var(--fs-xl);
    }
    .sta p {
      margin: 0;
    }
    .o.ok {
      color: var(--live);
    }
    .o.bad {
      color: var(--danger);
    }
    /* Phones: the small card and its facts side by side. */
    @media (max-width: 640px) {
      .left {
        flex-direction: row;
        align-items: flex-start;
        margin: 0;
      }
      .facts {
        align-items: flex-start;
        text-align: left;
      }
      .vals {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
  `,
})
export class UdtBotPanel {
  private readonly confirm = inject(Confirm);
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  /** The bot shown; null: closed. */
  readonly bot = input<UdtRosterBot | null>(null);
  readonly tag = input<string | undefined>(undefined);
  readonly spendable = input<number | null>(null);
  readonly looks = input<UdtLooks | null>(null);
  /** The season's economy index (salaries follow it damped, decision 253). */
  readonly index = input(1);
  /** Training camp (decision 254): price, experience, the bots trained today. */
  readonly camp = input<UdtCamp | null>(null);
  /** Another team's bot: read only (the potential, no points or actions). */
  readonly view = input(false);
  /** The tab to open on (else the first with something to do). */
  readonly prefer = input<PanelTab | null>(null);
  /** The team of another team's bot (shown under the name). */
  readonly team = input<{ name: string; tag: string; manager: string } | null>(null);
  /** Trait cards in the inventory (a free slot then gets a dot). */
  readonly traitCards = input(0);
  /**
   * Next to the lineup instead of over the page (decision 441): the same dialog, opened without
   * a backdrop and laid out as a block of its column; the card on the left is left out (the
   * board shows it).
   */
  readonly inline = input(false);
  readonly changed = output<void>();
  readonly closed = output<void>();
  /** "Change place": the board picks the bot, the next tap on a place puts it. */
  readonly move = output<string>();

  protected readonly busy = signal(false);
  protected readonly tab = signal<PanelTab>('dev');
  /** The manager chose a tab or acted: the tab stays (no jumping when a dot goes). */
  private picked = false;
  /** Phones: the small card. */
  protected readonly narrow = signal(false);
  /** Tabs with something to do: development points or prestige points, a free slot to fill. */
  private dots(b: UdtRosterBot): Record<PanelTab, boolean> {
    const view = this.view();
    // A playing bot has nothing to do here until its tournament is over (decision 431).
    const later = view || !!b.playing;
    const prestige = b.own?.prestige?.free ?? b.prestige?.free ?? 0;
    return {
      dev: !later && ((b.own?.points ?? 0) > 0 || prestige > 0),
      traits: !later && b.udtTraits.length < b.slots && this.traitCards() > 0,
      stamina: !view && this.tiredNow(b),
      use: false,
      admin: false,
    };
  }
  protected readonly tabOptions = computed((): Choice<PanelTab>[] => {
    const b = this.bot();
    if (!b) return [];
    const d = this.dots(b);
    const all: Choice<PanelTab>[] = [
      { value: 'dev', label: 'udt.panel.tab.dev', dot: d.dev, dotLabel: 'udt.panel.todo' },
      {
        value: 'traits',
        label: 'udt.panel.tab.traits',
        params: { n: b.udtTraits.length, of: b.slots },
        dot: d.traits,
        dotLabel: 'udt.panel.todo',
      },
      {
        value: 'stamina',
        label: 'udt.panel.tab.stamina',
        dot: d.stamina,
        dotLabel: 'udt.tired',
      },
      { value: 'use', label: 'udt.panel.tab.use' },
      { value: 'admin', label: 'udt.panel.tab.admin' },
    ];
    // Another team's bot: no stamina tab (its log is its manager's), nothing to manage.
    return this.view() ? all.filter((o) => o.value !== 'stamina' && o.value !== 'admin') : all;
  });
  protected readonly restPoints = signal(1);
  /** The bot's stamina numbers and log (own bots, decision 373). */
  protected readonly sta = signal<UdtStaminaView | null>(null);
  protected readonly staLimit = computed(() => this.sta()?.rules.tiredBelow ?? 40);
  protected readonly staBot = computed(() => {
    const b = this.bot();
    return this.sta()?.bots.find((x) => x.botId === b?.botId) ?? null;
  });
  protected readonly staLog = computed(() => {
    const b = this.bot();
    return (this.sta()?.log ?? []).filter((e) => e.botId === b?.botId);
  });
  protected tiredNow(b: UdtRosterBot): boolean {
    return b.stamina < this.staLimit();
  }
  /** What the coming days bring (as on My team). */
  protected outlook(b: UdtRosterBot): { key: string; n: number; tone: string } | null {
    const s = this.staBot();
    if (!s) return null;
    const lim = this.staLimit();
    if (s.atNext !== null) {
      if (s.atNext < lim) return { key: 'udt.sta.o.stillTired', n: s.atNext, tone: 'bad' };
      if (b.stamina < lim) return { key: 'udt.sta.o.fitAgain', n: s.atNext, tone: 'ok' };
      if (s.atNext > b.stamina) return { key: 'udt.sta.o.atNext', n: s.atNext, tone: '' };
    } else if (b.stamina < lim) {
      const after = Math.min(100, b.stamina + s.gain);
      return { key: 'udt.sta.o.afterDay', n: after, tone: after >= lim ? 'ok' : 'bad' };
    }
    return { key: 'udt.sta.o.games', n: s.gamesLeft, tone: '' };
  }
  protected readonly look = signal<LookDraft | null>(null);
  protected readonly stats = STATS;
  protected readonly cost = DEVELOP_COST;
  protected readonly restPrice = DEFAULT_ECONOMY.restPrice;
  protected readonly blueprintPct = Math.round(DEFAULT_ECONOMY.blueprintSalary * 100);
  /** A talent's hidden trait comes free at this level (decision 267). */
  protected readonly anlageLevel = ANLAGE_LEVEL;
  /** Weekly salary of the bot (0: none). */
  protected salary(b: UdtRosterBot): number {
    return rosterSalary(b, this.index());
  }
  protected readonly xp = computed(() => {
    const b = this.bot();
    return b ? xpStep(b.xp, b.level) : null;
  });
  private shownId: string | null = null;
  /** How the dialog was opened (modal, or as a block of the page). */
  private modal = false;

  constructor() {
    const mq = window.matchMedia('(max-width: 640px)');
    this.narrow.set(mq.matches);
    const onMq = (e: MediaQueryListEvent) => this.narrow.set(e.matches);
    mq.addEventListener('change', onMq);
    inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', onMq));
    // Opens where something is to do (decision 326), else on development; the inventory may
    // arrive after the bot, so this follows until the manager picks a tab or acts.
    let tabFor: string | null = null;
    effect(() => {
      const b = this.bot();
      if (!b) {
        tabFor = null;
        return;
      }
      const d = this.dots(b);
      if (b.botId !== tabFor) {
        tabFor = b.botId;
        this.picked = false;
      }
      if (!this.picked)
        this.tab.set(
          untracked(this.prefer) ??
            (d.dev ? 'dev' : d.traits ? 'traits' : d.stamina ? 'stamina' : 'dev'),
        );
    });
    // Own bots: stamina numbers and log (again after every change: a new bot object).
    effect(() => {
      const b = this.bot();
      if (!b || this.view()) return;
      untracked(() => {
        this.api.udtStamina(b.botId).then(
          (v) => this.sta.set(v),
          () => undefined,
        );
      });
    });
    effect(() => {
      const b = this.bot();
      const d = this.dlg().nativeElement;
      const max = b ? Math.max(1, 100 - b.stamina) : 1;
      if (b && b.botId !== this.shownId) {
        this.look.set(null);
        this.restPoints.set(max);
      } else if (b && untracked(this.restPoints) > max) this.restPoints.set(max);
      this.shownId = b?.botId ?? null;
      // Inline it opens without a backdrop; a change of the layout opens it the other way.
      const inline = this.inline();
      if (d.open && this.modal === inline) d.close();
      if (b && !d.open) {
        this.modal = !inline;
        if (inline) d.show();
        else d.showModal();
      }
      if (!b && d.open) d.close();
    });
  }

  close() {
    this.dlg().nativeElement.close();
  }

  protected changePlace(b: UdtRosterBot) {
    this.move.emit(b.botId);
    // Over the page the dialog would hide the board.
    if (!this.inline()) this.close();
  }

  protected pickTab(t: PanelTab) {
    this.picked = true;
    this.tab.set(t);
  }

  /** Form of the day (the career's), normal without one. */
  protected form(b: UdtRosterBot): 'hot' | 'normal' | 'cold' {
    return b.career?.form ?? 'normal';
  }

  /** The trait slots (also cards over the number of slots, e.g. after a trade). */
  protected slotList(b: UdtRosterBot): number[] {
    return Array.from({ length: Math.max(b.slots, b.udtTraits.length) }, (_, i) => i);
  }

  /** "DM place 2 · MH place 1", "Bench 1" or "not in the lineup". */
  protected lineupText(b: UdtRosterBot): string {
    const parts: string[] = [];
    if (b.dmSlot) parts.push(this.i18n.t('udt.panel.dmSlot', { n: b.dmSlot }));
    if (b.mhSlot) parts.push(this.i18n.t('udt.panel.mhSlot', { n: b.mhSlot }));
    if (b.bench) parts.push(this.i18n.t('udt.panel.bench', { n: b.bench }));
    return parts.length ? parts.join(' · ') : this.i18n.t('udt.panel.noLineup');
  }

  protected card(b: UdtRosterBot): CardBot {
    return rosterCard(b, this.tag());
  }

  protected color(s: number) {
    return staminaColor(s);
  }

  /**
   * Why a step is not possible; the exact potential shows from level 5 (until then the top). A
   * reached potential comes first (also without points), so the skill step says why it is closed.
   */
  protected whyNot(b: UdtRosterBot, s: Stat): 'points' | 'potential' | 'max' | 'playing' | null {
    if (!b.own) return 'points';
    if (s === 'skill' && Math.round(b.skill) >= b.own.potential[1]) return 'potential';
    const why = cannotDevelop(
      s,
      { skill: b.skill, potential: b.own.potential[1], values: b.traits },
      b.own.points,
    );
    // Decisions 430, 431: the bot stays as drawn until the tournament it plays is over.
    return why !== 'max' && b.playing ? 'playing' : why;
  }

  /** A development tile: the value now and after the step, the bar (0-100, skill 0-7). */
  protected stepOf(b: UdtRosterBot, s: Stat) {
    if (s === 'skill') {
      const now = Math.round(b.skill);
      const next = Math.min(7, now + 1);
      return {
        now,
        next,
        pctNow: (100 * now) / 7,
        pctNext: (100 * next) / 7,
        add: `Skill +1`,
      };
    }
    const now = Math.round(((b.traits[s] ?? 0) + 1) * 50);
    const next = Math.min(100, now + 5);
    return { now, next, pctNow: now, pctNext: next, add: `+${next - now}` };
  }

  /** The value now and after the step: "50 → 55" (skill "4 → 5"). */
  protected preview(b: UdtRosterBot, s: Stat): string {
    if (s === 'skill') return `${Math.round(b.skill)} → ${Math.round(b.skill) + 1}`;
    const now = Math.round(((b.traits[s] ?? 0) + 1) * 50);
    return `${SHORT[s]} ${now} → ${Math.min(100, now + 5)}`;
  }

  protected sellPrice(b: UdtRosterBot) {
    // 85 % of the value, at most what the bot cost (as the server pays).
    return Math.min(Math.round((b.value * DEFAULT_ECONOMY.sellBack) / 10) * 10, b.price);
  }

  /**
   * The breakthrough card: shown once the skill is at the potential (its top while it is a range)
   * and the bot has not had its one breakthrough, below Godlike; what is missing and the values
   * after it.
   */
  protected bt(b: UdtRosterBot) {
    const own = b.own;
    if (!own || own.breakthrough || own.potential[1] >= 7) return null;
    const skill = Math.round(b.skill);
    if (skill < own.potential[1]) return null;
    const step = breakthroughStep(skill);
    const after = breakthroughValues(skill, b.traits);
    const short = (k: 'accuracy' | 'alertness' | 'strafing') => SHORT[k];
    const pctOf = (v: number | undefined) => Math.round(((v ?? 0) + 1) * 50);
    const keys = ['accuracy', 'alertness', 'strafing'] as const;
    return {
      from: skill,
      to: skill + 1,
      cost: step.cost,
      cut: Math.round(step.cut * 100),
      level: BREAKTHROUGH_LEVEL,
      levelOk: b.level >= BREAKTHROUGH_LEVEL,
      valueMin: BREAKTHROUGH_VALUE,
      valuesOk: keys.every((k) => pctOf(b.traits[k]) >= BREAKTHROUGH_VALUE),
      pointsOk: own.points >= step.cost,
      missing: keys
        .filter((k) => pctOf(b.traits[k]) < BREAKTHROUGH_VALUE)
        .map((k) => `${short(k)} ${pctOf(b.traits[k])}`)
        .join(', '),
      preview:
        `Skill ${skill} → ${skill + 1} · ` +
        keys.map((k) => `${short(k)} ${pctOf(b.traits[k])} → ${pctOf(after[k])}`).join(' · '),
      why: cannotBreakthrough(
        {
          skill,
          potential: own.potential[1],
          level: b.level,
          done: !!own.breakthrough,
          values: b.traits,
        },
        own.points,
      ),
    };
  }

  protected async breakthrough(b: UdtRosterBot, x: { from: number; to: number; cut: number }) {
    if (
      !(await this.confirm.ask(
        this.i18n.t('udt.bt.confirm', { from: x.from, to: x.to, cut: x.cut }),
      ))
    )
      return;
    await this.act(() => this.api.udtBreakthrough(b.botId));
  }

  protected async develop(b: UdtRosterBot, s: Stat) {
    await this.act(() => this.api.udtDevelop(b.botId, s));
  }

  /** Monster Hunt focus steps: hunter … sprinter (decisions 238, 239). */
  protected readonly focusSteps = [-2, -1, 0, 1, 2] as const;
  protected readonly focusOptions: Choice<number>[] = this.focusSteps.map((f) => ({
    value: f,
    label: 'udt.mhFocus.' + f,
  }));

  protected async setFocus(b: UdtRosterBot, focus: number) {
    if ((b.mhFocus ?? 0) === focus) return;
    await this.act(() => this.api.udtMhFocus(b.botId, focus));
  }

  protected async train(b: UdtRosterBot) {
    await this.act(() => this.api.udtCamp(b.botId));
  }

  protected async rest(b: UdtRosterBot) {
    await this.act(() => this.api.udtRest(b.botId, this.restPoints()));
  }

  protected async unassign(t: UdtTraitOnBot) {
    const name = this.i18n.t(`udt.trait.${t.code}`);
    if (
      !(await this.confirm.ask(
        this.i18n.t('udt.traits.removeConfirm', { name, n: SCRAP[t.rarity] }),
        { danger: true },
      ))
    )
      return;
    await this.act(() => this.api.udtUnassign(t.id));
  }

  protected async openLook(b: UdtRosterBot) {
    this.busy.set(true);
    try {
      this.look.set(lookFromBot(await this.api.botProfile(b.botId)));
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
    }
  }

  protected async saveLook(b: UdtRosterBot) {
    const d = this.look();
    if (!d) return;
    await this.act(async () => {
      await this.api.udtEditBot(b.botId, lookBody(d));
      this.look.set(null);
    });
  }

  protected dayText(day: string): string {
    return this.i18n.date(`${day}T12:00:00Z`);
  }

  protected tooDear(n: number): boolean {
    const s = this.spendable();
    return s !== null && n > s;
  }

  /** Buys the team's loaned bot for the price less the fee paid (decision 270). */
  protected async buyLoaned(b: UdtRosterBot, price: number) {
    const msg = this.i18n.t('udt.market.buyConfirm', {
      name: b.name,
      price: formatNeuro(price, this.i18n.lang()),
    });
    if (!(await this.confirm.ask(msg))) return;
    await this.act(() => this.api.udtBuy(b.botId));
  }

  protected async sell(b: UdtRosterBot) {
    if (!(await this.confirm.ask(this.i18n.t('udt.sellConfirm', { name: b.name })))) return;
    await this.act(async () => {
      await this.api.udtSell(b.botId);
      this.close();
    });
  }

  private async act(fn: () => Promise<unknown>) {
    this.picked = true;
    this.busy.set(true);
    try {
      await fn();
      this.changed.emit();
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
    }
  }
}
