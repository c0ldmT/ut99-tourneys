import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TPipe } from '../core/i18n';

/** What the mark needs of a club: whose it is. */
export interface ClubMarkRef {
  me?: boolean;
  /** A manager's club (a human's or an AI manager's); else a placeholder team of the league. */
  manager: boolean;
  /** An AI manager's club. */
  ai?: boolean;
  /** The human manager's name. */
  managerName?: string | null;
}

/**
 * Who runs a league club, as one mark (decision 438): "You", the human manager's name, "AI
 * manager", or "Placeholder" for a team the league itself puts in so that a tier is full. The
 * word AI stands for AI managers only - the league's own teams were "AI" too and got mixed up.
 */
@Component({
  selector: 'udt-club-mark',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span
    class="lg-chip"
    [class]="'lg-chip ' + kind()"
    [title]="tip() ? (tip() | t) : ''"
    >{{ kind() === 'who' && club().managerName ? club().managerName : (label() | t) }}</span
  >`,
  styles: `
    :host {
      display: contents;
    }
  `,
})
export class UdtClubMark {
  readonly club = input.required<ClubMarkRef>();

  protected readonly kind = computed(() => {
    const c = this.club();
    return c.me ? 'me' : c.ai ? 'ai' : c.manager ? 'who' : 'fill';
  });

  protected readonly label = computed(
    () =>
      ({ me: 'league.you', ai: 'league.aiManager', who: 'league.manager', fill: 'league.fill' })[
        this.kind()
      ],
  );

  protected readonly tip = computed(
    () =>
      ({ me: '', ai: 'league.who.ai', who: 'league.who.human', fill: 'league.who.fill' })[
        this.kind()
      ],
  );
}
