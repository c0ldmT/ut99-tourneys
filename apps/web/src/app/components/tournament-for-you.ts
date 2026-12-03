import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../core/brand';
import { copyText, selectText } from '../core/clipboard';
import { I18n, TPipe } from '../core/i18n';
import { untilText } from '../core/start-page';
import type { PageForYou } from '../core/tournament-for-you';

/**
 * "For you" on the tournament page (decision 436): one slim strip above what is live – what the
 * viewer's part is right now (check-in, the own match, out, the own league game), the connect
 * command for who plays on the server, and one way on. During check-in it also lists who has to
 * come and who is there. Small on purpose: the bracket follows right below what is live (433).
 */
@Component({
  selector: 'na-tournament-for-you',
  imports: [RouterLink, TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    <section
      class="card fy"
      [class]="'card fy t-' + v.tone"
      [class.cmd]="!!command()"
      [attr.aria-label]="'list.fy.title' | t"
    >
      <div class="fy-main">
        <span class="fy-top">
          <span class="fy-l">{{ v.label }}</span>
          @if (v.until) {
            <span class="fy-in">{{ 'list.fy.until' | t }} {{ i18n.when(v.until, 'time') }}</span>
            @if (left(); as l) {
              <span class="fy-in soft">{{ l }}</span>
            }
          }
        </span>
        <b class="fy-t">{{ v.title }}</b>
        @if (v.tags.length) {
          <span class="fy-tags">
            @for (g of v.tags; track $index) {
              <span class="fy-tag">{{ g }}</span>
            }
          </span>
        }
        @if (v.note) {
          <span class="fy-n">{{ v.note }}</span>
        }
      </div>
      @if (command(); as cmd) {
        <div class="fy-cmd">
          <span class="fy-cl">{{ 'tp.connectHint' | t }}</span>
          <div class="fy-box">
            <code #code>{{ cmd }}</code>
            <button
              type="button"
              class="icon"
              (click)="copy(cmd, code)"
              [title]="copyLabel() | t"
              [attr.aria-label]="copyLabel() | t"
            >
              <na-icon [name]="copied() === 'ok' ? 'check' : 'copy'" />
            </button>
          </div>
        </div>
      }
      <!-- More of the page in the middle (the league: place, zone and form, decision 439). -->
      <ng-content />
      @if (v.action; as a) {
        <a
          class="btn fy-a"
          [class.primary]="!!a.tone"
          [class.udt]="a.tone === 'udt'"
          [routerLink]="a.link"
          >{{ a.key | t }}</a
        >
      }
      @if (v.people.length) {
        <ul class="fy-people" [attr.aria-label]="'tp.checkIn' | t">
          @for (x of v.people; track x.id) {
            <li [class.in]="x.done">
              @if (x.done) {
                <na-icon name="check" [size]="13" />
              }
              {{ x.name }}
              <span class="sr">{{ (x.done ? 'tp.fy.in' : 'tp.fy.missing') | t }}</span>
            </li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      margin-bottom: 14px;
    }
    .fy {
      --tone: var(--accent);
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 420px) auto;
      align-items: center;
      gap: 10px 24px;
      margin: 0;
      padding: 12px 18px;
      border-color: color-mix(in srgb, var(--tone) 45%, transparent);
      background:
        radial-gradient(
          130% 220% at 0% 0%,
          color-mix(in srgb, var(--tone) 13%, transparent),
          transparent 50%
        ),
        var(--panel);
    }
    .fy.t-hot {
      --tone: var(--hot);
    }
    .fy.t-dt {
      --tone: var(--udt);
    }
    .fy.t-chall {
      --tone: var(--chall);
    }
    .fy.t-off {
      --tone: var(--line);
    }
    .fy-main {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 10px;
      min-width: 0;
    }
    .fy-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      flex: 0 0 100%;
    }
    .fy-l {
      font-family: var(--font-display);
      font-weight: 700;
      font-size: var(--fs-xs);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--tone);
    }
    .fy.t-hot .fy-l {
      color: var(--hot-text);
    }
    .fy.t-off .fy-l {
      color: var(--muted);
    }
    .fy-in {
      padding: 1px 9px;
      border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--tone) 16%, transparent);
      font-family: var(--font-mono);
      font-weight: 700;
      font-size: var(--fs-xs);
      white-space: nowrap;
    }
    .fy-in.soft {
      background: var(--panel-2);
      font-weight: 500;
      color: var(--text-2);
    }
    .fy-t {
      font-size: var(--fs-xl);
      font-weight: 700;
      line-height: 1.2;
      overflow-wrap: anywhere;
    }
    .fy-tags {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .fy-tag {
      display: inline-flex;
      align-items: center;
      min-height: 22px;
      padding: 0 8px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .fy-n {
      flex: 0 0 100%;
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .fy-cmd {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 3px;
      min-width: 0;
    }
    .fy-cl {
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .fy-box {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 6px 5px 10px;
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      background: var(--bg);
    }
    /* A long command ends in "…" (no scrollbar); the button copies all of it. */
    .fy-box code {
      flex: 1;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .fy-box button {
      flex: none;
    }
    .fy-a {
      justify-self: end;
    }
    .fy-people {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 0;
      padding: 10px 0 0;
      border-top: 1px solid var(--border);
      list-style: none;
    }
    .fy-people li {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      min-height: 26px;
      padding: 0 10px;
      border: 1px dashed var(--line);
      border-radius: var(--radius-pill);
      font-size: var(--fs-sm);
      font-weight: 600;
      color: var(--text-2);
      overflow-wrap: anywhere;
    }
    .fy-people li.in {
      border: 1px solid color-mix(in srgb, var(--live) 40%, transparent);
      background: color-mix(in srgb, var(--live) 8%, transparent);
      color: var(--live);
    }
    @media (max-width: 900px) {
      .fy {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .fy-cmd {
        grid-column: 1 / -1;
        grid-row: 2;
      }
    }
    /* A phone: the same two rows, tighter; with the command its hint says what to do. */
    @media (max-width: 560px) {
      .fy {
        gap: 10px 12px;
        padding: 12px 14px;
      }
      .fy.cmd .fy-n {
        display: none;
      }
      .fy-t {
        font-size: var(--fs-lg);
      }
    }
  `,
})
export class TournamentForYou {
  protected readonly i18n = inject(I18n);
  readonly view = input.required<PageForYou>();
  /** The console command of the server the viewer plays on; null: nothing to show. */
  readonly command = input<string | null>(null);
  /** The page's clock (the check-in counts down). */
  readonly nowMs = input(0);

  protected readonly copied = signal<'' | 'ok' | 'manual'>('');
  protected readonly copyLabel = computed(() =>
    this.copied() === 'ok'
      ? 'common.copied'
      : this.copied() === 'manual'
        ? 'common.copyManual'
        : 'common.copy',
  );

  /** "in 8 min" until the check-in ends. */
  protected readonly left = computed(() => {
    const at = this.view().until;
    return at && this.nowMs() ? untilText(at, this.nowMs(), (k, p) => this.i18n.t(k, p)) : null;
  });

  protected async copy(text: string, el: Element) {
    const ok = await copyText(text);
    if (!ok) selectText(el);
    this.copied.set(ok ? 'ok' : 'manual');
    setTimeout(() => this.copied.set(''), ok ? 1500 : 5000);
  }
}
