import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n';
import type { LivePlayer, MatchPlayerView, MatchSideView } from '../core/types';

interface Row {
  id: string;
  name: string;
  tag: string;
  /** A filler bot (not a manager's). */
  filler: boolean;
  color: string;
  value: number;
  /** 0..100 of the bar. */
  pct: number;
  kills: number;
  deaths: number;
  out: number | null;
  alive: boolean;
  place: number;
}

/**
 * Neuro Brawl's live stage (decision 399): the band with the clock, who is still in (last man
 * standing) or the leader's kills against the limit (deathmatch), and the standing of every bot
 * of the free for all - lives or kills as bars in each bot's colour, the ones out with their
 * place; after the game the podium and the final standing.
 */
@Component({
  selector: 'na-brawl-live',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="band">
      <div class="head">
        <div>
          <div class="kick">
            @if (live()) {
              <span class="dot" aria-hidden="true"></span> LIVE ·
            }
            {{ 'udt.brawl.mode.' + mode() | t }}
            @if (map()) {
              · {{ map() }}
            }
          </div>
          <a class="name" routerLink="/udt/brawl">Neuro Brawl</a>
        </div>
        <div class="stats">
          @if (clock()) {
            <div class="stat">
              <b class="mono">{{ clock() }}</b
              ><span>{{ 'udt.brawl.target' | t: { n: target() } }}</span>
            </div>
          }
          @if (!done()) {
            <div class="stat">
              @if (mode() === 'lms') {
                <b class="mono">{{ aliveCount() }} / {{ rows().length }}</b
                ><span>{{ 'udt.brawl.stillIn' | t }}</span>
              } @else {
                <b class="mono">{{ rows()[0]?.kills ?? 0 }} / {{ limit() }}</b
                ><span>{{ 'udt.brawl.leaderKills' | t }}</span>
              }
            </div>
          }
          @if (rows()[0]; as lead) {
            <div class="stat">
              <b [style.color]="lead.color">{{ lead.name }}</b
              ><span>{{ (done() ? 'udt.brawl.won' : 'udt.brawl.leads') | t }}</span>
            </div>
          }
        </div>
      </div>
      @if (done() && podium().length) {
        <div class="podium">
          @for (p of podium(); track p.id) {
            <div class="pd" [class]="'p' + p.place">
              <span class="pl">{{ p.place }}.</span>
              <b [style.color]="p.color">{{ p.name }}</b>
              <span class="small">{{ p.filler ? ('udt.brawl.filler' | t) : p.tag }}</span>
            </div>
          }
        </div>
      }
      <ol class="rank" [attr.aria-label]="'udt.brawl.standing' | t">
        @for (r of rows(); track r.id; let i = $index) {
          <li [class.out]="!!r.out || !r.alive" [class.lead]="i === 0">
            <span class="pos mono">{{ r.out ?? r.place }}.</span>
            <i [style.background]="r.color"></i>
            <span class="who"
              ><b>{{ r.name }}</b>
              @if (r.tag) {
                <span class="small">{{ r.tag }}</span>
              }
            </span>
            <span class="bar"
              ><span [style.width.%]="r.pct" [style.background]="r.color"></span
            ></span>
            <span class="v mono">{{ r.out ? ('udt.brawl.outShort' | t) : r.value }}</span>
          </li>
        }
      </ol>
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin: 12px 0;
    }
    .band {
      padding: 16px 18px;
      border: 1px solid color-mix(in srgb, var(--brawl) 40%, transparent);
      border-radius: var(--radius-lg);
      background:
        radial-gradient(
          70% 90% at 100% 0%,
          color-mix(in srgb, var(--brawl) 12%, transparent),
          transparent 60%
        ),
        radial-gradient(
          60% 80% at 0% 0%,
          color-mix(in srgb, var(--udt) 14%, transparent),
          transparent 60%
        ),
        var(--panel);
    }
    .head {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-end;
      justify-content: space-between;
      gap: 12px 24px;
      margin-bottom: 14px;
    }
    .kick {
      display: flex;
      align-items: center;
      gap: 6px;
      color: var(--brawl);
      font-weight: 700;
      font-size: var(--fs-sm);
    }
    .dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--brawl);
      animation: blink 1.6s ease-in-out infinite;
    }
    @keyframes blink {
      50% {
        opacity: 0.3;
      }
    }
    .name {
      display: block;
      font:
        italic 800 clamp(2.2rem, 5vw, 3.8rem) / 1 'Barlow Condensed',
        sans-serif;
      text-transform: uppercase;
      text-decoration: none;
      background: linear-gradient(100deg, var(--text) 30%, var(--brawl));
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }
    .stats {
      display: flex;
      flex-wrap: wrap;
      gap: 12px 26px;
    }
    .stat {
      display: grid;
    }
    .stat b {
      font-size: var(--fs-2xl);
      color: var(--brawl);
    }
    .stat span {
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .rank {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 380px), 1fr));
      gap: 4px 14px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    li {
      display: grid;
      grid-template-columns: 30px 12px minmax(0, 1fr) minmax(60px, 34%) 44px;
      gap: 8px;
      align-items: center;
      padding: 6px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    li.lead {
      box-shadow: inset 0 0 0 1px var(--brawl);
    }
    li.out {
      opacity: 0.45;
    }
    li i {
      width: 12px;
      height: 12px;
      border-radius: 50%;
    }
    .pos {
      color: var(--muted);
      font-size: var(--fs-xs);
      text-align: right;
    }
    .who {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .who .small {
      margin-left: 6px;
      color: var(--muted);
    }
    .bar {
      height: 8px;
      border-radius: var(--radius-pill);
      background: var(--well);
      overflow: hidden;
    }
    .bar span {
      display: block;
      height: 100%;
      border-radius: var(--radius-pill);
      transition: width 0.6s ease;
    }
    .v {
      font-weight: 700;
      text-align: right;
    }
    .podium {
      display: grid;
      grid-template-columns: 1fr 1.2fr 1fr;
      gap: 10px;
      align-items: end;
      max-width: 620px;
      margin: 0 auto 16px;
    }
    .pd {
      display: grid;
      place-items: center;
      gap: 2px;
      padding: 12px 8px;
      border-radius: var(--radius) var(--radius) 0 0;
      background: var(--panel-2);
      text-align: center;
    }
    .pd.p1 {
      min-height: 150px;
      box-shadow: inset 0 2px 0 var(--brawl);
    }
    .pd.p2 {
      min-height: 120px;
    }
    .pd.p3 {
      min-height: 96px;
    }
    .pl {
      font:
        italic 800 var(--fs-4xl) 'Barlow Condensed',
        sans-serif;
      color: var(--brawl);
    }
    @media (max-width: 520px) {
      li {
        grid-template-columns: 26px 10px minmax(0, 1fr) 54px 36px;
      }
    }
  `,
})
export class BrawlLive {
  readonly field = input<readonly MatchSideView[]>([]);
  readonly palette = input<ReadonlyMap<string, string> | null>(null);
  readonly mode = input<'dm' | 'lms'>('dm');
  /** Lives per bot (last man standing) or the frag limit (deathmatch). */
  readonly limit = input(0);
  readonly target = input(40);
  readonly map = input<string | null>(null);
  readonly live = input(false);
  readonly clock = input<string | null>(null);
  readonly players = input<readonly LivePlayer[] | null>(null);
  /** After the game: every entrant in order, the scores and the statistics. */
  readonly ranking = input<readonly string[] | null>(null);
  readonly scores = input<Partial<Record<string, number>> | null>(null);
  readonly stats = input<readonly MatchPlayerView[]>([]);

  protected readonly done = computed(() => !!this.ranking()?.length);

  protected readonly rows = computed<Row[]>(() => {
    const lms = this.mode() === 'lms';
    const limit = Math.max(1, this.limit());
    const pal = this.palette();
    const final = this.ranking();
    const live = new Map((this.players() ?? []).map((p) => [p.side ?? '', p]));
    const stat = new Map(this.stats().map((p) => [p.entrantId ?? '', p]));
    const rows = this.field().map((e): Row => {
      const p = live.get(e.id);
      const s = stat.get(e.id);
      const kills = p?.kills ?? s?.kills ?? 0;
      const deaths = p?.deaths ?? s?.deaths ?? 0;
      const out = p?.out ?? null;
      const value = final
        ? (this.scores()?.[e.id] ?? (lms ? 0 : kills))
        : lms
          ? out
            ? 0
            : Math.max(0, limit - deaths)
          : kills;
      return {
        id: e.id,
        name: e.bots[0]?.name ?? e.name,
        tag: e.tag ?? '',
        filler: !e.id.startsWith('udt-'),
        color: pal?.get(e.id) ?? 'var(--accent)',
        value,
        pct: Math.min(100, Math.round((value / limit) * 100)),
        kills,
        deaths,
        out,
        alive: final ? true : (p?.alive ?? true) || !lms,
        place: 0,
      };
    });
    if (final) {
      const at = new Map(final.map((id, i) => [id, i]));
      rows.sort((a, b) => (at.get(a.id) ?? 99) - (at.get(b.id) ?? 99));
      rows.forEach((r, i) => {
        r.place = i + 1;
        r.out = null;
        r.alive = true;
      });
      return rows;
    }
    rows.sort((a, b) =>
      lms
        ? (a.out ? 1 : 0) - (b.out ? 1 : 0) || (a.out && b.out ? a.out - b.out : b.value - a.value)
        : b.kills - a.kills || a.deaths - b.deaths,
    );
    // places: the ones in by their order, the ones out keep theirs
    rows.forEach((r, i) => (r.place = i + 1));
    return rows;
  });

  protected readonly aliveCount = computed(() => this.rows().filter((r) => !r.out).length);

  protected readonly podium = computed(() => {
    const r = this.rows();
    return [r[1], r[0], r[2]].filter((x): x is Row => !!x);
  });
}
