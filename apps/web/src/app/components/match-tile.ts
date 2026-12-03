import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Coin } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import { finalMs, raceTime } from '../core/race';
import { roundParts } from '../core/start-page';
import type { NowMatch, TournamentSummary } from '../core/types';

/** What the tile needs of its tournament (a row of the list, or the tournament page's detail). */
export type TileTournament = Pick<TournamentSummary, 'id' | 'name' | 'format'> &
  Partial<Pick<TournamentSummary, 'kind' | 'game' | 'league' | 'challenge' | 'myMatch' | 'server'>>;

/**
 * A match being played as a tile of the start page (decision 426): the match page's scoreboard
 * in small (424) – a kicker with the tournament and the round, side A, the score, side B, then
 * the series, the map and the server as tags. The tile opens the match page; the tournament's
 * name and "Bracket" open the tournament page (decision 429).
 *
 * The tournament page shows its matches with the same tile (decision 436, `here`: no tournament
 * name, the pot of the closed bets as a tag); a league game or challenge is this tile in every
 * phase – `soon` before it is played, `result` once it is over.
 */
@Component({
  selector: 'na-match-tile',
  imports: [RouterLink, TPipe, Coin, NeuroPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mt-host' },
  template: `
    @let n = now();
    <div
      class="card mt"
      [class.dt]="t().kind === 'udt' && !t().challenge"
      [class.ch]="!!t().challenge"
      [class.mine]="mine()"
      [class.done]="!!result()"
    >
      @if (top()) {
        <span class="mt-top">
          <span class="mt-k">
            @for (k of kicker(); track $index) {
              @if ($index) {
                <span class="sep" aria-hidden="true">›</span>
              }
              @if ($first && !here()) {
                <!-- The tournament (bracket) - users came here with one click before 426. -->
                <a class="mt-tk" [routerLink]="['/t', t().id]">{{ k }}</a>
              } @else {
                {{ k }}
              }
            }
          </span>
          @if (playing()) {
            <span class="badge running">{{ 'list.liveNow' | t }}</span>
          } @else if (state()) {
            <span class="badge">{{ state() }}</span>
          } @else {
            <span class="badge">{{ 'list.phase.' + (n.live?.phase ?? 'waiting') | t }}</span>
          }
        </span>
      }
      <span class="mt-vs">
        <span class="mt-nm" [class.lost]="result()?.winner === 1"
          >{{ n.names[0] }}
          @if (mine() && mySide() === 0) {
            <span class="lg-chip me">{{ 'league.you' | t }}</span>
          }
        </span>
        @if (soon() && !result()) {
          <span class="mt-sc soon"><i>vs</i></span>
        } @else {
          <span class="mt-sc" [class.race]="t().game === 'mh'"
            ><b class="a">{{ score(0) }}</b
            ><i>:</i><b class="b">{{ score(1) }}</b></span
          >
        }
        <span class="mt-nm b" [class.lost]="result()?.winner === 0"
          >{{ n.names[1] }}
          @if (mine() && mySide() === 1) {
            <span class="lg-chip me">{{ 'league.you' | t }}</span>
          }
        </span>
      </span>
      <span class="mt-ft">
        @if (n.bestOf > 1 && !soon() && !result()) {
          <span class="mt-pips" [attr.aria-label]="'list.series' | t">
            @for (p of pips(); track $index) {
              <i [class]="p"></i>
            }
          </span>
          <span class="tag">{{ 'list.seriesScore' | t: { a: n.wins[0], b: n.wins[1] } }}</span>
          <span class="tag">{{ 'list.game' | t: { n: n.game } }}</span>
        }
        @if (n.live?.map ?? n.map; as map) {
          <span class="tag">{{ map }}</span>
        }
        @if (result() ? null : (n.server ?? t().server); as s) {
          <span class="tag">{{ s }}</span>
        }
        @if (pot(); as p) {
          <!-- The bets of a match being played are closed: its pot (decision 433). -->
          <span class="tag neuro"
            ><na-coin [size]="13" />{{ 'tp.pot' | t: { amount: (p.amount | neuro) } }}</span
          >
          <span class="tag">{{ 'tp.potBets' | t: { n: p.bets } }}</span>
        }
        @for (x of tags(); track $index) {
          <span class="tag" [class.neuro]="x.neuro" [class.hl]="x.hl">{{ x.text }}</span>
        }
        <span class="mt-links">
          @if (soon() && t().challenge && !here()) {
            <!-- A booked challenge on the challenge pages: its own page has lineups and bets. -->
            @if (t().id) {
              <a class="mt-go" [routerLink]="['/t', t().id]">{{ 'udt.ch.toPage' | t }} →</a>
            }
          } @else if (bracket() || !here()) {
            <a
              class="mt-tl"
              [routerLink]="['/t', t().id]"
              [queryParams]="bracket() ? { m: n.matchId } : null"
              >{{ (bracket() ? 'list.toBracket' : 'list.toTournament') | t }}</a
            >
          }
          @if (n.matchId && !(soon() && t().challenge && !here())) {
            <!-- The match: its link covers the whole tile. -->
            <a class="mt-go" [routerLink]="['/t', t().id, 'm', n.matchId]"
              >{{ 'list.toMatch' | t }} →</a
            >
          }
        </span>
      </span>
    </div>
  `,
})
export class MatchTile {
  private readonly i18n = inject(I18n);
  readonly t = input.required<TileTournament>();
  readonly now = input.required<NowMatch>();
  /** The viewer plays it (their side gets the "you" chip). */
  readonly mine = input(false);
  /** On the tournament's own page: the kicker is the round alone. */
  readonly here = input(false);
  /** A league game on the league's pages: the tier instead of "League" (decision 439). */
  readonly lead = input('');
  /** Neuro bet on the match and how many bets, once they are closed. */
  readonly pot = input<{ amount: number; bets: number } | null>(null);
  /** Not played yet (a league game or challenge before its start): "vs" and its phase. */
  readonly soon = input(false);
  /** The kicker's parts instead of the usual ones (a challenge on its pages, decision 440). */
  readonly kick = input<readonly string[] | null>(null);
  /** The state in words while it is not played (the start of a booked challenge). */
  readonly state = input('');
  /** More tags after the usual ones (the pot of a challenge, a record). */
  readonly tags = input<readonly { text: string; neuro?: boolean; hl?: boolean }[]>([]);
  /** Over: the score and the side that won (null: no winner). */
  readonly result = input<{
    score: [number | string, number | string];
    winner: 0 | 1 | null;
  } | null>(null);

  /**
   * The kicker and the state. A league game or challenge on its own page has both in the page's
   * head while it is not played: the tile is the pairing alone.
   */
  protected readonly top = computed(() => !(this.here() && (this.soon() || !!this.result())));

  /** A tournament with a bracket (not a league game, challenge or free for all). */
  protected readonly bracket = computed(
    () => !this.t().league && !this.t().challenge && this.t().format !== 'fixtures',
  );

  protected readonly playing = computed(() => {
    const p = this.now().live?.phase;
    return p === 'live' || p === 'overtime';
  });

  /** The viewer's side: the name of the viewer's own match's opponent is the other one. */
  protected readonly mySide = computed(() => {
    const opp = this.t().myMatch?.opponent;
    const n = this.now();
    return opp === n.names[0] ? 1 : opp === n.names[1] ? 0 : -1;
  });

  protected readonly kicker = computed(() => {
    const t = this.t();
    const n = this.now();
    const tr = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    const own = this.kick();
    if (own) return [...own];
    if (t.league)
      return [
        this.lead() || tr('list.kind.league'),
        t.league.matchday
          ? tr('list.ev.matchday', { n: t.league.matchday })
          : tr(`league.kind.${t.league.kind}`),
      ];
    if (t.challenge) return [tr('list.kind.challenge')];
    return [
      ...(this.here() ? [] : [t.name]),
      ...roundParts(n.round, tr),
      ...(n.bestOf > 1 ? ['Bo' + n.bestOf] : []),
    ];
  });

  /** One mark per game of the series: won by A, by B, or still open. */
  protected readonly pips = computed(() => {
    const n = this.now();
    const out: string[] = [];
    for (let i = 0; i < n.wins[0]; i++) out.push('a');
    for (let i = 0; i < n.wins[1]; i++) out.push('b');
    while (out.length < n.bestOf) out.push('');
    return out;
  });

  /** Frags of the game being played; Monster Hunt: the run's time. */
  protected score(i: 0 | 1): string | number {
    const over = this.result();
    if (over) return over.score[i];
    const n = this.now();
    if (this.t().game !== 'mh') return n.live?.scores?.[n.entrants[i]] ?? '–';
    const id = n.entrants[i];
    const done = n.runs?.find((r) => r.entrantId === id);
    if (done)
      return done.finished
        ? raceTime(finalMs(done), false)
        : this.i18n.t(done.forfeit ? 'race.forfeit' : 'race.dnf');
    const r = n.live?.race;
    return r && r.runner === id ? raceTime(r.timeMs + r.penaltyMs, false) : '–';
  }
}
