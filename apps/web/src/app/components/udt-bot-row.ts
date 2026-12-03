import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TPipe } from '../core/i18n';
import type { UdtRosterBot } from '../core/types';

/**
 * A roster bot on one line (decision 441): the parts of the bot card for phones and lists –
 * place, skill in the rarity's frame, name with the mark for points to give, level, the five
 * trait slots (set ones by name) and the stamina. The styles are global (`.udt-row`).
 */
@Component({
  selector: 'udt-bot-row',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let b = bot();
    <span class="udt-row">
      @if (place()) {
        <span class="r-no">{{ place() }}</span>
      }
      <span class="udt-chip r-{{ b.rarity }}"
        ><span>{{ b.effective.skill }}</span></span
      >
      <span class="r-main">
        <span class="r-top"
          ><b>{{ b.name }}</b>
          @if (points() > 0) {
            <span class="c-pts" [title]="'udt.card.points' | t: { n: points() }"
              >+{{ points() }}</span
            >
          }
          <span class="r-lv">{{ 'udt.level' | t }} {{ b.level }}</span>
          @if (note()) {
            <span class="r-lv">{{ note() }}</span>
          }
        </span>
        <span class="r-slots">
          @for (i of slotIndex; track i) {
            @if (b.udtTraits[i]; as tr) {
              <span class="r-t r-{{ tr.rarity }}" [title]="'udt.traitE.' + tr.code | t"
                ><i class="udt-pip"></i>{{ 'udt.trait.' + tr.code | t }}</span
              >
            } @else if (i < b.slots) {
              <span class="r-t free"><i class="udt-pip free"></i>{{ 'udt.board.free' | t }}</span>
            } @else {
              <i class="udt-pip lock" [title]="'udt.card.slotAt' | t: { n: i < 3 ? 5 : 10 }"></i>
            }
          }
        </span>
      </span>
      <span
        class="r-sta"
        [class.mid]="b.stamina < 60 && b.stamina >= 40"
        [class.low]="b.stamina < 40"
        ><b>{{ b.stamina }}</b
        ><span class="c-bar" [title]="'udt.stamina' | t"><i [style.width.%]="b.stamina"></i></span
      ></span>
    </span>
  `,
})
export class UdtBotRow {
  readonly bot = input.required<UdtRosterBot>();
  /** The place in front ("#2", "Bench 1"). */
  readonly place = input<string | null>(null);
  /** A short note after the level (the Monster Hunt focus). */
  readonly note = input<string | null>(null);
  protected readonly slotIndex = [0, 1, 2, 3, 4] as const;
  protected readonly points = computed(() => {
    const own = this.bot().own;
    return own && !own.maxed ? own.points : 0;
  });
}
