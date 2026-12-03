import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n';
import { gameState, isMine } from '../core/league-page';
import type { LeagueClubRef, LeagueGame } from '../core/types';
import { UdtClub } from './udt-club';
import { UdtCrestMark } from './udt-crest';

/**
 * A league game as a row (decision 439): when, home, the score or "vs", away, a few tags and
 * one way on - the game's page (with its match, its bets), or for a home game still open the map
 * choice. The same row lists a matchday and a club's own games (`plain`: a wider first column
 * with matchday and day, home or away as a tag, no highlight - every row is the viewer's).
 */
@Component({
  selector: 'lg-game-row',
  imports: [RouterLink, TPipe, NgTemplateOutlet, UdtClub, UdtCrestMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'lg-g',
    '[class.me]': 'mine() && !plain()',
    '[class.wide]': 'plain()',
  },
  template: `
    @let g = game();
    @let st = state();
    <span class="when">
      @if (label()) {
        <small>{{ label() }}</small>
      }
      @if (mark(); as m) {
        <span class="lg-res" [class]="'lg-res ' + m">{{ 'league.formShort.' + m | t }}</span>
      }
      {{ when() }}
    </span>
    <ng-container *ngTemplateOutlet="side; context: { $implicit: g.home, cls: 'h' }" />
    @if (st === 'done') {
      <span class="sc"
        >{{ score() }}
        @if (g.overtime) {
          <small>OT</small>
        }
      </span>
    } @else if (st === 'live') {
      <span class="sc live">{{ 'league.st.checkIn' | t }}</span>
    } @else {
      <span class="sc vs">vs</span>
    }
    <ng-container *ngTemplateOutlet="side; context: { $implicit: g.away, cls: 'a' }" />
    <span class="meta">
      @if (plain()) {
        <span class="lg-t">{{ (g.home.me ? 'league.an.home' : 'league.an.away') | t }}</span>
      }
      @if (tier()) {
        <span class="lg-t">{{ tier() }}</span>
      }
      @if (g.map && !picks()) {
        <span class="lg-t">{{ g.map }}</span>
      }
      @if (!g.real) {
        <span class="lg-t sim" [title]="'league.simT' | t">{{ 'league.simulated' | t }}</span>
      }
    </span>
    <span class="act">
      @if (picks()) {
        <select #sel [attr.aria-label]="'league.mapHome' | t" (change)="pick.emit(sel.value)">
          @if (!g.map) {
            <option value="" selected>{{ 'league.mapPick' | t }}</option>
          }
          @for (m of pool(); track m) {
            <option [value]="m" [selected]="m === g.map">{{ m }}</option>
          }
        </select>
      } @else if (g.tournament; as t) {
        @if (st === 'open' && t.phase === 'seeded' && !mine()) {
          <a class="lg-bet" [routerLink]="['/t', t.id]">{{ 'league.bet' | t }}</a>
        } @else if (st === 'open' && mine() && !plain()) {
          <a class="lg-bet mine" [routerLink]="['/t', t.id]">{{ 'league.yourGame' | t }}</a>
        } @else {
          <a class="lg-go" [routerLink]="['/t', t.id]">{{ 'league.toGame' | t }} →</a>
        }
      }
    </span>
    <ng-template #side let-c let-cls="cls">
      <span class="side" [class]="'side ' + cls" [class.win]="st === 'done' && g.winner === c.id">
        @if (c.crest; as cr) {
          <udt-crest [crest]="cr" [tag]="c.tag" [size]="22" />
        } @else {
          <span class="lg-tag" [class.me]="c.me">{{ shortTag(c) }}</span>
        }
        <span class="nm"
          ><udt-club [club]="c" />
          @if (c.me) {
            <span class="lg-chip me">{{ 'league.you' | t }}</span>
          }
        </span>
      </span>
    </ng-template>
  `,
})
export class LeagueGameRow {
  readonly game = input.required<LeagueGame>();
  /** The first column: a time ("17:00", "ca. 17:16") or a day. */
  readonly when = input('');
  /** A small line above it (the matchday in the list of the own games). */
  readonly label = input('');
  /** The tier as a tag, where the list mixes tiers. */
  readonly tier = input('');
  /** The list of the viewer's own games. */
  readonly plain = input(false);
  /** The league's map pool: a home game still open gets the map choice. */
  readonly pool = input<readonly string[] | null>(null);
  readonly pick = output<string>();

  protected readonly state = computed(() => gameState(this.game()));
  protected readonly mine = computed(() => isMine(this.game()));

  /** Won, lost, lost after overtime - of the viewer's own game. */
  protected readonly mark = computed(() => {
    const g = this.game();
    if (!this.plain() || !g.winner) return null;
    const me = g.home.me ? g.home.id : g.away.id;
    return g.winner === me ? 'W' : g.overtime ? 'OL' : 'L';
  });

  /** The home club's manager picks the map until the game is drawn. */
  protected readonly picks = computed(() => {
    const g = this.game();
    return (
      !!this.pool()?.length &&
      g.home.me &&
      g.kind === 'league' &&
      g.status === 'scheduled' &&
      !g.winner &&
      (!g.tournament || g.tournament.phase === 'draft')
    );
  });

  /** Frags of a league game, the series of a relegation tie or a final. */
  protected readonly score = computed(() => {
    const g = this.game();
    return g.kind === 'league'
      ? `${g.homeFrags ?? 0}:${g.awayFrags ?? 0}`
      : `${g.homeWins ?? 0}:${g.awayWins ?? 0}`;
  });

  protected shortTag(c: LeagueClubRef): string {
    return c.tag.replace(/[[\]]/g, '').slice(0, 3);
  }
}
