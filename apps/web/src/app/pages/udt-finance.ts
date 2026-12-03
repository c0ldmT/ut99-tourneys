import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { type Choice, Segment } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import { Api } from '../core/api';
import { Coin } from '../core/brand';
import { ledgerDays, type LedgerFilter } from '../core/finance';
import { TPipe, WhenPipe } from '../core/i18n';
import { NeuroPipe, NeuroStore } from '../core/neuro';
import type { UdtLedgerEntry, UdtView } from '../core/types';
import { rosterSalary, UdtNav } from '../core/udt';

/**
 * Dream Team finances (decision 441): what the team has and costs – the Neuro to spend, the
 * team value, every bot's weekly salary and the ledger by day with each day's sum. The ledger
 * stood at the end of My team before.
 */
@Component({
  selector: 'app-udt-finance',
  imports: [RouterLink, TPipe, WhenPipe, NeuroPipe, Coin, UdtNav, Segment, EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    @if (view(); as v) {
      <div class="udt-head">
        <div>
          <div class="kpi udt-kick">
            {{ 'udt.area.team' | t }}
            @if (v.season !== null) {
              <span class="sep" aria-hidden="true">›</span>
              {{ 'udt.season' | t: { n: v.season } }}
            }
          </div>
          <h1 class="disp">{{ 'udt.fin.title' | t }}</h1>
          @if (v.team) {
            <dl class="udt-facts">
              <div>
                <dt>{{ 'udt.spendable' | t }}</dt>
                <dd class="neuro">
                  <na-coin [size]="14" />
                  {{ spendable() ?? v.wallet?.spendable ?? 0 | neuro: false }}
                </dd>
              </div>
              <div>
                <dt>{{ 'udt.teamValue' | t }}</dt>
                <dd>{{ teamValue() | neuro }}</dd>
              </div>
              <div>
                <dt>{{ 'udt.salary' | t }}</dt>
                <dd class="out">−{{ salarySum() | neuro }}</dd>
              </div>
              <div class="opt">
                <dt>{{ 'udt.fin.floor' | t }}</dt>
                <dd>{{ v.wallet?.floor ?? 0 | neuro }}</dd>
              </div>
            </dl>
          }
        </div>
      </div>
      @if (!v.team) {
        <p class="card muted">
          {{ 'udt.packs.noTeam' | t }} <a routerLink="/udt/team">{{ 'udt.nav.team' | t }}</a>
        </p>
      } @else {
        <div class="two">
          <section class="card" aria-labelledby="fin-sal">
            <h2 id="fin-sal">{{ 'udt.fin.salaries' | t }}</h2>
            <div class="rows">
              @for (r of salaries(); track r.botId) {
                <a [routerLink]="['/udt/team']" [queryParams]="{ bot: r.botId }">{{ r.name }}</a>
                @if (r.salary) {
                  <span class="mono out">−{{ r.salary | neuro }}</span>
                } @else {
                  <span class="muted">{{ 'udt.fin.noSalary' | t }}</span>
                }
              }
            </div>
            <p class="muted small">{{ 'udt.fin.salaryNote' | t }}</p>
          </section>
          <section class="card" aria-labelledby="fin-led">
            <div class="row between">
              <h2 id="fin-led">{{ 'udt.ledger' | t }}</h2>
              <na-segment [options]="filters" [(value)]="filter" label="udt.ledger" />
            </div>
            @for (d of days(); track d.day) {
              <div class="day">
                <span>{{ d.at | when: 'relDay' }}</span>
                <span class="mono" [class.up]="d.sum > 0" [class.out]="d.sum < 0"
                  >{{ d.sum > 0 ? '+' : '' }}{{ d.sum | neuro }}</span
                >
              </div>
              <div class="rows">
                @for (l of d.entries; track l.id) {
                  <span
                    >{{ 'udt.kind.' + l.kind | t }}
                    <small class="muted">{{ l.at | when: 'time' }}</small></span
                  >
                  <span class="mono" [class.up]="l.amount > 0" [class.out]="l.amount < 0"
                    >{{ l.amount > 0 ? '+' : '' }}{{ l.amount | neuro }}</span
                  >
                }
              </div>
            } @empty {
              <na-empty [text]="'udt.ledgerEmpty' | t" />
            }
            @if (ledger().length >= limit) {
              <p class="muted small">{{ 'udt.fin.last' | t: { n: limit } }}</p>
            }
          </section>
        </div>
      }
    }
  `,
  styles: `
    .two {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      gap: 16px;
      align-items: start;
    }
    .two > * {
      margin: 0;
    }
    @media (max-width: 900px) {
      .two {
        grid-template-columns: minmax(0, 1fr);
      }
    }
    h2 {
      margin: 0;
    }
    .between {
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 10px;
    }
    .rows {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
    }
    .rows > * {
      padding: 9px 0;
      border-top: 1px solid var(--border);
    }
    .rows > :nth-child(2n) {
      text-align: right;
    }
    .rows small {
      margin-left: 8px;
    }
    h2 + .rows {
      margin-top: 12px;
    }
    .day {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      margin-top: 18px;
      padding-bottom: 6px;
      font-size: var(--fs-2xs);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .up {
      color: var(--live);
    }
    .out {
      color: var(--danger);
    }
    p {
      margin: 12px 0 0;
    }
  `,
})
export class UdtFinancePage {
  private readonly api = inject(Api);
  protected readonly view = signal<UdtView | null>(null);
  protected readonly ledger = signal<UdtLedgerEntry[]>([]);
  /** The shared Neuro state (the same as in the navbar). */
  protected readonly spendable = inject(NeuroStore).spendable;
  /** The ledger answers with its newest bookings, at most this many. */
  protected readonly limit = 50;
  protected readonly filter = signal<LedgerFilter>('all');
  protected readonly filters: Choice<LedgerFilter>[] = [
    { value: 'all', label: 'udt.fin.all' },
    { value: 'in', label: 'udt.fin.in' },
    { value: 'out', label: 'udt.fin.out' },
  ];
  protected readonly days = computed(() => ledgerDays(this.ledger(), this.filter()));
  protected readonly teamValue = computed(() =>
    (this.view()?.roster ?? []).reduce((s, b) => s + b.value, 0),
  );
  /** Every bot with its weekly salary: the dearest first, then those that play for free. */
  protected readonly salaries = computed(() => {
    const v = this.view();
    return (v?.roster ?? [])
      .map((b) => ({ botId: b.botId, name: b.name, salary: rosterSalary(b, v?.index ?? 1) }))
      .sort((a, b) => b.salary - a.salary);
  });
  protected readonly salarySum = computed(() => this.salaries().reduce((s, r) => s + r.salary, 0));

  constructor() {
    void this.load();
  }

  async load() {
    try {
      const v = await this.api.udt();
      this.view.set(v);
      if (v.team) this.ledger.set(await this.api.udtLedger());
    } catch {
      // the toast shows the error
    }
  }
}
