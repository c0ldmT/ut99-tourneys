import {
  ChangeDetectionStrategy,
  Component,
  computed,
  type ElementRef,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { I18n, TPipe } from '../core/i18n';
import { HELP_VALUES, valueHelp, type HelpValue } from '../core/value-help';

/**
 * "What the values do" (decision 391): a small link that opens a dialog. What skill, accuracy,
 * strafing and alertness do in the game, and the numbers for this bot (or the one being made):
 * a skill step against all values at 100 and one development point of each, as the Dream Team
 * counts them.
 */
@Component({
  selector: 'udt-values-help',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" class="vhb" aria-haspopup="dialog" (click)="open()">
      <span class="q" aria-hidden="true">?</span>{{ 'udt.vh.button' | t }}
    </button>
    <dialog #dlg class="vhd" aria-labelledby="vh-title">
      <header>
        <h2 id="vh-title">{{ 'udt.vh.button' | t }}</h2>
        <button type="button" class="x" [attr.aria-label]="'toast.close' | t" (click)="close()">
          ×
        </button>
      </header>
      <div class="vb">
        <p class="muted">{{ 'udt.vh.lead' | t }}</p>
        <dl>
          @for (k of rows; track k) {
            <div>
              <dt>{{ 'udt.vh.' + k + '.t' | t }}</dt>
              <dd>{{ 'udt.vh.' + k + '.d' | t }}</dd>
            </div>
          }
        </dl>
        @let h = help();
        <h3>
          {{
            (name() ? 'udt.vh.calc' : 'udt.vh.calcPlain')
              | t
                : {
                    name: name(),
                    skill: h.skill,
                    acc: h.values.accuracy,
                    str: h.values.strafing,
                    alt: h.values.alertness,
                  }
          }}
        </h3>
        <div class="tw">
          <table>
            <thead>
              <tr>
                <th>{{ 'udt.vh.col.step' | t }}</th>
                <th>{{ 'udt.vh.col.points' | t }}</th>
                <th>{{ 'udt.vh.col.strength' | t }}</th>
                <th>{{ 'udt.vh.col.chance' | t }}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                @if (h.skillUp; as g) {
                  <td>{{ 'udt.vh.row.skill' | t: { from: h.skill, to: h.skill + 1 } }}</td>
                  <td class="n">{{ g.points }}</td>
                  <td class="n up">+{{ num(g.pct) }} %</td>
                  <td class="n">{{ num(g.chance * 100, 0) }} %</td>
                } @else {
                  <td colspan="4" class="muted">{{ 'udt.vh.row.godlike' | t }}</td>
                }
              </tr>
              <tr>
                @if (h.maxed; as g) {
                  <td>{{ 'udt.vh.row.maxed' | t }}</td>
                  <td class="n">{{ g.points }}</td>
                  <td class="n up">+{{ num(g.pct) }} %</td>
                  <td class="n">{{ num(g.chance * 100, 0) }} %</td>
                } @else {
                  <td colspan="4" class="muted">{{ 'udt.vh.row.top' | t }}</td>
                }
              </tr>
            </tbody>
          </table>
        </div>
        <p>
          {{
            'udt.vh.perPoint'
              | t
                : {
                    skill: num(h.perPoint.skillStep),
                    acc: num(h.perPoint.accuracy),
                    str: num(h.perPoint.strafing),
                    alt: num(h.perPoint.alertness),
                  }
          }}
        </p>
        <p class="tip">{{ 'udt.vh.rule' | t }}</p>
        <p class="small muted">{{ 'udt.vh.formula' | t }}</p>
      </div>
      <footer>
        <button type="button" class="primary" (click)="close()">{{ 'guide.ok' | t }}</button>
      </footer>
    </dialog>
  `,
  styles: `
    :host {
      display: inline-flex;
    }
    .vhb {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
      padding: 4px 12px 4px 5px;
      border-color: color-mix(in srgb, var(--udt) 60%, transparent);
      border-radius: var(--radius-pill);
      background: color-mix(in srgb, var(--udt) 10%, var(--panel));
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .q {
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--udt);
      color: var(--bg);
      font-weight: 800;
    }
    .vhd {
      width: min(620px, calc(100vw - 24px));
      max-height: min(86vh, 900px);
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      color: var(--text);
    }
    .vhd[open] {
      display: flex;
      flex-direction: column;
    }
    .vhd::backdrop {
      background: color-mix(in srgb, var(--bg) 80%, transparent);
      backdrop-filter: blur(3px);
    }
    header,
    footer {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 12px 18px;
    }
    header {
      border-bottom: 1px solid var(--border);
    }
    footer {
      justify-content: flex-end;
      border-top: 1px solid var(--border);
    }
    h2 {
      margin: 0;
      color: var(--udt);
    }
    h3 {
      margin: 4px 0 0;
      font-size: var(--fs-md);
    }
    .x {
      margin-left: auto;
      width: 44px;
      min-height: 44px;
      padding: 0;
      border: 0;
      background: none;
      color: var(--muted);
      font-size: var(--fs-2xl);
    }
    .vb {
      overflow-y: auto;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-size: var(--fs-md);
    }
    /* the scrolling body: its parts keep their height (the table's box would shrink to 0) */
    .vb > * {
      flex: none;
    }
    p {
      margin: 0;
    }
    dl {
      display: grid;
      gap: 8px;
      margin: 0;
    }
    dl div {
      padding: 8px 12px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    dt {
      font-weight: 700;
    }
    dd {
      margin: 2px 0 0;
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .tw {
      overflow-x: auto;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--fs-sm);
    }
    th {
      color: var(--muted);
      font-weight: 600;
      text-align: left;
    }
    th,
    td {
      padding: 6px 8px;
      border-bottom: 1px solid var(--border);
    }
    .n {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    th:not(:first-child) {
      text-align: right;
    }
    .up {
      color: var(--live);
      font-weight: 700;
    }
    .tip {
      padding: 8px 12px;
      border-left: 3px solid var(--udt);
      background: color-mix(in srgb, var(--udt) 8%, transparent);
    }
  `,
})
export class UdtValuesHelp {
  private readonly i18n = inject(I18n);
  /** The bot's skill (0-7) and values (-1..1), and its name (none: a bot being made). */
  readonly skill = input(4);
  readonly values = input<Partial<Record<HelpValue, number>>>({});
  readonly name = input('');
  protected readonly rows = ['skill', ...HELP_VALUES] as const;
  protected readonly help = computed(() => valueHelp(this.skill(), this.values()));
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  open(): void {
    const d = this.dlg().nativeElement;
    if (!d.open) d.showModal();
  }

  close(): void {
    this.dlg().nativeElement.close();
  }

  protected num(n: number, digits = 1): string {
    return n.toLocaleString(this.i18n.locale(), { maximumFractionDigits: digits });
  }
}
