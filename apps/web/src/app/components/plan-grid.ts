import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import { axisPct, durText, layerOf, planTitle, timeText, type PlanLayer } from '../core/plan';
import type { PlanBlock, PlanConflict, PlanDay, PlanGap, PlanView } from '../core/types';

/** What a click on the plan picks: a block, a conflict or a free gap of a day. */
export type PlanPick =
  | { kind: 'block'; block: PlanBlock }
  | { kind: 'conflict'; conflict: PlanConflict }
  | { kind: 'gap'; gap: PlanGap; day: PlanDay };

interface Bar {
  key: string;
  left: number;
  core: number;
  tail: number;
  label: string;
  time: string;
  tone: string;
  narrow: boolean;
  cls: string;
  pick: PlanPick;
}

/** Colour token per kind (the calendar's colours). */
export const PLAN_TONE: Record<string, string> = {
  tournament: 'var(--accent)',
  cup: 'var(--hot)',
  league: 'var(--udt)',
  challenge: 'var(--chall)',
  brawl: 'var(--brawl)',
};

/**
 * The week of the resource plan (decision 408): a row per day and server on a time axis, the
 * blocks as long as they really take (a lighter tail to the safe end), free gaps to click, the
 * soft windows (challenges) as hatching, the free servers per quarter hour above each day and a
 * lane of what finds no server. Phones get `na-plan-day` instead.
 */
@Component({
  selector: 'na-plan-grid',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pg-wrap">
      <div class="pg">
        <div class="pg-hours" aria-hidden="true">
          <i></i>
          <div class="trk">
            @for (h of hours(); track h.h) {
              <span [style.left.%]="h.left">{{ h.h }}</span>
            }
          </div>
        </div>
        @for (d of rows(); track d.day.date) {
          <section class="pg-day" [class.today]="d.today" [attr.aria-label]="d.label">
            <div class="pg-dh">
              <div class="dl">
                <b>{{ d.short }}</b>
                <span>{{ d.date }}</span>
              </div>
              <div class="trk">
                <div class="mk">
                  @for (m of d.marks; track m) {
                    <span class="pill" [class]="m.cls">{{ m.text }}</span>
                  }
                </div>
                <div class="cap" [attr.title]="'plan.capHint' | t">
                  @for (c of d.cap; track $index) {
                    <i [attr.data-f]="c"></i>
                  }
                </div>
              </div>
            </div>
            @for (l of d.lanes; track l.id) {
              <div class="pg-lane">
                <div class="ln" [class.off]="!l.online" [class.bad]="l.conflict">
                  {{ l.name }}
                </div>
                <div class="trk">
                  @for (x of lines(); track x) {
                    <i class="hl" [style.left.%]="x"></i>
                  }
                  @for (w of l.windows; track $index) {
                    <div class="win" [style.left.%]="w.left" [style.width.%]="w.width"></div>
                  }
                  @if (d.now !== null) {
                    <div class="past" [style.width.%]="d.now"></div>
                  }
                  @for (g of l.gaps; track g.key) {
                    <button
                      type="button"
                      class="gap"
                      [style.left.%]="g.left"
                      [style.width.%]="g.width"
                      [attr.aria-label]="g.aria"
                      [attr.title]="g.aria"
                      (click)="picked.emit(g.pick)"
                    >
                      @if (!g.narrow) {
                        {{ g.label }}
                      }
                    </button>
                  }
                  @for (b of l.bars; track b.key) {
                    <button
                      type="button"
                      class="blk"
                      [class]="b.cls"
                      [style.left.%]="b.left"
                      [style.width.%]="b.core + b.tail"
                      [style.--tn]="b.tone"
                      [attr.title]="b.label + ' · ' + b.time"
                      (click)="picked.emit(b.pick)"
                    >
                      <span class="core" [style.flex-basis.%]="(b.core / (b.core + b.tail)) * 100">
                        @if (!b.narrow) {
                          <b>{{ b.label }}</b>
                          <small>{{ b.time }}</small>
                        }
                      </span>
                      @if (b.tail > 0) {
                        <span class="tail"></span>
                      }
                    </button>
                  }
                </div>
              </div>
            }
          </section>
        }
      </div>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .pg-wrap {
      overflow-x: auto;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--well);
    }
    .pg {
      min-width: 720px;
    }
    .pg-hours,
    .pg-dh,
    .pg-lane {
      display: grid;
      grid-template-columns: 118px minmax(0, 1fr);
    }
    .pg-hours {
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--panel);
      border-bottom: 1px solid var(--border);
    }
    .trk {
      position: relative;
    }
    .pg-hours .trk {
      height: 28px;
    }
    .pg-hours span {
      position: absolute;
      top: 5px;
      transform: translateX(-50%);
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .pg-day {
      border-bottom: 1px solid var(--line);
    }
    .pg-dh {
      background: var(--panel);
    }
    .dl {
      display: flex;
      gap: 6px;
      align-items: baseline;
      padding: 6px 10px;
    }
    .dl b {
      font-family: var(--font-display);
      font-size: var(--fs-lg);
    }
    .dl span {
      color: var(--muted);
      font-size: var(--fs-sm);
    }
    .today .dl b {
      color: var(--accent);
    }
    .pg-dh .trk {
      min-height: 38px;
    }
    .mk {
      position: absolute;
      top: 4px;
      left: 6px;
      display: flex;
      gap: 6px;
    }
    .pill {
      padding: 1px 8px;
      border-radius: var(--radius-pill);
      font-size: var(--fs-xs);
      font-weight: 600;
      white-space: nowrap;
      background: var(--panel-2);
    }
    .pill.season {
      color: var(--hot-text);
    }
    .pill.chall {
      color: var(--chall);
    }
    .pill.brawl {
      color: var(--brawl);
    }
    .cap {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 4px;
      height: 7px;
      display: flex;
      border-radius: var(--radius-xs);
      overflow: hidden;
    }
    .cap i {
      flex: 1;
      background: color-mix(in srgb, var(--live) 45%, transparent);
    }
    .cap i[data-f='0'] {
      background: var(--danger);
    }
    .cap i[data-f='1'] {
      background: var(--neuro);
    }
    .ln {
      display: flex;
      align-items: center;
      padding: 0 10px;
      font-size: var(--fs-sm);
      color: var(--text-2);
      border-right: 1px solid var(--border);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .ln.off {
      color: var(--muted);
      font-style: italic;
    }
    .ln.bad {
      color: var(--danger);
      font-weight: 700;
    }
    .pg-lane .trk {
      height: 40px;
      border-top: 1px solid var(--border);
    }
    .hl {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 1px;
      background: var(--border);
    }
    .past {
      position: absolute;
      left: 0;
      top: 0;
      bottom: 0;
      background: color-mix(in srgb, var(--bg) 55%, transparent);
      border-right: 2px solid var(--accent);
    }
    .win {
      position: absolute;
      top: 0;
      bottom: 0;
      background: repeating-linear-gradient(
        135deg,
        color-mix(in srgb, var(--chall) 14%, transparent) 0 6px,
        transparent 6px 12px
      );
    }
    .gap {
      position: absolute;
      top: 5px;
      bottom: 5px;
      padding: 0 4px;
      border: 1px dashed color-mix(in srgb, var(--live) 65%, transparent);
      border-radius: var(--radius-sm);
      background: color-mix(in srgb, var(--live) 8%, transparent);
      color: var(--live);
      font-size: var(--fs-xs);
      font-weight: 700;
      white-space: nowrap;
      overflow: hidden;
      cursor: pointer;
    }
    .gap:hover,
    .gap:focus-visible {
      background: color-mix(in srgb, var(--live) 20%, transparent);
    }
    .blk {
      position: absolute;
      top: 4px;
      bottom: 4px;
      display: flex;
      align-items: stretch;
      padding: 0;
      border: 0;
      background: none;
      text-align: left;
      color: var(--text);
      cursor: pointer;
      z-index: 1;
    }
    .core {
      flex: 0 0 auto;
      display: flex;
      flex-direction: column;
      justify-content: center;
      padding: 0 6px;
      border-left: 3px solid var(--tn);
      border-radius: var(--radius-xs) 0 0 var(--radius-xs);
      background: color-mix(in srgb, var(--tn) 26%, var(--panel-2));
      overflow: hidden;
      white-space: nowrap;
      line-height: 1.15;
    }
    .core b,
    .core small {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .core b {
      font-size: var(--fs-xs);
    }
    .core small {
      font-family: var(--font-mono);
      font-size: var(--fs-2xs);
      color: var(--text-2);
    }
    .tail {
      flex: 1 1 auto;
      border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--tn) 22%, transparent),
        transparent
      );
      border-right: 1px dashed color-mix(in srgb, var(--tn) 60%, transparent);
    }
    .blk:hover .core,
    .blk:focus-visible .core {
      background: color-mix(in srgb, var(--tn) 40%, var(--panel-2));
    }
    .blk.est .core {
      border: 1px dashed var(--tn);
      border-left-width: 3px;
      background: color-mix(in srgb, var(--tn) 18%, var(--panel-2));
    }
    .blk.done {
      opacity: 0.6;
    }
    .blk.extra .core {
      background: repeating-linear-gradient(
        90deg,
        color-mix(in srgb, var(--tn) 22%, var(--panel-2)) 0 8px,
        color-mix(in srgb, var(--tn) 12%, var(--panel-2)) 8px 16px
      );
    }
    .blk.cf .core {
      border-left-color: var(--danger);
      background: color-mix(in srgb, var(--danger) 22%, var(--panel-2));
    }
  `,
})
export class PlanGrid {
  private readonly i18n = inject(I18n);
  readonly view = input.required<PlanView>();
  readonly fromHour = input(0);
  readonly layers = input<ReadonlySet<PlanLayer>>(new Set());
  readonly picked = output<PlanPick>();

  private readonly step = computed(() => (this.fromHour() >= 12 ? 1 : 2));

  protected readonly hours = computed(() => {
    const out: { h: number; left: number }[] = [];
    const span = 24 - this.fromHour();
    for (let h = this.fromHour() + this.step(); h < 24; h += this.step())
      out.push({ h, left: ((h - this.fromHour()) / span) * 100 });
    return out;
  });

  protected readonly lines = computed(() => this.hours().map((h) => h.left));

  protected readonly rows = computed(() => {
    const v = this.view();
    const from = this.fromHour();
    const tz = v.timeZone;
    const i18n = this.i18n;
    const on = (b: PlanBlock | PlanConflict) => this.layers().has(layerOf(b));
    const time = (ms: number) => timeText(ms, i18n, tz);
    return v.days.map((day) => {
      const visible = day.start + from * 3_600_000;
      const pct = (ms: number) => axisPct(ms, day, from);
      const span = day.end - visible;
      const bar = (
        b: { key: string; start: number; end: number; safeEnd: number; kind: string },
        label: string,
        cls: string,
        pick: PlanPick,
      ): Bar | null => {
        if (b.safeEnd <= visible || b.start >= day.end) return null;
        const left = pct(b.start);
        const core = Math.max(0.5, pct(b.end) - left);
        const tail = Math.max(0, pct(b.safeEnd) - left - core);
        return {
          key: b.key,
          left,
          core,
          tail,
          label,
          time: `${time(b.start)}–${time(b.end)}`,
          tone: PLAN_TONE[b.kind] ?? 'var(--accent)',
          narrow: b.end - Math.max(b.start, visible) < span / 26,
          cls,
          pick,
        };
      };
      const lanes = v.servers.map((s) => ({
        id: s.id,
        name: s.name,
        online: s.online,
        conflict: false,
        windows: v.windows
          .filter((w) => w.kind === 'challenge' && w.date === day.date && s.pool)
          .map((w) => {
            const a = pct(day.start + minutes(w.from) * 60_000);
            return { left: a, width: pct(day.start + minutes(w.to) * 60_000) - a };
          }),
        gaps: v.gaps
          .filter((g) => g.server === s.id && g.start >= day.start && g.start < day.end)
          .filter((g) => g.end > visible)
          .map((g) => {
            const left = pct(g.start);
            const len = durText(g.end - g.start, i18n);
            return {
              key: `${g.start}`,
              left,
              width: pct(g.end) - left,
              label: i18n.t('plan.freeLen', { len }),
              aria: i18n.t('plan.freeAria', {
                from: time(g.start),
                to: time(g.end),
                server: s.name,
              }),
              narrow: g.end - Math.max(g.start, visible) < span / 30,
              pick: { kind: 'gap', gap: g, day } as PlanPick,
            };
          }),
        bars: v.blocks
          .filter((b) => b.server === s.id && on(b))
          .map((b) => {
            const cls = [
              b.estimated ? 'est' : '',
              b.state === 'done' ? 'done' : '',
              b.extra ? 'extra' : '',
            ].join(' ');
            const tag = b.auto
              ? ` · ${i18n.t('plan.auto')}`
              : b.extra
                ? ` · ${i18n.t('plan.extra')}`
                : '';
            return bar(b, planTitle(b, i18n) + tag, `blk ${cls}`, { kind: 'block', block: b });
          })
          .filter((x): x is Bar => x !== null),
      }));
      const cf = v.conflicts
        .filter((c) => c.reason !== 'extraShort' && on(c))
        .map((c) => bar(c, planTitle(c, i18n), 'blk cf', { kind: 'conflict', conflict: c }))
        .filter((x): x is Bar => x !== null);
      if (cf.length)
        lanes.push({
          id: '~',
          name: i18n.t('plan.noServer'),
          online: true,
          conflict: true,
          windows: [],
          gaps: [],
          bars: cf,
        });
      const marks = [
        ...day.marks.map((m) => ({
          cls: m.kind.startsWith('season') ? 'season' : '',
          text: i18n.t(`plan.mark.${m.kind}`, { n: m.season }),
        })),
        ...v.windows
          .filter((w) => w.date === day.date)
          .map((w) => ({
            cls: w.kind === 'challenge' ? 'chall' : 'brawl',
            text: i18n.t(`plan.window.${w.kind}`, { from: w.from, to: w.to }),
          })),
      ];
      const first = Math.floor((from * 60) / 15);
      return {
        day,
        today: day.date === v.today,
        short: i18n.whenDay(day.date, 'weekdayShort'),
        date: i18n.whenDay(day.date, 'dayMonth'),
        label: i18n.whenDay(day.date, 'dayLong'),
        cap: day.capacity.slice(first),
        marks,
        now: v.now > visible && v.now < day.end ? pct(v.now) : v.now >= day.end ? 100 : null,
        lanes,
      };
    });
  });
}

function minutes(t: string): number {
  const [h, m] = t.split(':').map(Number) as [number, number];
  return h * 60 + m;
}
