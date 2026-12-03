import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { botRoute } from '../core/bots';
import { I18n, TPipe } from '../core/i18n';
import { botRarity } from '@tourney/udt';

/** One side of a league game or challenge: the team and the bots it plays. */
export interface FixtureSide {
  id: string;
  name: string;
  /** The viewer's team. */
  mine: boolean;
  bots: { id?: string; name: string; skill: number }[];
}

/**
 * The lineups of a league game or a challenge (decision 436): both teams side by side, their
 * bots as the faces of the start page (skill in the rarity's frame, the name beside it) instead
 * of two lists of names. A face opens the bot's page.
 */
@Component({
  selector: 'na-fixture-lineups',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2>{{ 'tp.fx.lineups' | t }}</h2>
    <div class="fl">
      @for (s of sides(); track s.id; let i = $index) {
        <div class="fl-s" [class.b]="i === 1">
          <span class="fl-n">
            <b>{{ s.name }}</b>
            @if (s.mine) {
              <span class="lg-chip me">{{ 'league.you' | t }}</span>
            }
          </span>
          <span class="bf">
            @for (b of s.bots; track b.name) {
              @if (b.id) {
                <a class="bf-bot" [routerLink]="botRoute(b.id, true)" [title]="title(b)">
                  <span class="sx-face" [class]="'sx-face r-' + rarity(b.skill)">{{
                    b.skill
                  }}</span>
                  <span class="bf-nm">{{ b.name }}</span>
                </a>
              } @else {
                <span class="bf-bot" [title]="title(b)">
                  <span class="sx-face" [class]="'sx-face r-' + rarity(b.skill)">{{
                    b.skill
                  }}</span>
                  <span class="bf-nm">{{ b.name }}</span>
                </span>
              }
            }
          </span>
        </div>
      }
    </div>
  `,
  styles: `
    .fl {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px 24px;
    }
    .fl-s {
      display: grid;
      align-content: start;
      gap: 10px;
      padding-left: 12px;
      border-left: 3px solid var(--side-a);
    }
    .fl-s.b {
      border-left-color: var(--side-b);
    }
    .fl-n {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      overflow-wrap: anywhere;
    }
    a.bf-bot {
      color: inherit;
      text-decoration: none;
    }
    a.bf-bot:hover .bf-nm {
      text-decoration: underline;
    }
    @media (max-width: 700px) {
      .fl {
        grid-template-columns: minmax(0, 1fr);
      }
    }
  `,
})
export class FixtureLineups {
  private readonly i18n = inject(I18n);
  readonly sides = input.required<FixtureSide[]>();
  protected readonly botRoute = botRoute;
  protected readonly rarity = botRarity;

  protected title(b: { name: string; skill: number }): string {
    return `${b.name}, ${this.i18n.t(`udt.rarity.${botRarity(b.skill)}`)}`;
  }
}
