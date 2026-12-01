import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { Api } from '../core/api';
import { Icon } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import { addDays, durText, isoWeekNo, timeText } from '../core/plan';
import type { PlanFit, PlanView } from '../core/types';

interface Draft {
  /** A series to copy, or '' (a new one). */
  copy: string;
  minutes: number;
  days: number[];
  time: string;
  /** A server, or '' (the pool). */
  agentId: string;
  everyWeeks: number;
  extra: number;
}

/**
 * "New series here" (decision 408): from a free gap of the resource plan - a series to copy (its
 * measured length) or a new one, weekdays, start, server, rhythm and extra servers; the next
 * eight weeks are checked start by start. The series form takes it from there.
 */
@Component({
  selector: 'na-plan-new',
  imports: [FormsModule, TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="pn" aria-labelledby="pn-title" (close)="fit.set(null)">
      @if (draft(); as d) {
        <form class="pn-body" (submit)="$event.preventDefault(); go()">
          <header>
            <div>
              <span class="free">{{ origin() }}</span>
              <h2 id="pn-title">{{ 'plan.new.title' | t }}</h2>
            </div>
            <button
              type="button"
              class="icon"
              (click)="close()"
              [attr.aria-label]="'common.close' | t"
            >
              <na-icon name="close" />
            </button>
          </header>
          <label for="pn-copy">{{ 'plan.new.template' | t }}</label>
          <select id="pn-copy" name="copy" [ngModel]="d.copy" (ngModelChange)="setCopy($event)">
            <option value="">{{ 'plan.new.fresh' | t }}</option>
            @for (s of view()?.series ?? []; track s.id) {
              <option [value]="s.id">
                {{ s.name }}{{ s.active ? '' : ' · ' + ('plan.paused' | t) }}
              </option>
            }
          </select>
          <p class="muted small">{{ lengthNote() }}</p>
          <div class="two">
            <div>
              <label for="pn-min">{{ 'plan.new.minutes' | t }}</label>
              <input
                id="pn-min"
                name="minutes"
                type="number"
                min="5"
                max="1440"
                step="5"
                [ngModel]="d.minutes"
                (ngModelChange)="set({ minutes: +$event })"
              />
            </div>
            <div>
              <label for="pn-time">{{ 'plan.new.start' | t }}</label>
              <input
                id="pn-time"
                name="time"
                type="time"
                step="900"
                [ngModel]="d.time"
                (ngModelChange)="set({ time: $event })"
              />
            </div>
          </div>
          <span class="lbl" id="pn-days">{{ 'series.days' | t }}</span>
          <div class="days" role="group" aria-labelledby="pn-days">
            @for (w of weekdays(); track w.n) {
              <button
                type="button"
                [class.on]="d.days.includes(w.n)"
                [attr.aria-pressed]="d.days.includes(w.n)"
                (click)="toggleDay(w.n)"
              >
                {{ w.label }}
              </button>
            }
          </div>
          <div class="two">
            <div>
              <label for="pn-srv">{{ 'plan.new.server' | t }}</label>
              <select
                id="pn-srv"
                name="agent"
                [ngModel]="d.agentId"
                (ngModelChange)="set({ agentId: $event })"
              >
                <option value="">{{ 'plan.new.pool' | t }}</option>
                @for (s of view()?.servers ?? []; track s.id) {
                  <option [value]="s.id">{{ s.name }}</option>
                }
              </select>
            </div>
            <div>
              <label for="pn-weeks">{{ 'plan.new.rhythm' | t }}</label>
              <select
                id="pn-weeks"
                name="weeks"
                [ngModel]="d.everyWeeks"
                (ngModelChange)="set({ everyWeeks: +$event })"
              >
                @for (n of [1, 2, 3, 4]; track n) {
                  <option [ngValue]="n">
                    {{ (n === 1 ? 'plan.new.week1' : 'plan.new.weeks') | t: { n } }}
                  </option>
                }
              </select>
            </div>
          </div>
          <label for="pn-extra">{{ 'plan.new.extra' | t }}</label>
          <select
            id="pn-extra"
            name="extra"
            [ngModel]="d.extra"
            (ngModelChange)="set({ extra: +$event })"
          >
            @for (n of extras(); track n) {
              <option [ngValue]="n">{{ n ? n : ('plan.new.extraNone' | t) }}</option>
            }
          </select>
          @if (fit(); as f) {
            <div
              class="sum"
              [class.ok]="f.fits === f.starts.length && f.fullyFits === f.starts.length"
            >
              {{ 'plan.new.fits' | t: { ok: f.fits, n: f.starts.length } }}
              @if (d.extra && f.fullyFits < f.fits) {
                · {{ 'plan.new.fitsExtra' | t: { n: f.fullyFits } }}
              }
            </div>
            <ul class="fit">
              @for (r of rows(); track r.at) {
                <li>
                  <span class="mono">{{ r.week }}</span>
                  <span>{{ r.when }}</span>
                  <span [class]="r.cls">{{ r.text }}</span>
                </li>
              }
            </ul>
          }
          <div class="acts">
            <button type="submit" class="btn primary">{{ 'plan.new.go' | t }}</button>
            <button type="button" class="btn" (click)="close()">{{ 'common.cancel' | t }}</button>
          </div>
          <p class="muted small">{{ 'plan.new.hint' | t }}</p>
        </form>
      }
    </dialog>
  `,
  styles: `
    .pn {
      width: min(560px, calc(100vw - 16px));
      max-height: min(94vh, 980px);
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--panel);
      color: var(--text);
    }
    .pn::backdrop {
      background: color-mix(in srgb, var(--bg) 75%, transparent);
    }
    .pn-body {
      display: grid;
      gap: 8px;
      padding: 16px 18px 18px;
    }
    header {
      display: flex;
      gap: 10px;
      align-items: start;
    }
    header > div {
      flex: 1;
    }
    header h2 {
      margin: 6px 0 4px;
    }
    .free {
      display: inline-block;
      padding: 2px 10px;
      border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--live) 12%, transparent);
      color: var(--live);
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    label,
    .lbl {
      font-size: var(--fs-sm);
      color: var(--text-2);
      margin-top: 4px;
    }
    .two {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 10px;
    }
    .two > div {
      display: grid;
      gap: 4px;
    }
    .days {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
    }
    .days button {
      min-width: 44px;
      min-height: 40px;
      border: 1px solid var(--line);
      border-radius: var(--radius-sm);
      background: var(--well);
      color: var(--text-2);
      font-weight: 700;
    }
    .days button.on {
      background: var(--accent);
      border-color: var(--accent);
      color: var(--accent-ink);
    }
    .sum {
      margin-top: 6px;
      font-weight: 700;
      color: var(--neuro);
    }
    .sum.ok {
      color: var(--live);
    }
    .fit {
      display: grid;
      gap: 4px;
      max-height: 230px;
      margin: 0;
      padding: 0;
      overflow: auto;
      list-style: none;
    }
    .fit li {
      display: grid;
      grid-template-columns: 52px minmax(0, 1fr) auto;
      gap: 8px;
      padding: 5px 8px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      font-size: var(--fs-sm);
    }
    .fit .ok {
      color: var(--live);
      font-weight: 700;
    }
    .fit .warn {
      color: var(--neuro);
      font-weight: 700;
    }
    .fit .no {
      color: var(--danger);
      font-weight: 700;
    }
    .acts {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 8px;
    }
    @media (max-width: 480px) {
      .two {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class PlanNew {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly view = signal<PlanView | null>(null);
  protected readonly draft = signal<Draft | null>(null);
  protected readonly origin = signal('');
  protected readonly fit = signal<PlanFit | null>(null);
  private timer?: ReturnType<typeof setTimeout>;
  private seq = 0;

  protected readonly weekdays = computed(() =>
    // 2026-11-30 was a Monday: its week names the weekdays.
    [1, 2, 3, 4, 5, 6, 7].map((n) => ({
      n,
      label: this.i18n.whenDay(addDays('2026-11-30', n - 1), 'weekdayShort'),
    })),
  );

  protected readonly extras = computed(() => {
    const pool = this.view()?.servers.filter((s) => s.pool).length ?? 1;
    return Array.from({ length: Math.max(1, pool) }, (_, i) => i);
  });

  protected readonly lengthNote = computed(() => {
    const d = this.draft();
    const s = this.view()?.series.find((x) => x.id === d?.copy);
    if (!s) return this.i18n.t('plan.new.freshNote');
    return this.i18n.t(s.estimated ? 'plan.new.estNote' : 'plan.new.measuredNote', {
      avg: durText(s.avgMs, this.i18n),
      safe: durText(s.safeMs, this.i18n),
    });
  });

  protected readonly rows = computed(() => {
    const f = this.fit();
    const v = this.view();
    if (!f || !v) return [];
    const name = (id: string | null) => v.servers.find((s) => s.id === id)?.name ?? '?';
    const extra = this.draft()?.extra ?? 0;
    return f.starts.map((s) => {
      const day = new Date(s.at).toISOString().slice(0, 10);
      return {
        at: s.at,
        week: this.i18n.t('plan.weekNo', { n: isoWeekNo(day) }),
        when: `${this.i18n.when(new Date(s.at).toISOString(), 'weekdayShort', v.timeZone)} ${this.i18n.when(new Date(s.at).toISOString(), 'dayMonth', v.timeZone)} ${timeText(s.at, this.i18n, v.timeZone)}`,
        cls: !s.ok ? 'no' : s.extraFree < extra ? 'warn' : 'ok',
        text: !s.ok
          ? this.i18n.t('plan.new.busy', { what: s.with ?? '?' })
          : s.extraFree < extra
            ? this.i18n.t('plan.new.extraShort', { server: name(s.server), n: s.extraFree })
            : this.i18n.t('plan.new.free', { server: name(s.server) }),
      };
    });
  });

  /** Opens the dialog for a gap of a day (its weekday, its start, its server). */
  open(view: PlanView, gap: { server: string; start: number }, weekdays: number[]) {
    this.view.set(view);
    const pool = view.servers.find((s) => s.id === gap.server)?.pool;
    const start = timeText(gap.start, this.i18n, view.timeZone);
    this.origin.set(
      this.i18n.t('plan.new.origin', {
        server: view.servers.find((s) => s.id === gap.server)?.name ?? gap.server,
        from: start,
      }),
    );
    this.draft.set({
      copy: '',
      minutes: 60,
      days: [...weekdays].sort(),
      time: start,
      agentId: pool ? '' : gap.server,
      everyWeeks: 1,
      extra: 0,
    });
    this.dlg().nativeElement.showModal();
    this.check(0);
  }

  close() {
    this.dlg().nativeElement.close();
  }

  protected set(p: Partial<Draft>) {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...d, ...p });
    this.check();
  }

  protected setCopy(id: string) {
    const s = this.view()?.series.find((x) => x.id === id);
    this.set(
      s
        ? {
            copy: id,
            minutes: Math.ceil(s.safeMs / 300_000) * 5,
            extra: Math.max(0, s.parallel - 1),
          }
        : { copy: '' },
    );
  }

  protected toggleDay(n: number) {
    const d = this.draft();
    if (!d) return;
    const days = d.days.includes(n)
      ? d.days.length > 1
        ? d.days.filter((x) => x !== n)
        : d.days
      : [...d.days, n].sort();
    this.set({ days });
  }

  /** Checks the next weeks (a moment after the last change). */
  private check(delay = 250) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), delay);
  }

  private async run() {
    const d = this.draft();
    if (!d || !/^\d\d:\d\d$/.test(d.time) || !(d.minutes >= 5)) return;
    const seq = ++this.seq;
    try {
      const f = await this.api.planFit({
        days: d.days,
        times: [d.time],
        everyWeeks: d.everyWeeks,
        agentId: d.agentId || null,
        minutes: Math.min(1440, Math.round(d.minutes)),
        extra: d.extra,
      });
      if (seq === this.seq) this.fit.set(f);
    } catch {
      // quiet: the list stays as it was
    }
  }

  /** The series form, prefilled. */
  protected go() {
    const d = this.draft();
    if (!d) return;
    const auto = d.agentId === '';
    void this.router.navigate(['/new'], {
      queryParams: {
        mode: 'series',
        planDays: d.days.join(','),
        planTime: d.time,
        planAuto: auto ? '1' : '0',
        planWeeks: d.everyWeeks,
        planParallel: d.extra + 1,
        ...(auto ? {} : { planAgent: d.agentId }),
        ...(d.copy ? { copy: d.copy } : {}),
      },
    });
    this.close();
  }
}
