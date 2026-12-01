import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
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
 * Settings tab "Neuro Brawl" (decisions 399, 404): on/off, the window and the map pool each
 * Auto (the challenge window, the league's pool) or Manual, the size range, the mode, the
 * length, the prizes; the week's brawl now and a start in a few minutes (a test).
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
        </section>

        <!-- Mario 01.12.: Auto follows the default, Manual opens the inputs (decision 404). -->
        <section class="card">
          <div class="brs-head">
            <h2 id="brs-win">{{ 'brs.window' | t }}</h2>
            <na-segment
              [options]="autoOptions"
              [value]="ownWindow ? 'manual' : 'auto'"
              (valueChange)="setOwnWindow($event === 'manual')"
              labelledby="brs-win"
            />
          </div>
          @if (!ownWindow) {
            <div class="lgs-auto">
              <p class="small">{{ 'brs.windowAuto' | t }}</p>
              @if (autoWindow(); as w) {
                <ul class="lgs-chips">
                  @for (d of w.days; track d) {
                    <li>{{ dayName(d) }}</li>
                  }
                  <li>{{ w.from }}–{{ w.to }}</li>
                </ul>
              }
            </div>
          } @else {
            <div class="lgs-days" role="group" [attr.aria-label]="'brs.days' | t">
              @for (d of days; track d) {
                <button
                  type="button"
                  class="lgs-day"
                  [attr.aria-pressed]="f.days.includes(d)"
                  (click)="toggleDay(d); touch($event)"
                >
                  {{ dayName(d) }}
                </button>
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
            </div>
            @if (!f.days.length || !f.from || !f.to) {
              <p class="small warn">{{ 'brs.windowMissing' | t }}</p>
            }
          }
          <div class="row gap brs-lock">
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
            <span class="muted small">{{ 'brs.lockHint' | t }}</span>
          </div>
        </section>

        <section class="card">
          <h2>{{ 'brs.game' | t }}</h2>
          <span class="lgs-lbl" id="brs-mode">{{ 'brs.modeLbl' | t }}</span>
          <na-segment
            [options]="modes"
            [value]="f.mode"
            (valueChange)="f.mode = $event"
            labelledby="brs-mode"
          />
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
          </div>
          <!-- Mario 01.12.: drawn in a range, 8-16 by default; above 16 only on purpose. -->
          <p class="small" [class.warn]="(f.sizeMax ?? 16) > 16">
            {{
              ((f.sizeMax ?? 16) > 16 ? 'brs.sizeOver' : 'brs.sizeHint')
                | t: { min: f.sizeMin, max: f.sizeMax }
            }}
          </p>
          <div class="row gap">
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
        </section>

        <section class="card">
          <h2>{{ 'brs.prizes' | t }}</h2>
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
        </section>

        <section class="card">
          <div class="brs-head">
            <h2 id="brs-maps">{{ 'brs.maps' | t }}</h2>
            <na-segment
              [options]="autoOptions"
              [value]="ownMaps ? 'manual' : 'auto'"
              (valueChange)="setOwnMaps($event === 'manual')"
              labelledby="brs-maps"
            />
          </div>
          @if (!ownMaps) {
            <div class="lgs-auto">
              <p class="small">
                {{ 'brs.mapsAuto' | t }} · {{ 'lgs.mapsN' | t: { n: autoMaps().length } }}
              </p>
              @if (autoMaps().length) {
                <ul class="lgs-chips">
                  @for (m of autoMaps(); track m) {
                    <li>{{ m }}</li>
                  }
                </ul>
              }
            </div>
          } @else {
            <div class="lgs-maphead">
              <input
                class="lgs-mapsearch"
                name="brMapSearch"
                [ngModel]="mapFilter()"
                (ngModelChange)="mapFilter.set($event)"
                [placeholder]="'form.mapSearch' | t"
                [attr.aria-label]="'form.mapSearch' | t"
              />
              <span class="grow"></span>
              <button type="button" (click)="allMaps(true); touch($event)">
                {{ 'form.mapAll' | t }}
              </button>
              <button type="button" (click)="allMaps(false); touch($event)">
                {{ 'form.mapNone' | t }}
              </button>
            </div>
            <div class="lgs-maps">
              @for (m of shownMaps(); track m.id) {
                <label class="lgs-map" [class.on]="f.mapPool.includes(m.id)" [title]="m.id">
                  <input
                    type="checkbox"
                    [checked]="f.mapPool.includes(m.id)"
                    (change)="toggleMap(m.id)"
                  />
                  <span class="lgs-mid">{{ m.id }}</span>
                  <span class="lgs-mt">{{
                    m.ideal ? ('brs.ideal' | t: { p: m.ideal }) : ('brs.idealNone' | t)
                  }}</span>
                </label>
              } @empty {
                <p class="muted small">{{ 'lgs.mapsNone' | t }}</p>
              }
            </div>
            <div class="lgs-addmap">
              <input
                name="brNewMap"
                [(ngModel)]="newMap"
                placeholder="DM-Example"
                [attr.aria-label]="'form.addMap' | t"
              />
              <button type="button" [disabled]="!newMap.trim()" (click)="addMap(); touch($event)">
                {{ 'form.addMap' | t }}
              </button>
            </div>
            <p class="small" [class.warn]="!f.mapPool.length" [class.muted]="f.mapPool.length">
              {{
                f.mapPool.length
                  ? ('brs.mapCount' | t: { n: f.mapPool.length, m: mapChoices().length })
                  : ('brs.mapsMissing' | t)
              }}
            </p>
          }
        </section>

        <div class="row brs-save">
          <button type="submit" class="primary" [disabled]="busy() || !valid()">
            {{ 'common.save' | t }}
          </button>
        </div>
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
    .brs-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      margin-bottom: 12px;
    }
    .brs-head h2 {
      margin: 0;
    }
    .brs-lock {
      margin-top: 16px;
      padding-top: 14px;
      border-top: 1px solid var(--border);
      align-items: center;
    }
    na-segment {
      margin-bottom: 12px;
    }
    .brs-head na-segment {
      margin-bottom: 0;
    }
    .warn {
      color: var(--hot-text);
    }
    .lgs-maphead {
      align-items: center;
    }
    .lgs-maphead .lgs-mapsearch {
      flex: 1 1 180px;
      width: auto;
    }
    .lgs-maphead .grow {
      display: none;
    }
    .brs-save {
      margin: 0 0 22px;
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
  /** Manual window / map pool (else Auto: the challenge window, the league's pool). */
  protected ownWindow = false;
  protected ownMaps = false;
  protected newMap = '';
  protected readonly mapFilter = signal('');
  /** Bumped when the pool changes (the map lists follow). */
  private readonly poolRev = signal(0);
  protected readonly autoOptions: Choice<'auto' | 'manual'>[] = [
    { value: 'auto', label: 'brs.auto' },
    { value: 'manual', label: 'brs.manual' },
  ];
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
    this.ownWindow = b.days.length > 0 || !!b.from || !!b.to;
    this.ownMaps = b.mapPool.length > 0;
    this.poolRev.update((n) => n + 1);
  }

  /** What Auto uses (from the admin view). */
  protected readonly autoWindow = computed(() => this.admin()?.auto?.window ?? null);
  protected readonly autoMaps = computed(() => this.admin()?.auto?.maps ?? []);

  /** The pool's deathmatch maps, plus the ones picked by hand. */
  protected readonly mapChoices = computed(() => {
    this.poolRev();
    const out = new Map<string, { id: string; ideal: string | null }>();
    for (const m of this.admin()?.choices ?? []) out.set(m.id, m);
    for (const id of this.f?.mapPool ?? []) if (!out.has(id)) out.set(id, { id, ideal: null });
    return [...out.values()].sort((a, b) => a.id.localeCompare(b.id));
  });

  protected readonly shownMaps = computed(() => {
    const q = this.mapFilter().trim().toLowerCase();
    const all = this.mapChoices();
    return q ? all.filter((m) => m.id.toLowerCase().includes(q)) : all;
  });

  /** Manual needs days and times, and at least one map. */
  protected valid(): boolean {
    const f = this.f;
    if (!f) return false;
    if (this.ownWindow && (!f.days.length || !f.from || !f.to)) return false;
    return !this.ownMaps || f.mapPool.length > 0;
  }

  protected setOwnWindow(own: boolean) {
    const f = this.f;
    if (!f) return;
    this.ownWindow = own;
    // Manual starts with what Auto uses now.
    const w = this.autoWindow();
    if (own && w && !f.days.length) f.days = [...w.days];
    if (own && w && !f.from) f.from = w.from;
    if (own && w && !f.to) f.to = w.to;
  }

  protected setOwnMaps(own: boolean) {
    const f = this.f;
    if (!f) return;
    this.ownMaps = own;
    if (own && !f.mapPool.length) f.mapPool = [...this.autoMaps()];
    this.poolRev.update((n) => n + 1);
  }

  protected toggleMap(m: string) {
    const f = this.f;
    if (!f) return;
    f.mapPool = f.mapPool.includes(m) ? f.mapPool.filter((x) => x !== m) : [...f.mapPool, m];
    this.poolRev.update((n) => n + 1);
  }

  /** All / none of the maps shown (the search narrows them); the rest of the pool stays. */
  protected allMaps(on: boolean) {
    const f = this.f;
    if (!f) return;
    const shown = this.shownMaps().map((m) => m.id);
    f.mapPool = on
      ? [...new Set([...f.mapPool, ...shown])]
      : f.mapPool.filter((id) => !shown.includes(id));
    this.poolRev.update((n) => n + 1);
  }

  protected addMap() {
    const f = this.f;
    const id = this.newMap.trim();
    if (f && id && !f.mapPool.includes(id)) f.mapPool = [...f.mapPool, id];
    this.newMap = '';
    this.poolRev.update((n) => n + 1);
  }

  /** A button changed the form: tell the form (it marks the tab as unsaved). */
  protected touch(e: Event) {
    e.target?.dispatchEvent(new Event('change', { bubbles: true }));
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

  protected dayName(d: number): string {
    // 2024-01-01 was a Monday.
    return this.i18n.whenDay(`2024-01-0${1 + d}`, 'weekdayShort');
  }

  protected when(iso: string): string {
    return this.i18n.when(iso, 'dayTime');
  }

  protected toggleDay(d: number) {
    if (!this.f) return;
    this.f.days = this.f.days.includes(d)
      ? this.f.days.filter((x) => x !== d)
      : [...this.f.days, d].sort();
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
          // Auto: empty (the server uses the default)
          days: this.ownWindow ? f.days : [],
          from: this.ownWindow ? f.from : '',
          to: this.ownWindow ? f.to : '',
          mapPool: this.ownMaps ? f.mapPool : [],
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
