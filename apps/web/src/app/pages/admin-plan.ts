import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { Segment, type Choice } from '../components/choice';
import { Guide } from '../components/guide';
import { PlanDay } from '../components/plan-day';
import { PlanDurationsCard } from '../components/plan-durations';
import { PLAN_TONE, PlanGrid, type PlanPick } from '../components/plan-grid';
import { PlanNew } from '../components/plan-new';
import { PlanOutlook } from '../components/plan-outlook';
import { Api } from '../core/api';
import { Icon } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import {
  addDays,
  durText,
  isoWeekNo,
  layerOf,
  minutesText,
  PLAN_LAYERS,
  planTitle,
  timeText,
  type PlanLayer,
} from '../core/plan';
import type { PlanBlock, PlanConflict, PlanView } from '../core/types';

/** "Mo–Fr", "Mo, Mi, Sa", "täglich" of ISO weekdays. */
function weekdaysText(days: number[], i18n: I18n): string {
  if (days.length === 7) return i18n.t('plan.daily');
  const name = (d: number) => i18n.whenDay(addDays('2026-11-30', d - 1), 'weekdayShort');
  const runs: number[][] = [];
  for (const d of days) {
    const last = runs.at(-1);
    if (last && last.at(-1) === d - 1) last.push(d);
    else runs.push([d]);
  }
  return runs
    .map((r) => (r.length > 2 ? `${name(r[0]!)}–${name(r.at(-1)!)}` : r.map(name).join(', ')))
    .join(', ');
}

const LAYER_TONE: Record<PlanLayer, string> = { ...PLAN_TONE, single: 'var(--info)' } as Record<
  PlanLayer,
  string
>;

/**
 * The resource plan (decision 408): which game server is planned when - series of every mode,
 * single tournaments, league evenings, challenges and the Neuro Brawl - a week at a time with
 * an outlook of eight weeks, the free gaps and the windows free every week, the conflicts, and
 * how long everything really takes. A free gap starts a new series.
 */
@Component({
  selector: 'app-admin-plan',
  imports: [
    TPipe,
    Icon,
    RouterLink,
    Guide,
    Segment,
    PlanGrid,
    PlanDay,
    PlanOutlook,
    PlanDurationsCard,
    PlanNew,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ap-head">
      <div class="ap-ttl">
        <h1>{{ 'plan.title' | t }}</h1>
        <p class="muted">{{ 'plan.lead' | t }}</p>
      </div>
      @if (v(); as v) {
        <dl class="kpis">
          <div>
            <dt>{{ 'plan.kpi.used' | t }}</dt>
            <dd class="mono">{{ pct(v.kpis.utilization) }}</dd>
          </div>
          <div>
            <dt>{{ 'plan.kpi.free' | t }}</dt>
            <dd class="mono ok">{{ v.kpis.freeWindows }}</dd>
          </div>
          <div>
            <dt>{{ 'plan.kpi.conflicts' | t }}</dt>
            <dd class="mono" [class.bad]="v.kpis.conflicts > 0" [class.ok]="!v.kpis.conflicts">
              {{ v.kpis.conflicts }}
            </dd>
          </div>
          <div>
            <dt>{{ 'plan.kpi.servers' | t }}</dt>
            <dd class="mono">{{ poolCount() }}</dd>
          </div>
        </dl>
      }
      <na-guide page="plan" />
    </div>

    @if (v(); as v) {
      <section class="card">
        <div class="spread">
          <h2>{{ 'plan.outlook' | t }}</h2>
        </div>
        <na-plan-outlook [weeks]="v.outlook" [selected]="v.monday" (pick)="goWeek($event)" />
      </section>

      <section class="card">
        <div class="ap-tools">
          <div class="nav">
            <button
              type="button"
              class="icon"
              (click)="step(-1)"
              [disabled]="!canStep(-1)"
              [attr.aria-label]="'plan.prev' | t"
            >
              ‹
            </button>
            <b>{{ weekLabel() }}</b>
            <button
              type="button"
              class="icon"
              (click)="step(1)"
              [disabled]="!canStep(1)"
              [attr.aria-label]="'plan.next' | t"
            >
              ›
            </button>
            @if (v.monday !== v.current) {
              <button type="button" class="btn" (click)="goWeek(v.current)">
                {{ 'plan.thisWeek' | t }}
              </button>
            }
          </div>
          <na-segment
            class="hours"
            [options]="hourOptions"
            [value]="fromHour()"
            (valueChange)="fromHour.set($event)"
            label="plan.hours"
          />
        </div>
        <div class="ap-lay" role="group" [attr.aria-label]="'plan.layers' | t">
          @for (l of layerChips(); track l.id) {
            <button
              type="button"
              [attr.aria-pressed]="l.on"
              [class.off]="!l.on"
              [style.--tn]="l.tone"
              (click)="toggle(l.id)"
            >
              <i></i>{{ 'plan.layer.' + l.id | t }} <span class="mono">{{ l.n }}</span>
            </button>
          }
        </div>
        <na-plan-grid
          class="desk"
          [view]="v"
          [fromHour]="fromHour()"
          [layers]="layers()"
          (picked)="onPick($event)"
        />
        <na-plan-day class="phone" [view]="v" [layers]="layers()" (pick)="onPick($event)" />
        <p class="muted small legend">{{ 'plan.legend' | t }}</p>
      </section>

      <div class="ap-two">
        <section class="card">
          <div class="spread">
            <h2>{{ 'plan.regular' | t }}</h2>
            <span class="muted small">{{ 'plan.regularSub' | t: { n: v.outlook.length } }}</span>
          </div>
          <ul class="ap-list">
            @for (r of regular(); track r.key) {
              <li>
                <span class="t mono">{{ r.when }}</span>
                <span
                  >{{ r.server }}<small>{{ r.sub }}</small></span
                >
                <button type="button" class="btn ok" (click)="planRegular(r.raw)">
                  {{ 'plan.planIt' | t }}
                </button>
              </li>
            } @empty {
              <li class="muted">{{ 'plan.regularNone' | t }}</li>
            }
          </ul>
        </section>
        <section class="card">
          <div class="spread">
            <h2>{{ 'plan.issues' | t }}</h2>
          </div>
          <ul class="ap-iss">
            @for (x of issues(); track $index) {
              <li [class]="x.cls">
                @if (x.pick) {
                  <button type="button" class="link" (click)="onPick(x.pick)">{{ x.title }}</button>
                } @else {
                  <b>{{ x.title }}</b>
                }
                <small>{{ x.text }}</small>
              </li>
            }
          </ul>
        </section>
      </div>
    }

    <section class="card">
      <na-plan-durations />
    </section>

    <dialog #detDlg class="ap-det" aria-labelledby="ap-det-title">
      @if (detail(); as d) {
        <div class="body">
          <header>
            <div>
              <span class="kind" [style.--tn]="d.tone">{{ d.kind }}</span>
              <h2 id="ap-det-title">{{ d.title }}</h2>
            </div>
            <button
              type="button"
              class="icon"
              (click)="closeDetail()"
              [attr.aria-label]="'common.close' | t"
            >
              <na-icon name="close" />
            </button>
          </header>
          @if (d.problem) {
            <p class="problem">{{ d.problem }}</p>
          }
          <dl>
            @for (r of d.rows; track r[0]) {
              <dt>{{ r[0] }}</dt>
              <dd>{{ r[1] }}</dd>
            }
          </dl>
          <div class="acts">
            @if (d.link) {
              <a class="btn primary" [routerLink]="d.link" (click)="closeDetail()">{{
                d.linkLabel | t
              }}</a>
            }
            <a class="btn" routerLink="/calendar" (click)="closeDetail()">{{
              'plan.toCalendar' | t
            }}</a>
          </div>
        </div>
      }
    </dialog>
    <na-plan-new #nw />
  `,
  styles: `
    .ap-head {
      display: flex;
      flex-wrap: wrap;
      align-items: end;
      gap: 12px 20px;
      margin-bottom: 16px;
    }
    .ap-ttl {
      flex: 1 1 320px;
    }
    .ap-ttl p {
      margin: 0;
      max-width: 64ch;
    }
    .kpis {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin: 0;
    }
    .kpis div {
      min-width: 108px;
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--panel);
    }
    .kpis dt {
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .kpis dd {
      margin: 0;
      font-size: var(--fs-2xl);
      font-weight: 700;
    }
    .ok {
      color: var(--live);
    }
    .bad {
      color: var(--danger);
    }
    .ap-tools {
      display: flex;
      flex-wrap: wrap;
      gap: 10px 16px;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }
    .nav {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
    }
    .nav button.icon {
      font-size: var(--fs-2xl);
      line-height: 1;
    }
    .nav b {
      font-family: var(--font-display);
      font-size: var(--fs-xl);
      min-width: 12ch;
      text-align: center;
    }
    .ap-lay {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 10px;
    }
    .ap-lay button {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 34px;
      padding: 2px 12px;
      border: 1px solid var(--line);
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      color: var(--text);
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .ap-lay i {
      width: 10px;
      height: 10px;
      border-radius: var(--radius-pill);
      background: var(--tn);
    }
    .ap-lay .off {
      opacity: 0.5;
    }
    .ap-lay .off i {
      background: none;
      box-shadow: 0 0 0 1.5px var(--tn) inset;
    }
    .ap-lay span {
      color: var(--muted);
    }
    .phone {
      display: none;
    }
    .legend {
      margin: 8px 0 0;
    }
    .ap-two {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(380px, 100%), 1fr));
      gap: 0 18px;
    }
    .ap-list,
    .ap-iss {
      display: grid;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .ap-list li {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr) auto;
      gap: 10px;
      align-items: center;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .ap-list .t {
      color: var(--live);
      font-weight: 700;
      white-space: nowrap;
    }
    small {
      display: block;
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .btn.ok {
      border-color: color-mix(in srgb, var(--live) 50%, transparent);
      color: var(--live);
    }
    .ap-iss li {
      padding: 8px 12px;
      border-left: 3px solid var(--info);
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .ap-iss li.bad {
      border-left-color: var(--danger);
    }
    .ap-iss li.warn {
      border-left-color: var(--neuro);
    }
    .ap-iss li.good {
      border-left-color: var(--live);
    }
    .link {
      padding: 0;
      border: 0;
      background: none;
      color: var(--text);
      font-weight: 600;
      text-align: left;
      cursor: pointer;
    }
    .link:hover {
      color: var(--accent);
    }
    .ap-det {
      width: min(520px, calc(100vw - 16px));
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--panel);
      color: var(--text);
    }
    .ap-det::backdrop {
      background: color-mix(in srgb, var(--bg) 75%, transparent);
    }
    .body {
      display: grid;
      gap: 12px;
      padding: 16px 18px 18px;
    }
    .body header {
      display: flex;
      gap: 10px;
      align-items: start;
    }
    .body header div {
      flex: 1;
    }
    .body h2 {
      margin: 6px 0 0;
    }
    .kind {
      display: inline-block;
      padding: 2px 10px;
      border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--tn) 18%, transparent);
      color: var(--tn);
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .problem {
      margin: 0;
      padding: 8px 12px;
      border-left: 3px solid var(--danger);
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .body dl {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 6px 14px;
      margin: 0;
    }
    .body dt {
      color: var(--muted);
    }
    .body dd {
      margin: 0;
    }
    .acts {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    @media (max-width: 600px) {
      .desk {
        display: none;
      }
      .phone {
        display: grid;
      }
      .hours {
        display: none;
      }
      .kpis div {
        flex: 1 1 40%;
        min-width: 0;
      }
      .ap-list li {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .ap-list .t {
        grid-column: 1 / -1;
      }
    }
  `,
})
export class AdminPlanPage {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  /** ?week=YYYY-MM-DD: a day of the week shown (default: this week). */
  readonly week = input<string | undefined>(undefined);
  protected readonly v = signal<PlanView | null>(null);
  protected readonly fromHour = signal(0);
  protected readonly layers = signal<ReadonlySet<PlanLayer>>(new Set(PLAN_LAYERS));
  private readonly det = viewChild.required<ElementRef<HTMLDialogElement>>('detDlg');
  private readonly nw = viewChild.required<PlanNew>('nw');
  protected readonly detail = signal<{
    kind: string;
    tone: string;
    title: string;
    problem: string | null;
    rows: [string, string][];
    link: string | null;
    linkLabel: string;
  } | null>(null);
  private seq = 0;

  /** Mario's answer: the whole day by default (cups run early in the morning too). */
  protected readonly hourOptions: Choice<number>[] = [
    { value: 0, label: 'plan.hours.all' },
    { value: 6, label: 'plan.hours.from', params: { h: 6 } },
    { value: 12, label: 'plan.hours.from', params: { h: 12 } },
  ];

  constructor() {
    effect(() => {
      const w = this.week();
      untracked(() => void this.load(w));
    });
  }

  private async load(week?: string) {
    const seq = ++this.seq;
    try {
      const v = await this.api.plan(week);
      if (seq === this.seq) this.v.set(v);
    } catch {
      // the Api shows the error
    }
  }

  protected goWeek(monday: string) {
    const v = this.v();
    void this.router.navigate([], {
      queryParams: { week: v && monday === v.current ? null : monday },
      replaceUrl: true,
    });
  }

  private weeksFromNow(n: number): number {
    const v = this.v();
    if (!v) return 0;
    return Math.round(
      (Date.parse(addDays(v.monday, 7 * n)) - Date.parse(v.current)) / (7 * 86_400_000),
    );
  }

  protected canStep(n: number): boolean {
    const v = this.v();
    if (!v) return false;
    const w = this.weeksFromNow(n);
    return w >= -v.range.back && w <= v.range.ahead;
  }

  protected step(n: number) {
    const v = this.v();
    if (v && this.canStep(n)) this.goWeek(addDays(v.monday, 7 * n));
  }

  protected readonly weekLabel = computed(() => {
    const v = this.v();
    if (!v) return '';
    const i18n = this.i18n;
    return `${i18n.t('plan.weekNo', { n: isoWeekNo(v.monday) })} · ${i18n.whenDay(v.monday, 'dayMonth')}–${i18n.whenDay(addDays(v.monday, 6), 'dayMonth')}`;
  });

  protected readonly poolCount = computed(() => {
    const s = this.v()?.servers ?? [];
    return `${s.filter((x) => x.pool && x.online).length}/${s.filter((x) => x.pool).length}`;
  });

  protected pct(x: number): string {
    return `${Math.round(x * 100)} %`;
  }

  protected toggle(l: PlanLayer) {
    const s = new Set(this.layers());
    if (s.has(l)) s.delete(l);
    else s.add(l);
    this.layers.set(s);
  }

  /** Layers with their number of blocks this week (a league evening counts once). */
  protected readonly layerChips = computed(() => {
    const v = this.v();
    const n = new Map<PlanLayer, Set<string>>();
    for (const b of [...(v?.blocks ?? []), ...(v?.conflicts ?? [])]) {
      if ('extra' in b && b.extra) continue;
      const l = layerOf(b);
      const set = n.get(l) ?? new Set<string>();
      set.add(b.key);
      n.set(l, set);
    }
    return PLAN_LAYERS.map((id) => ({
      id,
      on: this.layers().has(id),
      tone: LAYER_TONE[id],
      n: n.get(id)?.size ?? 0,
    }));
  });

  /** Windows free every week, the same window on several weekdays as one line. */
  protected readonly regular = computed(() => {
    const v = this.v();
    if (!v) return [];
    const i18n = this.i18n;
    const name = (id: string) => v.servers.find((s) => s.id === id)?.name ?? id;
    const groups = new Map<string, { server: string; from: number; to: number; days: number[] }>();
    for (const r of v.regular) {
      const k = `${r.server}:${r.from}:${r.to}`;
      const g = groups.get(k) ?? { server: r.server, from: r.from, to: r.to, days: [] };
      g.days.push(r.weekday);
      groups.set(k, g);
    }
    return [...groups.values()]
      .sort((a, b) => (b.to - b.from) * b.days.length - (a.to - a.from) * a.days.length)
      .slice(0, 8)
      .map((g) => ({
        key: `${g.server}:${g.from}`,
        when: `${weekdaysText(g.days.sort(), i18n)} ${minutesText(g.from)}–${minutesText(g.to)}`,
        server: name(g.server),
        sub: i18n.t('plan.regularLine', { len: durText((g.to - g.from) * 60_000, i18n) }),
        raw: g,
      }));
  });

  protected planRegular(g: { server: string; from: number; days: number[] }) {
    const v = this.v();
    const day = v?.days.find((d) => d.weekday === g.days[0]);
    if (!v || !day) return;
    this.nw().open(v, { server: g.server, start: day.start + g.from * 60_000 }, g.days);
  }

  protected readonly issues = computed(() => {
    const v = this.v();
    if (!v) return [];
    const i18n = this.i18n;
    const time = (ms: number) => timeText(ms, i18n, v.timeZone);
    const when = (ms: number) =>
      `${i18n.when(new Date(ms).toISOString(), 'weekdayShort', v.timeZone)} ${time(ms)}`;
    const out: { cls: string; title: string; text: string; pick: PlanPick | null }[] =
      v.conflicts.map((c) => ({
        cls: c.reason === 'extraShort' ? 'warn' : 'bad',
        title: `${when(c.start)} · ${planTitle(c, i18n)}`,
        text: this.problem(c, v),
        pick: { kind: 'conflict', conflict: c },
      }));
    if (!out.some((x) => x.cls === 'bad'))
      out.unshift({
        cls: 'good',
        title: i18n.t('plan.noConflicts'),
        text: i18n.t('plan.noConflictsText'),
        pick: null,
      });
    const league = v.blocks.filter((b) => b.source === 'league' && !b.extra);
    if (league.length) {
      const servers = new Set(league.map((b) => b.server)).size;
      const evenings = new Set(league.map((b) => b.key)).size;
      out.push({
        cls: '',
        title: i18n.t('plan.hint.league', { n: evenings }),
        text: i18n.t('plan.hint.leagueText', { servers }),
        pick: null,
      });
    }
    const brawl = v.windows.find((w) => w.kind === 'brawl');
    if (brawl)
      out.push({
        cls: 'warn',
        title: i18n.t('plan.hint.brawl'),
        text: i18n.t('plan.hint.brawlText', { from: brawl.from, to: brawl.to }),
        pick: null,
      });
    const est = v.series.filter((s) => s.active && s.estimated).length;
    if (est)
      out.push({
        cls: '',
        title: i18n.t('plan.hint.estimated', { n: est }),
        text: i18n.t('plan.hint.estimatedText'),
        pick: null,
      });
    const offline = v.servers.filter((s) => s.pool && !s.online);
    if (offline.length)
      out.push({
        cls: 'warn',
        title: i18n.t('plan.hint.offline', { names: offline.map((s) => s.name).join(', ') }),
        text: i18n.t('plan.hint.offlineText'),
        pick: null,
      });
    return out;
  });

  /** What is wrong with a conflict, in a sentence. */
  private problem(c: PlanConflict, v: PlanView): string {
    const i18n = this.i18n;
    const name = (id: string | null) => v.servers.find((s) => s.id === id)?.name ?? id ?? '?';
    if (c.reason === 'overlap') {
      const what =
        c.withSource && c.with ? planTitle({ source: c.withSource, title: c.with }, i18n) : '?';
      return i18n.t(c.waitUntil ? 'plan.why.overlapWait' : 'plan.why.overlap', {
        server: name(c.server),
        what,
        until: c.waitUntil ? timeText(c.waitUntil, i18n, v.timeZone) : '',
      });
    }
    if (c.reason === 'extraShort') return i18n.t('plan.why.extraShort', { n: c.missing });
    return c.waitUntil
      ? i18n.t('plan.why.wait', {
          until: timeText(c.waitUntil, i18n, v.timeZone),
          len: durText(c.waitUntil - c.start, i18n),
        })
      : i18n.t('plan.why.noServer');
  }

  protected closeDetail() {
    this.det().nativeElement.close();
  }

  protected onPick(p: PlanPick) {
    const v = this.v();
    if (!v) return;
    if (p.kind === 'gap') {
      this.nw().open(v, p.gap, [p.day.weekday]);
      return;
    }
    const i18n = this.i18n;
    const time = (ms: number) => timeText(ms, i18n, v.timeZone);
    const x: PlanBlock | PlanConflict = p.kind === 'block' ? p.block : p.conflict;
    const block = p.kind === 'block' ? p.block : null;
    const name = (id: string | null) => v.servers.find((s) => s.id === id)?.name ?? id ?? '–';
    const series =
      x.source === 'series'
        ? v.series.find(
            (s) => s.id === (x.ref ?? '') || s.id === (block?.meta?.['series'] as string),
          )
        : undefined;
    const rows: [string, string][] = [
      [
        i18n.t('plan.d.when'),
        `${i18n.when(new Date(x.start).toISOString(), 'dayLong', v.timeZone)} · ${time(x.start)}–${time(x.end)}`,
      ],
      [i18n.t('plan.d.safe'), i18n.t('plan.d.safeText', { until: time(x.safeEnd) })],
      [
        i18n.t('plan.d.server'),
        block
          ? block.extra
            ? i18n.t('plan.d.extraServer', { server: name(block.server) })
            : block.auto
              ? i18n.t('plan.d.autoServer', { server: name(block.server) })
              : name(block.server)
          : i18n.t('plan.d.none'),
      ],
      [
        i18n.t('plan.d.length'),
        i18n.t(x.estimated ? 'plan.d.estimated' : 'plan.d.measured', {
          len: durText(x.end - x.start, i18n),
        }),
      ],
    ];
    if (block?.state) rows.push([i18n.t('plan.d.state'), i18n.t(`plan.state.${block.state}`)]);
    const link = x.link;
    this.detail.set({
      kind: i18n.t(`plan.layer.${layerOf(x)}`),
      tone: LAYER_TONE[layerOf(x)],
      title: planTitle(x, i18n),
      problem: p.kind === 'conflict' ? this.problem(p.conflict, v) : null,
      rows,
      link,
      linkLabel: series ? 'plan.d.editSeries' : 'plan.d.open',
    });
    this.det().nativeElement.showModal();
  }
}
