import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Auth } from '../core/auth';
import { Icon } from '../core/brand';
import { copyText, selectText } from '../core/clipboard';
import { joinUrl } from '../core/connect';
import { TPipe } from '../core/i18n';

/**
 * The console command to join a UT server (decision 365): the address of the server that plays
 * a match, with the viewer's join code, and a copy button. Used on the match page, where the
 * match's own server counts (parallel matches play on extra servers).
 */
@Component({
  selector: 'na-connect-box',
  imports: [TPipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="muted small">{{ label() | t: { server: server() } }}</p>
    <div class="connect">
      <code #cmd>{{ command() }}</code>
      <button
        type="button"
        class="icon"
        (click)="copy(cmd)"
        [title]="copyLabel() | t"
        [attr.aria-label]="copyLabel() | t"
      >
        <na-icon [name]="copyLabel() === 'common.copied' ? 'check' : 'copy'" />
      </button>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    p {
      margin: 0 0 6px;
    }
    .connect {
      display: flex;
      gap: 8px;
      align-items: center;
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: 8px 10px;
    }
    .connect code {
      flex: 1;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .connect button {
      flex: none;
    }
  `,
})
export class ConnectBox {
  private readonly auth = inject(Auth);
  /** The server's address ("host:port"). */
  readonly address = input.required<string>();
  /** Its name (in the label). */
  readonly server = input('');
  /** The line above the command (i18n key with `{server}`). */
  readonly label = input('match.connectOn');

  protected readonly command = computed(
    () => `open ${joinUrl(this.address(), this.auth.me()?.joinToken ?? '')}`,
  );
  private readonly copied = signal<'' | 'ok' | 'manual'>('');

  protected copyLabel(): string {
    const c = this.copied();
    return !c ? 'common.copy' : c === 'ok' ? 'common.copied' : 'common.copyManual';
  }

  protected async copy(el: Element): Promise<void> {
    const ok = await copyText(this.command());
    if (!ok) selectText(el);
    this.copied.set(ok ? 'ok' : 'manual');
    setTimeout(() => this.copied.set(''), ok ? 1500 : 5000);
  }
}
