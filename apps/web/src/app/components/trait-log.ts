import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { traitByMod, traitLogKind, type TraitLogKind } from '@tourney/udt';
import { I18n, TPipe } from '../core/i18n';
import { mmss } from '../core/live';
import type { MatchPlayerView, TraitGameStats } from '../core/types';

interface TraitRow {
  key: string;
  /** Dictionary keys of the name and effect; the mod code when the trait is unknown. */
  name: string;
  rarity: string;
  kind: TraitLogKind;
  /** Dictionary key of what a use is and its parameters. */
  uses: { key: string; n: number };
  /** Dictionary key of the effect (counter traits) and its numbers. */
  effect: { key: string; v: number; w: number } | null;
  sec: number;
  kills: number;
  deaths: number;
  episodes: { time: string; at: number; sec: number; kills: number; died: boolean }[];
  /** Episode traits: how they ended - with a kill, the bot's death, or quietly. */
  outcome: { kill: number; died: number; quiet: number } | null;
}

/** What a use of each counter trait is, and its effect text (dictionary `trait.log.*`). */
const COUNTER: Record<string, { uses: string; effect: string }> = {
  kamikaze: { uses: 'trait.log.flakKills', effect: '' },
  'shuffle-dancer': { uses: 'trait.log.dodges', effect: '' },
  'starter-armour': { uses: 'trait.log.spawns', effect: 'trait.log.armour' },
  'thick-skin': { uses: 'trait.log.hits', effect: 'trait.log.prevented' },
  'glass-cannon': { uses: 'trait.log.hits', effect: 'trait.log.glass' },
  vampire: { uses: 'trait.log.heals', effect: 'trait.log.healed' },
  // mod 0.18.0 (decision 242)
  'ammo-hoarder': { uses: 'trait.log.ammoTimes', effect: 'trait.log.ammo' },
  'monster-bane': { uses: 'trait.log.hits', effect: 'trait.log.extra' },
  'splash-expert': { uses: 'trait.log.hits', effect: 'trait.log.extra' },
  'titan-slayer': { uses: 'trait.log.hits', effect: 'trait.log.extra' },
  assassin: { uses: 'trait.log.backstabs', effect: 'trait.log.extra' },
  pathfinder: { uses: 'trait.log.boosted', effect: '' },
  regeneration: { uses: 'trait.log.heals', effect: 'trait.log.healed' },
  juggernaut: { uses: 'trait.log.hits', effect: 'trait.log.prevented' },
  warden: { uses: 'trait.log.taunts', effect: 'trait.log.taunted' },
  'deemer-dream': { uses: 'trait.log.redeemer', effect: 'trait.log.redeemerKills' },
  hivemind: { uses: 'trait.log.joins', effect: '' },
  'monster-whisperer': { uses: 'trait.log.ignored', effect: 'trait.log.prevented' },
  'weapon-master': { uses: 'trait.log.favSec', effect: '' },
  // mod 0.22.0 (decision 276)
  'quick-draw': { uses: 'trait.log.windows', effect: 'trait.log.windowKills' },
  'spawn-guard': { uses: 'trait.log.hits', effect: 'trait.log.prevented' },
  'fast-hands': { uses: 'trait.log.earlySwitch', effect: 'trait.log.killsAfter' },
  'trigger-discipline': { uses: 'trait.log.held', effect: 'trait.log.unsafe' },
  arsenal: { uses: 'trait.log.refills', effect: 'trait.log.spawnWeaponKills' },
  // mod 0.23.0 (decision 278)
  'close-quarters': { uses: 'trait.log.hits', effect: 'trait.log.extra' },
  'hitscan-sniper': { uses: 'trait.log.hitscanSec', effect: '' },
  'focus-fire': { uses: 'trait.log.focusHits', effect: 'trait.log.focusEffect' },
};

/** Episode traits with a value of their own (mod 0.18.0): what it means. */
const EPISODE_VALUE: Record<string, string> = {
  'second-wind': 'trait.log.healed',
  'item-controller': 'trait.log.items',
  // mod 0.22.0
  clutch: 'trait.log.extra',
  quartermaster: 'trait.log.ammo',
  // mod 0.23.0
  'belt-runner': 'trait.log.items',
  'power-surge': 'trait.log.extra',
  'last-stand': 'trait.log.prevented',
};

/**
 * The trait log of a game (mod 0.17.0, decision 237): per bot what each Dream Team trait did -
 * episodes (when it switched on, how long, kills while on, how it ended), counted effects
 * (healed, damage prevented, dodges ...) and the passive values traits.
 */
@Component({
  selector: 'app-trait-log',
  imports: [TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (bots().length) {
      <section class="card tl-log">
        <div class="tl-top">
          <h2>{{ 'trait.log.title' | t }}</h2>
          <span class="tl-legend small">
            <span><i class="k"></i>{{ 'trait.log.s.kill' | t }}</span>
            <span><i class="d"></i>{{ 'trait.log.s.died' | t }}</span>
            <span><i class="q"></i>{{ 'trait.log.s.quiet' | t }}</span>
          </span>
        </div>
        @if (hint()) {
          <p class="muted small">{{ 'trait.log.hint' | t }}</p>
        }
        <div class="tl-sides">
          @for (sd of sides(); track sd.key) {
            <div class="tl-side" [class.b]="sd.key === 'b'">
              @for (b of sd.bots; track b.key) {
                <div class="tl-bot">
                  <div class="tl-name">
                    <b>{{ b.name }}</b>
                    @if (b.run) {
                      <span class="lg-chip">{{ 'match.run' | t: { n: b.run } }}</span>
                    }
                    <span class="tl-kd">
                      <small>{{ (race() ? 'match.monsters' : 'trait.log.s.kd') | t }}</small>
                      <b class="mono">{{ race() ? b.kills : b.kills + ' / ' + b.deaths }}</b>
                    </span>
                  </div>
                  @for (r of b.active; track r.key) {
                    <div class="tl-trait">
                      <div class="tl-head">
                        <span class="udt-trait r-{{ r.rarity }}">{{ r.name | t }}</span>
                        @if (r.kind === 'counter') {
                          <span class="tl-eff">{{ r.uses.key | t: { n: r.uses.n } }}</span>
                        } @else if (r.uses.n) {
                          <dl class="tl-kv">
                            <div>
                              <dt>{{ 'trait.log.s.on' | t }}</dt>
                              <dd>{{ r.uses.n }}×</dd>
                            </div>
                            <div>
                              <dt>{{ 'trait.log.s.sec' | t }}</dt>
                              <dd>{{ r.sec }} s</dd>
                            </div>
                            @if (r.outcome; as o) {
                              <div class="ok">
                                <dt>{{ 'trait.log.s.kill' | t }}</dt>
                                <dd>{{ o.kill }}</dd>
                              </div>
                              <div class="bad">
                                <dt>{{ 'trait.log.s.died' | t }}</dt>
                                <dd>{{ o.died }}</dd>
                              </div>
                              <div>
                                <dt>{{ 'trait.log.s.quiet' | t }}</dt>
                                <dd>{{ o.quiet }}</dd>
                              </div>
                            } @else {
                              <div>
                                <dt>{{ 'trait.log.s.kd' | t }}</dt>
                                <dd>{{ r.kills }} / {{ r.deaths }}</dd>
                              </div>
                            }
                          </dl>
                        } @else {
                          <span class="muted small">{{ 'trait.log.never' | t }}</span>
                        }
                        @if (r.effect; as e) {
                          <span class="tl-eff">{{ e.key | t: { v: e.v, w: e.w } }}</span>
                        }
                      </div>
                      @if (r.episodes.length) {
                        <div class="tl-line" role="list">
                          @for (e of r.episodes; track $index) {
                            <button
                              type="button"
                              role="listitem"
                              class="ep"
                              [class.k]="!e.died && e.kills > 0"
                              [class.d]="e.died"
                              [disabled]="!seekable()"
                              [style.left.%]="pos(e.at)"
                              [style.width]="'max(6px, ' + pos(e.sec) + '%)'"
                              [title]="epText(e)"
                              [attr.aria-label]="epText(e)"
                              (click)="pick.emit({ sec: e.at, run: b.run })"
                            ></button>
                          }
                        </div>
                        <div class="tl-axis mono">
                          <span>0:00</span><span>{{ endText() }}</span>
                        </div>
                      }
                    </div>
                  }
                  @if (b.passive.length) {
                    <div class="tl-passive">
                      <small>{{ 'trait.log.passiveL' | t }}</small>
                      @for (r of b.passive; track r.key) {
                        <span class="udt-trait r-{{ r.rarity }}">{{ r.name | t }}</span>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          }
        </div>
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .tl-log {
      margin: 0;
    }
    .tl-top {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px 16px;
      margin-bottom: 14px;
    }
    .tl-top h2 {
      margin: 0;
    }
    .tl-legend {
      display: flex;
      gap: 14px;
      color: var(--text-2);
    }
    .tl-legend span {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .tl-legend i,
    .ep {
      background: var(--line);
    }
    .tl-legend i {
      width: 12px;
      height: 8px;
      border-radius: var(--radius-xs);
    }
    .tl-legend i.k,
    .ep.k {
      background: var(--live);
    }
    .tl-legend i.d,
    .ep.d {
      background: var(--danger);
    }
    .tl-sides {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
      gap: 14px;
    }
    .tl-side {
      display: grid;
      gap: 12px;
      align-content: start;
    }
    .tl-bot {
      display: grid;
      gap: 10px;
      padding: 12px 14px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      box-shadow: inset 3px 0 0 var(--side-a);
    }
    .b .tl-bot {
      box-shadow: inset 3px 0 0 var(--side-b);
    }
    .tl-name {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 10px;
    }
    .tl-name > b {
      font: 800 italic var(--fs-lg) / 1.1 var(--font-display);
      text-transform: uppercase;
      overflow-wrap: anywhere;
    }
    .tl-kd {
      margin-left: auto;
      display: inline-flex;
      align-items: baseline;
      gap: 6px;
    }
    small,
    dt {
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .tl-trait {
      display: grid;
      gap: 6px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
    }
    .tl-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 14px;
    }
    .tl-kv {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
      margin: 0;
    }
    .tl-kv dd {
      margin: 0;
      font: 700 var(--fs-md) var(--font-mono);
    }
    .tl-kv .ok dd {
      color: var(--live);
    }
    .tl-kv .bad dd {
      color: var(--danger);
    }
    .tl-eff {
      font-size: var(--fs-sm);
      font-weight: 600;
      padding: 2px 8px;
      border-radius: var(--radius-xs);
      background: var(--panel-3);
    }
    .tl-line {
      position: relative;
      margin-top: 4px;
      height: 14px;
      border-radius: var(--radius-xs);
      background: var(--well);
    }
    .ep {
      position: absolute;
      top: 0;
      bottom: 0;
      padding: 0;
      border: 0;
      border-radius: var(--radius-xs);
      min-height: 0;
      opacity: 0.9;
    }
    .ep:not(:disabled) {
      cursor: pointer;
    }
    .ep:disabled {
      opacity: 0.9;
      cursor: default;
    }
    .ep:not(:disabled):hover,
    .ep:focus-visible {
      opacity: 1;
      outline: 2px solid var(--accent);
      outline-offset: 1px;
      z-index: 1;
    }
    .tl-axis {
      display: flex;
      justify-content: space-between;
      font-size: var(--fs-2xs);
      color: var(--muted);
    }
    .tl-passive {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
    }
  `,
})
export class TraitLog {
  private readonly i18n = inject(I18n);
  /** The explanation under the title (the match page has it in its guide, decision 424). */
  readonly hint = input(true);
  readonly players = input.required<readonly MatchPlayerView[]>();
  /** Entrant id of side A (red); side B is blue. */
  readonly sideA = input.required<string>();
  /** Monster Hunt: kills are monsters. */
  readonly race = input(false);
  /** Decision 417: an episode's time shows it on the live map (the game's replay). */
  readonly seekable = input(false);
  /** Length of the game in seconds: the scale of the episode timelines (decision 425). */
  readonly duration = input(0);
  readonly pick = output<{ sec: number; run?: number }>();

  protected readonly bots = computed(() =>
    this.players()
      .filter((p) => p.traits?.length)
      .map((p) => {
        const rows = (p.traits ?? []).map((t) => row(t));
        return {
          key: `${p.name}/${p.run ?? 0}`,
          name: p.name,
          run: p.run,
          side: p.entrantId === this.sideA() ? 'a' : 'b',
          kills: this.race() ? p.monsters : p.kills,
          deaths: p.deaths,
          active: rows.filter((r) => r.kind !== 'passive'),
          passive: rows.filter((r) => r.kind === 'passive'),
        };
      }),
  );
  /** The bots by side: red left, blue right (one column when narrow). */
  protected readonly sides = computed(() =>
    (['a', 'b'] as const)
      .map((key) => ({ key, bots: this.bots().filter((b) => b.side === key) }))
      .filter((s) => s.bots.length),
  );
  /** The end of the timelines: the game's length, at least the last episode's end. */
  private readonly end = computed(() => {
    let end = this.duration();
    for (const b of this.bots())
      for (const r of b.active) for (const e of r.episodes) end = Math.max(end, e.at + e.sec);
    return Math.max(60, end);
  });
  protected readonly endText = computed(() => mmss(this.end()));

  protected pos(sec: number): number {
    return Math.min(100, (sec / this.end()) * 100);
  }

  protected epText(e: { time: string; sec: number; kills: number; died: boolean }): string {
    const parts = [`${e.time}`, `${e.sec} s`];
    if (e.kills) parts.push(this.i18n.t('feed.traitKills', { n: e.kills }));
    parts.push(this.i18n.t(e.died ? 'feed.traitDied' : 'feed.traitLived'));
    return parts.join(', ');
  }
}

function row(t: TraitGameStats): TraitRow {
  const def = traitByMod(t.code);
  const code = def?.code ?? t.code;
  const kind: TraitLogKind = def ? traitLogKind(def.code) : 'episode';
  const counter = COUNTER[code];
  const eps = t.episodes ?? [];
  return {
    key: t.code,
    name: def ? `udt.trait.${code}` : t.code,
    rarity: def?.rarity ?? 'common',
    kind,
    uses: { key: counter?.uses ?? 'trait.log.uses', n: t.uses },
    effect: counter?.effect
      ? { key: counter.effect, v: t.value, w: t.value2 }
      : EPISODE_VALUE[code]
        ? { key: EPISODE_VALUE[code]!, v: t.value, w: t.value2 }
        : null,
    sec: t.sec,
    kills: t.kills,
    deaths: t.deaths,
    episodes: eps.map((e) => ({
      time: mmss(e.at),
      at: e.at,
      sec: e.sec,
      kills: e.kills,
      died: e.died,
    })),
    outcome: eps.length
      ? {
          kill: eps.filter((e) => !e.died && e.kills > 0).length,
          died: eps.filter((e) => e.died).length,
          quiet: eps.filter((e) => !e.died && !e.kills).length,
        }
      : null,
  };
}
