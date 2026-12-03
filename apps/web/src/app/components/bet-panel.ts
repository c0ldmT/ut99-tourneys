import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { formatNeuro, NeuroPipe, NeuroStore } from '../core/neuro';
import { Guides } from './guide';
import { Coin } from '../core/brand';
import { initials, slotSource } from '../bracket/grid';
import { matchLabel } from '../core/match-path';
import type { BetMatchView, Entrant, TournamentBets, TournamentDetail } from '../core/types';
import { DragScroll } from '../core/drag-scroll';

interface Draft {
  pick: string;
  amount: number;
}

/**
 * Betting with Neuro on the tournament page (side column): the open matches one at a time
 * (switch between them), the stake form and the expert tip; below, the next matches of the
 * bracket. Matches whose bets are closed and running go to the page (`running`).
 */
@Component({
  selector: 'app-bet-panel',
  imports: [NgTemplateOutlet, TPipe, FormsModule, NeuroPipe, RouterLink, Coin, DragScroll],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!-- The stake form of one open match: sides, amount, quick stakes, the own bet, the tip. -->
    <ng-template #form let-m>
      @if (m.playing) {
        <div class="pair">
          <span>{{ name(m.entrants[0]) }}</span>
          <span class="vs">vs</span>
          <span>{{ name(m.entrants[1]) }}</span>
        </div>
        <p class="muted small">{{ 'bets.ownMatch' | t }}</p>
      } @else {
        <div class="sides">
          @for (e of m.entrants; track e; let i = $index) {
            <button
              type="button"
              class="side"
              [class.b]="i === 1"
              [class.picked]="draft(m).pick === e"
              [attr.aria-pressed]="draft(m).pick === e"
              (click)="setPick(m, e)"
            >
              <span class="nm">{{ name(e) }}</span>
              @if (rating(e); as r) {
                <span class="muted small mono">{{ r }}</span>
              }
            </button>
          }
        </div>
        <div class="stake">
          <label class="amt"
            ><span class="sr">{{ 'bets.amount' | t }}</span>
            <input
              type="number"
              min="1"
              class="mono"
              [max]="maxFor(m)"
              [name]="'amt' + m.matchId"
              [ngModel]="draft(m).amount"
              (ngModelChange)="setAmount(m, $event)" />
            <na-coin class="sym" [size]="15"
          /></label>
          <button
            type="button"
            class="primary"
            [disabled]="busy() || !draft(m).pick || !(draft(m).amount >= 1)"
            (click)="place(m)"
          >
            {{ (m.mine ? 'bets.change' : 'bets.place') | t }}
          </button>
        </div>
        <div class="quick">
          <button type="button" (click)="setAmount(m, part(m, 0.1))">10 %</button>
          <button type="button" (click)="setAmount(m, part(m, 0.25))">25 %</button>
          <button type="button" (click)="setAmount(m, maxFor(m))">
            {{ 'bets.allIn' | t }}
          </button>
          @if (m.mine) {
            <button type="button" class="wd" (click)="withdraw(m)" [disabled]="busy()">
              {{ 'bets.withdraw' | t }}
            </button>
          }
        </div>
        @if (m.mine; as b) {
          <p class="small ok">
            {{ 'bets.yourBet' | t: { amount: neuro(b.amount), name: name(b.pick) } }}
          </p>
        }
      }
      @if (m.expert; as x) {
        <div class="expert small">
          <span class="kpi">{{ 'bets.expertTitle' | t }}</span>
          {{ 'bets.expert' | t: { bot: x.name, name: x.pickName ?? name(x.pick) } }}
        </div>
      }
    </ng-template>

    @if (matchId()) {
      <!-- The match page (decision 424): the card of this match only. -->
      @if (view(); as v) {
        @if (v.open || mineAny()) {
          <div class="card bets">
            <div class="spread top">
              <h2>{{ 'bets.title' | t }}</h2>
              @if (wallet(); as w) {
                <b class="neuro bal" [title]="'bets.balance' | t"
                  ><na-coin [size]="18" /> {{ w.balance | neuro: false }}</b
                >
              }
            </div>
            @if (wallet()?.staked) {
              <p class="muted small">
                {{ 'bets.staked' | t }} {{ wallet()!.staked | neuro }} · {{ 'bets.free' | t }}
                {{ wallet()!.free | neuro }}
              </p>
            }
            @if (!v.open) {
              <p class="muted small">{{ 'bets.closed.' + (v.reason ?? 'phase') | t }}</p>
            } @else if (!openMatches().length) {
              <p class="muted small">{{ 'bets.noneOpen' | t }}</p>
            } @else if (selected(); as m) {
              <ng-container *ngTemplateOutlet="form; context: { $implicit: m }" />
            }
            @if (myNet(); as n) {
              <p class="small net">
                {{ 'bets.myNet' | t }}
                <b class="mono" [class.gain]="n > 0" [class.loss]="n < 0">{{ signed(n) }}</b>
              </p>
            }
            @if (v.open) {
              <p class="how">
                <button
                  type="button"
                  class="link small"
                  (click)="guides.open('tournament', 'bets')"
                >
                  {{ 'bets.howTo' | t }}
                </button>
              </p>
            }
          </div>
        }
      }
    } @else if (cards().length) {
      <!-- The tournament page (decision 433): the next matches as a strip of cards, each with
           its bets; "Bet" opens the form of that match below the strip. -->
      <section class="bp">
        <div class="bp-h">
          <h2>{{ 'bets.upNext' | t }}</h2>
          @if (openCount(); as n) {
            <span class="bp-n">{{ 'bets.openCount' | t: { n } }}</span>
          }
          @if (view()?.open && wallet(); as w) {
            <b class="neuro bal" [title]="'bets.balance' | t"
              ><na-coin [size]="18" /> {{ w.balance | neuro: false }}</b
            >
          }
        </div>
        <div class="bp-strip" naDragScroll>
          @for (c of cards(); track c.id) {
            <div class="card bp-c" [class.sel]="formId() === c.id" [class.own]="c.own">
              <span class="bp-k">{{ c.label }}</span>
              <a class="bp-p" [routerLink]="['/t', tournament().id, 'm', c.id]">
                @for (l of c.lines; track $index) {
                  <span class="bp-l" [class.ph]="!l.id">
                    <i class="bp-f" aria-hidden="true">{{ l.face }}</i>
                    <span>{{ l.name }}</span>
                  </span>
                }
              </a>
              <span class="bp-ft">
                @if (c.bet; as b) {
                  <span class="bp-i">
                    @if (b.mine; as mine) {
                      <b class="ok">{{
                        'bets.yourBet' | t: { amount: neuro(mine.amount), name: name(mine.pick) }
                      }}</b>
                    } @else {
                      {{ 'bets.count' | t: { n: b.bettors } }}
                    }
                  </span>
                  @if (b.playing) {
                    <span class="bp-own">{{ 'bets.own' | t }}</span>
                  } @else {
                    <button
                      type="button"
                      class="bp-a"
                      [attr.aria-expanded]="formId() === c.id"
                      (click)="toggle(c.id)"
                    >
                      {{
                        (formId() === c.id ? 'bets.close' : b.mine ? 'bets.change' : 'bets.bet') | t
                      }}
                    </button>
                  }
                }
              </span>
            </div>
          }
        </div>
        @if (formMatch(); as m) {
          <div class="card bets bp-form">
            <div class="bp-fh">
              <h3>{{ 'bets.formTitle' | t }}</h3>
              <span class="muted small">{{ labelOf(m.matchId) }}</span>
              <button type="button" class="link small" (click)="guides.open('tournament', 'bets')">
                {{ 'bets.howTo' | t }}
              </button>
            </div>
            <div class="bp-fb">
              <ng-container *ngTemplateOutlet="form; context: { $implicit: m }" />
            </div>
          </div>
        }
        @if (view(); as v) {
          @if (!v.open && v.reason && v.reason !== 'phase') {
            <p class="muted small">{{ 'bets.closed.' + v.reason | t }}</p>
          }
        }
        @if (myNet(); as n) {
          <p class="small net">
            {{ 'bets.myNet' | t }}
            <b class="mono" [class.gain]="n > 0" [class.loss]="n < 0">{{ signed(n) }}</b>
          </p>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .top h2 {
      margin: 0;
    }
    .bets {
      border-color: color-mix(in srgb, var(--neuro) 28%, transparent);
    }
    .bal {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: var(--fs-lg);
    }
    .sides {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .pair {
      display: flex;
      gap: 8px;
      justify-content: center;
      font-weight: 600;
    }
    .vs {
      color: var(--muted);
    }
    button.side {
      min-width: 0;
      flex-direction: column;
      gap: 2px;
      padding: 10px 8px;
      box-shadow: inset 0 3px 0 var(--side-a);
    }
    button.side.b {
      box-shadow: inset 0 3px 0 var(--side-b);
    }
    button.side.picked {
      border-color: var(--accent);
      background: var(--me-bg);
    }
    .nm {
      max-width: 100%;
      overflow-wrap: anywhere;
    }
    .stake {
      display: flex;
      gap: 8px;
      margin-top: 10px;
    }
    .amt {
      flex: 1;
      display: flex;
      align-items: center;
      gap: 6px;
      margin: 0;
    }
    .amt input {
      min-width: 0;
    }
    .sym {
      align-self: center;
    }
    .sr {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
    }
    .quick {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      margin-top: 8px;
    }
    .quick button {
      min-height: 30px;
      padding: 2px 10px;
      font-size: var(--fs-sm);
      background: transparent;
    }
    .quick .wd {
      margin-left: auto;
    }
    .ok {
      color: var(--live);
    }
    .expert {
      margin-top: 12px;
      padding: 9px 11px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .expert .kpi {
      display: block;
      color: var(--hot-text);
    }
    .net {
      margin-top: 12px;
    }
    .how {
      margin: 12px 0 0;
      border-top: 1px solid var(--border);
      padding-top: 8px;
    }
    p {
      margin: 6px 0 0;
    }
    /* The strip of the next matches (tournament page). */
    .bp {
      margin: 0 0 18px;
    }
    .bp-h,
    .bp-fh {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px 12px;
      margin-bottom: 10px;
    }
    .bp-h h2,
    .bp-fh h3 {
      margin: 0;
    }
    .bp-fh h3 {
      font-family: var(--font-display);
      font-size: var(--fs-lg);
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }
    .bp-n {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      color: var(--faint);
    }
    .bp-h .bal,
    .bp-fh button {
      margin-left: auto;
    }
    .bp-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
      gap: 12px;
    }
    .bp-c {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: 420px;
      margin: 0;
      padding: 12px 14px;
    }
    .bp-c.own {
      border-color: color-mix(in srgb, var(--accent) 50%, transparent);
    }
    .bp-c.sel {
      border-color: color-mix(in srgb, var(--neuro) 60%, transparent);
    }
    .bp-k {
      font-family: var(--font-display);
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.1em;
      line-height: 1.3;
      text-transform: uppercase;
      color: var(--accent);
    }
    .bp-p {
      display: grid;
      gap: 2px;
      padding: 6px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      color: var(--text);
    }
    .bp-l {
      display: grid;
      grid-template-columns: 22px minmax(0, 1fr);
      gap: 8px;
      align-items: center;
      min-height: 28px;
      font-size: var(--fs-sm);
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .bp-l.ph {
      font-size: var(--fs-xs);
      font-weight: 500;
      color: var(--faint);
    }
    .bp-f {
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--panel-3);
      font-family: var(--font-mono);
      font-size: var(--fs-2xs);
      font-style: normal;
      font-weight: 700;
      color: var(--text-2);
    }
    .ph .bp-f {
      border: 1px dashed var(--line);
      background: none;
    }
    .bp-ft {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 34px;
      margin-top: auto;
    }
    .bp-i {
      flex: 1;
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .bp-own {
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--text-2);
    }
    button.bp-a {
      min-height: 34px;
      min-width: 96px;
      padding: 0 12px;
      border-color: color-mix(in srgb, var(--neuro) 50%, transparent);
      background: color-mix(in srgb, var(--neuro) 8%, transparent);
      color: var(--neuro-text);
      font-size: var(--fs-sm);
    }
    .bp-form {
      margin: 12px 0 0;
    }
    .bp-fb {
      max-width: 520px;
    }
    @media (max-width: 700px) {
      .bp-strip {
        display: flex;
        overflow-x: auto;
        scroll-snap-type: x mandatory;
        scrollbar-width: none;
      }
      .bp-c {
        flex: 0 0 76%;
        max-width: none;
        scroll-snap-align: start;
      }
    }
  `,
})
export class BetPanel {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly auth = inject(Auth);
  readonly tournament = input.required<TournamentDetail>();
  /** Only this match (match page, decision 424): no switching, no list of the next matches. */
  readonly matchId = input<string | null>(null);
  /** Matches that take bets now (the bracket marks them). */
  readonly openIds = output<string[]>();
  /** Matches whose bets are closed and that are being played (shown by the page). */
  readonly running = output<BetMatchView[]>();
  /** The panel shows something (the page keeps its side column). */
  readonly active = output<boolean>();
  protected readonly view = signal<TournamentBets | null>(null);
  protected readonly busy = signal(false);
  private readonly store = inject(NeuroStore);
  /** "How betting works" opens the tournament guide (decision 328). */
  protected readonly guides = inject(Guides);
  /**
   * The own wallet: the shared Neuro state (the same as in the navbar) while a season runs,
   * else what the bets view brought.
   */
  protected readonly wallet = computed(() => {
    const s = this.store.wallet();
    return s?.running ? s : (this.view()?.wallet ?? null);
  });
  private readonly drafts = signal<Record<string, Draft>>({});

  protected readonly openMatches = computed(() =>
    (this.view()?.matches ?? []).filter(
      (m) => m.state === 'open' && (!this.matchId() || m.matchId === this.matchId()),
    ),
  );
  /** The match page: its open match. */
  protected readonly selected = computed(() => this.openMatches()[0] ?? null);
  /** Net result of the user's decided bets in this tournament (null: none). */
  protected readonly myNet = computed(() => {
    const mine = (this.view()?.matches ?? [])
      .map((m) => m.mine)
      .filter((b) => b && (b.status === 'won' || b.status === 'lost'));
    if (!mine.length) return null;
    return mine.reduce((s, b) => s + (b!.status === 'won' ? b!.payout - b!.amount : -b!.amount), 0);
  });
  /**
   * The next four matches of the bracket (not those being played), ready ones first, as cards:
   * the round instead of the technical id, an open place says who takes it, and the bets of a
   * match that takes them (decision 433).
   */
  protected readonly cards = computed(() => {
    const p = this.tournament().projection;
    const b = p?.bracket;
    if (!b || ['finished', 'aborted'].includes(this.tournament().phase)) return [];
    if (b.definition.format === 'fixtures' || b.definition.format === 'ffa') return [];
    const bets = new Map(
      this.view()?.open ? this.openMatches().map((m) => [m.matchId, m] as const) : [],
    );
    // Parallel matches (decision 291): every match being played is out.
    const playing = new Set(Object.keys(p.liveMatches ?? {}));
    if (p.currentMatch) playing.add(p.currentMatch.matchId);
    const tr = (k: string, x?: Record<string, string | number>) => this.i18n.t(k, x);
    const me = this.myEntrant();
    return b.matches
      .filter((m) => (m.status === 'ready' || m.status === 'waiting') && !playing.has(m.id))
      .sort(
        (x, y) =>
          (x.status === 'ready' ? 0 : 1) - (y.status === 'ready' ? 0 : 1) ||
          x.depth - y.depth ||
          x.side.localeCompare(y.side) ||
          x.index - y.index,
      )
      .slice(0, 4)
      .map((m) => ({
        id: m.id,
        label: matchLabel(b, m.id, tr) ?? m.id,
        own: !!me && m.entrants.includes(me),
        bet: bets.get(m.id) ?? null,
        lines: ([0, 1] as const).map((slot) => {
          const id = m.entrants[slot];
          if (id) return { id, name: this.name(id), face: initials(this.name(id)) };
          const s = slotSource(b, m, slot);
          const name = s
            ? tr(s.role === 'winner' ? 'bracket.winnerOf' : 'bracket.loserOf', {
                match: matchLabel(b, s.match.id, tr) ?? s.match.id,
              })
            : tr('bracket.open');
          return { id: null, name, face: '' };
        }),
      }));
  });
  /** Matches among the cards that take bets (the count beside the heading). */
  protected readonly openCount = computed(() => this.cards().filter((c) => c.bet).length);
  /** The card whose stake form is open. */
  protected readonly formId = signal<string | null>(null);
  protected readonly formMatch = computed(
    () => this.openMatches().find((m) => m.matchId === this.formId() && !m.playing) ?? null,
  );
  /** The viewer's entrant: the player, their team, in the Dream Team the manager's lineup. */
  private readonly myEntrant = computed(() => {
    const t = this.tournament();
    const own = `udt-${this.auth.me()?.id ?? ''}`;
    return t.me.entrantId ?? (t.kind === 'udt' && t.projection?.entrants[own] ? own : null);
  });
  protected readonly mineAny = computed(() => (this.view()?.matches ?? []).some((m) => m.mine));

  constructor() {
    // Reload when the tournament log moves on (match called, started, decided).
    effect(() => {
      const t = this.tournament();
      void t.headSeq;
      void this.load(t.id);
    });
    effect(() => {
      const v = this.view();
      this.running.emit((v?.matches ?? []).filter((m) => m.state === 'closed'));
      this.active.emit(!!v && this.cards().length > 0);
    });
  }

  protected toggle(matchId: string) {
    this.formId.update((id) => (id === matchId ? null : matchId));
  }

  protected labelOf(matchId: string): string {
    const b = this.tournament().projection?.bracket;
    return (b && matchLabel(b, matchId, (k, x) => this.i18n.t(k, x))) || matchId;
  }

  /** A share of what can be staked, in tens. */
  protected part(m: BetMatchView, f: number): number {
    return Math.max(1, Math.floor((this.maxFor(m) * f) / 10) * 10);
  }

  protected signed(n: number): string {
    return (n > 0 ? '+' : n < 0 ? '−' : '') + this.neuro(Math.abs(n));
  }

  private async load(id: string) {
    try {
      const v = await this.api.tournamentBets(id);
      this.view.set(v);
      this.openIds.emit(
        v.open ? v.matches.filter((m) => m.state === 'open').map((m) => m.matchId) : [],
      );
    } catch {
      // the toast shows the error
    }
  }

  private entrant(id: string): Entrant | undefined {
    return this.tournament().projection?.entrants[id];
  }

  protected name(id: string): string {
    return this.entrant(id)?.displayName ?? id;
  }

  protected rating(id: string): number | undefined {
    return this.tournament().projection?.seedRatings?.[id];
  }

  protected neuro(n: number): string {
    return formatNeuro(n, this.i18n.lang());
  }

  protected draft(m: BetMatchView): Draft {
    return (
      this.drafts()[m.matchId] ?? {
        pick: m.mine?.pick ?? '',
        amount: m.mine?.amount ?? Math.min(100, this.maxFor(m)),
      }
    );
  }

  /** The free Neuro plus what this bet already holds. */
  protected maxFor(m: BetMatchView): number {
    const w = this.wallet();
    if (!w) return 0;
    // A wallet below its rescue target (the floor minus Neuro in Dream Team bots; none in debt)
    // is topped up when the bet is placed.
    const free = Math.max(w.free, (w.rescueTo ?? w.floor) - w.staked);
    return Math.max(0, free + (m.mine?.amount ?? 0));
  }

  protected setPick(m: BetMatchView, pick: string) {
    this.drafts.update((d) => ({ ...d, [m.matchId]: { ...this.draft(m), pick } }));
  }

  protected setAmount(m: BetMatchView, amount: number | string) {
    const n = Math.max(0, Math.floor(Number(amount) || 0));
    this.drafts.update((d) => ({ ...d, [m.matchId]: { ...this.draft(m), amount: n } }));
  }

  private async run(fn: () => Promise<TournamentBets>, matchId: string) {
    this.busy.set(true);
    try {
      this.view.set(await fn());
      this.drafts.update((d) => {
        const { [matchId]: _, ...rest } = d;
        return rest;
      });
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
    }
  }

  protected place(m: BetMatchView) {
    const d = this.draft(m);
    void this.run(
      () => this.api.placeBet(this.tournament().id, m.matchId, d.pick, d.amount),
      m.matchId,
    );
  }

  protected withdraw(m: BetMatchView) {
    void this.run(() => this.api.withdrawBet(this.tournament().id, m.matchId), m.matchId);
  }

  /** Odds with two decimals in the language's format (×1,31 / ×1.31). */
  protected oddsText(o: number): string {
    return o.toLocaleString(this.i18n.locale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  protected total(m: BetMatchView): number {
    return Object.values(m.pools ?? {}).reduce((s, p) => s + p.amount, 0);
  }

  protected share(m: BetMatchView, e: string): number {
    const t = this.total(m);
    return t ? Math.round(((m.pools?.[e]?.amount ?? 0) / t) * 100) : 0;
  }
}
