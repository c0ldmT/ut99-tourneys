import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { TPipe } from '../core/i18n';
import { Segment, type Choice } from './choice';
import { SETTINGS_STYLES } from './settings-shared';

const RATES: Choice<number>[] = [
  { value: 2, text: '2' },
  { value: 4, text: '4' },
  { value: 8, text: '8' },
];

/**
 * Settings tab "Bots & live": the live map (experimental, decision 341). The switch and the rate
 * act at once (the running servers get them); off, nothing of the feature runs or shows.
 */
@Component({
  selector: 'app-settings-spectate',
  imports: [TPipe, Segment],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card">
      <h2>
        {{ 'lmapSet.title' | t }}
        @if (experimental()) {
          <span class="badge exp">{{ 'lmap.exp' | t }}</span>
        }
      </h2>
      <p class="muted small">{{ 'lmapSet.hint' | t }}</p>
      <div class="optrows">
        <label class="switch optrow"
          ><span class="ot"
            ><b>{{ 'lmapSet.enabled' | t }}</b
            ><span class="muted small">{{ 'lmapSet.enabledHint' | t }}</span></span
          ><input
            type="checkbox"
            [checked]="enabled()"
            [disabled]="busy()"
            (change)="toggle($any($event.target))" /><span class="tr"></span
        ></label>
      </div>
      <div class="rate">
        <span class="kpi" id="lmap-rate">{{ 'lmapSet.rate' | t }}</span>
        <na-segment
          [options]="rates"
          [value]="hz()"
          (valueChange)="save({ hz: $event })"
          [disabled]="busy()"
          labelledby="lmap-rate"
        />
      </div>
      <p class="muted small">{{ 'lmapSet.rateHint' | t }}</p>
    </section>
  `,
  styles: [
    SETTINGS_STYLES,
    `
      .rate {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        margin-top: 4px;
      }
    `,
  ],
})
export class SettingsSpectate {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  protected readonly rates = RATES;
  protected readonly enabled = signal(false);
  protected readonly hz = signal(4);
  protected readonly experimental = signal(true);
  protected readonly busy = signal(false);

  constructor() {
    void this.load();
  }

  private async load() {
    try {
      const s = await this.api.settings();
      this.enabled.set(s.spectate?.enabled ?? false);
      this.hz.set(s.spectate?.hz ?? 4);
      this.experimental.set(this.auth.config().spectate?.experimental ?? true);
    } catch {
      // the toast shows the error
    }
  }

  /** The switch: after the answer it shows what is stored (also when saving failed). */
  protected async toggle(el: HTMLInputElement) {
    await this.save({ enabled: el.checked });
    el.checked = this.enabled();
  }

  protected async save(body: { enabled?: boolean; hz?: number }) {
    this.busy.set(true);
    try {
      const s = await this.api.setSpectateSettings(body);
      this.enabled.set(s.enabled);
      this.hz.set(s.hz);
      this.experimental.set(s.experimental);
      // the menus and pages read the switch from the site config
      this.auth.config.update((c) => ({
        ...c,
        spectate: { enabled: s.enabled, experimental: s.experimental },
      }));
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
    }
  }
}
