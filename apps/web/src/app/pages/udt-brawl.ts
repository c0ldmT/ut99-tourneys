import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { BrawlRing, type RingBot } from '../components/brawl-ring';
import { EmptyState } from '../components/empty-state';
import { Guide } from '../components/guide';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { brawlColor, countdown, weekNumber } from '../core/brawl';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import type { BrawlFieldItem, UdtBrawlView } from '../core/types';
import { UdtNav } from '../core/udt';

/**
 * Neuro Brawl (decision 399): the week's free for all as an event poster - countdown, mode, map
 * and limits, the arena with the field, the own fighter (enter, pick the bot, enter
 * automatically), the prizes, the field, the result with its podium and the hall of winners.
 */
@Component({
  selector: 'app-udt-brawl',
  imports: [BrawlRing, EmptyState, Guide, NgTemplateOutlet, RouterLink, TPipe, NeuroPipe, UdtNav],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    @let v = view();
    @if (v && !v.enabled) {
      <na-empty [text]="'udt.brawl.off' | t" />
    } @else if (v) {
      @let b = v.brawl;
      <section class="hero">
        <div class="lead">
          <div class="kick">
            {{ 'udt.brawl.kick' | t: { n: b ? week(b.week) : '–' } }}
            <na-guide page="brawl" />
          </div>
          <h1 class="name">Neuro Brawl</h1>
          @if (b && (b.status === 'open' || b.status === 'locked')) {
            <div class="when">
              <span class="cd mono" aria-live="off">{{ left() }}</span>
              <span class="small">{{ startText() }}</span>
            </div>
          } @else if (!b) {
            <p class="when small">{{ 'udt.brawl.none' | t: windowText() }}</p>
          }
          @if (b) {
            <div class="chips">
              <span class="chip v">{{ 'udt.brawl.mode.' + b.mode | t }}</span>
              <span class="chip">{{ 'udt.brawl.size' | t: { n: b.size } }}</span>
              <span class="chip">{{
                b.mode === 'lms'
                  ? ('udt.brawl.lives' | t: { n: b.lives })
                  : ('udt.brawl.frags' | t: { n: b.fragLimit })
              }}</span>
              @if (b.map) {
                <span class="chip">{{ b.map }}</span>
              }
              <span class="chip">≈ {{ v.targetMin }} min</span>
              <span class="chip u">{{ 'udt.brawl.noBets' | t }}</span>
            </div>
            @if (b.status === 'locked' && b.tournamentId) {
              <a class="btn p go" [routerLink]="['/t', b.tournamentId, 'm', 'W1-1']">{{
                'udt.brawl.toLive' | t
              }}</a>
            } @else if (b.status === 'void') {
              <p class="small warn">{{ 'udt.brawl.void' | t }}</p>
            }
          }
          <p class="small desc">{{ 'udt.brawl.lead' | t }}</p>
        </div>
        <na-brawl-ring
          [bots]="ring()"
          [caption]="'udt.brawl.ringCaption' | t"
          [aria]="'udt.brawl.ringAria' | t: { n: ring().length }"
        />
      </section>

      @if (b?.places; as places) {
        <section class="card result">
          <div class="rhead">
            <h2>{{ 'udt.brawl.result' | t }}</h2>
            @if (b?.tournamentId; as tid) {
              <!-- Decision 410: the match page keeps the replay (live map, feed, standing). -->
              <a class="btn small" [routerLink]="['/t', tid, 'm', 'W1-1']">{{
                'udt.brawl.replay' | t
              }}</a>
            }
          </div>
          <div class="podium">
            @for (p of podium(); track p.place) {
              <div class="pd" [class]="'p' + p.place">
                <span class="pl">{{ p.place }}.</span>
                <b>{{ p.name }}</b>
                <span class="small">{{ p.team ?? ('udt.brawl.filler' | t) }}</span>
                @if (p.prize) {
                  <span class="n">{{ p.prize | neuro }}</span>
                }
              </div>
            }
          </div>
          <ol class="final">
            @for (p of places; track p.entrantId) {
              <li [class.mine]="p.userId === myId()" [class.fill]="!p.userId">
                <span class="mono pos">{{ p.place }}</span>
                <span class="who"
                  ><b>{{ p.name }}</b>
                  <span class="small">{{ p.team ?? ('udt.brawl.filler' | t) }}</span></span
                >
                <span class="mono">{{ p.kills }} / {{ p.deaths }}</span>
                <span class="mono n">{{ p.prize ? (p.prize | neuro) : '' }}</span>
              </li>
            }
          </ol>
        </section>
      }

      @if (b && b.status !== 'played') {
        <div class="grid2">
          <section class="card">
            <h2>{{ 'udt.brawl.fighter' | t }}</h2>
            @if (v.me; as me) {
              @if (b.status === 'open') {
                @if (mine(); as m) {
                  <div class="row">
                    <span class="dchip" [class.in]="m.inNow">{{
                      m.inNow
                        ? ('udt.brawl.inNow' | t: { n: m.rank ?? 1, size: b.size })
                        : ('udt.brawl.waiting' | t: { n: (m.rank ?? 0) - b.size })
                    }}</span>
                    <span class="small">{{
                      'udt.brawl.entries' | t: { n: b.players, size: b.size }
                    }}</span>
                  </div>
                } @else {
                  <p class="small">
                    {{ (b.leftHand ? 'udt.brawl.leftHand' : 'udt.brawl.notIn') | t }}
                  </p>
                }
                <div class="pick" role="radiogroup" [attr.aria-label]="'udt.brawl.pickBot' | t">
                  <button
                    type="button"
                    class="bot"
                    role="radio"
                    [attr.aria-checked]="!picked()"
                    (click)="pick(null)"
                  >
                    <b>{{ 'udt.brawl.lineupBot' | t }}</b
                    ><span>{{ 'udt.brawl.lineupBotHint' | t }}</span>
                  </button>
                  @for (x of me.bots; track x.botId) {
                    <button
                      type="button"
                      class="bot"
                      role="radio"
                      [attr.aria-checked]="picked() === x.botId"
                      (click)="pick(x.botId)"
                    >
                      <b>{{ x.name }}</b
                      ><span>{{
                        'udt.brawl.botLine' | t: { skill: x.skill, stamina: x.stamina }
                      }}</span>
                    </button>
                  }
                </div>
                <div class="row">
                  @if (b.entered) {
                    <button type="button" [disabled]="busy()" (click)="leave()">
                      {{ 'udt.brawl.leave' | t }}
                    </button>
                  } @else {
                    <button type="button" class="p" [disabled]="busy()" (click)="enter()">
                      {{ 'udt.brawl.enter' | t }}
                    </button>
                  }
                  <label class="switch"
                    ><input
                      type="checkbox"
                      name="auto"
                      [checked]="me.auto"
                      [disabled]="busy()"
                      (change)="setAuto($any($event.target).checked)"
                    /><span class="tr"></span>{{ 'udt.brawl.auto' | t }}</label
                  >
                </div>
              } @else if (mine()) {
                <p>{{ 'udt.brawl.youPlay' | t: { bot: mine()!.bot?.name ?? '?' } }}</p>
              } @else {
                <p class="small">
                  {{ (b.missed ? 'udt.brawl.missed' : 'udt.brawl.notInField') | t }}
                </p>
              }
              <p class="small muted">{{ 'udt.brawl.costs' | t }}</p>
            } @else {
              <p class="small">{{ 'udt.brawl.noTeam' | t }}</p>
              <a class="btn" routerLink="/udt">{{ 'udt.brawl.toTeam' | t }}</a>
            }
          </section>
          <section class="card">
            <h2>{{ 'udt.brawl.prizes' | t }}</h2>
            <div class="prize">
              @for (amount of v.prizes ?? []; track $index) {
                <div class="pz">
                  <span class="pl">{{ $index + 1 }}.</span>
                  <span
                    ><b>{{ 'udt.brawl.place' + ($index + 1) | t }}</b
                    ><br /><span class="small">{{
                      'udt.brawl.share' | t: { pct: shares()[$index] }
                    }}</span></span
                  >
                  <span class="n">{{ amount | neuro }}</span>
                </div>
              }
            </div>
            @if (v.me; as me) {
              <p class="small">{{ 'udt.brawl.brake' | t: { f: factor(me.brake) } }}</p>
            }
            <p class="small muted">{{ 'udt.brawl.prizeRule' | t }}</p>
          </section>
        </div>

        <section class="card">
          <h2>{{ 'udt.brawl.field' | t: { n: inField().length, size: b.size } }}</h2>
          <div class="field">
            @for (f of inField(); track f.userId; let i = $index) {
              <div class="f" [class.mine]="f.userId === myId()">
                <i [style.background]="color(i)"></i>
                <span
                  ><b>{{ f.bot?.name ?? '?' }}</b
                  ><small
                    >{{ f.team ? f.team.tag + ' ' + f.team.name : '' }}
                    @if (f.ai) {
                      · {{ 'udt.ai' | t }}
                    }
                  </small></span
                >
              </div>
            }
            @for (x of fillers(); track $index) {
              <div class="f fill">
                <i></i
                ><span
                  >{{ 'udt.brawl.filler' | t }}<small>{{ 'udt.brawl.fillerHint' | t }}</small></span
                >
              </div>
            }
          </div>
          @if (waitingList().length) {
            <p class="small">
              {{ 'udt.brawl.waitList' | t: { list: waitingList().join(', ') } }}
            </p>
          }
        </section>
      }

      @if (v.hall.length) {
        <section class="card">
          <h2>{{ 'udt.brawl.hall' | t }}</h2>
          <div class="hall">
            @for (h of v.hall; track h.id) {
              <ng-template #hrow>
                <span class="mono">{{ 'udt.brawl.kw' | t: { n: week(h.week) } }}</span>
                <span
                  ><b>{{ h.bestManager?.name ?? h.winner?.name ?? '–' }}</b> ·
                  {{ h.bestManager?.team ?? '' }} · {{ 'udt.brawl.mode.' + h.mode | t }},
                  {{ 'udt.brawl.bots' | t: { n: h.size } }}</span
                >
                <span class="mono n">{{
                  h.bestManager?.prize ? (h.bestManager!.prize | neuro) : ''
                }}</span>
              </ng-template>
              <!-- Decision 410: each week's brawl leads to its match (the replay). -->
              @if (h.tournamentId) {
                <a
                  class="hl link"
                  [routerLink]="['/t', h.tournamentId, 'm', 'W1-1']"
                  [title]="'udt.brawl.replay' | t"
                  ><ng-container *ngTemplateOutlet="hrow"
                /></a>
              } @else {
                <div class="hl"><ng-container *ngTemplateOutlet="hrow" /></div>
              }
            }
          </div>
        </section>
      }
    }
  `,
  styles: `
    :host {
      display: block;
      overflow-x: clip;
    }
    .hero {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
      gap: clamp(16px, 3vw, 40px);
      align-items: center;
      position: relative;
      isolation: isolate;
      padding: 8px 0 18px;
    }
    .hero::before {
      content: '';
      position: absolute;
      inset: -30px -6vw 0;
      z-index: -1;
      background:
        radial-gradient(
          55% 60% at 72% 42%,
          color-mix(in srgb, var(--brawl) 15%, transparent),
          transparent 70%
        ),
        radial-gradient(
          45% 60% at 15% 15%,
          color-mix(in srgb, var(--udt) 18%, transparent),
          transparent 70%
        );
    }
    .kick {
      display: flex;
      align-items: center;
      gap: 10px;
      color: var(--brawl);
      font-weight: 700;
      font-size: var(--fs-sm);
    }
    .name {
      margin: 4px 0 0;
      font:
        italic 800 clamp(3rem, 8vw, 6.2rem) / 1 'Barlow Condensed',
        sans-serif;
      text-transform: uppercase;
      background: linear-gradient(100deg, var(--text) 25%, var(--brawl));
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
      text-wrap: balance;
    }
    .when {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px 18px;
      margin: 14px 0 16px;
    }
    .cd {
      font-size: var(--fs-4xl);
      font-weight: 700;
      color: var(--brawl);
      font-variant-numeric: tabular-nums;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .chip {
      display: inline-flex;
      align-items: center;
      min-height: 30px;
      padding: 3px 12px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      font-weight: 600;
      font-size: var(--fs-sm);
      white-space: nowrap;
    }
    .chip.v {
      background: color-mix(in srgb, var(--brawl) 16%, transparent);
      color: var(--brawl);
    }
    .chip.u {
      background: color-mix(in srgb, var(--udt) 18%, transparent);
      color: var(--udt);
    }
    .desc {
      max-width: 56ch;
      margin: 14px 0 0;
      color: var(--text-2);
    }
    .go {
      margin-top: 14px;
    }
    .p,
    .btn.p {
      background: var(--brawl);
      border-color: var(--brawl);
      color: var(--brawl-ink);
      font-weight: 700;
    }
    .grid2 {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 16px;
      margin-bottom: 16px;
    }
    .card {
      margin: 0 0 16px;
    }
    .grid2 .card {
      margin: 0;
    }
    h2 {
      text-transform: uppercase;
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }
    .pick {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 8px;
      margin: 12px 0;
    }
    .bot {
      display: grid;
      gap: 2px;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--well);
      text-align: left;
    }
    .bot[aria-checked='true'] {
      border-color: var(--brawl);
      box-shadow: inset 0 0 0 1px var(--brawl);
    }
    .bot span {
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .prize {
      display: grid;
      gap: 8px;
    }
    .pz {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr) auto;
      gap: 10px;
      align-items: center;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .pl {
      font:
        italic 800 var(--fs-3xl) 'Barlow Condensed',
        sans-serif;
      color: var(--brawl);
    }
    .n {
      color: var(--neuro-text);
      font-weight: 700;
      white-space: nowrap;
    }
    .field {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
      gap: 8px;
    }
    .f {
      display: flex;
      gap: 10px;
      align-items: center;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .f i {
      flex: none;
      width: 12px;
      height: 12px;
      border-radius: 50%;
    }
    .f small {
      display: block;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .f.fill {
      background: none;
      border: 1px dashed var(--line);
      color: var(--muted);
    }
    .f.fill i {
      border: 2px dashed var(--muted);
    }
    .f.mine {
      box-shadow: inset 0 0 0 1px var(--brawl);
    }
    .podium {
      display: grid;
      grid-template-columns: 1fr 1.2fr 1fr;
      gap: 10px;
      align-items: end;
      max-width: 640px;
      margin: 6px auto 18px;
    }
    .pd {
      display: grid;
      place-items: center;
      gap: 4px;
      padding: 14px 8px;
      border-radius: var(--radius) var(--radius) 0 0;
      background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--brawl) 10%, var(--panel-2)),
        var(--panel-2)
      );
      text-align: center;
    }
    .pd.p1 {
      min-height: 190px;
      box-shadow: inset 0 2px 0 var(--brawl);
    }
    .pd.p2 {
      min-height: 150px;
    }
    .pd.p3 {
      min-height: 120px;
    }
    .pd .pl {
      font-size: var(--fs-5xl);
    }
    .final {
      display: grid;
      gap: 4px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .final li {
      display: grid;
      grid-template-columns: 34px minmax(0, 1fr) auto 90px;
      gap: 10px;
      align-items: center;
      padding: 7px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .final li.fill {
      opacity: 0.6;
    }
    .final li.mine {
      box-shadow: inset 0 0 0 1px var(--brawl);
    }
    .final .pos {
      color: var(--muted);
      text-align: right;
    }
    .final .n {
      text-align: right;
    }
    .who .small {
      margin-left: 6px;
    }
    .hall {
      display: grid;
    }
    .rhead {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
    }
    .rhead h2 {
      margin: 0;
    }
    .result .rhead {
      margin-bottom: 8px;
    }
    a.hl {
      grid-template-columns: 70px minmax(0, 1fr) auto 14px;
      color: var(--text);
    }
    a.hl::after {
      content: '›';
      color: var(--muted);
      text-align: right;
    }
    a.hl:hover {
      background: var(--panel-2);
    }
    .hl {
      display: grid;
      grid-template-columns: 70px minmax(0, 1fr) auto;
      gap: 8px;
      padding: 8px 0;
      border-bottom: 1px solid var(--border);
    }
    .warn {
      color: var(--hot-text);
    }
    @media (max-width: 860px) {
      .hero,
      .grid2 {
        grid-template-columns: minmax(0, 1fr);
      }
      na-brawl-ring {
        max-width: 520px;
        width: 100%;
        margin: 0 auto;
      }
    }
    @media (max-width: 520px) {
      .final li {
        grid-template-columns: 28px minmax(0, 1fr) auto;
      }
      .final li .n {
        grid-column: 2 / -1;
        text-align: left;
      }
    }
  `,
})
export class UdtBrawlPage {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  protected readonly view = signal<UdtBrawlView | null>(null);
  protected readonly busy = signal(false);
  private readonly now = signal(Date.now());
  /** Server time minus local time (test mode moves the server's clock). */
  private skew = 0;
  protected readonly myId = computed(() => this.auth.me()?.id ?? '');

  constructor() {
    void this.load();
    const t = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(t));
  }

  async load(): Promise<void> {
    try {
      const v = await this.api.udtBrawl(true);
      this.skew = Date.parse(v.now) - Date.now();
      this.view.set(v);
    } catch {
      // the toast shows it
    }
  }

  protected week(w: string): number {
    return weekNumber(w);
  }

  protected color(i: number): string {
    return brawlColor(i);
  }

  protected readonly left = computed(() => {
    const b = this.view()?.brawl;
    if (!b) return '';
    return countdown(
      Date.parse(b.scheduledAt) - (this.now() + this.skew),
      this.i18n.t('udt.brawl.day'),
    );
  });

  protected readonly startText = computed(() => {
    const b = this.view()?.brawl;
    if (!b) return '';
    return this.i18n.t(b.status === 'open' ? 'udt.brawl.startOpen' : 'udt.brawl.startLocked', {
      when: this.i18n.when(b.scheduledAt, 'dayTime'),
      lock: this.i18n.when(b.lockAt, 'time'),
    });
  });

  protected readonly windowText = computed(() => {
    const w = this.view()?.window;
    return { from: w?.from ?? '', to: w?.to ?? '' };
  });

  /** The field as it plays (locked) or would play now (open). */
  protected readonly inField = computed(() =>
    (this.view()?.brawl?.field ?? []).filter((f) => f.inNow),
  );
  protected readonly waitingList = computed(() =>
    (this.view()?.brawl?.field ?? [])
      .filter((f) => !f.inNow && !f.ai)
      .map((f) => f.team?.tag ?? '?'),
  );
  protected readonly fillers = computed(() => {
    const b = this.view()?.brawl;
    return Array.from({ length: b ? Math.max(0, b.size - this.inField().length) : 0 });
  });
  protected readonly mine = computed<BrawlFieldItem | null>(
    () => this.view()?.brawl?.field.find((f) => f.userId === this.myId()) ?? null,
  );
  protected readonly picked = computed(() => this.view()?.brawl?.botId ?? null);

  protected readonly ring = computed<RingBot[]>(() => {
    const b = this.view()?.brawl;
    if (!b) return [];
    if (b.places)
      return b.places.map((p) => ({
        label: p.name,
        filler: !p.userId,
        out: p.place > 3,
        mine: p.userId === this.myId(),
      }));
    return [
      ...this.inField().map((f) => ({
        label: f.bot?.name ?? '?',
        mine: f.userId === this.myId(),
      })),
      ...this.fillers().map(() => ({ label: this.i18n.t('udt.brawl.fillerShort'), filler: true })),
    ];
  });

  protected readonly podium = computed(() => {
    const p = this.view()?.brawl?.places ?? [];
    return [p[1], p[0], p[2]].filter((x) => !!x);
  });

  protected readonly shares = computed(() => this.view()?.shares ?? []);

  protected factor(f: number): string {
    return f.toLocaleString(this.i18n.locale(), { minimumFractionDigits: 2 });
  }

  private async act(p: Promise<UdtBrawlView>): Promise<void> {
    this.busy.set(true);
    try {
      this.view.set(await p);
    } catch {
      // the toast shows it
    } finally {
      this.busy.set(false);
    }
  }

  protected pick(botId: string | null): void {
    const v = this.view();
    if (!v?.brawl) return;
    if (v.brawl.entered) void this.act(this.api.udtBrawlEnter(botId));
    else void this.act(this.api.udtBrawlAuto(v.me?.auto ?? true, botId));
  }

  protected enter(): void {
    void this.act(this.api.udtBrawlEnter(this.picked()));
  }

  protected leave(): void {
    void this.act(this.api.udtBrawlLeave());
  }

  protected setAuto(on: boolean): void {
    void this.act(this.api.udtBrawlAuto(on, this.picked()));
  }
}
