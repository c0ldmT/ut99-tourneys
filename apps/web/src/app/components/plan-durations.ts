import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { durText } from '../core/plan';
import type { PlanDurationGroup, PlanDurations } from '../core/types';
import { Segment, type Choice } from './choice';
import { EmptyState } from './empty-state';
import { PLAN_TONE } from './plan-grid';

type Range = PlanDurations['range'];

/** "DM 1v1 · 8 · Single elimination". */
export function formatText(f: NonNullable<PlanDurationGroup['format']>, i18n: I18n): string {
  return `${f.game === 'mh' ? 'MH' : 'DM'} ${f.teamSize}v${f.teamSize} · ${f.size} · ${i18n.t(`format.${f.format}`)}`;
}

/** The name of a duration group. */
export function groupTitle(g: PlanDurationGroup, i18n: I18n): string {
  if (g.source === 'series' && g.title) return g.title;
  if (g.source === 'single' && g.format)
    return i18n.t('plan.g.single', { fmt: formatText(g.format, i18n) });
  return i18n.t(`plan.g.${g.source}`);
}

/**
 * How long things really take (decision 408): per series, league evening, challenge, Neuro
 * Brawl and single tournaments per format the runs, average, median, the spread p10-p90 on one
 * axis with the website's estimate, the late start; below, the game and break per mode.
 */
@Component({
  selector: 'na-plan-durations',
  imports: [TPipe, Segment, EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="spread">
      <h2>{{ 'plan.durTitle' | t }}</h2>
      <na-segment
        [options]="ranges"
        [value]="range()"
        (valueChange)="load($event)"
        label="plan.range"
      />
    </div>
    <p class="muted lead">{{ 'plan.durLead' | t }}</p>
    @if (rows(); as rows) {
      @if (rows.length) {
        <div class="scroll">
          <table class="pdu">
            <thead>
              <tr>
                <th>{{ 'plan.col.what' | t }}</th>
                <th class="n">{{ 'plan.col.n' | t }}</th>
                <th class="n">{{ 'plan.col.avg' | t }}</th>
                <th class="n hide-s">{{ 'plan.col.median' | t }}</th>
                <th>{{ 'plan.col.spread' | t: { max: axisText() } }}</th>
                <th class="n hide-s">{{ 'plan.col.late' | t }}</th>
                <th class="n">{{ 'plan.col.est' | t }}</th>
              </tr>
            </thead>
            <tbody>
              @for (r of rows; track r.key) {
                <tr [class.few]="r.few" [style.--tn]="r.tone">
                  <td>
                    <i class="gd"></i>{{ r.title }}
                    <small>{{ r.sub }}</small>
                  </td>
                  <td class="n mono">{{ r.n }}</td>
                  <td class="n mono">
                    <b>{{ r.avg }}</b>
                  </td>
                  <td class="n mono hide-s">{{ r.median }}</td>
                  <td>
                    <div class="rng" [attr.aria-label]="r.spreadAria">
                      <span class="ax"></span>
                      <span class="sp" [style.left.%]="r.p10" [style.width.%]="r.width"></span>
                      <span class="av" [style.left.%]="r.at"></span>
                      @if (r.est !== null) {
                        <span class="es" [style.left.%]="r.est"></span>
                      }
                    </div>
                  </td>
                  <td class="n mono hide-s">{{ r.late }}</td>
                  <td class="n mono" [class.up]="r.deltaUp" [class.down]="r.deltaDown">
                    {{ r.delta }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <p class="muted small legend">{{ 'plan.durLegend' | t }}</p>
      } @else {
        <na-empty [text]="'plan.durEmpty' | t" />
      }
    }
    @if (modes().length) {
      <h3>{{ 'plan.modesTitle' | t }}</h3>
      <div class="modes">
        @for (m of modes(); track m.key) {
          <div class="md">
            <b class="mono">{{ m.game }}</b>
            <span>{{ m.name }}</span>
            <small class="muted">{{ m.sub }}</small>
          </div>
        }
      </div>
    }
  `,
  styles: `
    .lead {
      margin: -4px 0 12px;
      max-width: 72ch;
    }
    .scroll {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
    }
    th {
      text-align: left;
      font-size: var(--fs-xs);
      color: var(--muted);
      font-weight: 600;
      padding: 6px 8px;
      border-bottom: 1px solid var(--line);
      white-space: nowrap;
    }
    td {
      padding: 8px;
      border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }
    .n {
      text-align: right;
      white-space: nowrap;
    }
    td small {
      display: block;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .gd {
      display: inline-block;
      width: 9px;
      height: 9px;
      margin-right: 7px;
      border-radius: var(--radius-pill);
      background: var(--tn);
    }
    tr.few td {
      color: var(--muted);
    }
    .rng {
      position: relative;
      min-width: 160px;
      height: 22px;
    }
    .ax {
      position: absolute;
      left: 0;
      right: 0;
      top: 10px;
      height: 2px;
      background: var(--border);
    }
    .sp {
      position: absolute;
      top: 6px;
      height: 10px;
      border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--tn) 35%, transparent);
    }
    .av {
      position: absolute;
      top: 3px;
      width: 3px;
      height: 16px;
      border-radius: var(--radius-xs);
      background: var(--tn);
      transform: translateX(-50%);
    }
    .es {
      position: absolute;
      top: 5px;
      width: 10px;
      height: 10px;
      border: 2px solid var(--text-2);
      transform: translateX(-50%) rotate(45deg);
    }
    .up {
      color: var(--neuro);
    }
    .down {
      color: var(--live);
    }
    .legend {
      margin: 8px 0 0;
    }
    h3 {
      margin: 18px 0 8px;
    }
    .modes {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
      gap: 8px;
    }
    .md {
      display: grid;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .md b {
      font-size: var(--fs-xl);
    }
    @media (max-width: 600px) {
      .hide-s {
        display: none;
      }
      th,
      td {
        padding: 6px 4px;
      }
      .rng {
        min-width: 90px;
      }
    }
  `,
})
export class PlanDurationsCard {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly range = signal<Range>('season');
  private readonly data = signal<PlanDurations | null>(null);

  protected readonly ranges: Choice<Range>[] = [
    { value: 'season', label: 'plan.range.season' },
    { value: 'weeks', label: 'plan.range.weeks' },
    { value: 'all', label: 'plan.range.all' },
  ];

  constructor() {
    void this.load('season');
  }

  async load(r: Range) {
    this.range.set(r);
    try {
      this.data.set(await this.api.planDurations(r));
    } catch {
      // the Api shows the error
    }
  }

  /** The axis ends at the full hour over the longest p90 (at least an hour). */
  private readonly axis = computed(() => {
    const max = Math.max(3_600_000, ...(this.data()?.groups.map((g) => g.p90Ms) ?? []));
    return Math.ceil(max / 3_600_000) * 3_600_000;
  });

  protected readonly axisText = computed(() => durText(this.axis(), this.i18n));

  protected readonly rows = computed(() => {
    const d = this.data();
    if (!d) return null;
    const i18n = this.i18n;
    const pct = (ms: number) => Math.min(100, (ms / this.axis()) * 100);
    const tone = (g: PlanDurationGroup) =>
      g.source === 'single' ? PLAN_TONE['tournament']! : (PLAN_TONE[g.kind] ?? 'var(--accent)');
    return d.groups.map((g) => {
      const delta = g.estimateMs === null ? null : Math.round((g.avgMs - g.estimateMs) / 60_000);
      const sub = [
        g.source === 'series' && g.format ? formatText(g.format, i18n) : '',
        g.source === 'series' && !g.active ? i18n.t('plan.paused') : '',
        g.n < 3 ? i18n.t('plan.few') : '',
      ].filter(Boolean);
      return {
        key: g.key,
        title: groupTitle(g, i18n),
        sub: sub.join(' · '),
        few: g.n < 3,
        tone: tone(g),
        n: g.n,
        avg: durText(g.avgMs, i18n),
        median: durText(g.medianMs, i18n),
        p10: pct(g.p10Ms),
        width: Math.max(1, pct(g.p90Ms) - pct(g.p10Ms)),
        at: pct(g.avgMs),
        est: g.estimateMs === null ? null : pct(g.estimateMs),
        spreadAria: i18n.t('plan.spreadAria', {
          p10: durText(g.p10Ms, i18n),
          p90: durText(g.p90Ms, i18n),
        }),
        late: i18n.t('plan.late', { m: Math.round(g.lateMs / 60_000) }),
        delta: delta === null ? '–' : i18n.t('plan.delta', { m: (delta > 0 ? '+' : '') + delta }),
        deltaUp: delta !== null && delta > 0,
        deltaDown: delta !== null && delta < 0,
      };
    });
  });

  protected readonly modes = computed(() => {
    const i18n = this.i18n;
    const clock = (ms: number) => {
      const s = Math.round(ms / 1000);
      return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    };
    return (this.data()?.modes ?? []).map((m) => ({
      key: m.key,
      game: clock(m.gameMs),
      name: `${m.game === 'mh' ? 'Monster Hunt' : 'Deathmatch'} ${m.teamSize}v${m.teamSize}`,
      sub: i18n.t('plan.modeSub', { n: m.games, pause: clock(m.breakMs) }),
    }));
  });
}
