import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import { addDays, isoWeekNo } from '../core/plan';
import type { PlanWeek } from '../core/types';
import { DragScroll } from '../core/drag-scroll';

/**
 * The outlook of the resource plan (decision 408): the next weeks side by side, per day a bar of
 * the server time in use (scaled to the busiest day), marks and conflicts; a click picks the week.
 */
@Component({
  selector: 'na-plan-outlook',
  imports: [TPipe, DragScroll],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="po-row" naDragScroll>
      @for (w of cards(); track w.monday) {
        <button
          type="button"
          class="po-wk"
          [class.on]="w.monday === selected()"
          [attr.aria-pressed]="w.monday === selected()"
          (click)="pick.emit(w.monday)"
        >
          <span class="hd">
            <b>{{ 'plan.weekNo' | t: { n: w.no } }}</b>
            <span>{{ w.range }}</span>
          </span>
          <span class="bars" aria-hidden="true">
            @for (d of w.days; track d.date) {
              <i [style.height.%]="d.height" [class.full]="d.conflicts > 0" [title]="d.title"></i>
            }
          </span>
          <small [class.bad]="w.conflicts > 0" [class.mark]="w.mark && !w.conflicts">
            {{ w.note }}
          </small>
        </button>
      }
    </div>
    <p class="muted small cap">{{ 'plan.outlookScale' | t: { pct: scale() } }}</p>
  `,
  styles: `
    .po-row {
      display: flex;
      gap: 10px;
      overflow-x: auto;
      scroll-snap-type: x mandatory;
      padding-bottom: 4px;
    }
    .po-wk {
      flex: 0 0 148px;
      scroll-snap-align: start;
      display: grid;
      gap: 6px;
      padding: 10px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel-2);
      color: var(--text);
      text-align: left;
    }
    .po-wk.on {
      border-color: var(--accent);
      box-shadow: 0 0 0 1px var(--accent) inset;
    }
    .hd {
      display: grid;
      line-height: 1.2;
    }
    .hd b {
      font-family: var(--font-display);
      font-size: var(--fs-xl);
    }
    .hd span {
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .bars {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: 3px;
      align-items: end;
      height: 36px;
    }
    .bars i {
      display: block;
      min-height: 3px;
      border-radius: var(--radius-xs) var(--radius-xs) 0 0;
      background: var(--accent);
    }
    .bars i.full {
      background: var(--danger);
    }
    small {
      min-height: 1.3em;
      font-size: var(--fs-xs);
      color: var(--text-2);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    small.bad {
      color: var(--danger);
    }
    small.mark {
      color: var(--hot-text);
    }
    .cap {
      margin: 6px 0 0;
    }
  `,
})
export class PlanOutlook {
  private readonly i18n = inject(I18n);
  readonly weeks = input.required<PlanWeek[]>();
  readonly selected = input<string>('');
  readonly pick = output<string>();

  /** The busiest day sets the scale (at least a quarter of the server time). */
  private readonly max = computed(() =>
    Math.max(0.25, ...this.weeks().flatMap((w) => w.days.map((d) => d.utilization))),
  );

  protected readonly scale = computed(() => Math.round(this.max() * 100));

  protected readonly cards = computed(() => {
    const i18n = this.i18n;
    return this.weeks().map((w) => {
      const mark = w.marks[0];
      return {
        monday: w.monday,
        no: isoWeekNo(w.monday),
        range: `${i18n.whenDay(w.monday, 'dayMonth')}–${i18n.whenDay(addDays(w.monday, 6), 'dayMonth')}`,
        days: w.days.map((d) => ({
          date: d.date,
          conflicts: d.conflicts,
          height: Math.max(6, (d.utilization / this.max()) * 100),
          title: `${i18n.whenDay(d.date, 'weekdayShort')} ${Math.round(d.utilization * 100)} %`,
        })),
        conflicts: w.conflicts,
        mark: !!mark,
        note: w.conflicts
          ? i18n.t('plan.conflictsN', { n: w.conflicts })
          : mark
            ? i18n.t(`plan.mark.${mark.kind}`, { n: mark.season })
            : i18n.t('plan.weekOk', { pct: Math.round(w.utilization * 100) }),
      };
    });
  });
}
