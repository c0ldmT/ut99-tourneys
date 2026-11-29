import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Guides } from './guide';
import { Segment, type Choice } from './choice';
import { UdtStaminaLog } from './udt-stamina-log';
import { UdtStaminaMeter } from './udt-stamina-meter';
import { Api } from '../core/api';
import { I18n, TPipe, WhenPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import type { UdtRosterBot, UdtStaminaView } from '../core/types';

type Row = UdtStaminaView['bots'][number] & {
  bot: UdtRosterBot;
  place: string;
  /** Plays in a lineup or sits on the bench (the automatic rest looks at these). */
  lined: boolean;
};

/**
 * Stamina on My team (decisions 371-373): every bot with its meter (tired limit marked, the
 * stamina it will have at the next game), what happens next, resting one bot or all tired ones
 * up to a target, the automatic rest before each draw with its daily limit, and the log.
 */
@Component({
  selector: 'udt-stamina-card',
  imports: [TPipe, WhenPipe, NeuroPipe, Segment, UdtStaminaMeter, UdtStaminaLog],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (view(); as v) {
      <section class="card sta" id="stamina" [class.alert]="tired().length > 0">
        <div class="head">
          <div class="ttl">
            <h2>{{ 'udt.stamina' | t }}</h2>
            <p class="muted small">{{ 'udt.sta.lead' | t: { n: limit() } }}</p>
          </div>
          <label class="switch auto-sw" [class.on]="auto()?.on"
            ><input
              type="checkbox"
              name="autoRest"
              [checked]="auto()?.on"
              [disabled]="busy()"
              (change)="setAuto({ on: $any($event.target).checked })"
            /><span class="tr"></span><b>{{ 'udt.sta.auto' | t }}</b></label
          >
        </div>

        <div class="facts">
          <div>
            <span class="kl">{{ 'udt.sta.nextGame' | t }}</span>
            @if (v.next; as n) {
              <b>{{ n.at | when: 'relShort' }}</b>
              <small class="muted">{{ nextLabel() }}</small>
            } @else {
              <b class="muted">{{ 'udt.sta.noGame' | t }}</b>
            }
          </div>
          <div>
            <span class="kl">{{ 'udt.sta.marketDay' | t }}</span>
            <b>{{ v.nextDayAt | when: 'relShort' }}</b>
            <small class="up">+{{ v.rules.perDay }} {{ 'udt.sta.perDay' | t }}</small>
          </div>
          <div>
            <span class="kl">{{ 'udt.sta.perGame' | t }}</span>
            <b class="down">−{{ v.rules.perGame }}</b>
            <small class="muted">{{ 'udt.sta.perGameHint' | t }}</small>
          </div>
          <div>
            <span class="kl">{{ 'udt.sta.tiredBelow' | t }}</span>
            <b>{{ limit() }}</b>
            <small class="muted">{{ 'udt.sta.tiredHint' | t }}</small>
          </div>
        </div>

        <div class="rows">
          @for (r of rows(); track r.botId) {
            @let o = outlook(r);
            <div class="r" [class.tired]="r.tired" [class.out]="r.striking">
              <button type="button" class="who" (click)="open.emit(r.botId)">
                <span class="udt-chip r-{{ r.bot.rarity }}"
                  ><span>{{ r.bot.effective.skill }}</span></span
                >
                <span class="nm"
                  ><b>{{ r.bot.name }}</b
                  ><small class="muted">{{ r.place }}</small></span
                >
              </button>
              <div class="m">
                <div class="mt">
                  <b class="v mono">{{ r.stamina }}</b>
                  @if (r.tired) {
                    <span class="sta-tired">{{ 'udt.tired' | t }}</span>
                  }
                  <span class="o small {{ o.tone }}">{{ o.key | t: { n: o.n } }}</span>
                </div>
                <udt-stamina-meter [value]="r.stamina" [limit]="limit()" [to]="r.atNext" />
                @if (r.loss !== v.rules.perGame || r.gain !== v.rules.perDay) {
                  <!-- Traits change the numbers (iron lung, quick recovery …): this bot's own. -->
                  <small class="muted fx"
                    >−{{ r.loss }} {{ 'udt.sta.perGameShort' | t }} · +{{ r.gain }}
                    {{ 'udt.sta.perDayShort' | t }}</small
                  >
                }
              </div>
              <div class="act">
                @if (!r.striking && r.stamina < goal()) {
                  <button
                    type="button"
                    [disabled]="busy() || tooDear(restCost(r))"
                    [title]="'udt.sta.restTo' | t: { n: goal() }"
                    (click)="restOne(r)"
                  >
                    +{{ goal() - r.stamina }} · {{ restCost(r) | neuro }}
                  </button>
                }
              </div>
            </div>
          }
        </div>

        <div class="bar">
          <div class="tgt">
            <span class="kl">{{ 'udt.sta.restUpTo' | t }}</span>
            <na-segment
              [options]="targets()"
              [value]="auto()?.target ?? 60"
              (valueChange)="setAuto({ target: $event })"
              [disabled]="busy()"
              label="udt.sta.restUpTo"
            />
          </div>
          @if (tired().length) {
            <div class="all">
              <button
                type="button"
                class="primary"
                [disabled]="busy() || tooDear(tiredCost())"
                (click)="restAll()"
              >
                {{ 'udt.sta.restAll' | t: { n: tired().length } }} · {{ tiredCost() | neuro }}
              </button>
              @if (tooDear(tiredCost())) {
                <span class="lack">{{
                  'common.lack' | t: { n: (tiredCost() - spendable()! | neuro) }
                }}</span>
              }
            </div>
          } @else {
            <span class="muted small">{{ 'udt.sta.noneTired' | t }}</span>
          }
        </div>

        @if (auto(); as a) {
          @if (a.on) {
            <div class="autobox">
              <p class="small">{{ 'udt.sta.autoOn' | t: { n: goal(), lim: limit() } }}</p>
              <div class="tgt">
                <span class="kl">{{ 'udt.sta.daily' | t }}</span>
                <na-segment
                  [options]="dailies"
                  [value]="a.daily"
                  (valueChange)="setAuto({ daily: $event })"
                  [disabled]="busy()"
                  label="udt.sta.daily"
                />
                <span class="muted small">{{
                  (a.daily ? 'udt.sta.spent' : 'udt.sta.spentFree')
                    | t: { n: (a.spentToday | neuro), max: (a.daily | neuro) }
                }}</span>
              </div>
            </div>
          } @else {
            <p class="muted small offhint">{{ 'udt.sta.autoOff' | t }}</p>
          }
        }

        <details class="log" open>
          <summary>
            {{ 'udt.sta.log' | t }}
            <span class="muted small">{{ 'udt.sta.logHint' | t }}</span>
          </summary>
          <udt-stamina-log [entries]="v.log" [names]="names()" [limit]="5" />
        </details>
        <button type="button" class="link small help" (click)="guides.open('team', 'stamina')">
          {{ 'udt.staminaHelp.title' | t }}
        </button>
      </section>
    }
  `,
  styles: `
    .sta {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .sta.alert {
      border-color: color-mix(in srgb, var(--danger) 45%, transparent);
    }
    .head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px 20px;
      flex-wrap: wrap;
    }
    .ttl {
      flex: 1 1 260px;
      min-width: 0;
    }
    .ttl h2 {
      margin: 0 0 4px;
    }
    .ttl p {
      margin: 0;
    }
    .auto-sw {
      padding: 8px 12px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
    }
    .auto-sw.on {
      background: color-mix(in srgb, var(--accent) 14%, transparent);
    }
    .facts {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
    .facts > div {
      display: flex;
      flex-direction: column;
      gap: 2px;
      padding: 8px 12px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      min-width: 0;
    }
    .facts b {
      font-family: var(--font-mono);
      font-size: var(--fs-md);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .facts small {
      font-size: var(--fs-xs);
    }
    .kl {
      font-size: var(--fs-xs);
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .up,
    .o.ok {
      color: var(--live);
    }
    .down,
    .o.bad {
      color: var(--danger);
    }
    .o.auto {
      color: var(--accent);
    }
    .rows {
      display: flex;
      flex-direction: column;
    }
    .r {
      display: grid;
      grid-template-columns: 210px minmax(0, 1fr) 150px;
      align-items: center;
      gap: 8px 16px;
      padding: 10px 0;
      border-top: 1px solid var(--border);
    }
    .r.out {
      opacity: 0.6;
    }
    .who {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      gap: 10px;
      min-width: 0;
      width: 100%;
      min-height: 40px;
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      text-align: left;
      cursor: pointer;
    }
    .who .udt-chip {
      width: 30px;
      height: 38px;
    }
    .nm {
      display: flex;
      flex-direction: column;
      min-width: 0;
    }
    .nm b,
    .nm small {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .who:hover b {
      color: var(--accent);
    }
    .m {
      display: flex;
      flex-direction: column;
      gap: 6px;
      min-width: 0;
    }
    .mt {
      display: flex;
      align-items: baseline;
      flex-wrap: wrap;
      gap: 2px 10px;
    }
    .v {
      font-size: var(--fs-lg);
    }
    .r.tired .v {
      color: var(--danger);
    }
    .fx {
      font-size: var(--fs-2xs);
    }
    .act {
      display: flex;
      justify-content: flex-end;
    }
    .act button {
      white-space: nowrap;
    }
    .help {
      align-self: flex-start;
    }
    .bar,
    .autobox {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px 16px;
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
    }
    .autobox {
      flex-direction: column;
      align-items: stretch;
      background: color-mix(in srgb, var(--accent) 8%, transparent);
    }
    .autobox p {
      margin: 0;
    }
    .tgt {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px 12px;
    }
    .all {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 4px;
    }
    .offhint {
      margin: -4px 0 0;
    }
    .log summary {
      cursor: pointer;
      font-weight: 600;
      padding: 4px 0;
    }
    .log summary span {
      font-weight: 400;
      margin-left: 6px;
    }
    .log udt-stamina-log {
      display: block;
      margin-top: 8px;
    }
    @media (max-width: 900px) {
      .facts {
        grid-template-columns: repeat(2, minmax(0, 1fr));
      }
    }
    @media (max-width: 640px) {
      .r {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .facts b {
        font-size: var(--fs-sm);
        white-space: normal;
      }
      .m {
        grid-column: 1 / -1;
        grid-row: 2;
      }
      .all {
        align-items: stretch;
        width: 100%;
      }
      .all button {
        width: 100%;
      }
    }
  `,
})
export class UdtStaminaCard {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly route = inject(ActivatedRoute);
  private scrolled = false;
  protected readonly guides = inject(Guides);
  readonly roster = input.required<UdtRosterBot[]>();
  readonly spendable = input<number | null>(null);
  /** A bot's stamina changed here: the page loads its view again. */
  readonly changed = output<void>();
  readonly open = output<string>();
  protected readonly view = signal<UdtStaminaView | null>(null);
  protected readonly busy = signal(false);
  protected readonly limit = computed(() => this.view()?.rules.tiredBelow ?? 40);
  protected readonly auto = computed(() => this.view()?.auto ?? null);
  /** The stamina resting goes up to (target 0: just fit). */
  protected readonly goal = computed(() => {
    const t = this.auto()?.target ?? 60;
    return Math.min(100, Math.max(t, this.limit()));
  });
  protected readonly targets = computed<Choice<number>[]>(() =>
    [0, 60, 80, 100].map((v) =>
      v === 0
        ? { value: 0, label: 'udt.sta.justFit', params: { n: this.limit() } }
        : { value: v, text: String(v) },
    ),
  );
  protected readonly dailies: Choice<number>[] = [150, 300, 600, 0].map((v) =>
    v === 0 ? { value: 0, label: 'udt.sta.noLimit' } : { value: v, text: `${v} N` },
  );
  protected readonly rows = computed<Row[]>(() => {
    const v = this.view();
    if (!v) return [];
    const byId = new Map(v.bots.map((b) => [b.botId, b]));
    const order = (b: UdtRosterBot) =>
      b.striking
        ? 90
        : b.dmSlot
          ? b.dmSlot
          : b.mhSlot
            ? 10 + b.mhSlot
            : b.bench
              ? 20 + b.bench
              : 30;
    return this.roster()
      .flatMap((bot) => {
        const s = byId.get(bot.botId);
        return s
          ? [
              {
                ...s,
                bot,
                place: this.placeOf(bot),
                lined: !!(bot.dmSlot || bot.mhSlot || bot.bench),
              },
            ]
          : [];
      })
      .sort((a, b) => order(a.bot) - order(b.bot));
  });
  protected readonly tired = computed(() => this.rows().filter((r) => r.tired && !r.striking));
  protected readonly tiredCost = computed(() =>
    this.tired().reduce((n, r) => n + Math.round((this.goal() - r.stamina) * r.restPrice), 0),
  );
  protected readonly names = computed(
    () => new Map(this.roster().map((b) => [b.botId, b.name] as const)),
  );

  constructor() {
    // A new roster (the page loaded again, e.g. after the bot panel rested a bot): load again.
    effect(() => {
      this.roster();
      untracked(() => void this.load());
    });
  }

  private async load() {
    try {
      this.view.set(await this.api.udtStamina());
      // Opened from "For you" (#stamina): scroll here once the card is drawn.
      if (!this.scrolled && this.route.snapshot.fragment === 'stamina') {
        this.scrolled = true;
        setTimeout(() =>
          document
            .getElementById('stamina')
            ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
        );
      }
    } catch {
      // quiet: the card stays as it was
    }
  }

  private placeOf(b: UdtRosterBot): string {
    const parts: string[] = [];
    if (b.dmSlot) parts.push(this.i18n.t('udt.panel.dmSlot', { n: b.dmSlot }));
    if (b.mhSlot) parts.push(this.i18n.t('udt.panel.mhSlot', { n: b.mhSlot }));
    if (b.bench) parts.push(this.i18n.t('udt.panel.bench', { n: b.bench }));
    if (b.striking) return this.i18n.t('peek.striking');
    return parts.length ? parts.join(' · ') : this.i18n.t('udt.sta.notLined');
  }

  /** What the row says about the coming days. */
  protected outlook(r: Row): { key: string; n: number; tone: 'ok' | 'bad' | 'auto' | '' } {
    const v = this.view()!;
    if (r.striking) return { key: 'udt.sta.o.striking', n: 0, tone: 'bad' };
    if (r.atNext !== null) {
      if (r.atNext < this.limit())
        return this.auto()?.on && r.lined
          ? { key: 'udt.sta.o.auto', n: this.goal(), tone: 'auto' }
          : { key: 'udt.sta.o.stillTired', n: r.atNext, tone: 'bad' };
      if (r.tired) return { key: 'udt.sta.o.fitAgain', n: r.atNext, tone: 'ok' };
      if (r.atNext > r.stamina) return { key: 'udt.sta.o.atNext', n: r.atNext, tone: '' };
    } else if (r.tired) {
      const after = Math.min(100, r.stamina + r.gain);
      return { key: 'udt.sta.o.afterDay', n: after, tone: after >= this.limit() ? 'ok' : 'bad' };
    }
    void v;
    return { key: 'udt.sta.o.games', n: r.gamesLeft, tone: '' };
  }

  protected restCost(r: Row): number {
    return Math.round((this.goal() - r.stamina) * r.restPrice);
  }

  protected tooDear(n: number): boolean {
    const s = this.spendable();
    return s !== null && n > s;
  }

  protected nextLabel(): string {
    const n = this.view()?.next;
    if (!n) return '';
    return n.title ?? this.i18n.t(`udt.sta.next.${n.kind}`);
  }

  private async act(fn: () => Promise<UdtStaminaView | unknown>, reload = true) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const r = await fn();
      if (r && typeof r === 'object' && 'bots' in r) this.view.set(r as UdtStaminaView);
      if (reload) this.changed.emit();
    } catch {
      // the toast says why
    } finally {
      this.busy.set(false);
    }
  }

  protected restOne(r: Row) {
    return this.act(() => this.api.udtRest(r.botId, this.goal() - r.stamina));
  }

  protected restAll() {
    return this.act(() => this.api.udtRestTired(this.auto()?.target ?? 60));
  }

  protected setAuto(patch: Partial<{ on: boolean; target: number; daily: number }>) {
    const a = this.auto();
    if (!a) return;
    const body = { on: a.on, target: a.target, daily: a.daily, ...patch };
    const ok = 'on' in patch ? (body.on ? 'ok.udt.autoRestOn' : 'ok.udt.autoRestOff') : null;
    return this.act(() => this.api.udtAutoRest(body, ok), false);
  }
}
