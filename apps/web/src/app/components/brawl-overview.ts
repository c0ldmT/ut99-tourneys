import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { brawlColor, countdown, weekNumber } from '../core/brawl';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import type { BrawlDetail, TournamentDetail } from '../core/types';
import { BrawlRing, type RingBot } from './brawl-ring';

/** A bot of the field: its colour (as on the live map), name, team and who sends it. */
interface FieldBot {
  id: string;
  name: string;
  team: string | null;
  kind: 'player' | 'ai' | 'filler';
  color: string;
  mine: boolean;
}

/**
 * The tournament page of a Neuro Brawl (decision 406): an event with its own rules, not a cup.
 * No bracket, table, bets or next matches - the rules, the countdown or the live link, the field
 * in the colours of the live map, the prizes and, once played, the podium and every place.
 */
@Component({
  selector: 'na-brawl-overview',
  imports: [BrawlRing, NeuroPipe, RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let b = brawl();
    <section class="bo-hero">
      <div class="lead">
        <div class="kick">
          {{ 'udt.brawl.kick' | t: { n: week() } }}
          @if (live()) {
            <span class="state live">{{ 'udt.brawl.tp.live' | t }}</span>
          } @else if (over()) {
            <span class="state">{{ 'udt.brawl.tp.over' | t }}</span>
          }
        </div>
        <div class="bn">Neuro Brawl</div>
        @if (!over() && !live()) {
          <div class="when">
            <span class="cd mono" aria-live="off">{{ left() }}</span>
            <span class="small">{{ startText() }}</span>
          </div>
        }
        <div class="chips">
          <span class="chip v">{{
            (b.mode === 'lms' ? 'udt.brawl.mode.lms' : 'udt.brawl.mode.dm') | t
          }}</span>
          <span class="chip">{{ 'udt.brawl.bots' | t: { n: field().length } }}</span>
          <span class="chip">{{
            b.mode === 'lms'
              ? ('udt.brawl.lives' | t: { n: b.lives })
              : ('udt.brawl.frags' | t: { n: b.fragLimit })
          }}</span>
          <span class="chip">{{ 'udt.brawl.tp.timeLimit' | t: { n: b.timeLimit } }}</span>
          @if (b.map) {
            <span class="chip">{{ b.map }}</span>
          }
          <span class="chip u">{{ 'udt.brawl.noBets' | t }}</span>
        </div>
        <div class="acts">
          <a class="btn p" [routerLink]="['/t', tournament().id, 'm', 'W1-1']">{{
            (live() ? 'udt.brawl.toLive' : 'udt.brawl.toMatch') | t
          }}</a>
          <a class="btn" routerLink="/udt/brawl">{{ 'udt.brawl.tp.toEvent' | t }}</a>
        </div>
      </div>
      <na-brawl-ring
        [bots]="ring()"
        [caption]="'udt.brawl.ringCaption' | t"
        [aria]="'udt.brawl.ringAria' | t: { n: field().length }"
      />
    </section>

    @if (b.places; as places) {
      <section class="card">
        <h2>{{ 'udt.brawl.result' | t }}</h2>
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
            <li [class.mine]="p.entrantId === myEntrantId()" [class.fill]="!p.userId">
              <span class="mono pos">{{ p.place }}</span>
              <i [style.background]="colorOf(p.entrantId)" aria-hidden="true"></i>
              <span class="who"
                ><b>{{ p.name }}</b>
                <span class="small">{{ p.team ?? ('udt.brawl.filler' | t) }}</span></span
              >
              <span class="mono" [title]="'udt.brawl.tp.kd' | t"
                >{{ p.kills }} / {{ p.deaths }}</span
              >
              <span class="mono n">{{ p.prize ? (p.prize | neuro) : '' }}</span>
            </li>
          }
        </ol>
      </section>
    } @else {
      <div class="grid2">
        <section class="card">
          <h2>{{ 'udt.brawl.tp.field' | t: { n: field().length } }}</h2>
          <div class="field">
            @for (f of field(); track f.id) {
              <div class="f" [class.fill]="f.kind === 'filler'" [class.mine]="f.mine">
                <i [style.background]="f.kind === 'filler' ? null : f.color"></i>
                <span class="fn">
                  <b>{{ f.name }}</b>
                  <small>{{
                    f.mine
                      ? ('udt.brawl.tp.mine' | t)
                      : f.kind === 'filler'
                        ? ('udt.brawl.filler' | t) + ' · ' + ('udt.brawl.fillerHint' | t)
                        : (f.team ?? '') + (f.kind === 'ai' ? ' · ' + ('udt.brawl.tp.ai' | t) : '')
                  }}</small>
                </span>
              </div>
            }
          </div>
        </section>
        <section class="card">
          <h2>{{ 'udt.brawl.prizes' | t }}</h2>
          <div class="prize">
            @for (amount of b.prizes; track $index) {
              <div class="pz">
                <span class="pl">{{ $index + 1 }}.</span>
                <span>{{ 'udt.brawl.place' + ($index + 1) | t }}</span>
                <span class="n">{{ amount | neuro }}</span>
              </div>
            }
          </div>
          <p class="small muted">{{ 'udt.brawl.prizeRule' | t }}</p>
          <p class="small muted">{{ 'udt.brawl.costs' | t }}</p>
        </section>
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      overflow-x: clip;
    }
    .bo-hero {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 0.9fr);
      gap: clamp(16px, 3vw, 36px);
      align-items: center;
      position: relative;
      isolation: isolate;
      margin: 0 0 16px;
      padding: 20px clamp(16px, 3vw, 28px);
      border: 1px solid color-mix(in srgb, var(--brawl) 45%, var(--border));
      border-radius: var(--radius);
      background:
        radial-gradient(
          60% 80% at 80% 40%,
          color-mix(in srgb, var(--brawl) 14%, transparent),
          transparent 70%
        ),
        radial-gradient(
          50% 70% at 10% 10%,
          color-mix(in srgb, var(--udt) 16%, transparent),
          transparent 70%
        ),
        var(--panel);
    }
    .kick {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      color: var(--brawl);
      font-weight: 700;
      font-size: var(--fs-sm);
    }
    .state {
      padding: 2px 10px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      color: var(--text-2);
      font-size: var(--fs-xs);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .state.live {
      background: var(--brawl);
      color: var(--brawl-ink);
      animation: pulse 1.6s ease-in-out infinite;
    }
    @keyframes pulse {
      50% {
        opacity: 0.6;
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .state.live {
        animation: none;
      }
    }
    .bn {
      margin: 4px 0 0;
      font:
        italic 800 clamp(2.6rem, 6vw, 4.6rem) / 1 'Barlow Condensed',
        sans-serif;
      text-transform: uppercase;
      background: linear-gradient(100deg, var(--text) 25%, var(--brawl));
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }
    .when {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px 16px;
      margin: 12px 0 4px;
    }
    .cd {
      font-size: var(--fs-3xl);
      font-weight: 700;
      color: var(--brawl);
      font-variant-numeric: tabular-nums;
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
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
    .acts {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-top: 16px;
    }
    .btn.p {
      background: var(--brawl);
      border-color: var(--brawl);
      color: var(--brawl-ink);
      font-weight: 700;
    }
    .card {
      margin: 0 0 16px;
    }
    h2 {
      text-transform: uppercase;
    }
    .grid2 {
      display: grid;
      grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr);
      gap: 16px;
      margin-bottom: 16px;
    }
    .grid2 .card {
      margin: 0;
    }
    .field {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
      gap: 8px;
    }
    .f {
      display: flex;
      gap: 10px;
      align-items: center;
      min-width: 0;
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .f i,
    .final i {
      flex: none;
      width: 12px;
      height: 12px;
      border-radius: 50%;
    }
    .fn {
      min-width: 0;
    }
    .fn b,
    .fn small {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .fn small {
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
    .prize {
      display: grid;
      gap: 8px;
      margin-bottom: 10px;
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
      min-width: 0;
      padding: 14px 8px;
      border-radius: var(--radius) var(--radius) 0 0;
      background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--brawl) 10%, var(--panel-2)),
        var(--panel-2)
      );
      text-align: center;
    }
    .pd b {
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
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
      grid-template-columns: 30px 12px minmax(0, 1fr) auto 90px;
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
    .who {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .who .small {
      margin-left: 6px;
    }
    @media (max-width: 860px) {
      .bo-hero,
      .grid2 {
        grid-template-columns: minmax(0, 1fr);
      }
      .final li {
        grid-template-columns: 26px 12px minmax(0, 1fr) auto;
      }
      .final li .n {
        grid-column: 3 / -1;
        text-align: left;
      }
    }
  `,
})
export class BrawlOverview {
  private readonly i18n = inject(I18n);
  readonly tournament = input.required<TournamentDetail>();
  readonly brawl = input.required<BrawlDetail>();
  /** The match is being played. */
  readonly live = input(false);
  readonly myEntrantId = input<string | null>(null);

  private readonly now = signal(Date.now());

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  protected readonly week = computed(() => weekNumber(this.brawl().week));
  protected readonly over = computed(
    () => this.tournament().phase === 'finished' || !!this.brawl().places,
  );

  /** The field in the order of the live map (its colours), managers' bots and filler bots. */
  protected readonly field = computed<FieldBot[]>(() => {
    const t = this.tournament();
    const b = this.brawl();
    const entrants = t.projection?.entrants ?? {};
    const order = t.projection?.bracketDefinition?.slots ?? Object.keys(entrants);
    const players = new Set(b.players);
    const ai = new Set(b.ai);
    return order.flatMap((id, i) => {
      const e = entrants[id];
      if (!e) return [];
      const kind = players.has(id) ? 'player' : ai.has(id) ? 'ai' : 'filler';
      const bot = e.kind === 'bot' ? e.bot.name : e.displayName;
      return [
        {
          id,
          name: bot,
          team: kind === 'filler' ? null : e.displayName,
          kind,
          color: brawlColor(i),
          mine: id === this.myEntrantId(),
        },
      ];
    });
  });

  private readonly colors = computed(
    () => new Map(this.field().map((f) => [f.id, f.kind === 'filler' ? 'var(--muted)' : f.color])),
  );

  protected colorOf(id: string): string {
    return this.colors().get(id) ?? 'var(--muted)';
  }

  protected readonly ring = computed<RingBot[]>(() => {
    const places = this.brawl().places;
    if (places)
      return places.map((p) => ({
        label: p.name,
        filler: !p.userId,
        out: p.place > 3,
        mine: p.entrantId === this.myEntrantId(),
      }));
    return this.field().map((f) => ({
      label: f.name,
      filler: f.kind === 'filler',
      mine: f.mine,
    }));
  });

  protected readonly podium = computed(() => {
    const p = this.brawl().places ?? [];
    return [p[1], p[0], p[2]].filter((x) => !!x);
  });

  protected readonly left = computed(() =>
    countdown(Date.parse(this.brawl().scheduledAt) - this.now(), this.i18n.t('udt.brawl.day')),
  );

  protected readonly startText = computed(() =>
    this.i18n.t('udt.brawl.startLocked', {
      when: this.i18n.when(this.brawl().scheduledAt, 'dayTime'),
    }),
  );
}
