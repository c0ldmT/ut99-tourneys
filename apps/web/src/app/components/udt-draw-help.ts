import { ChangeDetectionStrategy, Component, type ElementRef, viewChild } from '@angular/core';
import { TPipe } from '../core/i18n';

/**
 * "How are the places given?" (decision 393): a round "?" that opens a dialog with the rules of
 * the fair draw of decision 392 - entering is always possible, the places go by the fair share at
 * the start, the cup's lot breaks ties, players before AI. No numbers of the own share (Mario
 * 30.11.: the pages show the standing only).
 */
@Component({
  selector: 'udt-draw-help',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      class="dq"
      aria-haspopup="dialog"
      [attr.aria-label]="'udt.draw.button' | t"
      [title]="'udt.draw.button' | t"
      (click)="open()"
    >
      ?
    </button>
    <dialog #dlg class="dd" aria-labelledby="dd-title">
      <header>
        <h2 id="dd-title">{{ 'udt.draw.button' | t }}</h2>
        <button type="button" class="x" [attr.aria-label]="'toast.close' | t" (click)="close()">
          ×
        </button>
      </header>
      <div class="db">
        <ol>
          @for (k of steps; track k) {
            <li>
              <b>{{ 'udt.draw.' + k + '.t' | t }}</b>
              <span>{{ 'udt.draw.' + k + '.d' | t }}</span>
            </li>
          }
        </ol>
        <p class="ex">{{ 'udt.draw.example' | t }}</p>
        <p class="small muted">{{ 'udt.draw.new' | t }}</p>
      </div>
      <footer>
        <button type="button" class="primary" (click)="close()">{{ 'guide.ok' | t }}</button>
      </footer>
    </dialog>
  `,
  styles: `
    :host {
      display: inline-flex;
      vertical-align: middle;
    }
    /* 40 px to tap, a 22 px disc to see */
    .dq {
      display: grid;
      place-items: center;
      width: 40px;
      min-height: 40px;
      padding: 0;
      border: 0;
      background: radial-gradient(circle, var(--udt) 0 11px, transparent 12px);
      color: var(--bg);
      font-weight: 800;
    }
    .dd {
      width: min(560px, calc(100vw - 24px));
      max-height: min(86vh, 820px);
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius);
      background: var(--panel);
      color: var(--text);
    }
    .dd[open] {
      display: flex;
      flex-direction: column;
    }
    .dd::backdrop {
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
      font-size: var(--fs-xl);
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
    .db {
      overflow-y: auto;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      font-size: var(--fs-md);
    }
    .db > * {
      flex: none;
      margin: 0;
    }
    ol {
      display: grid;
      gap: 8px;
      padding: 0;
      list-style: none;
      counter-reset: st;
    }
    li {
      display: grid;
      gap: 2px;
      padding: 8px 12px 8px 44px;
      position: relative;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      counter-increment: st;
    }
    li::before {
      content: counter(st);
      position: absolute;
      left: 12px;
      top: 8px;
      width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: color-mix(in srgb, var(--udt) 25%, transparent);
      color: var(--udt);
      font-weight: 800;
      font-size: var(--fs-sm);
    }
    li span {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .ex {
      padding: 8px 12px;
      border-left: 3px solid var(--udt);
      background: color-mix(in srgb, var(--udt) 8%, transparent);
    }
  `,
})
export class UdtDrawHelp {
  protected readonly steps = ['s1', 's2', 's3', 's4'] as const;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  open(): void {
    const d = this.dlg().nativeElement;
    if (!d.open) d.showModal();
  }

  close(): void {
    this.dlg().nativeElement.close();
  }
}
