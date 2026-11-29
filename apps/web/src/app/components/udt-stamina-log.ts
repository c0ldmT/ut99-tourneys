import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe, WhenPipe } from '../core/i18n';
import type { StaminaEntry } from '../core/types';

/**
 * The log of stamina changes (decision 373): when, which bot (team view), why (game, challenge,
 * market day, rest, automatic rest) with the tournament, and the change with the new value.
 */
@Component({
  selector: 'udt-stamina-log',
  imports: [RouterLink, TPipe, WhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (entries().length) {
      <ol>
        @for (e of shown(); track $index) {
          <li>
            <span class="d mono" [class.up]="e.delta > 0" [class.down]="e.delta < 0"
              >{{ e.delta > 0 ? '+' : '−' }}{{ abs(e.delta) }}</span
            >
            <span class="what">
              @if (names()) {
                <b>{{ e.who }}</b>
              }
              <span>{{ 'udt.sta.why.' + e.reason | t: { n: e.games ?? 1 } }}</span>
              @if (e.title && e.ref) {
                <a class="muted" [routerLink]="['/t', e.ref]">{{ e.title }}</a>
              }
            </span>
            <span class="muted small at">{{ e.at | when: 'relShort' }}</span>
            <span class="mono small after" [title]="'udt.sta.after' | t">{{
              e.single ? e.after : ''
            }}</span>
          </li>
        }
      </ol>
      @if (rows().length > limit() && !all()) {
        <button type="button" class="link small" (click)="all.set(true)">
          {{ 'udt.sta.more' | t: { n: rows().length - limit() } }}
        </button>
      }
    } @else {
      <p class="muted small">{{ 'udt.sta.noLog' | t }}</p>
    }
  `,
  styles: `
    ol {
      list-style: none;
      margin: 0;
      padding: 0;
    }
    li {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr) auto 32px;
      align-items: baseline;
      gap: 10px;
      padding: 7px 0;
      border-top: 1px solid var(--border);
      font-size: var(--fs-sm);
    }
    li:first-child {
      border-top: 0;
    }
    .d {
      font-weight: 700;
      text-align: right;
    }
    .up {
      color: var(--live);
    }
    .down {
      color: var(--danger);
    }
    .what {
      display: flex;
      flex-wrap: wrap;
      gap: 0 6px;
      min-width: 0;
    }
    .what a {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 100%;
    }
    .at {
      white-space: nowrap;
    }
    .after {
      text-align: right;
      color: var(--muted);
    }
    @media (max-width: 520px) {
      li {
        grid-template-columns: 40px minmax(0, 1fr) 28px;
      }
      .at {
        grid-column: 2;
        grid-row: 2;
      }
    }
  `,
})
export class UdtStaminaLog {
  readonly entries = input.required<StaminaEntry[]>();
  /** Bot names by id (the team's log); without, the bot is left out (one bot's log). */
  readonly names = input<Map<string, string> | null>(null);
  readonly limit = input(8);
  protected readonly all = signal(false);
  /**
   * The team's log groups one event's bots (the same game, market day or draw, the same change):
   * "Nova, Visse, Kragoth −6 · league game" instead of a line per bot.
   */
  protected readonly rows = computed(() => {
    const names = this.names();
    const out: (StaminaEntry & { who: string; single: boolean })[] = [];
    for (const e of this.entries()) {
      const name = names?.get(e.botId) ?? '?';
      const last = out[out.length - 1];
      if (
        names &&
        last &&
        last.reason === e.reason &&
        last.ref === e.ref &&
        last.delta === e.delta &&
        last.at.slice(0, 16) === e.at.slice(0, 16)
      ) {
        last.who = `${last.who}, ${name}`;
        last.single = false;
        continue;
      }
      out.push({ ...e, who: name, single: true });
    }
    return out;
  });
  protected readonly shown = computed(() =>
    this.all() ? this.rows() : this.rows().slice(0, this.limit()),
  );
  protected abs(n: number) {
    return Math.abs(n);
  }
}
