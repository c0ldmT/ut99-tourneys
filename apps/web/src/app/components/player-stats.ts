import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { botRoute } from '../core/bots';
import { I18n, TPipe } from '../core/i18n';
import type { MatchPlayerView } from '../core/types';

/** A player of a side as the match page passes it: the statistics with share and MVP. */
export interface StatRow extends MatchPlayerView {
  share: number;
  mvp: boolean;
  favWeapon?: string;
}

interface Item {
  cls: string;
  label: string;
}

/**
 * The statistics of one side after a game (decision 378): a table with one head row, the
 * player with the weapon, first blood and items under the name, the frags big, the share as a
 * bar. Narrow cards (phones, two columns on tablets) give each player two lines: name and score,
 * then the numbers with their own labels - the same look as the live board.
 */
@Component({
  selector: 'na-player-stats',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.race]': 'race()', '[class.noshare]': '!share()' },
  template: `
    <div class="prow th" aria-hidden="true">
      <span class="c-n">{{ 'match.col.player' | t }}</span>
      @if (race()) {
        <span class="c-k">{{ 'match.col.points' | t }}</span>
      } @else {
        <span class="c-k">K / D</span>
      }
      @if (share()) {
        <span class="c-s">{{ 'match.share' | t }}</span>
      }
      @if (race()) {
        <span class="c-1">{{ 'match.monsters' | t }}</span>
        <span class="c-2">{{ 'match.deathsShort' | t }}</span>
      } @else {
        <span class="c-1">HS</span>
        <span class="c-2">{{ 'match.spree' | t }}</span>
        <span class="c-3">Multi</span>
      }
      <span class="c-d">{{ 'match.col.damage' | t }}</span>
    </div>
    @for (p of rows(); track p.name + (p.run ?? 0)) {
      <div class="prow" [class.mvp]="p.mvp">
        <div class="c-n">
          <div class="nm">
            @if (p.botId) {
              <a [routerLink]="route(p.botId)">{{ p.name }}</a>
            } @else if (p.userId) {
              <a [routerLink]="['/stats/p', 'u:' + p.userId]">{{ p.name }}</a>
            } @else {
              <span>{{ p.name }}</span>
            }
            @if (p.bot && !udt()) {
              <span class="badge bot">BOT</span>
            }
            @if (p.mvp) {
              <span class="badge mvp">MVP</span>
            }
          </div>
          @if (extras(p); as x) {
            <div class="tags">
              @if (p.favWeapon) {
                <span class="lc-chip">{{ p.favWeapon }}</span>
              }
              @if (p.firstBlood) {
                <span class="lc-pu fb">First Blood</span>
              }
              @for (it of x.items; track it.label) {
                <span [class]="it.cls">{{ it.label }}</span>
              }
              @if (x.slips) {
                <span class="slip">{{ x.slips }}</span>
              }
              @if (p.run) {
                <span class="lc-chip">{{ 'match.run' | t: { n: p.run } }}</span>
              }
            </div>
          }
        </div>
        <div class="c-k">
          @if (race()) {
            <b class="big">{{ p.monsterPoints }}</b>
          } @else {
            <b class="big">{{ p.kills }}<i> / </i>{{ p.deaths }}</b>
            <small [title]="'match.col.ratio' | t">{{ kd(p) }}</small>
          }
        </div>
        @if (share()) {
          <div class="c-s">
            <span class="l">{{ 'match.share' | t }}</span>
            <span class="sbar"><span [style.width.%]="p.share"></span></span>
            <b>{{ p.share }} %</b>
          </div>
        }
        @if (race()) {
          <div class="c-1">
            <span class="l">{{ 'match.monsters' | t }}</span
            ><b>{{ p.monsters }}</b>
          </div>
          <div class="c-2">
            <span class="l">{{ 'match.deathsShort' | t }}</span
            ><b>{{ p.deaths }}</b>
          </div>
        } @else {
          <div class="c-1">
            <span class="l">HS</span><b [class.zero]="!p.headshots">{{ p.headshots }}</b>
          </div>
          <div class="c-2">
            <span class="l">{{ 'match.spree' | t }}</span
            ><b [class.zero]="!p.bestSpree">{{ p.bestSpree }}</b>
          </div>
          <div class="c-3">
            <span class="l">Multi</span><b [class.zero]="!multi(p)">{{ multi(p) }}</b>
          </div>
        }
        <div class="c-d" [title]="'match.col.damageHint' | t">
          <span class="l">{{ 'match.col.damage' | t }}</span>
          @if (p.damageDealt !== undefined) {
            <b>{{ p.damageDealt }}</b
            ><i> / {{ p.damageTaken ?? 0 }}</i>
          } @else {
            <b class="zero">–</b>
          }
        </div>
      </div>
    } @empty {
      <p class="muted small none">{{ empty() | t }}</p>
    }
  `,
  styles: `
    :host {
      display: block;
      container-type: inline-size;
      --cols: minmax(0, 1fr) 66px 86px 34px 46px 40px 84px;
    }
    :host(.noshare) {
      --cols: minmax(0, 1fr) 66px 34px 46px 40px 84px;
    }
    :host(.race) {
      --cols: minmax(0, 1fr) 66px 86px 66px 50px 84px;
    }
    :host(.race.noshare) {
      --cols: minmax(0, 1fr) 66px 66px 50px 84px;
    }
    .prow {
      display: grid;
      grid-template-columns: var(--cols);
      gap: 4px 10px;
      align-items: center;
      padding: 9px 8px;
      margin: 0 -8px;
      border-top: 1px solid var(--border);
      border-radius: var(--radius-xs);
    }
    .prow.th {
      padding-top: 0;
      padding-bottom: 6px;
      border-top: 0;
      font-size: var(--fs-2xs);
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      font-weight: 700;
    }
    .prow.mvp {
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--hot) 9%, transparent),
        transparent 70%
      );
    }
    .prow > :not(.c-n) {
      text-align: right;
      min-width: 0;
    }
    .c-n {
      min-width: 0;
    }
    .nm {
      display: flex;
      align-items: center;
      gap: 2px;
      min-width: 0;
      font-weight: 700;
    }
    .nm > a,
    .nm > span:first-child {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .prow.mvp .nm > a,
    .prow.mvp .nm > span:first-child {
      color: var(--text);
    }
    .badge {
      flex: none;
      font-size: var(--fs-2xs);
      padding: 0 5px;
      margin-left: 6px;
      height: 17px;
    }
    .badge.mvp {
      color: var(--hot-text);
      border-color: color-mix(in srgb, var(--hot) 50%, transparent);
      background: color-mix(in srgb, var(--hot) 10%, transparent);
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
      margin-top: 5px;
    }
    .tags .lc-pu {
      font-size: var(--fs-xs);
      line-height: 17px;
    }
    .tags .lc-chip {
      line-height: 17px;
    }
    .lc-pu.fb {
      color: var(--live);
      border-color: color-mix(in srgb, var(--live) 50%, transparent);
    }
    .slip {
      font-size: var(--fs-xs);
      line-height: 19px;
      color: var(--danger);
    }
    .c-k {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      line-height: 1.05;
    }
    .big i {
      font-style: normal;
      color: var(--muted);
      font-weight: 600;
      font-size: var(--fs-lg);
    }
    .c-k small {
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      color: var(--muted);
    }
    .prow b {
      font-family: var(--font-mono);
      font-weight: 600;
      font-size: var(--fs-sm);
      white-space: nowrap;
    }
    .prow b.big {
      font-family: var(--font-display);
      font-weight: 800;
      font-style: italic;
      font-size: var(--fs-2xl);
      color: var(--side, var(--text));
    }
    .prow b.zero {
      color: var(--muted);
      font-weight: 500;
    }
    .c-d i {
      font-style: normal;
      font-family: var(--font-mono);
      font-size: var(--fs-xs);
      color: var(--muted);
      white-space: nowrap;
    }
    .c-s {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .sbar {
      flex: 1;
      height: 5px;
      border-radius: var(--radius-xs);
      background: var(--panel-3);
      overflow: hidden;
    }
    .sbar span {
      display: block;
      height: 100%;
      background: var(--side, var(--accent));
    }
    .c-s b {
      min-width: 34px;
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .l {
      display: none;
    }
    .none {
      margin: 6px 0 0;
    }
    /* Narrow: name and score on top, the numbers with their labels below. */
    @container (max-width: 520px) {
      .prow.th {
        display: none;
      }
      .prow {
        grid-template-columns: repeat(4, minmax(0, 1fr));
        grid-template-areas: 'n n n k' 's s s s' 'a b c d';
        gap: 6px 10px;
        padding: 10px 8px;
      }
      :host(.race) .prow {
        grid-template-areas: 'n n n k' 's s s s' 'a b d d';
      }
      .c-n {
        grid-area: n;
      }
      .c-k {
        grid-area: k;
      }
      .c-s {
        grid-area: s;
      }
      .c-1 {
        grid-area: a;
      }
      .c-2 {
        grid-area: b;
      }
      .c-3 {
        grid-area: c;
      }
      .c-d {
        grid-area: d;
      }
      .prow > .c-1,
      .prow > .c-2,
      .prow > .c-3,
      .prow > .c-d {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        text-align: left;
        padding: 5px 8px;
        border-radius: var(--radius-xs);
        background: var(--panel-2);
      }
      .prow > .c-d {
        flex-direction: row;
        flex-wrap: wrap;
        align-items: baseline;
        column-gap: 3px;
      }
      .prow > .c-d .l {
        flex-basis: 100%;
      }
      .c-s .l {
        display: inline;
        font-size: var(--fs-2xs);
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: 700;
      }
      .l {
        display: block;
        font-size: var(--fs-2xs);
        color: var(--muted);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        font-weight: 700;
      }
    }
  `,
})
export class PlayerStats {
  private readonly i18n = inject(I18n);
  readonly rows = input.required<readonly StatRow[]>();
  /** Monster Hunt: points, monsters and deaths instead of frags. */
  readonly race = input(false);
  /** The share column (more than one player on a side). */
  readonly share = input(false);
  /** A Dream Team match: bots link to their Dream Team page, no BOT badge. */
  readonly udt = input(false);
  /** The text without rows (i18n key). */
  readonly empty = input('match.noStats');

  protected route(id: string): string[] {
    return botRoute(id, this.udt());
  }

  protected kd(p: MatchPlayerView): string {
    const v = p.deaths ? p.kills / p.deaths : p.kills;
    return v.toLocaleString(this.i18n.locale(), {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  protected multi(p: MatchPlayerView): number {
    return p.multi2 + p.multi3 + p.multi4 + p.multi5;
  }

  /** The line under the name: items taken, team kills and suicides (null: nothing to show). */
  protected extras(p: StatRow): { items: Item[]; slips: string } | null {
    const t = (k: string, v?: Record<string, string | number>) => this.i18n.t(k, v);
    const it = p.items;
    const items: Item[] = [];
    if (it?.amp) items.push({ cls: 'lc-pu amp', label: t('match.it.amp', { n: it.amp }) });
    if (it?.belt) items.push({ cls: 'lc-pu belt', label: t('match.it.belt', { n: it.belt }) });
    if (it?.armor) items.push({ cls: 'lc-pu', label: t('match.it.armor', { n: it.armor }) });
    if (it?.keg) items.push({ cls: 'lc-pu', label: t('match.it.keg', { n: it.keg }) });
    const slips = [
      p.teamKills ? t('match.tk', { n: p.teamKills }) : '',
      p.suicides ? `${t('match.suicides')} ${p.suicides}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (!items.length && !slips && !p.favWeapon && !p.firstBlood && !p.run) return null;
    return { items, slips };
  }
}
