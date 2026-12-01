import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import type { UdtRosterBot } from '../core/types';
import { UdtStaminaMeter } from './udt-stamina-meter';

/** What is picked for: a cup or a challenge, its name, places and mode. */
export interface PickTarget {
  kind: 'cup' | 'challenge';
  id: string;
  title: string;
  teamSize: number;
  mode: 'dm' | 'mh';
  /** The bots picked now (null: the lineup plays). */
  picks: string[] | null;
  /** The cup's limit of bots of skill 6-7 (null or missing: none). */
  starLimit?: number | null;
  /** The cup's highest skill of a bot (decision 405; null or missing: none). */
  skillCap?: number | null;
}

/**
 * Picks the bots of one cup or challenge (decision 383): the roster as tiles, picked ones
 * numbered in the order they play. Quick actions take the current lineup or go back to it
 * (no picks). Picked bots play even tired - the dialog says so; places a picked bot cannot fill
 * (striking, playing elsewhere) come from the lineup at the draw.
 */
@Component({
  selector: 'udt-pick-dialog',
  imports: [TPipe, UdtStaminaMeter],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="pkd" aria-labelledby="pkd-title" (close)="target.set(null)">
      @if (target(); as tg) {
        <header>
          <div>
            <div class="kpi udt-kick">
              {{ (tg.kind === 'cup' ? 'udt.pick.kickCup' : 'udt.pick.kickChallenge') | t }}
            </div>
            <h2 id="pkd-title" class="disp">{{ tg.title }}</h2>
          </div>
          <button type="button" class="x" [attr.aria-label]="'toast.close' | t" (click)="close()">
            ×
          </button>
        </header>
        <div class="body">
          <p class="lead small">{{ 'udt.pick.lead' | t: { n: tg.teamSize } }}</p>
          <div class="quick">
            <button type="button" (click)="takeLineup()" [disabled]="!lineupIds().length">
              {{ 'udt.pick.takeLineup' | t }}
            </button>
            <button type="button" (click)="chosen.set([])" [disabled]="!chosen().length">
              {{ 'udt.pick.followLineup' | t }}
            </button>
            <span class="count mono" [class.full]="chosen().length === tg.teamSize">
              {{ chosen().length }} / {{ tg.teamSize }}
            </span>
          </div>
          @if (roster(); as list) {
            <div class="tiles" role="group" [attr.aria-label]="'udt.pick.roster' | t">
              @for (b of list; track b.botId) {
                <button
                  type="button"
                  class="tile r-{{ b.rarity }}"
                  [class.on]="order(b.botId) > 0"
                  [attr.aria-pressed]="order(b.botId) > 0"
                  [disabled]="b.striking || (order(b.botId) === 0 && full())"
                  (click)="toggle(b.botId)"
                >
                  <span class="top">
                    <span class="sk mono">{{ b.effective.skill }}</span>
                    <span class="nm">{{ b.name }}</span>
                    @if (order(b.botId); as n) {
                      <span class="ord mono">{{ n }}</span>
                    }
                  </span>
                  <udt-stamina-meter [value]="b.stamina" [limit]="tiredBelow()" />
                  <span class="meta small">
                    @if (slotOf(b); as s) {
                      <span class="chip">{{ s }}</span>
                    }
                    @if (b.striking) {
                      <span class="sta-tired">{{ 'udt.pick.striking' | t }}</span>
                    } @else if (b.stamina < tiredBelow()) {
                      <span class="sta-tired">{{ 'udt.tired' | t }}</span>
                    }
                    <span class="muted">{{ b.stamina }}</span>
                  </span>
                </button>
              }
            </div>
          } @else {
            <p class="muted small">…</p>
          }
          @if (overSkill().length) {
            <p class="warn small">
              {{
                'udt.pick.skillWarn'
                  | t: { list: overSkill().join(', '), n: target()?.skillCap ?? 0 }
              }}
            </p>
          }
          @if (overStars(); as n) {
            <p class="warn small">{{ 'udt.pick.starWarn' | t: { n } }}</p>
          }
          @if (tiredPicked().length) {
            <p class="warn small">
              {{ 'udt.pick.tiredWarn' | t: { list: tiredPicked().join(', '), n: tiredBelow() } }}
            </p>
          }
          @if (!chosen().length) {
            <p class="muted small">{{ 'udt.pick.none' | t }}</p>
          } @else if (chosen().length < tg.teamSize) {
            <p class="muted small">
              {{ 'udt.pick.fill' | t: { n: tg.teamSize - chosen().length } }}
            </p>
          }
        </div>
        <footer>
          <button type="button" (click)="close()">{{ 'common.cancel' | t }}</button>
          <button type="button" class="primary udt" [disabled]="busy()" (click)="save()">
            {{ 'common.save' | t }}
          </button>
        </footer>
      }
    </dialog>
  `,
  styles: `
    .pkd {
      width: min(720px, calc(100vw - 16px));
      max-height: min(92vh, 900px);
      padding: 0;
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      background: var(--panel);
      color: var(--text);
    }
    .pkd::backdrop {
      background: color-mix(in srgb, var(--bg) 78%, transparent);
    }
    header {
      display: flex;
      align-items: flex-start;
      gap: 12px;
      padding: 14px 18px 12px;
      border-bottom: 1px solid var(--border);
    }
    header > div {
      flex: 1;
      min-width: 0;
    }
    header h2 {
      margin: 2px 0 0;
      font-size: var(--fs-2xl);
      overflow-wrap: anywhere;
    }
    .x {
      background: none;
      border: 0;
      color: var(--muted);
      font-size: var(--fs-2xl);
    }
    .body {
      padding: 14px 18px;
      display: grid;
      gap: 12px;
    }
    .lead {
      margin: 0;
      color: var(--text-2);
    }
    .quick {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .count {
      margin-left: auto;
      color: var(--muted);
      font-size: var(--fs-sm);
    }
    .count.full {
      color: var(--udt);
    }
    .tiles {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
      gap: 8px;
    }
    .tile {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      justify-content: stretch;
      gap: 6px;
      justify-items: stretch;
      text-align: left;
      padding: 9px 11px;
      border-radius: var(--radius);
      border: 1px solid var(--line);
      border-left: 3px solid var(--rc);
      background: var(--panel-2);
      color: var(--text);
      min-height: 44px;
    }
    .tile.on {
      border-color: var(--udt);
      border-left-color: var(--rc);
      background: color-mix(in srgb, var(--udt) 12%, var(--panel-2));
    }
    .tile:disabled {
      opacity: 0.45;
    }
    .top {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }
    .sk {
      flex: none;
      width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border: 1px solid var(--rc);
      border-radius: var(--radius-xs);
      color: var(--rt);
      font-size: var(--fs-sm);
      font-weight: 700;
    }
    .nm {
      flex: 1;
      min-width: 0;
      font-weight: 700;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .ord {
      flex: none;
      width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border-radius: var(--radius-pill);
      background: var(--udt);
      color: var(--bg);
      font-weight: 700;
      font-size: var(--fs-sm);
    }
    .meta {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }
    .meta .muted {
      margin-left: auto;
      font-family: var(--font-mono);
    }
    .chip {
      font-size: var(--fs-2xs);
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--text-2);
      padding: 1px 6px;
      border-radius: var(--radius-pill);
      background: var(--panel-3);
    }
    .warn {
      margin: 0;
      padding: 8px 12px;
      border-radius: var(--radius);
      color: var(--hot-text);
      background: color-mix(in srgb, var(--hot) 10%, transparent);
    }
    .body > .muted {
      margin: 0;
    }
    footer {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 12px 18px;
      border-top: 1px solid var(--border);
    }
  `,
})
export class UdtPickDialog {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  /** The new picks after saving (null: the lineup plays). */
  readonly saved = output<string[] | null>();
  protected readonly target = signal<PickTarget | null>(null);
  protected readonly roster = signal<UdtRosterBot[] | null>(null);
  protected readonly tiredBelow = signal(40);
  protected readonly chosen = signal<string[]>([]);
  protected readonly busy = signal(false);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  protected readonly full = computed(() => this.chosen().length >= (this.target()?.teamSize ?? 0));
  /** The lineup of the mode in its order, the bench after it (what plays without picks). */
  protected readonly lineupIds = computed(() => {
    const mh = this.target()?.mode === 'mh';
    const list = this.roster() ?? [];
    const slot = (b: UdtRosterBot) => (mh ? b.mhSlot : b.dmSlot);
    return [
      ...list.filter((b) => slot(b) !== null).sort((a, b) => slot(a)! - slot(b)!),
      ...list
        .filter((b) => slot(b) === null && b.bench !== null)
        .sort((a, b) => a.bench! - b.bench!),
    ]
      .filter((b) => !b.striking)
      .map((b) => b.botId);
  });
  /** Picked bots above the cup's skill cap (they do not play, decision 405). */
  protected readonly overSkill = computed(() => {
    const cap = this.target()?.skillCap;
    if (cap === null || cap === undefined) return [];
    return (this.roster() ?? [])
      .filter((b) => this.chosen().includes(b.botId) && b.skill > cap)
      .map((b) => b.name);
  });
  /** More picked bots of skill 6-7 than the cup allows: its limit, else 0. */
  protected readonly overStars = computed(() => {
    const limit = this.target()?.starLimit;
    if (limit === null || limit === undefined) return 0;
    const stars = (this.roster() ?? []).filter(
      (b) => this.chosen().includes(b.botId) && b.effective.skill >= 6,
    ).length;
    return stars > limit ? limit : 0;
  });
  protected readonly tiredPicked = computed(() =>
    (this.roster() ?? [])
      .filter((b) => this.chosen().includes(b.botId) && b.stamina < this.tiredBelow())
      .map((b) => b.name),
  );

  async open(t: PickTarget): Promise<void> {
    this.target.set(t);
    this.chosen.set([...(t.picks ?? [])]);
    this.roster.set(null);
    const d = this.dlg().nativeElement;
    if (!d.open) d.showModal();
    const [v, s] = await Promise.all([
      this.api.udt().catch(() => null),
      this.api.udtStamina().catch(() => null),
    ]);
    if (this.target() !== t) return;
    if (s) this.tiredBelow.set(s.rules.tiredBelow);
    const mh = t.mode === 'mh';
    const rank = (b: UdtRosterBot) => {
      const sl = mh ? b.mhSlot : b.dmSlot;
      return sl !== null ? sl : b.bench !== null ? 100 + b.bench : 1000;
    };
    this.roster.set([...(v?.roster ?? [])].sort((a, b) => rank(a) - rank(b) || b.skill - a.skill));
  }

  close(): void {
    this.dlg().nativeElement.close();
  }

  protected order(id: string): number {
    return this.chosen().indexOf(id) + 1;
  }

  protected toggle(id: string): void {
    const c = this.chosen();
    if (c.includes(id)) this.chosen.set(c.filter((x) => x !== id));
    else if (c.length < (this.target()?.teamSize ?? 0)) this.chosen.set([...c, id]);
  }

  /** The lineup as it would play now (its first places), as picks. */
  protected takeLineup(): void {
    this.chosen.set(this.lineupIds().slice(0, this.target()?.teamSize ?? 0));
  }

  /** "DM 1", "MH 2" or "Bench" for a bot in the lineup. */
  protected slotOf(b: UdtRosterBot): string {
    const mh = this.target()?.mode === 'mh';
    const s = mh ? b.mhSlot : b.dmSlot;
    if (s !== null) return `${mh ? 'MH' : 'DM'} ${s}`;
    return b.bench !== null ? this.i18n.t('udt.pick.bench') : '';
  }

  protected async save(): Promise<void> {
    const t = this.target();
    if (!t) return;
    this.busy.set(true);
    try {
      const r = await this.api.udtPicks(t.kind, t.id, this.chosen());
      this.saved.emit(r.picks);
      this.close();
    } catch {
      // the toast says why
    } finally {
      this.busy.set(false);
    }
  }
}
