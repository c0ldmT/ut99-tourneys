import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import type { CupBot } from '../core/types';

/**
 * A Dream Team lineup as faces (decision 427): the statistics' bot face (rarity frame, skill,
 * 423) with the name beside it (`chips`) or the faces alone, overlapping (`stack`, names as
 * tooltips). A tired bot gets an amber ring and says so.
 */
@Component({
  selector: 'na-bot-faces',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'bf', '[class.stack]': "variant() === 'stack'" },
  template: `
    @for (b of shown(); track b.id + b.name) {
      <span class="bf-bot" [class.tired]="b.tired" [title]="title(b)">
        <span class="sx-face" [class]="'r-' + b.rarity">{{ b.skill }}</span>
        @if (variant() === 'chips') {
          <span class="bf-nm">{{ b.name }}</span>
          @if (b.tired) {
            <span class="bf-tired">{{ 'list.bot.tired' | t }}</span>
          }
        }
      </span>
    }
    @if (more() > 0) {
      <span class="bf-more">+{{ more() }}</span>
    }
  `,
})
export class BotFaces {
  private readonly i18n = inject(I18n);
  readonly bots = input.required<readonly CupBot[]>();
  readonly variant = input<'chips' | 'stack'>('chips');
  /** At most this many, then "+n". */
  readonly max = input(5);

  protected readonly shown = computed(() => this.bots().slice(0, this.max()));
  protected readonly more = computed(() => this.bots().length - this.max());

  protected title(b: CupBot): string {
    const parts = [b.name, this.i18n.t(`udt.rarity.${b.rarity}`)];
    if (b.level !== null) parts.push(this.i18n.t('list.bot.level', { n: b.level }));
    if (b.tired) parts.push(this.i18n.t('list.bot.tired'));
    return parts.join(', ');
  }
}
