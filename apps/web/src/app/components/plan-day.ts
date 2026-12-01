import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import { durText, layerOf, planTitle, timeText, type PlanLayer } from '../core/plan';
import type { PlanView } from '../core/types';
import { Segment, type Choice } from './choice';
import { PLAN_TONE, type PlanPick } from './plan-grid';

/**
 * The resource plan on a phone (decision 408): a day at a time, per server a list of what is
 * planned and the free gaps in time order; what finds no server last.
 */
@Component({
  selector: 'na-plan-day',
  imports: [TPipe, Segment],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <na-segment
      class="fit"
      [options]="dayOptions()"
      [value]="index()"
      (valueChange)="picked.set($event)"
      label="plan.day"
    />
    @for (l of lanes(); track l.id) {
      <section class="pd-srv" [class.bad]="l.bad">
        <h3>{{ l.name }}</h3>
        @for (x of l.items; track x.key) {
          <button
            type="button"
            class="pd-it"
            [class.free]="x.free"
            [style.--tn]="x.tone"
            (click)="pick.emit(x.pick)"
          >
            <span class="t">{{ x.time }}</span>
            <span>{{ x.label }}</span>
          </button>
        } @empty {
          <p class="muted small">{{ 'plan.nothing' | t }}</p>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 10px;
    }
    .pd-srv {
      display: grid;
      gap: 6px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
    .pd-srv h3 {
      margin: 0 0 2px;
    }
    .pd-srv.bad h3 {
      color: var(--danger);
    }
    .pd-it {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 10px;
      align-items: center;
      min-height: 44px;
      padding: 6px 10px;
      border: 0;
      border-left: 3px solid var(--tn);
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--tn) 16%, var(--panel-2));
      color: var(--text);
      text-align: left;
    }
    .pd-it.free {
      border: 1px dashed color-mix(in srgb, var(--live) 60%, transparent);
      background: color-mix(in srgb, var(--live) 8%, transparent);
      color: var(--live);
      font-weight: 700;
    }
    .t {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      color: var(--text-2);
      white-space: nowrap;
    }
    .free .t {
      color: inherit;
    }
  `,
})
export class PlanDay {
  private readonly i18n = inject(I18n);
  readonly view = input.required<PlanView>();
  readonly layers = input<ReadonlySet<PlanLayer>>(new Set());
  readonly pick = output<PlanPick>();
  /** The day picked (null: today in the current week, else Monday). */
  protected readonly picked = signal<number | null>(null);

  protected readonly index = computed(() => {
    const p = this.picked();
    if (p !== null) return p;
    const i = this.view().days.findIndex((d) => d.date === this.view().today);
    return Math.max(0, i);
  });

  protected readonly dayOptions = computed<Choice<number>[]>(() =>
    this.view().days.map((d, i) => ({
      value: i,
      text: this.i18n.whenDay(d.date, 'weekdayShort'),
      ...(d.conflicts ? { dot: true, dotLabel: 'plan.hasConflicts' } : {}),
    })),
  );

  protected readonly lanes = computed(() => {
    const v = this.view();
    const day = v.days[this.index()]!;
    const i18n = this.i18n;
    const time = (ms: number) => timeText(ms, i18n, v.timeZone);
    const on = (b: {
      source: PlanView['blocks'][number]['source'];
      kind: PlanView['blocks'][number]['kind'];
    }) => this.layers().has(layerOf(b));
    const inDay = (x: { start: number; safeEnd?: number; end: number }) =>
      x.start < day.end && (x.safeEnd ?? x.end) > day.start;
    const lanes = v.servers.map((s) => ({
      id: s.id,
      name: s.name,
      bad: false,
      items: [
        ...v.blocks
          .filter((b) => b.server === s.id && on(b) && inDay(b))
          .map((b) => ({
            key: b.key,
            at: b.start,
            free: false,
            tone: PLAN_TONE[b.kind] ?? 'var(--accent)',
            time: `${time(b.start)}–${time(b.end)}`,
            label:
              planTitle(b, i18n) +
              (b.auto ? ` · ${i18n.t('plan.auto')}` : b.extra ? ` · ${i18n.t('plan.extra')}` : ''),
            pick: { kind: 'block', block: b } as PlanPick,
          })),
        ...v.gaps
          .filter((g) => g.server === s.id && g.start >= day.start && g.start < day.end)
          .map((g) => ({
            key: `g${g.start}`,
            at: g.start,
            free: true,
            tone: 'var(--live)',
            time: `${time(g.start)}–${time(g.end)}`,
            label: i18n.t('plan.freePlan', { len: durText(g.end - g.start, i18n) }),
            pick: { kind: 'gap', gap: g, day } as PlanPick,
          })),
      ].sort((a, b) => a.at - b.at),
    }));
    const cf = v.conflicts.filter((c) => c.reason !== 'extraShort' && on(c) && inDay(c));
    if (cf.length)
      lanes.push({
        id: '~',
        name: i18n.t('plan.noServer'),
        bad: true,
        items: cf.map((c) => ({
          key: c.key,
          at: c.start,
          free: false,
          tone: 'var(--danger)',
          time: time(c.start),
          label: planTitle(c, i18n),
          pick: { kind: 'conflict', conflict: c } as PlanPick,
        })),
      });
    return lanes;
  });
}
