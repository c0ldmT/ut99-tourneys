import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import type { BrawlAdmin, BrawlSettings } from '../core/types';
import { type Choice, Segment } from './choice';
import { Confirm } from './confirm-dialog';
import { SETTINGS_STYLES, type SettingsForm } from './settings-shared';

const DAYS = [0, 1, 2, 3, 4, 5, 6];

/**
 * Settings tab "Neuro Brawl" (decision 399): on/off, the window (empty: the challenge window),
 * the size range, the mode, the length, the prizes and the map pool; the week's brawl now and a
 * start in a few minutes (a test, or an evening planned by hand).
 */
@Component({
  selector: 'app-settings-brawl',
  imports: [FormsModule, TPipe, Segment],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (f) {
      <form data-form="brawl" (ngSubmit)="save()">
        <section class="card">
          <h2>Neuro Brawl</h2>
          <p class="muted small">{{ 'brs.hint' | t }}</p>
          <label class="switch"
            ><input type="checkbox" name="brOn" [(ngModel)]="f.enabled" /><span class="tr"></span
            >{{ 'brs.enabled' | t }}</label
          >
          <h3>{{ 'brs.window' | t }}</h3>
          <p class="muted small">{{ 'brs.windowHint' | t: fallback() }}</p>
          <div class="days" role="group" [attr.aria-label]="'brs.days' | t">
            @for (d of days; track d) {
              <label class="day"
                ><input
                  type="checkbox"
                  [name]="'brD' + d"
                  [checked]="f.days.includes(d)"
                  (change)="toggleDay(d, $any($event.target).checked)"
                />{{ dayName(d) }}</label
              >
            }
          </div>
          <div class="row gap">
            <label
              >{{ 'brs.from' | t }}
              <input type="time" name="brFrom" [(ngModel)]="f.from" class="narrow" />
            </label>
            <label
              >{{ 'brs.to' | t }}
              <input type="time" name="brTo" [(ngModel)]="f.to" class="narrow" />
            </label>
            <label
              >{{ 'brs.lock' | t }}
              <input
                type="number"
                name="brLock"
                min="15"
                max="240"
                [(ngModel)]="f.lockMin"
                class="narrow"
              />
            </label>
          </div>
          <h3>{{ 'brs.game' | t }}</h3>
          <na-segment [options]="modes" [value]="f.mode" (valueChange)="f.mode = $event" />
          <div class="row gap">
            <label
              >{{ 'brs.sizeMin' | t }}
              <input
                type="number"
                name="brMin"
                min="4"
                max="32"
                [(ngModel)]="f.sizeMin"
                class="narrow"
              />
            </label>
            <label
              >{{ 'brs.sizeMax' | t }}
              <input
                type="number"
                name="brMax"
                min="4"
                max="32"
                [(ngModel)]="f.sizeMax"
                class="narrow"
              />
            </label>
            @if (f.mode === 'random') {
              <label
                >{{ 'brs.lmsPct' | t }}
                <input
                  type="number"
                  name="brLms"
                  min="0"
                  max="100"
                  [(ngModel)]="lmsPct"
                  class="narrow"
                />
              </label>
            }
            <label
              >{{ 'brs.target' | t }}
              <input
                type="number"
                name="brTarget"
                min="10"
                max="120"
                [(ngModel)]="f.targetMin"
                class="narrow"
              />
            </label>
            <label
              >{{ 'brs.limit' | t }}
              <input
                type="number"
                name="brLimit"
                min="15"
                max="180"
                [(ngModel)]="f.limitMin"
                class="narrow"
              />
            </label>
          </div>
          <!-- Mario 01.12.: drawn in a range, 8-16 by default; above 16 only on purpose. -->
          <p class="small" [class.warn]="(f.sizeMax ?? 16) > 16">
            {{
              ((f.sizeMax ?? 16) > 16 ? 'brs.sizeOver' : 'brs.sizeHint')
                | t: { min: f.sizeMin, max: f.sizeMax }
            }}
          </p>
          <h3>{{ 'brs.prizes' | t }}</h3>
          <p class="muted small">{{ 'brs.prizesHint' | t }}</p>
          <div class="row gap">
            @for (i of [0, 1, 2]; track i) {
              <label
                >{{ 'udt.brawl.place' + (i + 1) | t }} %
                <input
                  type="number"
                  [name]="'brP' + i"
                  min="0"
                  max="200"
                  [(ngModel)]="f.prizes[i]"
                  class="narrow"
                />
              </label>
            }
          </div>
          <h3>{{ 'brs.maps' | t }}</h3>
          <label
            >{{ 'brs.mapsHint' | t }}
            <input
              type="text"
              name="brMaps"
              [(ngModel)]="maps"
              placeholder="DM-Deck16][, DM-Morpheus"
            />
          </label>
          <div class="row">
            <button type="submit" class="primary" [disabled]="busy()">
              {{ 'common.save' | t }}
            </button>
          </div>
        </section>
      </form>
      @if (admin(); as a) {
        <section class="card">
          <h2>{{ 'brs.now' | t }}</h2>
          @if (a.current; as c) {
            <p>
              {{
                'brs.current'
                  | t
                    : {
                        when: when(c.scheduledAt),
                        size: c.size,
                        mode: ('udt.brawl.mode.' + c.mode | t),
                        status: ('brs.status.' + c.status | t),
                      }
              }}
            </p>
          } @else {
            <p class="muted">{{ 'brs.noCurrent' | t }}</p>
          }
          <p class="small muted">
            {{ 'brs.facts' | t: { servers: a.servers, maps: a.maps.length, max: a.max } }}
          </p>
          <div class="row">
            <button type="button" [disabled]="busy() || !f.enabled" (click)="startSoon()">
              {{ 'brs.start' | t }}
            </button>
          </div>
        </section>
      }
    }
  `,
  styles:
    SETTINGS_STYLES +
    `
    .days {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 14px;
      margin: 4px 0 12px;
    }
    .day {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 36px;
    }
    na-segment {
      margin-bottom: 12px;
    }
    .warn {
      color: var(--hot-text);
    }
    input[type='text'] {
      display: block;
      width: 100%;
      margin-top: 4px;
    }
  `,
})
export class SettingsBrawl {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly confirm = inject(Confirm);
  private readonly cdr = inject(ChangeDetectorRef);
  readonly saved = output<SettingsForm>();
  protected f: BrawlSettings | null = null;
  protected lmsPct = 50;
  protected maps = '';
  protected readonly busy = signal(false);
  protected readonly admin = signal<BrawlAdmin | null>(null);
  protected readonly days = DAYS;
  protected readonly modes: Choice<BrawlSettings['mode']>[] = [
    { value: 'random', label: 'brs.mode.random' },
    { value: 'dm', label: 'udt.brawl.mode.dm' },
    { value: 'lms', label: 'udt.brawl.mode.lms' },
  ];

  constructor() {
    void this.load();
  }

  private take(b: BrawlSettings) {
    this.f = structuredClone(b);
    this.lmsPct = Math.round(b.lmsWeight * 100);
    this.maps = b.mapPool.join(', ');
  }

  private async load() {
    try {
      const [s, a] = await Promise.all([this.api.settings(), this.api.udtBrawlAdmin()]);
      if (s.udt.brawl) this.take(s.udt.brawl);
      this.admin.set(a);
      this.cdr.markForCheck();
    } catch {
      // the toast shows the error
    }
  }

  protected fallback() {
    const w = this.admin()?.window;
    return { from: w?.from ?? '', to: w?.to ?? '' };
  }

  protected dayName(d: number): string {
    // 2024-01-01 was a Monday.
    return this.i18n.whenDay(`2024-01-0${1 + d}`, 'weekdayShort');
  }

  protected when(iso: string): string {
    return this.i18n.when(iso, 'dayTime');
  }

  protected toggleDay(d: number, on: boolean) {
    if (!this.f) return;
    this.f.days = on
      ? [...new Set([...this.f.days, d])].sort()
      : this.f.days.filter((x) => x !== d);
  }

  protected async save() {
    const f = this.f;
    if (!f) return;
    // above the usual 16 bots only on purpose (start spots of the maps, the server's load)
    if (
      Number(f.sizeMax) > 16 &&
      !(await this.confirm.ask(this.i18n.t('brs.sizeAsk', { max: f.sizeMax }), {
        ok: this.i18n.t('common.save'),
      }))
    )
      return;
    this.busy.set(true);
    const int = (v: unknown, lo: number, hi: number) =>
      Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
    try {
      const s = await this.api.setUdtSettings({
        brawl: {
          ...f,
          sizeMin: int(f.sizeMin, 4, 32),
          sizeMax: int(f.sizeMax, 4, 32),
          lmsWeight: int(this.lmsPct, 0, 100) / 100,
          targetMin: int(f.targetMin, 10, 120),
          limitMin: int(f.limitMin, 15, 180),
          lockMin: int(f.lockMin, 15, 240),
          prizes: f.prizes.map((p) => int(p, 0, 200)),
          mapPool: this.maps
            .split(',')
            .map((m) => m.trim())
            .filter(Boolean),
        },
      });
      if (s.udt.brawl) this.take(s.udt.brawl);
      this.admin.set(await this.api.udtBrawlAdmin());
      this.saved.emit('brawl');
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
      this.cdr.markForCheck();
    }
  }

  protected async startSoon() {
    if (!(await this.confirm.ask(this.i18n.t('brs.startAsk'), { ok: this.i18n.t('brs.start') })))
      return;
    this.busy.set(true);
    try {
      await this.api.udtBrawlStart(5);
      this.admin.set(await this.api.udtBrawlAdmin());
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
      this.cdr.markForCheck();
    }
  }
}
