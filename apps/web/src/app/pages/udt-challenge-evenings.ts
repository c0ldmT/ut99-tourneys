import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  type OnDestroy,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ChallengeRow } from '../components/challenge-row';
import { type Choice, Tabs } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import { Guide } from '../components/guide';
import { MatchTile } from '../components/match-tile';
import { Api } from '../core/api';
import {
  betsOpen,
  challengeState,
  challengeTile,
  eveningDates,
  eveningParts,
  formatTags,
  isMine,
} from '../core/challenge-page';
import { I18n, TPipe } from '../core/i18n';
import { Loading } from '../core/loading';
import { NeuroPipe, formatNeuro } from '../core/neuro';
import { raceTime } from '../core/race';
import type { UdtChallenge, UdtChallengeEvenings } from '../core/types';
import { UdtNav } from '../core/udt';

type Item = UdtChallengeEvenings['days'][number]['items'][number];

/**
 * The challenge evenings (decision 440; before: 338, every day as a card below the other): one
 * evening at a time, picked in a row of evenings like the league's matchdays (`/<day>`, today
 * first). An evening is its main fight as a large tile - a Monster Hunt showcase before the
 * highest stake - then what is on the server (the tiles of the start page), what comes next (rows
 * with the bets once the lineups are fixed) and the results with their scores.
 */
@Component({
  selector: 'app-udt-challenge-evenings',
  imports: [RouterLink, EmptyState, Guide, TPipe, NeuroPipe, UdtNav, Tabs, MatchTile, ChallengeRow],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ch-page' },
  template: `
    <udt-nav (changed)="load()" />
    @if (data(); as d) {
      <div class="udt-head ch-head">
        <div>
          <div class="kpi udt-kick">
            {{ 'udt.area.chall' | t }}
            @if (d.season) {
              <span class="sep" aria-hidden="true">›</span>
              {{ 'season.label' | t: { n: d.season } }}
            }
          </div>
          <h1 class="disp">
            {{ 'udt.ch.ev.title' | t }}
            @if (liveToday()) {
              <span class="badge running">{{ 'udt.ch.ev.running' | t }}</span>
            }
          </h1>
          <dl class="udt-facts">
            @if (d.window; as w) {
              <div>
                <dt>{{ 'udt.ch.f.window' | t }}</dt>
                <dd>{{ w.from }}–{{ w.to }}</dd>
              </div>
            }
            <div>
              <dt>{{ 'when.today' | t }}</dt>
              <dd>
                {{
                  todayItems().length
                    ? ('udt.ch.f.games' | t: { n: todayItems().length })
                    : ('udt.ch.f.none' | t)
                }}
              </dd>
            </div>
            @if (todayPot()) {
              <div class="opt">
                <dt>{{ 'udt.ch.f.pot' | t }}</dt>
                <dd>{{ todayPot() | neuro }}</dd>
              </div>
            }
            @if (d.servers) {
              <div class="opt">
                <dt>{{ 'udt.ch.f.servers' | t }}</dt>
                <dd>{{ 'udt.ch.f.atOnce' | t: { n: d.servers } }}</dd>
              </div>
            }
          </dl>
        </div>
        <a class="btn ch-go" routerLink="/udt/challenges" [queryParams]="{ new: 1 }">{{
          'udt.ch.challenge' | t
        }}</a>
        <na-guide page="challenges" />
      </div>

      <div class="lg-mdbar">
        <span class="kpi">{{ 'udt.ch.ev.evening' | t }}</span>
        <na-tabs
          class="lg-mds ch-days"
          [options]="dayOptions()"
          [value]="day()"
          (valueChange)="pick($event)"
          label="udt.ch.ev.evening"
        />
      </div>
      <div class="lg-dayh">
        <h2 class="disp">{{ dayTitle() }}</h2>
        @if (liveNow()) {
          <span class="badge running">{{ 'list.liveNow' | t }}</span>
        } @else if (items().length && allDone()) {
          <span class="badge finished">{{ 'udt.ch.st.played' | t }}</span>
        } @else if (day() === d.today) {
          <span class="badge seeded">{{ 'when.today' | t }}</span>
        }
        @if (items().length) {
          <span class="d">{{ 'udt.ch.f.games' | t: { n: items().length } }}</span>
        }
      </div>

      @if (!items().length) {
        <na-empty [text]="(day() === d.today ? 'udt.ch.ev.noneToday' : 'udt.ch.ev.noneDay') | t" />
      } @else {
        @let p = parts();
        @if (p.main; as m) {
          @let x = tile(m);
          <section
            class="ch-main"
            [class.mh]="m.mode === 'mh'"
            [attr.aria-label]="'udt.ch.ev.main' | t"
          >
            <na-match-tile
              [t]="x.t"
              [now]="x.now"
              [mine]="mine(m)"
              [soon]="x.soon"
              [result]="x.result"
              [kick]="mainKick(m)"
              [state]="stateText(m)"
              [tags]="mainTags(m)"
            />
          </section>
        }
        @if (p.live.length) {
          <section class="ch-sec" aria-labelledby="ch-e-live">
            <div class="lg-sech">
              <h3 id="ch-e-live">{{ 'league.sec.live' | t }}</h3>
              <span class="n">{{ p.live.length }}</span>
            </div>
            <div class="lg-tiles">
              @for (c of p.live; track c.id) {
                @let y = tile(c);
                <na-match-tile
                  [t]="y.t"
                  [now]="y.now"
                  [mine]="mine(c)"
                  [kick]="kick(c)"
                  [tags]="potTags(c)"
                />
              }
            </div>
          </section>
        }
        @if (p.next.length) {
          <section class="ch-sec" aria-labelledby="ch-e-next">
            <div class="lg-sech">
              <h3 id="ch-e-next">
                {{ (p.live.length || p.done.length ? 'league.sec.next' : 'udt.ch.ev.booked') | t }}
              </h3>
              <span class="n">{{ p.next.length }}</span>
            </div>
            <div class="card lg-list">
              @for (c of p.next; track c.id) {
                <ch-row [c]="c" [me]="me()" [when]="time(c)" money="pot" [hl]="mine(c)">
                  @if (mine(c)) {
                    <a
                      class="lg-bet mine"
                      [routerLink]="c.tournamentId ? ['/t', c.tournamentId] : ['/udt/challenges']"
                      >{{ 'league.yourGame' | t }}</a
                    >
                  } @else if (bets(c)) {
                    <a class="lg-bet" [routerLink]="['/t', c.tournamentId]">{{
                      'league.bet' | t
                    }}</a>
                  } @else if (c.tournamentId) {
                    <a class="lg-go" [routerLink]="['/t', c.tournamentId]"
                      >{{ 'udt.ch.toPage' | t }} →</a
                    >
                  }
                  @if (!c.tournamentId && c.lockAt) {
                    <span chTag class="lg-t sim">{{
                      'udt.ch.ev.betsFrom' | t: { when: timeOf(c.lockAt) }
                    }}</span>
                  }
                </ch-row>
              }
            </div>
          </section>
        }
        @if (p.done.length) {
          <section class="ch-sec" aria-labelledby="ch-e-done">
            <div class="lg-sech">
              <h3 id="ch-e-done">{{ 'league.sec.results' | t }}</h3>
              <span class="n">{{ p.done.length }}</span>
            </div>
            <div class="card lg-list">
              @for (c of p.done; track c.id) {
                <ch-row [c]="c" [me]="me()" [when]="time(c)" money="pot" [hl]="mine(c)">
                  @if (c.tournamentId) {
                    <a class="lg-go" [routerLink]="['/t', c.tournamentId]"
                      >{{ 'udt.ch.toMatch' | t }} →</a
                    >
                  }
                </ch-row>
              }
            </div>
          </section>
        }
      }
    }
  `,
})
export class UdtChallengeEveningsPage implements OnDestroy {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly loading = inject(Loading);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly data = signal<UdtChallengeEvenings | null>(null);
  private timer?: ReturnType<typeof setInterval>;

  private readonly tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
  private readonly param = toSignal(this.route.paramMap.pipe(map((p) => p.get('day'))), {
    initialValue: this.route.snapshot.paramMap.get('day'),
  });

  protected readonly me = computed(() => this.data()?.me ?? null);

  /** The evening shown: the one in the address, else today. */
  protected readonly day = computed(() => {
    const d = this.data();
    const want = this.param();
    if (!d) return '';
    return want && eveningDates(d).includes(want) ? want : d.today;
  });

  protected readonly dayOptions = computed<Choice<string>[]>(() => {
    const d = this.data();
    if (!d) return [];
    return eveningDates(d).map((date) => ({
      value: date,
      text: date === d.today ? this.tr('when.today') : this.i18n.whenDay(date, 'day'),
      ...(date === d.today && this.liveToday() ? { live: true } : {}),
    }));
  });

  private itemsOf(date: string): Item[] {
    return this.data()?.days.find((x) => x.date === date)?.items ?? [];
  }

  protected readonly items = computed(() => this.itemsOf(this.day()));
  protected readonly todayItems = computed(() => this.itemsOf(this.data()?.today ?? ''));
  protected readonly todayPot = computed(
    () => this.data()?.days.find((x) => x.date === this.data()?.today)?.pot ?? 0,
  );
  protected readonly parts = computed(() =>
    eveningParts(this.items(), this.data()?.days.find((x) => x.date === this.day())?.main ?? null),
  );
  protected readonly liveNow = computed(() =>
    this.items().some((c) => challengeState(c) === 'live'),
  );
  protected readonly liveToday = computed(() =>
    this.todayItems().some((c) => challengeState(c) === 'live'),
  );
  protected readonly allDone = computed(() => this.items().every((c) => c.status === 'played'));

  protected readonly dayTitle = computed(() => {
    const d = this.data();
    if (!d) return '';
    return this.i18n.whenDay(this.day(), 'dayLong');
  });

  constructor() {
    void this.load();
    // While today's games are drawn or played the evening follows quietly.
    this.timer = setInterval(() => {
      if (this.todayItems().some((c) => c.status !== 'played'))
        this.loading.background(() => void this.load(true));
    }, 20_000);
    // The row of evenings scrolls to the one shown (a season has many).
    effect(() => {
      if (!this.day()) return;
      setTimeout(() =>
        this.host.nativeElement
          .querySelector('.ch-days .active')
          ?.scrollIntoView({ block: 'nearest', inline: 'center' }),
      );
    });
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async load(quiet = false) {
    try {
      this.data.set(await this.api.udtChallengeEvenings(quiet));
    } catch {
      // the toast shows the error
    }
  }

  protected pick(day: string) {
    void this.router.navigate(
      day === this.data()?.today ? ['/udt/challenges/evenings'] : ['/udt/challenges/evenings', day],
      { replaceUrl: true },
    );
  }

  protected mine(c: UdtChallenge): boolean {
    return isMine(c, this.me());
  }

  /** The bets are open and the viewer may bet (not on the own game). */
  protected bets(c: UdtChallenge): boolean {
    return betsOpen(c) && !!c.tournamentId;
  }

  protected tile(c: UdtChallenge) {
    return challengeTile(c, this.me());
  }

  protected kick(c: UdtChallenge): string[] {
    return [this.tr('list.kind.challenge'), ...formatTags(c, this.tr)];
  }

  /** "Main fight › Monster Hunt showcase › Hard" or "Main fight › 1v1 › Bo3". */
  protected mainKick(c: UdtChallenge): string[] {
    return [
      this.tr('udt.ch.ev.main'),
      ...(c.mode === 'mh'
        ? [this.tr('udt.ch.ev.showcase'), this.tr(`udt.ch.hard.${c.hardness ?? 'normal'}`)]
        : formatTags(c, this.tr)),
    ];
  }

  /** The state of a tile that is not on the server: its start, or that it is over. */
  protected stateText(c: UdtChallenge): string {
    if (c.status === 'played')
      return this.tr(c.reason === 'forfeit' ? 'udt.ch.ev.forfeit' : 'udt.ch.st.played');
    return this.time(c);
  }

  protected potTags(c: UdtChallenge) {
    return c.stake
      ? [{ text: this.tr('udt.ch.ev.pot', { n: this.neuro(c.pot) }), neuro: true }]
      : [{ text: this.tr('udt.ch.friendly') }];
  }

  /** The main fight's tags: the pot, open bets, the record to beat or the one it set. */
  protected mainTags(c: Item) {
    const out: { text: string; neuro?: boolean; hl?: boolean }[] = this.potTags(c);
    if (betsOpen(c) && !this.mine(c))
      out.push({ text: this.tr('udt.ch.ev.betsOpen'), neuro: true });
    if (c.record) out.push({ text: this.tr('udt.ch.ev.record'), hl: true });
    else if (c.mode === 'mh' && c.status !== 'played') {
      const mh = this.data()?.mh;
      const r = mh?.records.find(
        (x) =>
          x.hardness === (c.hardness ?? 'normal') &&
          (!c.map || x.map.toLowerCase() === c.map.toLowerCase()),
      );
      if (r && mh)
        out.push({
          text: this.tr('udt.ch.ev.toBeat', {
            t: raceTime(r.finalMs, false),
            n: this.neuro(mh.recordBonus),
          }),
        });
    }
    return out;
  }

  protected time(c: UdtChallenge): string {
    return this.i18n.when(c.scheduledAt, 'time');
  }

  protected timeOf(iso: string): string {
    return this.i18n.when(iso, 'time');
  }

  private neuro(n: number): string {
    return formatNeuro(n, this.i18n.lang());
  }
}
