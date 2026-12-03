import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { challengeState, formatTags, scoreParts, winnerSide } from '../core/challenge-page';
import { I18n, TPipe } from '../core/i18n';
import { formatNeuro } from '../core/neuro';
import type { ChallengeSide, UdtChallenge } from '../core/types';
import { UdtClub } from './udt-club';
import { UdtClubMark } from './udt-club-mark';
import { UdtCrestMark } from './udt-crest';

/**
 * A challenge as a row (decision 440), in the columns of the league's game row: when, the
 * challenger, the score or "vs", the challenged team, a few tags, one way on. The page projects
 * the action (a link or a button) and, with `chSub`, a line below (who plays, a message, why it
 * is locked). `plain` lists the viewer's own results: won or lost as a mark, what it brought.
 */
@Component({
  selector: 'ch-row',
  imports: [TPipe, NgTemplateOutlet, UdtClub, UdtClubMark, UdtCrestMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: 'lg-g ch-g',
    '[class.mine]': 'hl()',
  },
  template: `
    @let ch = c();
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
    <ng-container *ngTemplateOutlet="side; context: { $implicit: ch.from, cls: 'h', i: 0 }" />
    @if (score(); as s) {
      <span class="sc" [class.race]="ch.score?.kind === 'time'"
        >{{ s[0] }}<i>{{ ch.score?.kind === 'time' ? '–' : ':' }}</i
        >{{ s[1] }}</span
      >
    } @else if (st === 'live') {
      <span class="sc live">{{ 'list.liveNow' | t }}</span>
    } @else if (st === 'done') {
      <span class="sc vs">–</span>
    } @else {
      <span class="sc vs">vs</span>
    }
    @if (ch.to; as to) {
      <ng-container *ngTemplateOutlet="side; context: { $implicit: to, cls: 'a', i: 1 }" />
    } @else {
      <span class="side a open">
        <span class="nm">{{
          (ch.open?.scope === 'tier' ? 'udt.ch.openTierTo' : 'udt.ch.openAllTo') | t
        }}</span>
      </span>
    }
    <span class="meta">
      @if (ch.mode === 'mh') {
        <span class="lg-t show">{{ 'udt.ch.showcase' | t }}</span>
      }
      @for (f of format(); track $index) {
        <span class="lg-t">{{ f }}</span>
      }
      @if (ch.map) {
        <span class="lg-t">{{ ch.map }}</span>
      }
      @switch (money()) {
        @case ('stake') {
          @if (ch.stake) {
            <span class="lg-t n">{{ 'udt.ch.perTeam' | t: { n: neuro(ch.stake) } }}</span>
          } @else {
            <span class="lg-t fr">{{ 'udt.ch.friendly' | t }}</span>
          }
        }
        @case ('pot') {
          @if (ch.stake) {
            <span class="lg-t n">{{ 'udt.ch.ev.pot' | t: { n: neuro(ch.pot) } }}</span>
          } @else {
            <span class="lg-t fr">{{ 'udt.ch.friendly' | t }}</span>
          }
        }
      }
      @if (ch.round > 1 && st === 'pending') {
        <span class="lg-t">{{ 'udt.ch.round' | t: { n: ch.round } }}</span>
      }
      @if (ch.record) {
        <span class="lg-t show">{{ 'udt.ch.ev.record' | t }}</span>
      }
      @if (st === 'done' && ch.reason === 'forfeit') {
        <span class="lg-t sim">{{ 'udt.ch.ev.forfeit' | t }}</span>
      }
      @if (net() !== null) {
        <span class="ch-net" [class.pos]="net()! > 0" [class.neg]="net()! < 0">{{
          signed(net()!)
        }}</span>
      }
      <ng-content select="[chTag]" />
    </span>
    <span class="act"><ng-content /></span>
    <ng-content select="[chSub]" />
    <ng-template #side let-s let-cls="cls" let-i="i">
      <span class="side" [class]="'side ' + cls" [class.win]="win() === i">
        @if (s.crest; as cr) {
          <udt-crest [crest]="cr" [tag]="s.tag" [size]="22" />
        } @else {
          <span class="lg-tag" [class.me]="s.userId === me()">{{ shortTag(s) }}</span>
        }
        <span class="nm"
          ><udt-club [club]="s" />
          @if (!plain() || s.userId !== me()) {
            <udt-club-mark [club]="markOf(s)" />
          }
        </span>
      </span>
    </ng-template>
  `,
})
export class ChallengeRow {
  private readonly i18n = inject(I18n);
  readonly c = input.required<UdtChallenge>();
  /** The viewer's id: the own team gets the "you" mark. */
  readonly me = input<string | null>(null);
  /** The first column: a time or a day. */
  readonly when = input('');
  /** A small line above it (the day in a list over several days). */
  readonly label = input('');
  /** The Neuro tag: the stake per team, the pot of both, or none. */
  readonly money = input<'stake' | 'pot' | 'none'>('stake');
  /** The viewer's own results: won or lost as a mark. */
  readonly plain = input(false);
  /** What it brought the viewer (the record), as a signed amount. */
  readonly net = input<number | null>(null);
  /** Highlighted (the viewer's game in a list of everybody's). */
  readonly hl = input(false);

  protected readonly state = computed(() => challengeState(this.c()));
  protected readonly score = computed(() => scoreParts(this.c()));
  protected readonly win = computed(() => winnerSide(this.c()));
  protected readonly format = computed(() => formatTags(this.c(), (k, p) => this.i18n.t(k, p)));

  /** Won or lost – of the viewer's own played challenge. */
  protected readonly mark = computed(() => {
    const c = this.c();
    if (!this.plain() || !c.winner || !this.me()) return null;
    return c.winner === this.me() ? 'W' : 'L';
  });

  protected markOf(s: ChallengeSide) {
    return {
      me: s.userId === this.me(),
      manager: true,
      ai: s.ai,
      managerName: s.managerName ?? null,
    };
  }

  protected neuro(n: number): string {
    return formatNeuro(n, this.i18n.lang());
  }

  protected signed(n: number): string {
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + this.neuro(Math.abs(n));
  }

  protected shortTag(s: ChallengeSide): string {
    return s.tag.replace(/[[\]]/g, '').slice(0, 3);
  }
}
