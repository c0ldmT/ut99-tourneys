import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { gameState, isMine, openMatchday } from '../core/league-page';
import type { LeagueGame, LeagueView, MyMatch } from '../core/types';
import { type Choice, Segment, Tabs } from './choice';
import { LeagueGameRow } from './league-game-row';
import { MatchTile, type TileTournament } from './match-tile';
import { UdtClub } from './udt-club';

/** A played league game with the pause before the next (as GAME_MINUTES of the API). */
const GAME_MS = 4 * 60_000;

type Mode = 'day' | 'mine';

/** A league game as the tournament a match tile shows. */
export function leagueTile(g: LeagueGame, season: number): TileTournament {
  const other = g.home.me ? g.away.name : g.home.name;
  return {
    id: g.tournament!.id,
    name: '',
    format: 'fixtures',
    kind: 'udt',
    league: {
      season,
      kind: g.kind,
      day: g.day,
      matchday: g.kind === 'league' ? g.matchday : null,
      home: g.home.name,
      away: g.away.name,
      mine: isMine(g),
    },
    ...(isMine(g) ? { myMatch: { opponent: other } as MyMatch } : {}),
  };
}

/**
 * The league's matchdays (decision 439): one page for what "matchday" and "fixtures" were. A row
 * of matchdays opens any of them; a matchday is a list by tier, and while its evening runs three
 * parts - on the server now (the tiles of the start page), next, results - with the table of the
 * viewer's tier beside it. Games without a human are in the same list, marked "simulated". "My
 * games" lists the own club's season with the map choice of the home games.
 */
@Component({
  selector: 'lg-games',
  imports: [RouterLink, TPipe, Segment, Tabs, LeagueGameRow, MatchTile, UdtClub],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    @if (v.myClub) {
      <div class="lg-ctl">
        <na-segment [options]="modes" [(value)]="mode" label="league.games.show" />
      </div>
    }
    @if (mode() === 'mine' && v.myClub) {
      <section class="card lg-list" [attr.aria-label]="'league.games.mine' | t">
        <div class="lg-gh">
          {{ tierName(v.myClub.tier ?? 0) }}
          <span class="n">{{ 'league.nGames' | t: { n: mine().length } }}</span>
        </div>
        @for (g of mine(); track g.id) {
          <lg-game-row
            [game]="g"
            [plain]="true"
            [label]="gameLabel(g)"
            [when]="day(g.day)"
            [pool]="v.mapPool ?? null"
            (pick)="pickMap(g, $event)"
          />
        }
      </section>
    } @else {
      <div class="lg-mdbar">
        <span class="kpi">{{ 'league.view.day' | t }}</span>
        <na-tabs
          class="lg-mds"
          [options]="mdOptions()"
          [value]="md()"
          (valueChange)="picked.set($event)"
          label="league.view.day"
        />
        <a class="lg-mdlink" routerLink="/udt/league/final">{{ 'league.view.final' | t }} →</a>
      </div>
      <div class="lg-dayh">
        <h2 class="disp">{{ 'league.matchday' | t: { n: md() } }}</h2>
        @if (liveNow()) {
          <span class="badge running">{{ 'list.liveNow' | t }}</span>
        } @else if (allPlayed()) {
          <span class="badge finished">{{ 'league.st.played' | t }}</span>
        } @else if (today()) {
          <span class="badge seeded">{{ 'when.today' | t }}</span>
        }
        <span class="d">{{ dayWhen() }}</span>
      </div>
      <div class="lg-cols" [class.side]="current()">
        <div class="lg-stack">
          @if (liveNow()) {
            @if (tiles().length) {
              <section [attr.aria-labelledby]="'lg-now'">
                <div class="lg-sech">
                  <h3 id="lg-now">{{ 'league.sec.live' | t }}</h3>
                  <span class="n">{{ tiles().length }}</span>
                </div>
                <div class="lg-tiles">
                  @for (g of tiles(); track g.id) {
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
            @if (waiting().length) {
              <section aria-labelledby="lg-next">
                <div class="lg-sech">
                  <h3 id="lg-next">{{ 'league.sec.next' | t }}</h3>
                  <span class="n">{{ waiting().length }}</span>
                </div>
                <div class="card lg-list">
                  @for (g of waiting(); track g.id) {
                    <lg-game-row [game]="g" [when]="approx(g)" [tier]="tierShort(g.tier)" />
                  }
                </div>
              </section>
            }
            @if (results().length) {
              <section aria-labelledby="lg-res">
                <div class="lg-sech">
                  <h3 id="lg-res">{{ 'league.sec.results' | t }}</h3>
                  <span class="n">{{ results().length }}</span>
                </div>
                <div class="card lg-list">
                  @for (g of results(); track g.id) {
                    <lg-game-row
                      [game]="g"
                      [when]="time(g.scheduledAt)"
                      [tier]="tierShort(g.tier)"
                    />
                  }
                </div>
              </section>
            }
          } @else {
            <section class="card lg-list" [attr.aria-label]="'league.matchday' | t: { n: md() }">
              @for (grp of byTier(); track grp.tier) {
                <div class="lg-gh">
                  {{ tierName(grp.tier) }}
                  <span class="n">{{ 'league.nGames' | t: { n: grp.games.length } }}</span>
                </div>
                @for (g of grp.games; track g.id) {
                  <lg-game-row [game]="g" [when]="time(g.scheduledAt)" />
                }
              }
            </section>
          }
        </div>
        @if (current()) {
          <aside class="lg-card" aria-labelledby="lg-side">
            <div class="lg-sech">
              <h3 id="lg-side">{{ (liveNow() ? 'league.liveTable' : 'league.view.table') | t }}</h3>
              <a class="go" routerLink="/udt/league">{{ tierName(sideTier()) }} →</a>
            </div>
            <ol class="lg-live">
              @for (r of sideRows(); track r.club) {
                <li
                  [class.me]="r.me"
                  [class.lg-gap]="$index > 0 && r.place > sideRows()[$index - 1]!.place + 1"
                >
                  <span class="pl">{{ r.place }}</span>
                  <span
                    class="mv"
                    role="img"
                    [class.lg-up]="r.move > 0"
                    [class.lg-down]="r.move < 0"
                    [attr.aria-label]="
                      (r.move > 0
                        ? 'league.moveUp'
                        : r.move < 0
                          ? 'league.moveDown'
                          : 'league.moveSame'
                      ) | t
                    "
                    >{{ r.move > 0 ? '▲' : r.move < 0 ? '▼' : '–' }}</span
                  >
                  <span class="nm"><udt-club [club]="r" /></span>
                  <b>{{ r.points }}</b>
                </li>
              }
            </ol>
          </aside>
        }
      </div>
    }
  `,
})
export class LeagueGames {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  readonly view = input.required<LeagueView>();
  /** A map picked: the league's view with it. */
  readonly changed = output<LeagueView>();

  protected readonly isMine = isMine;
  protected readonly mode = signal<Mode>('day');
  protected readonly modes: Choice<Mode>[] = [
    { value: 'day', label: 'league.view.day' },
    { value: 'mine', label: 'league.games.mine' },
  ];
  /** The matchday the viewer picked (else the one the evening is on). */
  protected readonly picked = signal<number | null>(null);
  protected readonly md = computed(() => this.picked() ?? openMatchday(this.view()));

  private readonly league = computed(() =>
    (this.view().fixtures ?? []).filter((f) => f.kind === 'league'),
  );
  private readonly games = computed(() =>
    this.league()
      .filter((f) => f.matchday === this.md())
      .sort((a, b) => Number(isMine(b)) - Number(isMine(a)) || a.tier - b.tier),
  );

  protected readonly mdOptions = computed<Choice<number>[]>(() => {
    const live = new Set(
      this.league()
        .filter((f) => gameState(f) === 'live')
        .map((f) => f.matchday),
    );
    return Array.from({ length: this.view().run?.matchdays ?? 0 }, (_, i) => ({
      value: i + 1,
      text: String(i + 1),
      live: live.has(i + 1),
    }));
  });

  protected readonly liveNow = computed(() => this.games().some((g) => gameState(g) === 'live'));
  protected readonly allPlayed = computed(
    () => this.games().length > 0 && this.games().every((g) => !!g.winner),
  );
  protected readonly today = computed(() => this.games()[0]?.day === this.view().today);
  /** The matchday of the evening that is on or comes next: the table stands beside it. */
  protected readonly current = computed(() => (this.view().matchdays ?? []).includes(this.md()));

  protected readonly dayWhen = computed(() => {
    const first = [...this.games()].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))[0];
    return first ? this.i18n.when(first.scheduledAt, 'relShort') : '';
  });

  /** On the server with a score: the tiles. */
  protected readonly tiles = computed(() =>
    this.games().filter((g) => gameState(g) === 'live' && !!g.live),
  );
  /** Still to come this evening (a game in its check-in is next). */
  protected readonly waiting = computed(() =>
    this.games()
      .filter((g) => !g.winner && !(gameState(g) === 'live' && g.live))
      .sort((a, b) => Number(gameState(b) === 'live') - Number(gameState(a) === 'live')),
  );
  protected readonly results = computed(() => this.games().filter((g) => !!g.winner));

  protected readonly byTier = computed(() => {
    const tiers = [...new Set(this.games().map((g) => g.tier))].sort((a, b) => a - b);
    return tiers.map((tier) => ({ tier, games: this.games().filter((g) => g.tier === tier) }));
  });

  /** The viewer's games of the season, the finals included. */
  protected readonly mine = computed(() =>
    (this.view().fixtures ?? [])
      .filter(isMine)
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt)),
  );

  protected readonly sideTier = computed(() => this.view().myClub?.tier ?? 0);
  /** The top six and the viewer's club with its neighbours. */
  protected readonly sideRows = computed(() => {
    const rows = this.view().tables?.find((x) => x.tier === this.sideTier())?.rows ?? [];
    const me = rows.findIndex((r) => r.me);
    return rows.filter((_, i) => i < 6 || (me >= 6 && Math.abs(i - me) <= 1));
  });

  protected tierName(t: number): string {
    return t === 0 ? 'Pro Series' : this.i18n.t('league.division', { n: t });
  }

  protected tierShort(t: number): string {
    return t === 0 ? 'Pro' : `Div ${t}`;
  }

  protected time(iso: string): string {
    return this.i18n.when(iso, 'time');
  }

  protected day(day: string): string {
    return this.i18n.whenDay(day, 'day');
  }

  protected gameLabel(g: LeagueGame): string {
    return g.kind === 'league'
      ? this.i18n.t('league.matchday', { n: g.matchday })
      : this.i18n.t(`league.kind.${g.kind}`);
  }

  /** The games run one after another on the free servers: about a game's time per game before. */
  protected approx(g: LeagueGame): string {
    if (gameState(g) === 'live' || !g.real) return this.time(g.scheduledAt);
    const e = this.view().evening;
    const queue = this.games().filter((x) => x.real && !x.winner && gameState(x) !== 'live');
    const at = e
      ? new Date(Date.parse(e.slot) + (queue.indexOf(g) + 1) * GAME_MS).toISOString()
      : g.scheduledAt;
    return `${this.i18n.t('league.approx')} ${this.time(at)}`;
  }

  protected tileOf(g: LeagueGame): TileTournament {
    return leagueTile(g, this.view().season);
  }

  protected async pickMap(g: LeagueGame, map: string): Promise<void> {
    if (!map) return;
    try {
      this.changed.emit(await this.api.udtLeagueMap(g.id, map));
    } catch {
      // Refused: the toast says why, the next load shows the saved map.
    }
  }
}
