import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { initials } from '../bracket/grid';
import { Icon } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import type { TournamentDetail } from '../core/types';

type Registration = TournamentDetail['registrations'][number];

/**
 * Who signed up for a tournament (decision 435): rows with a face instead of a bulleted list -
 * a Dream Team team with its tag as a square, its manager below, whether a draw now gives it a
 * place (decision 393) and the line from which teams wait.
 */
@Component({
  selector: 'na-signup-list',
  imports: [TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (r of rows(); track r.userId) {
      @if (r.first) {
        <!-- Decision 393: below the line a draw now gives no place. -->
        <div class="sl-line" aria-hidden="true">{{ 'udt.draw.line' | t }}</div>
      }
      <div class="sl-r" [class.wait]="r.wait" [class.me]="r.me">
        <i class="sl-f" [class.team]="r.team" aria-hidden="true">{{ r.face }}</i>
        <span class="sl-n">
          <b
            >{{ r.name }}
            @if (r.me) {
              <span class="lg-chip me">{{ 'league.you' | t }}</span>
            }
            @if (r.ai) {
              <span class="udt-mark">{{ 'udt.ai' | t }}</span>
            }
          </b>
          @if (r.manager) {
            <small>{{ r.manager }}</small>
          }
        </span>
        @if (r.inNow) {
          <span class="dchip in">{{ 'udt.draw.inShort' | t }}</span>
        } @else if (r.wait) {
          <span class="dchip">{{ 'tp.su.wait' | t: { n: r.waitNo } }}</span>
        }
        @if (admin()) {
          <button
            type="button"
            class="icon"
            (click)="kick.emit(r.userId)"
            [title]="'tp.kick' | t"
            [attr.aria-label]="i18n.t('tp.kick') + ' ' + r.name"
          >
            <na-icon name="close" [size]="15" />
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
      gap: 0 22px;
    }
    .sl-r {
      display: grid;
      grid-template-columns: 28px minmax(0, 1fr) auto auto;
      gap: 10px;
      align-items: center;
      min-height: 48px;
      border-bottom: 1px solid var(--border);
    }
    .sl-r.wait {
      color: var(--text-2);
    }
    .sl-f {
      display: grid;
      place-items: center;
      width: 28px;
      height: 28px;
      border-radius: 50%;
      background: var(--panel-3);
      font-family: var(--font-mono);
      font-size: var(--fs-2xs);
      font-style: normal;
      font-weight: 700;
      color: var(--text-2);
    }
    .sl-f.team {
      border-radius: var(--radius-xs);
      background: color-mix(in srgb, var(--udt) 22%, var(--panel-3));
      color: var(--text);
    }
    .sl-n {
      display: grid;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .sl-n small {
      color: var(--muted);
    }
    .dchip {
      min-height: 0;
      padding: 1px 9px;
      font-size: var(--fs-2xs);
    }
    .sl-line {
      grid-column: 1 / -1;
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 10px 0 2px;
      font-family: var(--font-display);
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .sl-line::after {
      content: '';
      flex: 1;
      border-top: 1px dashed var(--line);
    }
  `,
})
export class SignupList {
  protected readonly i18n = inject(I18n);
  readonly entries = input.required<readonly Registration[]>();
  /** Index of the first entry a draw now leaves out (-1: every one has a place). */
  readonly line = input(-1);
  readonly meId = input<string | null>(null);
  readonly admin = input(false);
  readonly kick = output<string>();

  protected readonly rows = computed(() => {
    const line = this.line();
    return this.entries().map((r, i) => {
      // A Dream Team team signs up as "[TAG] Name" (or "TAG Name"): the tag is its face.
      const m = /^\[?([\p{Lu}\p{N}]{2,4})\]?\s+(.+)$/u.exec(r.label ?? '');
      const name = m ? m[2]! : (r.label ?? r.displayName);
      return {
        userId: r.userId,
        name,
        manager: r.label ? r.displayName : '',
        team: !!r.label,
        face: m ? m[1]!.slice(0, 2) : initials(name),
        ai: !!r.ai,
        me: r.userId === this.meId(),
        inNow: r.inNow === true,
        wait: r.inNow === false,
        waitNo: line >= 0 ? i - line + 1 : 0,
        first: i === line && line > 0,
      };
    });
  });
}
