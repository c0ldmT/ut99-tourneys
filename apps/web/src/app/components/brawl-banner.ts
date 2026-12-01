import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import type { UdtBrawlHub } from '../core/types';

/** The hub's strip for the week's Neuro Brawl (decision 399): when, how, whether the team is in. */
@Component({
  selector: 'na-brawl-banner',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let b = brawl();
    @if (b && b.status !== 'void') {
      <a
        class="bb"
        [class.live]="b.status === 'locked'"
        [routerLink]="
          b.status === 'locked' && b.tournamentId
            ? ['/t', b.tournamentId, 'm', 'W1-1']
            : ['/udt/brawl']
        "
      >
        <span class="nm">Neuro Brawl</span>
        <span class="what"
          >{{ when() }} · {{ 'udt.brawl.mode.' + b.mode | t }} ·
          {{ 'udt.brawl.bots' | t: { n: b.size } }}</span
        >
        <span class="st" [class.in]="b.entered">{{
          (b.status === 'played'
            ? 'udt.brawl.bannerPlayed'
            : b.entered
              ? 'udt.brawl.bannerIn'
              : 'udt.brawl.bannerOut'
          ) | t
        }}</span>
      </a>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .bb {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 16px;
      margin: 0 0 16px;
      padding: 12px 18px;
      border: 1px solid color-mix(in srgb, var(--brawl) 45%, transparent);
      border-radius: var(--radius);
      background:
        linear-gradient(100deg, color-mix(in srgb, var(--brawl) 14%, transparent), transparent 60%),
        var(--panel);
      color: var(--text);
      text-decoration: none;
    }
    .bb:hover {
      border-color: var(--brawl);
    }
    .nm {
      font:
        italic 800 var(--fs-2xl) 'Barlow Condensed',
        sans-serif;
      text-transform: uppercase;
      color: var(--brawl);
    }
    .what {
      color: var(--text-2);
      font-weight: 600;
    }
    .st {
      margin-left: auto;
      padding: 2px 10px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      font-size: var(--fs-sm);
      font-weight: 700;
    }
    .st.in {
      background: var(--brawl);
      color: var(--brawl-ink);
    }
  `,
})
export class BrawlBanner {
  private readonly i18n = inject(I18n);
  readonly brawl = input<UdtBrawlHub | null | undefined>(null);
  protected readonly when = computed(() => {
    const b = this.brawl();
    return b ? this.i18n.when(b.scheduledAt, 'dayTime') : '';
  });
}
