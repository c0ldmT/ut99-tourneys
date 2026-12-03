import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { TPipe } from '../core/i18n';
import type { TeamTodo } from '../core/team-todo';

/**
 * "To do" on My team (decision 441): what waits – points to give, tired bots, free trait slots.
 * A line opens the bot on the tab of its reason. Shows next to the lineup while no bot is open.
 */
@Component({
  selector: 'udt-team-todo',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card todo" aria-labelledby="tm-todo">
      <h2 id="tm-todo">{{ 'udt.todo.title' | t }}</h2>
      <p class="muted small">{{ 'udt.todo.lead' | t }}</p>
      @for (i of shown(); track i.kind + i.botId) {
        <button type="button" class="k-{{ i.kind }}" (click)="open.emit(i)">
          <b>{{ 'udt.todo.' + i.kind | t: { name: i.name, n: i.n } }}</b>
          <small>{{ 'udt.todo.' + i.kind + '.sub' | t: { n: i.n, cards: cards() } }}</small>
          <span class="go">{{ 'udt.todo.' + i.kind + '.go' | t }} →</span>
        </button>
      } @empty {
        <p class="muted small done">{{ 'udt.todo.none' | t }}</p>
      }
      @if (items().length > shown().length) {
        <button type="button" class="link more" (click)="all.set(true)">
          {{ 'udt.todo.more' | t: { n: items().length - shown().length } }}
        </button>
      }
    </section>
  `,
  styles: `
    .todo {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    h2,
    p {
      margin: 0;
    }
    p {
      margin-bottom: 6px;
    }
    button {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 2px 10px;
      width: 100%;
      padding: 10px 12px;
      border: 0;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      text-align: left;
      white-space: normal;
      height: auto;
    }
    button.more {
      display: block;
      width: auto;
      padding: 6px 0 0;
      background: none;
      color: var(--accent);
    }
    button:hover {
      background: var(--panel-3);
    }
    b {
      display: flex;
      align-items: baseline;
      gap: 8px;
      font-weight: 600;
    }
    b::before {
      content: '';
      flex: none;
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: var(--neuro);
    }
    .k-tired b::before {
      background: var(--danger);
    }
    .k-slots b::before {
      background: var(--udt);
    }
    small {
      grid-column: 1;
      padding-left: 16px;
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .go {
      grid-column: 2;
      grid-row: 1 / span 2;
      align-self: center;
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--accent);
      white-space: nowrap;
    }
  `,
})
export class UdtTeamTodo {
  readonly items = input.required<TeamTodo[]>();
  /** Trait cards in the inventory (named under a bot with free slots). */
  readonly cards = input(0);
  /** Show at most this many lines until "more" (phones: the lineup stays near; 0: all). */
  readonly max = input(0);
  readonly open = output<TeamTodo>();
  protected readonly all = signal(false);
  protected readonly shown = computed(() =>
    this.max() > 0 && !this.all() ? this.items().slice(0, this.max()) : this.items(),
  );
}
