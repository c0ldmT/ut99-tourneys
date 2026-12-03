import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
  type OnDestroy,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ChallengeRow } from '../components/challenge-row';
import { Confirm } from '../components/confirm-dialog';
import { EmptyState } from '../components/empty-state';
import { Guide } from '../components/guide';
import { MatchTile } from '../components/match-tile';
import { ReportButton } from '../components/report-button';
import { TournamentForYou } from '../components/tournament-for-you';
import { UdtChallengeDialog } from '../components/udt-challenge-dialog';
import { UdtClub } from '../components/udt-club';
import { UdtClubMark } from '../components/udt-club-mark';
import { UdtCrestMark } from '../components/udt-crest';
import { UdtPickDialog } from '../components/udt-pick-dialog';
import { Api } from '../core/api';
import { challengeForYou, challengeState, challengeTile, formatTags } from '../core/challenge-page';
import { I18n, TPipe } from '../core/i18n';
import { Loading } from '../core/loading';
import { NeuroPipe, formatNeuro } from '../core/neuro';
import type {
  ChallengeHardness,
  ChallengeMode,
  ChallengeSide,
  MyBots,
  UdtChallenge,
  UdtChallenges,
} from '../core/types';
import { UdtNav } from '../core/udt';

/** Results on this page; the record has all of them. */
const LAST_RESULTS = 3;

/**
 * The manager's own challenges (decision 440; before: 337): one column in the order of what
 * to do. The head has the window and the Neuro free for stakes as facts; "for you" is the next
 * own challenge (or, while it is on the server, its tile); then the challenges waiting for an
 * answer as cards with what helps to decide, the booked ones, the sent ones, the open ones of
 * others and the last three results. Rows and tiles are the ones of the league and the start
 * page.
 */
@Component({
  selector: 'app-udt-challenges',
  imports: [
    Guide,
    EmptyState,
    ReportButton,
    RouterLink,
    TPipe,
    NeuroPipe,
    UdtNav,
    UdtChallengeDialog,
    UdtPickDialog,
    TournamentForYou,
    MatchTile,
    ChallengeRow,
    UdtClub,
    UdtClubMark,
    UdtCrestMark,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ch-page' },
  template: `
    <udt-nav #nav (changed)="load()" />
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
          <h1 class="disp">{{ 'udt.ch.title' | t }}</h1>
          <dl class="udt-facts">
            <div>
              <dt>{{ 'udt.ch.f.window' | t }}</dt>
              <dd>{{ d.rules.from }}–{{ d.rules.to }}</dd>
            </div>
            <div>
              <dt>{{ 'udt.ch.f.free' | t }}</dt>
              <dd>{{ d.spendable | neuro }}</dd>
            </div>
            <div class="opt">
              <dt>{{ 'udt.ch.f.cap' | t }}</dt>
              <dd>{{ 'udt.ch.perTeam' | t: { n: neuro(d.rules.stakeCap) } }}</dd>
            </div>
            <div class="opt">
              <dt>{{ 'udt.ch.f.tonight' | t }}</dt>
              <dd>
                @if (d.tonight) {
                  <a routerLink="/udt/challenges/evenings">{{
                    'udt.ch.f.games' | t: { n: d.tonight }
                  }}</a>
                } @else {
                  {{ 'udt.ch.f.none' | t }}
                }
              </dd>
            </div>
          </dl>
        </div>
        @if (d.team !== false) {
          <button type="button" class="primary ch-go" (click)="dialog().open()">
            {{ 'udt.ch.challenge' | t }}
          </button>
        }
        <na-guide
          page="challenges"
          [params]="{
            from: d.rules.from,
            to: d.rules.to,
            fee: d.rules.feePct,
            cap: d.rules.stakeCap,
            h: d.rules.expiryHours,
            lock: d.rules.lockMin,
            quick: d.rules.spontaneousMin,
            n: d.rules.pairPerDay,
            bonus: d.rules.mh.recordBonus,
          }"
        />
      </div>

      @if (forYou(); as fy) {
        <na-tournament-for-you [view]="fy.strip">
          @if (fy.challenge?.myBots; as mb) {
            <button type="button" class="btn ch-fy-a" (click)="pickBots(fy.challenge!, mb)">
              {{ (mb.picked ? 'udt.pick.change' : 'udt.pick.open') | t }}
            </button>
          } @else if (!fy.challenge && d.team !== false) {
            <button type="button" class="btn primary ch-fy-a" (click)="dialog().open()">
              {{ 'udt.ch.challenge' | t }}
            </button>
          }
        </na-tournament-for-you>
      }

      @if (live().length) {
        <!-- The own game on the server: the tile of the start page (the rule of 436). -->
        <section class="ch-sec" aria-labelledby="ch-live">
          <div class="lg-sech">
            <span class="badge running">{{ 'list.liveNow' | t }}</span>
            <h3 id="ch-live">{{ 'udt.ch.sec.live' | t }}</h3>
          </div>
          <div class="lg-tiles">
            @for (c of live(); track c.id) {
              @let x = tile(c);
              <na-match-tile
                [t]="x.t"
                [now]="x.now"
                [mine]="true"
                [kick]="kick(c)"
                [tags]="potTags(c)"
              />
            }
          </div>
        </section>
      }

      @if (d.incoming.length) {
        <section class="ch-sec" id="incoming" aria-labelledby="ch-in">
          <div class="lg-sech">
            <h3 id="ch-in">{{ 'udt.ch.incoming' | t }}</h3>
            <span class="n">{{ d.incoming.length }}</span>
          </div>
          <div class="ch-offers">
            @for (c of d.incoming; track c.id) {
              <article class="card ch-offer">
                <div class="ch-who">
                  <span class="k">{{
                    (c.round > 1 ? 'udt.ch.of.counter' : 'udt.ch.of.new') | t: { n: c.round }
                  }}</span>
                  @if (c.from.crest; as cr) {
                    <udt-crest [crest]="cr" [tag]="c.from.tag" [size]="26" />
                  } @else {
                    <span class="lg-tag">{{ shortTag(c.from) }}</span>
                  }
                  <b><udt-club [club]="c.from" /></b>
                  <udt-club-mark [club]="markOf(c.from)" />
                  @if (c.h2h?.rival) {
                    <span class="ch-riv">{{ 'udt.ch.rival' | t }}</span>
                  }
                </div>
                <dl class="ch-facts">
                  <div>
                    <dt>{{ 'udt.ch.dlg.when' | t }}</dt>
                    <dd>
                      @if (c.previous && c.previous.scheduledAt !== c.scheduledAt) {
                        <s>{{ whenText(c.previous.scheduledAt) }}</s>
                      }
                      {{ whenText(c.scheduledAt) }}
                    </dd>
                  </div>
                  <div>
                    <dt>{{ 'udt.ch.dlg.format' | t }}</dt>
                    <dd>
                      @if (c.previous && formatText(c.previous) !== formatText(c)) {
                        <s>{{ formatText(c.previous) }}</s>
                      }
                      {{ formatText(c) }}
                    </dd>
                  </div>
                  <div>
                    <dt>{{ 'udt.ch.dlg.stake' | t }}</dt>
                    <dd [class.n]="!!c.stake">
                      @if (c.previous && c.previous.stake !== c.stake) {
                        <s>{{ stakeText(c.previous.stake) }}</s>
                      }
                      {{ stakeText(c.stake) }}
                    </dd>
                  </div>
                  @if (c.stake) {
                    <div>
                      <dt>{{ 'udt.ch.dlg.prize' | t }}</dt>
                      <dd class="n">{{ c.prize | neuro }}</dd>
                    </div>
                  }
                  @if (c.map) {
                    <div>
                      <dt>{{ 'udt.ch.dlg.map' | t }}</dt>
                      <dd>
                        @if (c.previous && c.previous.map !== c.map && c.previous.map) {
                          <s>{{ c.previous.map }}</s>
                        }
                        {{ c.map }}
                      </dd>
                    </div>
                  }
                  @if (c.strength; as s) {
                    <div>
                      <dt>{{ 'udt.ch.of.strength' | t }}</dt>
                      <dd>
                        {{ 'udt.ch.of.strengthV' | t: { a: num(s.theirs), b: num(s.mine) } }}
                      </dd>
                    </div>
                  }
                  @if (c.h2h; as h) {
                    @if (h.won + h.lost) {
                      <div>
                        <dt>{{ 'udt.ch.dlg.h2h' | t }}</dt>
                        <dd>{{ 'udt.ch.of.h2h' | t: { w: h.won, l: h.lost } }}</dd>
                      </div>
                    }
                  }
                </dl>
                @if (c.message) {
                  <p class="ch-msg">
                    “{{ c.message }}”
                    <na-report kind="challenge" [ref]="c.id" [label]="'mod.kind.challenge' | t" />
                  </p>
                }
                @if (c.myBots; as mb) {
                  <p class="ch-plays">
                    {{ playsText(mb) }}
                    <button type="button" class="link small" (click)="pickBots(c, mb)">
                      {{ (mb.picked ? 'udt.pick.change' : 'udt.pick.open') | t }}
                    </button>
                  </p>
                }
                <div class="ch-actions">
                  <span class="due">{{ 'udt.ch.until' | t: { when: relShort(c.expiresAt) } }}</span>
                  <button type="button" class="quiet" [disabled]="busy()" (click)="decline(c)">
                    {{ 'udt.ch.decline' | t }}
                  </button>
                  @if (c.round < d.rules.maxRounds) {
                    <button
                      type="button"
                      [disabled]="busy()"
                      (click)="dialog().open({ counter: c })"
                    >
                      {{ 'udt.ch.counter' | t }}
                    </button>
                  }
                  <button type="button" class="primary" [disabled]="busy()" (click)="accept(c)">
                    {{ 'udt.ch.accept' | t }}
                  </button>
                </div>
              </article>
            }
          </div>
        </section>
      }

      @if (booked().length) {
        <section class="ch-sec" aria-labelledby="ch-up">
          <div class="lg-sech">
            <h3 id="ch-up">{{ 'udt.ch.upcoming' | t }}</h3>
            <span class="n">{{ booked().length }}</span>
            <a class="go" routerLink="/udt/challenges/evenings"
              >{{ 'udt.ch.sec.evenings' | t }} →</a
            >
          </div>
          <div class="card lg-list">
            @for (c of booked(); track c.id) {
              <ch-row [c]="c" [me]="d.me" [label]="dayText(c.scheduledAt)" [when]="time(c)">
                @if (c.tournamentId) {
                  <a class="lg-go" [routerLink]="['/t', c.tournamentId]"
                    >{{ 'udt.ch.toPage' | t }} →</a
                  >
                } @else if (c.myBots; as mb) {
                  <button type="button" (click)="pickBots(c, mb)">
                    {{ (mb.picked ? 'udt.pick.change' : 'udt.pick.open') | t }}
                  </button>
                }
                @if (c.myBots; as mb) {
                  <div chSub class="ch-sub">{{ playsText(mb) }}</div>
                } @else if (c.tournamentId) {
                  <div chSub class="ch-sub">{{ 'udt.ch.fy.drawn' | t }}</div>
                }
              </ch-row>
            }
          </div>
        </section>
      }

      @if (d.outgoing.length) {
        <section class="ch-sec" aria-labelledby="ch-out">
          <div class="lg-sech">
            <h3 id="ch-out">{{ 'udt.ch.outgoing' | t }}</h3>
            <span class="n">{{ d.outgoing.length }}</span>
          </div>
          <div class="card lg-list">
            @for (c of d.outgoing; track c.id) {
              <ch-row [c]="c" [me]="d.me" [label]="dayText(c.scheduledAt)" [when]="time(c)">
                <span chTag class="lg-t wait">{{
                  'udt.ch.row.waits' | t: { when: relShort(c.expiresAt) }
                }}</span>
                <button type="button" [disabled]="busy()" (click)="withdraw(c)">
                  {{ 'udt.ch.withdraw' | t }}
                </button>
                @if (c.myBots; as mb) {
                  <div chSub class="ch-sub">
                    {{ playsText(mb) }}
                    <button type="button" class="link small" (click)="pickBots(c, mb)">
                      {{ (mb.picked ? 'udt.pick.change' : 'udt.pick.open') | t }}
                    </button>
                  </div>
                }
              </ch-row>
            }
          </div>
        </section>
      }

      @if (d.open.length) {
        <section class="ch-sec" aria-labelledby="ch-open">
          <div class="lg-sech">
            <h3 id="ch-open">{{ 'udt.ch.openOnes' | t }}</h3>
            <span class="n">{{ d.open.length }}</span>
          </div>
          <div class="card lg-list">
            @for (c of d.open; track c.id) {
              <ch-row [c]="c" [me]="d.me" [label]="dayText(c.scheduledAt)" [when]="time(c)">
                <span chTag class="lg-t wait">{{
                  'udt.ch.row.until' | t: { when: relShort(c.expiresAt) }
                }}</span>
                <button type="button" class="primary" [disabled]="busy()" (click)="accept(c)">
                  {{ 'udt.ch.take' | t }}
                </button>
                @if (c.message) {
                  <div chSub class="ch-sub">
                    <q>{{ c.message }}</q>
                    <na-report kind="challenge" [ref]="c.id" [label]="'mod.kind.challenge' | t" />
                  </div>
                }
              </ch-row>
            }
          </div>
        </section>
      }

      @if (nothing()) {
        <na-empty [text]="'udt.ch.nothing' | t" />
      }

      @if (last().length) {
        <section class="ch-sec" aria-labelledby="ch-last">
          <div class="lg-sech">
            <h3 id="ch-last">{{ 'udt.ch.sec.last' | t }}</h3>
            <a class="go" routerLink="/udt/challenges/record">{{ 'udt.ch.sec.record' | t }} →</a>
          </div>
          <div class="card lg-list">
            @for (c of last(); track c.id) {
              <ch-row
                [c]="c"
                [me]="d.me"
                [plain]="true"
                money="none"
                [net]="netOf(c)"
                [label]="dayText(c.scheduledAt)"
                [when]="time(c)"
              >
                @if (c.to) {
                  <button type="button" class="link" (click)="dialog().open({ rematch: c })">
                    {{ 'udt.ch.rematch' | t }}
                  </button>
                }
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

      <udt-challenge-dialog
        [rules]="d.rules"
        [spendable]="d.spendable"
        [tier]="d.tier"
        (sent)="done($event)"
      />
      <udt-pick-dialog (saved)="load()" />
    }
  `,
})
export class UdtChallengesPage implements OnDestroy {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly confirm = inject(Confirm);
  private readonly loading = inject(Loading);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly dialog = viewChild.required(UdtChallengeDialog);
  private readonly pickDlg = viewChild.required(UdtPickDialog);
  private readonly nav = viewChild.required<UdtNav>('nav');

  protected readonly data = signal<UdtChallenges | null>(null);
  protected readonly busy = signal(false);
  private timer?: ReturnType<typeof setInterval>;

  private readonly tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);

  /** The own challenges on the server now. */
  protected readonly live = computed(() =>
    (this.data()?.upcoming ?? []).filter((c) => challengeState(c) === 'live'),
  );

  /** Booked and not on the server, by start. */
  protected readonly booked = computed(() =>
    (this.data()?.upcoming ?? []).filter((c) => challengeState(c) !== 'live'),
  );

  protected readonly last = computed(() =>
    (this.data()?.recent ?? []).filter((c) => c.status === 'played').slice(0, LAST_RESULTS),
  );

  protected readonly forYou = computed(() => {
    const d = this.data();
    return d
      ? challengeForYou(
          d,
          this.tr,
          (iso) => this.i18n.when(iso, 'relShort'),
          (n) => this.neuro(n),
        )
      : null;
  });

  /** Nothing to act on and no first step shown: one sentence instead of an empty page. */
  protected readonly nothing = computed(() => {
    const d = this.data();
    return (
      !!d &&
      !this.forYou() &&
      !d.incoming.length &&
      !d.outgoing.length &&
      !d.open.length &&
      !d.upcoming.length
    );
  });

  constructor() {
    void this.load(true);
    // A booked game starts, a game ends, an answer arrives: the page follows quietly.
    this.timer = setInterval(() => {
      if (this.data()?.upcoming.length || this.data()?.outgoing.length)
        this.loading.background(() => void this.load(false, true));
    }, 30_000);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async load(first = false, quiet = false) {
    try {
      const d = await this.api.udtChallenges(quiet);
      this.set(d);
      // From a team page, the record, a Monster Hunt record or the other challenge pages: the
      // dialog opens, filled in (?to=<userId>, ?mode=mh&map=…&hard=…, ?new=1).
      const q = this.route.snapshot.queryParamMap;
      const to = q.get('to');
      const mode = q.get('mode');
      if (first && (to || mode || q.has('new'))) {
        setTimeout(() =>
          this.dialog().open({
            ...(to ? { to } : {}),
            ...(mode === 'mh' || mode === 'dm'
              ? {
                  format: {
                    mode: mode as ChallengeMode,
                    map: q.get('map'),
                    hardness: q.get('hard') as ChallengeHardness | null,
                  },
                }
              : {}),
          }),
        );
        void this.router.navigate([], { queryParams: {}, replaceUrl: true });
      }
    } catch {
      // the toast shows the error
    }
  }

  private set(d: UdtChallenges) {
    this.data.set(d);
    this.nav().setChallengesIn(d.incoming.length);
  }

  protected done(d: UdtChallenges) {
    this.set(d);
  }

  /** Picks who plays a challenge for the own team (decision 383). */
  protected pickBots(c: UdtChallenge, mb: MyBots): void {
    const other = c.mine ? c.to : c.from;
    void this.pickDlg().open({
      kind: 'challenge',
      id: c.id,
      title: [
        ...formatTags(c, this.tr),
        other ? this.tr('udt.ch.vs', { team: other.name }) : this.tr('udt.ch.openAllTo'),
      ].join(', '),
      teamSize: c.teamSize,
      mode: c.mode,
      picks: mb.picked ? mb.ids : null,
    });
  }

  protected tile(c: UdtChallenge) {
    return challengeTile(c, this.data()?.me ?? null);
  }

  /** The kicker of a challenge's tile: what it is and its format. */
  protected kick(c: UdtChallenge): string[] {
    return [this.tr('list.kind.challenge'), ...formatTags(c, this.tr)];
  }

  protected potTags(c: UdtChallenge) {
    return c.stake
      ? [{ text: this.tr('udt.ch.ev.pot', { n: this.neuro(c.pot) }), neuro: true }]
      : [{ text: this.tr('udt.ch.friendly') }];
  }

  protected neuro(n: number): string {
    return formatNeuro(n, this.i18n.lang());
  }

  protected num(n: number): string {
    return n.toLocaleString(this.i18n.locale(), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
  }

  protected shortTag(s: ChallengeSide): string {
    return s.tag.replace(/[[\]]/g, '').slice(0, 3);
  }

  protected markOf(s: ChallengeSide) {
    return { manager: true, ai: s.ai, managerName: s.managerName ?? null };
  }

  /** "Heute" for a start today, else "Sa., 05.12.". */
  protected dayText(iso: string): string {
    const d = this.data();
    const today = d?.today ? this.i18n.whenDay(d.today, 'date') : '';
    return this.i18n.when(iso, 'date') === today
      ? this.tr('when.today')
      : this.i18n.when(iso, 'day');
  }

  protected time(c: UdtChallenge): string {
    return this.i18n.when(c.scheduledAt, 'time');
  }

  protected whenText(iso: string): string {
    return this.i18n.when(iso, 'relShort');
  }

  protected relShort(iso: string): string {
    return this.i18n.when(iso, 'relShort');
  }

  protected formatText(c: Parameters<typeof formatTags>[0]): string {
    return formatTags(c, this.tr).join(', ');
  }

  protected stakeText(n: number): string {
    return n ? this.tr('udt.ch.perTeam', { n: this.neuro(n) }) : this.tr('udt.ch.friendly');
  }

  /** "Plays: Nova, Blitz (picked) – one is tired". */
  protected playsText(mb: MyBots): string {
    const base = this.tr(mb.picked ? 'udt.ch.fy.picked' : 'udt.ch.fy.lineup', {
      bots: mb.names.join(', '),
      n: mb.names.length,
    });
    return mb.tired.length
      ? `${base} ${this.tr('udt.ch.row.tired', { n: mb.tired.length })}`
      : base;
  }

  /** What a played challenge brought the viewer: the prize less the own stake, or the stake lost. */
  protected netOf(c: UdtChallenge): number | null {
    if (!c.stake || !c.winner) return null;
    return c.winner === this.data()?.me ? c.prize - c.stake : -c.stake;
  }

  protected async accept(c: UdtChallenge) {
    const q = this.i18n.t(c.stake ? 'udt.ch.acceptAsk' : 'udt.ch.acceptAskFree', {
      when: this.i18n.when(c.scheduledAt, 'dayTime'),
      n: this.neuro(c.stake),
    });
    if (!(await this.confirm.ask(q, { ok: this.i18n.t('udt.ch.accept') }))) return;
    await this.act(() => this.api.udtChallengeAccept(c.id));
  }

  protected async decline(c: UdtChallenge) {
    await this.act(() => this.api.udtChallengeDecline(c.id));
  }

  protected async withdraw(c: UdtChallenge) {
    if (!(await this.confirm.ask(this.i18n.t('udt.ch.withdrawAsk'), { danger: true }))) return;
    await this.act(() => this.api.udtChallengeWithdraw(c.id));
  }

  private async act(fn: () => Promise<UdtChallenges>) {
    this.busy.set(true);
    try {
      this.set(await fn());
    } catch {
      void this.load();
    } finally {
      this.busy.set(false);
    }
  }
}
