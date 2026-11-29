import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import { staminaColor } from '../core/udt';

/**
 * A bot's stamina as a meter (decision 373): the fill in the stamina colour, a mark at the tired
 * limit, and optionally a lighter stretch up to what it will have (`to`: at the next game, or
 * after resting).
 */
@Component({
  selector: 'udt-stamina-meter',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    role: 'meter',
    'aria-valuemin': '0',
    'aria-valuemax': '100',
    '[attr.aria-valuenow]': 'value()',
    '[attr.aria-label]': 'label()',
    '[class.big]': 'big()',
  },
  template: `
    <span class="fill" [style.width.%]="value()" [style.background]="colour()"></span>
    @if (gain() > 0) {
      <span
        class="gain"
        [style.left.%]="value()"
        [style.width.%]="gain()"
        [style.--c]="toColour()"
      ></span>
    }
    <span class="lim" [style.left.%]="limit()" [title]="'udt.sta.limit' | t: { n: limit() }"></span>
  `,
  styles: `
    :host {
      position: relative;
      display: block;
      height: 8px;
      border-radius: var(--radius-pill);
      background: var(--panel-3);
      overflow: visible;
    }
    :host(.big) {
      height: 12px;
    }
    .fill,
    .gain {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      border-radius: var(--radius-pill);
      transition: width 0.3s;
    }
    .gain {
      border-radius: 0 var(--radius-pill) var(--radius-pill) 0;
      background: repeating-linear-gradient(
        -45deg,
        color-mix(in srgb, var(--c) 55%, transparent) 0 3px,
        color-mix(in srgb, var(--c) 25%, transparent) 3px 6px
      );
    }
    .lim {
      position: absolute;
      top: -3px;
      bottom: -3px;
      width: 2px;
      margin-left: -1px;
      border-radius: var(--radius-xs);
      background: var(--text);
      opacity: 0.55;
    }
  `,
})
export class UdtStaminaMeter {
  private readonly i18n = inject(I18n);
  protected readonly label = computed(() => this.i18n.t('udt.stamina'));
  readonly value = input.required<number>();
  /** The tired limit (40; 30 with the sports psychologist). */
  readonly limit = input(40);
  /** What it will have (a lighter stretch from the value up to this). */
  readonly to = input<number | null>(null);
  readonly big = input(false);
  protected readonly colour = computed(() => staminaColor(this.value()));
  protected readonly gain = computed(() => {
    const to = this.to();
    return to === null ? 0 : Math.max(0, Math.min(100, to) - this.value());
  });
  protected readonly toColour = computed(() => staminaColor(this.to() ?? this.value()));
}
