import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  type OnDestroy,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { type Choice, Segment } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import { Guide, Guides } from '../components/guide';
import { LeagueFinal, type LeagueChampion } from '../components/league-final';
import { LeagueGames, leagueTile } from '../components/league-games';
import { MatchTile, type TileTournament } from '../components/match-tile';
import { TournamentForYou } from '../components/tournament-for-you';
import { UdtClub } from '../components/udt-club';
import { UdtClubMark } from '../components/udt-club-mark';
import { UdtCrestMark } from '../components/udt-crest';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import {
  gameState,
  isMine,
  leagueFinale,
  leagueForYou,
  leagueZone,
  moneyBands,
  playedMatchday,
  type LeagueZone,
} from '../core/league-page';
import { Loading } from '../core/loading';
import { NeuroPipe } from '../core/neuro';
import type { LeagueGame, LeagueRow, LeagueView } from '../core/types';
import { UdtNav } from '../core/udt';

const VIEWS = ['table', 'games', 'final'] as const;
type LeagueTab = (typeof VIEWS)[number];

/** Tiles of the evening on the table page; the rest is one click away. */
const TILES_MAX = 3;

/**
 * The Dream Team league (decision 439): three pages with one head - the table, the matchdays
 * and the season finale. The head has the season as a choice (an earlier season opens the same
 * three pages with how it ended; that was the history page) and the dates as facts. Below it
 * what concerns the viewer as one strip, then on the table page the games on the server now as
 * the tiles of the start page and the table of every tier over the whole width: zones, form,
 * who runs each club, and during the evening who climbs and who plays.
 */
@Component({
  selector: 'app-udt-league',
  imports: [
    Guide,
    Segment,
    TPipe,
    NeuroPipe,
    RouterLink,
    UdtNav,
    UdtCrestMark,
    UdtClub,
    UdtClubMark,
    EmptyState,
    TournamentForYou,
    MatchTile,
    LeagueGames,
    LeagueFinal,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'lg-page' },
  template: `
    <udt-nav (changed)="load()" />
    @if (view(); as v) {
      <div class="udt-head lg-head">
        <div>
          <div class="kpi udt-kick lg-kick">
            {{ 'udt.nav.league' | t }}
            <span class="sep" aria-hidden="true">›</span>
            @if (seasonOptions().length > 1) {
              <select
                [attr.aria-label]="'season.scope' | t"
                (change)="pickSeason(+$any($event.target).value)"
              >
                @for (s of seasonOptions(); track s) {
                  <option [value]="s" [selected]="s === v.season">
                    {{ 'season.label' | t: { n: s } }}
                    @if (s === current()) {
                      ({{ 'season.running' | t }})
                    }
                  </option>
                }
              </select>
            } @else {
              {{ 'season.label' | t: { n: v.season } }}
            }
          </div>
          <h1 class="disp">
            {{ title() | t }}
            @if (v.run; as run) {
              @if (liveNow()) {
                <span class="badge running">{{ 'league.st.evening' | t }}</span>
              } @else if (run.status === 'done') {
                <span class="badge finished">{{ 'league.st.over' | t }}</span>
              }
              @if (run.test) {
                <span class="badge">{{ 'league.test' | t }}</span>
              }
            }
          </h1>
          @if (v.run) {
            <dl class="udt-facts">
              @for (f of facts(); track f.k) {
                <div [class.opt]="f.opt">
                  <dt>{{ f.k | t }}</dt>
                  <dd>{{ f.v }}</dd>
                </div>
              }
            </dl>
          }
        </div>
        <na-guide page="league" />
      </div>

      @if (!v.run) {
        <na-empty [text]="(v.enabled ? 'league.none.on' : 'league.none.off') | t" />
      } @else {
        @if (forYou(); as fy) {
          <na-tournament-for-you [view]="fy.strip">
            @if (fy.row; as r) {
              <dl class="lg-fy">
                <div>
                  <dt>{{ 'league.fy.place' | t }}</dt>
                  <dd>{{ 'league.fy.placeOf' | t: { p: r.place, n: v.run.size } }}</dd>
                </div>
                @if (fy.zone) {
                  <div>
                    <dt>{{ 'league.fy.zone' | t }}</dt>
                    <dd>
                      <i [class]="'lg-zdot lg-z-' + fy.zone"></i
                      >{{ 'league.zoneShort.' + fy.zone | t }}
                    </dd>
                  </div>
                }
                @if (r.form.length) {
                  <div>
                    <dt>{{ 'league.col.form' | t }}</dt>
                    <dd>
                      <span class="lg-form">
                        @for (m of r.form; track $index) {
                          <span [class]="'f-' + m">{{ 'league.formShort.' + m | t }}</span>
                        }
                      </span>
                    </dd>
                  </div>
                }
              </dl>
            }
          </na-tournament-for-you>
        }

        @switch (tab()) {
          @case ('games') {
            <lg-games [view]="v" (changed)="view.set($event)" />
          }
          @case ('final') {
            <lg-final [view]="v" [history]="champions()" (season)="pickSeason($event)" />
          }
          @default {
            @if (liveGames().length) {
              <!-- The evening as on the start page: one tile per game on the server. -->
              <section class="lg-evening" aria-labelledby="lg-ev">
                <div class="lg-sech">
                  <span class="badge running">{{ 'list.liveNow' | t }}</span>
                  <h3 id="lg-ev">{{ 'league.sec.evening' | t }}</h3>
                  <a class="go" routerLink="/udt/league/games">{{ 'league.sec.all' | t }} →</a>
                </div>
                <div class="lg-tiles top">
                  @for (g of liveTiles(); track g.id) {
                    <na-match-tile
                      [t]="tileOf(g)"
                      [now]="g.live!"
                      [mine]="isMine(g)"
                      [lead]="tierName(g.tier)"
                    />
                  }
                </div>
              </section>
            }
            <section class="lg-card lg-main" [attr.aria-label]="'league.view.table' | t">
              <div class="lg-bar">
                <na-segment [options]="tierOptions()" [(value)]="tier" label="league.tiers" />
                @if (liveNow()) {
                  <span class="badge running lg-note">{{ 'league.liveTable' | t }}</span>
                } @else if (v.run.status === 'done') {
                  <span class="muted small lg-note">{{ 'league.st.final' | t }}</span>
                }
              </div>
              <div class="lg-scroll">
                <table class="lg-table">
                  <thead>
                    <tr>
                      <th scope="col" class="l">#</th>
                      <th scope="col" class="l">{{ 'league.col.team' | t }}</th>
                      <th scope="col">{{ 'league.col.played' | t }}</th>
                      <th scope="col" class="opt" [title]="'league.col.wonT' | t">
                        {{ 'league.col.won' | t }}
                      </th>
                      <th scope="col" class="opt" [title]="'league.col.wonOtT' | t">
                        {{ 'league.col.wonOt' | t }}
                      </th>
                      <th scope="col" class="opt" [title]="'league.col.lostOtT' | t">
                        {{ 'league.col.lostOt' | t }}
                      </th>
                      <th scope="col" class="opt">{{ 'league.col.lost' | t }}</th>
                      <th scope="col" class="ph" [title]="'league.col.recordT' | t">
                        {{ 'league.col.record' | t }}
                      </th>
                      <th scope="col" class="opt">{{ 'league.col.frags' | t }}</th>
                      <th scope="col">{{ 'league.col.diff' | t }}</th>
                      <th scope="col">{{ 'league.col.points' | t }}</th>
                      <th scope="col" class="l opt">{{ 'league.col.form' | t }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of rows(); track r.club) {
                      @let z = zone(r.place);
                      <tr [class]="'lg-z-' + (z || 'none')" [class.me]="r.me">
                        <td class="l pl">
                          {{ r.place
                          }}<span
                            class="lg-mv"
                            role="img"
                            [class.up]="r.move > 0"
                            [class.down]="r.move < 0"
                            [attr.aria-label]="
                              r.move
                                ? ((r.move > 0 ? 'league.moveUp' : 'league.moveDown') | t)
                                : null
                            "
                            >{{ r.move > 0 ? '▲' : r.move < 0 ? '▼' : '' }}</span
                          >
                        </td>
                        <td class="l">
                          <span class="lg-team">
                            @if (r.crest; as c) {
                              <udt-crest class="opt" [crest]="c" [tag]="r.tag" [size]="22" />
                            } @else {
                              <span class="lg-tag opt" [class.me]="r.me">{{
                                shortTag(r.tag)
                              }}</span>
                            }
                            <span class="nm"><udt-club [club]="r" /></span>
                            <udt-club-mark [club]="r" />
                            @if (playing().has(r.club)) {
                              <span class="lg-play">{{ 'league.st.plays' | t }}</span>
                            }
                            <span class="lg-sub">
                              <span class="lg-form">
                                @for (f of r.form; track $index) {
                                  <span [class]="'f-' + f">{{ 'league.formShort.' + f | t }}</span>
                                }
                              </span>
                            </span>
                          </span>
                        </td>
                        <td class="lg-dim">{{ r.played }}</td>
                        <td class="opt">{{ r.won }}</td>
                        <td class="lg-dim opt">{{ r.wonOt }}</td>
                        <td class="lg-dim opt">{{ r.lostOt }}</td>
                        <td class="opt">{{ r.lost }}</td>
                        <td class="ph mono lg-dim">
                          {{ r.won + r.wonOt }}–{{ r.lost + r.lostOt }}
                        </td>
                        <td class="mono lg-dim opt">{{ r.fragsFor }}:{{ r.fragsAgainst }}</td>
                        <td class="mono" [class.lg-up]="diff(r) >= 0" [class.lg-down]="diff(r) < 0">
                          {{ diff(r) > 0 ? '+' : '' }}{{ diff(r) }}
                        </td>
                        <td class="pts">{{ r.points }}</td>
                        <td class="l opt">
                          <span class="lg-form">
                            @for (f of r.form; track $index) {
                              <span [class]="'f-' + f" [title]="'league.form.' + f | t">{{
                                'league.formShort.' + f | t
                              }}</span>
                            }
                          </span>
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
              <div class="lg-legend small">
                @for (z of legend(); track z.zone) {
                  <span><i [class]="'lg-z-' + z.zone"></i>{{ z.text }}</span>
                }
              </div>
              <!-- Who runs a club: the answer to "AI manager" against "AI" (decision 438). -->
              <div class="lg-who">
                <div>
                  <span class="lg-chip who">{{ 'league.manager' | t }}</span>
                  <span>{{ 'league.who.human' | t }}</span>
                </div>
                <div>
                  <span class="lg-chip ai">{{ 'league.aiManager' | t }}</span>
                  <span>{{ 'league.who.ai' | t }}</span>
                </div>
                <div>
                  <span class="lg-chip fill">{{ 'league.fill' | t }}</span>
                  <span
                    >{{ 'league.who.fill' | t }}
                    @if (joinUntil(); as n) {
                      {{ 'league.who.fillJoin' | t: { n } }}
                    }
                  </span>
                </div>
                <button type="button" class="link small" (click)="guides.open('league', 'who')">
                  {{ 'league.who.more' | t }} →
                </button>
              </div>
              @if (money().length) {
                <dl class="lg-money">
                  <dt>{{ 'league.money' | t }}</dt>
                  @for (b of money(); track b.from) {
                    <dd>
                      {{ 'league.moneyBand' | t: { from: b.from, to: b.to } }}
                      <b>{{ b.amount | neuro }}</b>
                    </dd>
                  }
                </dl>
              }
            </section>
          }
        }
      }
    }
  `,
})
export class UdtLeaguePage implements OnDestroy {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly loading = inject(Loading);
  private readonly route = inject(ActivatedRoute);
  protected readonly guides = inject(Guides);
  protected readonly isMine = isMine;
  protected readonly view = signal<LeagueView | null>(null);
  protected readonly champions = signal<LeagueChampion[]>([]);
  protected readonly tier = signal(0);
  /** The season picked in the head (null: the running one). */
  private readonly season = signal<number | null>(null);
  /** The running season (the first answer, without a choice). */
  protected readonly current = signal<number | null>(null);
  protected readonly tierOptions = computed<Choice<number>[]>(() =>
    (this.view()?.tables ?? []).map((tb) => ({ value: tb.tier, text: this.tierName(tb.tier) })),
  );
  private readonly param = toSignal(this.route.paramMap.pipe(map((p) => p.get('view'))), {
    initialValue: this.route.snapshot.paramMap.get('view'),
  });
  protected readonly tab = computed<LeagueTab>(() => {
    const v = this.param();
    return (VIEWS as readonly string[]).includes(v ?? '') ? (v as LeagueTab) : 'table';
  });
  protected readonly title = computed(
    () =>
      ({ table: 'league.title', games: 'league.view.games', final: 'league.view.final' })[
        this.tab()
      ],
  );
  private timer?: ReturnType<typeof setInterval>;
  /** The website's clock minus the browser's (test mode shifts it). */
  private offset = 0;
  /** The website's time, renewed with the refresh timer. */
  private readonly now = signal(Date.now());

  constructor() {
    void this.load(true);
    // During the league evening the tiles and the tables follow (quiet, in the background).
    this.timer = setInterval(() => {
      this.now.set(Date.now() + this.offset);
      if (this.evening()) this.loading.background(() => void this.load(false, true));
    }, 20_000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async load(first = false, quiet = false) {
    try {
      const v = await this.api.udtLeague(this.season() ?? undefined, quiet);
      if (v.now) this.offset = Date.parse(v.now) - Date.now();
      this.now.set(Date.now() + this.offset);
      if (this.season() === null) this.current.set(v.season);
      this.view.set(v);
      if (first && v.myClub?.tier !== null && v.myClub?.tier !== undefined)
        this.tier.set(v.myClub.tier);
      if (first)
        this.champions.set(
          (await this.api.udtLeagueHistory()).flatMap((h) =>
            h.champion ? [{ season: h.season, name: h.champion.name }] : [],
          ),
        );
    } catch {
      // the toast shows the error
    }
  }

  /** Another season: the same pages with its tables, games and finale. */
  protected pickSeason(s: number): void {
    this.season.set(s === this.current() ? null : s);
    void this.load().then(() => this.tier.set(this.view()?.myClub?.tier ?? 0));
  }

  /** The seasons with a league, and the running one (it may have none yet). */
  protected readonly seasonOptions = computed(() => {
    const all = new Set(this.view()?.seasons ?? []);
    const cur = this.current();
    if (cur !== null) all.add(cur);
    return [...all].sort((a, b) => b - a);
  });

  protected readonly rows = computed<LeagueRow[]>(
    () => this.view()?.tables?.find((t) => t.tier === this.tier())?.rows ?? [],
  );
  private readonly size = computed(() => this.view()?.run?.size ?? 16);
  private readonly tiers = computed(() => this.view()?.run?.tiers ?? 1);

  protected zone(place: number): LeagueZone {
    return leagueZone(this.tier(), place, this.tiers(), this.size());
  }

  /** The legend under the table: its zones, a relegation zone with the places it meets. */
  protected readonly legend = computed(() => {
    const t = this.tier();
    const zones = [...new Set(this.rows().map((r) => this.zone(r.place)))].filter((z) => z);
    const meets = (z: LeagueZone) => {
      const tier = z === 'relup' ? t - 1 : t + 1;
      const want = z === 'relup' ? 'rel' : 'relup';
      const hit = (this.view()?.tables?.find((x) => x.tier === tier)?.rows ?? [])
        .filter((r) => leagueZone(tier, r.place, this.tiers(), this.size()) === want)
        .map((r) => r.place);
      return { tier: this.tierShort(tier), from: Math.min(...hit), to: Math.max(...hit) };
    };
    return zones.map((zone) => ({
      zone,
      text: this.i18n.t(
        `league.zone.${zone}`,
        zone === 'rel' || zone === 'relup' ? meets(zone) : {},
      ),
    }));
  });

  protected tierName(t: number): string {
    return t === 0 ? 'Pro Series' : this.i18n.t('league.division', { n: t });
  }

  protected tierShort(t: number): string {
    return t === 0 ? 'Pro' : `Div ${t}`;
  }

  protected shortTag(tag: string): string {
    return tag.replace(/[[\]]/g, '').slice(0, 3);
  }

  protected diff(r: LeagueRow): number {
    return r.fragsFor - r.fragsAgainst;
  }

  /**
   * The matchday until which a new team takes the place of a placeholder - never later than the
   * last matchday of this season, so a small league does not name a matchday it does not have.
   */
  protected readonly joinUntil = computed(() => {
    const v = this.view();
    const n = v?.rules?.joinUntil ?? 0;
    const total = v?.run?.matchdays ?? 0;
    return total > 0 ? Math.min(n, total) : n;
  });

  /** The dates of the season as facts of the head. */
  protected readonly facts = computed(() => {
    const v = this.view();
    const run = v?.run;
    if (!v || !run) return [];
    const day = (d: string) => this.i18n.whenDay(d, 'day');
    const out: { k: string; v: string; opt?: boolean }[] = [];
    const total = run.matchdays ?? 0;
    if (run.status === 'done') {
      out.push({ k: 'league.f.matchdays', v: String(total) });
      const champion = leagueFinale(v).champion;
      if (champion) out.push({ k: 'league.champion', v: champion.name });
    } else {
      out.push({
        k: 'league.f.played',
        v: this.i18n.t('league.f.of', { a: playedMatchday(v), n: total }),
      });
      // The evening that is on, else the kick-off of the next game still to play.
      const e = v.evening;
      const next = (v.fixtures ?? [])
        .filter((f) => !f.winner && f.status === 'scheduled')
        .map((f) => f.scheduledAt)
        .sort()[0];
      if (this.liveNow() && e)
        out.push({
          k: 'league.f.evening',
          v: this.i18n.t('league.f.since', { t: this.i18n.when(e.slot, 'time') }),
        });
      else if (next) out.push({ k: 'league.f.next', v: this.i18n.when(next, 'relShort') });
    }
    if (run.tiers > 1)
      out.push({ k: 'league.kind.relegation', v: day(run.plan.relegation), opt: true });
    out.push({ k: 'league.ff.title', v: day(run.plan.final), opt: true });
    return out;
  });

  /** A game of the evening is on the server. */
  protected readonly liveNow = computed(() =>
    (this.view()?.conference ?? []).some((g) => gameState(g) === 'live'),
  );

  /** The league evening is on: from a few minutes before its slot until an hour after it. */
  private readonly evening = computed(() => {
    const e = this.view()?.evening;
    const now = this.now();
    if (this.liveNow()) return true;
    return (
      !!e && now >= Date.parse(e.slot) - 10 * 60_000 && now <= Date.parse(e.until) + 60 * 60_000
    );
  });

  /** On the server with a score, the viewer's game first. */
  protected readonly liveGames = computed(() =>
    (this.view()?.conference ?? [])
      .filter((g) => gameState(g) === 'live' && !!g.live)
      .sort((a, b) => Number(isMine(b)) - Number(isMine(a))),
  );
  protected readonly liveTiles = computed(() => this.liveGames().slice(0, TILES_MAX));

  /** The clubs on the server now. */
  protected readonly playing = computed(
    () => new Set(this.liveGames().flatMap((g) => [g.home.id, g.away.id])),
  );

  protected readonly money = computed(() => {
    const v = this.view();
    return v ? moneyBands(v, this.tier()) : [];
  });

  protected readonly forYou = computed(() => {
    const v = this.view();
    if (!v) return null;
    // The finale tells the viewer's part itself while it is open.
    if (this.tab() === 'final' && v.run?.status !== 'done') return null;
    return leagueForYou(
      v,
      (k, p) => this.i18n.t(k, p),
      (iso) => this.i18n.when(iso, 'relShort'),
      this.tab(),
    );
  });

  protected tileOf(g: LeagueGame): TileTournament {
    return leagueTile(g, this.view()!.season);
  }
}
