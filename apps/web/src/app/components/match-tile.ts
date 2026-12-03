import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import { finalMs, raceTime } from '../core/race';
import { roundParts } from '../core/start-page';
import type { NowMatch, TournamentSummary } from '../core/types';

/**
 * A match being played as a tile of the start page (decision 426): the match page's scoreboard
 * in small (424) – a kicker with the tournament and the round, side A, the score, side B, then
 * the series, the map and the server as tags. The tile opens the match page; the tournament's
 * name and "Bracket" open the tournament page (decision 429).
 */
@Component({
  selector: 'na-match-tile',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mt-host' },
  template: `
    @let n = now();
    <div
      class="card mt"
      [class.dt]="t().kind === 'udt' && !t().challenge"
      [class.ch]="!!t().challenge"
      [class.mine]="mine()"
    >
      <span class="mt-top">
        <span class="mt-k">
          @for (k of kicker(); track $index) {
            @if ($index) {
              <span class="sep" aria-hidden="true">›</span>
            }
            @if ($first) {
              <!-- The tournament (bracket) - users came here with one click before 426. -->
              <a class="mt-tk" [routerLink]="['/t', t().id]">{{ k }}</a>
            } @else {
              {{ k }}
            }
          }
        </span>
        @if (playing()) {
          <span class="badge running">{{ 'list.liveNow' | t }}</span>
        } @else {
          <span class="badge">{{ 'list.phase.' + (n.live?.phase ?? 'waiting') | t }}</span>
        }
      </span>
      <span class="mt-vs">
        <span class="mt-nm"
          >{{ n.names[0] }}
          @if (mine() && mySide() === 0) {
            <span class="lg-chip me">{{ 'league.you' | t }}</span>
          }
        </span>
        <span class="mt-sc" [class.race]="t().game === 'mh'"
          ><b class="a">{{ score(0) }}</b
          ><i>:</i><b class="b">{{ score(1) }}</b></span
        >
        <span class="mt-nm b"
          >{{ n.names[1] }}
          @if (mine() && mySide() === 1) {
            <span class="lg-chip me">{{ 'league.you' | t }}</span>
          }
        </span>
      </span>
      <span class="mt-ft">
        @if (n.bestOf > 1) {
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
        @if (n.server ?? t().server; as s) {
          <span class="tag">{{ s }}</span>
        }
        <span class="mt-links">
          <a
            class="mt-tl"
            [routerLink]="['/t', t().id]"
            [queryParams]="bracket() ? { m: n.matchId } : null"
            >{{ (bracket() ? 'list.toBracket' : 'list.toTournament') | t }}</a
          >
          <!-- The match: its link covers the whole tile. -->
          <a class="mt-go" [routerLink]="['/t', t().id, 'm', n.matchId]"
            >{{ 'list.toMatch' | t }} →</a
          >
        </span>
      </span>
    </div>
  `,
})
export class MatchTile {
  private readonly i18n = inject(I18n);
  readonly t = input.required<TournamentSummary>();
  readonly now = input.required<NowMatch>();
  /** The viewer plays it (their side gets the "you" chip). */
  readonly mine = input(false);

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
    if (t.league)
      return [
        tr('list.kind.league'),
        t.league.matchday
          ? tr('list.ev.matchday', { n: t.league.matchday })
          : tr(`league.kind.${t.league.kind}`),
      ];
    if (t.challenge) return [tr('list.kind.challenge')];
    return [t.name, ...roundParts(n.round, tr), ...(n.bestOf > 1 ? ['Bo' + n.bestOf] : [])];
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
