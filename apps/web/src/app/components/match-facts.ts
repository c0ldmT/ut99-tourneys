import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { botRoute } from '../core/bots';
import { I18n, TPipe } from '../core/i18n';
import { meters, mmss } from '../core/live';
import type { KillFeedEntry, MatchPlayerView } from '../core/types';

/** A feed entry of a replay (without the ids of the match). */
type FeedEntry = Omit<KillFeedEntry, 'run' | 'game' | 'tournamentId' | 'matchId'>;

interface Fact {
  label: string;
  value: string;
  who: string;
  /** Side of the player: 0 = red, 1 = blue. */
  side: number;
}

/**
 * Player of the match and three facts (decision 424, Mario 03.12.): first blood, best spree and
 * the longest kill (without distances: most headshots). The player of the match follows the MVP
 * rule of the statistics (most frags minus suicides and team kills, fewer deaths on a tie).
 */
@Component({
  selector: 'na-match-facts',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (pom(); as p) {
      <div class="card pom" [class.b]="p.side === 1">
        <span class="kpi">{{ 'match.pom' | t }}</span>
        <span class="n">
          @if (p.link; as l) {
            <a [routerLink]="l">{{ p.name }}</a>
          } @else {
            {{ p.name }}
          }
        </span>
        <span class="muted small">{{
          'match.pomLine' | t: { frags: p.frags, kd: p.kd, hs: p.hs }
        }}</span>
      </div>
      @for (f of facts(); track f.label) {
        <div class="card fact">
          <span class="kpi">{{ f.label | t }}</span>
          <span class="v mono">{{ f.value }}</span>
          <span class="small" [class.a]="f.side === 0" [class.b]="f.side === 1">{{ f.who }}</span>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      grid-template-columns: minmax(0, 1.3fr) repeat(3, minmax(0, 1fr));
      gap: 12px;
    }
    .card {
      display: grid;
      gap: 2px;
      align-content: start;
      margin: 0;
      padding: 12px 16px;
    }
    .pom {
      border-color: color-mix(in srgb, var(--hot) 45%, transparent);
      background: linear-gradient(
        135deg,
        color-mix(in srgb, var(--hot) 12%, var(--panel)),
        var(--panel) 70%
      );
    }
    .n {
      font: 800 italic var(--fs-2xl) / 1.1 var(--font-display);
      text-transform: uppercase;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .n a {
      color: var(--text);
    }
    .v {
      font-weight: 700;
      font-size: var(--fs-xl);
    }
    .a {
      color: var(--side-a);
    }
    .b {
      color: var(--side-b);
    }
    @container (max-width: 700px) {
      :host {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      .pom {
        grid-column: 1 / -1;
      }
      .card {
        padding: 10px 12px;
      }
    }
  `,
})
export class MatchFacts {
  private readonly i18n = inject(I18n);
  readonly players = input.required<readonly MatchPlayerView[]>();
  /** The stored feed of the games shown (replays): first blood's time, the longest kill. */
  readonly feed = input<readonly FeedEntry[]>([]);
  /** Entrant id of side A (red). */
  readonly sideA = input.required<string>();
  readonly udt = input(false);

  private readonly kills = computed(() =>
    this.feed().filter((e) => (e.kind ?? 'kill') === 'kill' && !e.suicide && !e.teamKill),
  );

  protected readonly pom = computed(() => {
    const value = (p: MatchPlayerView) => p.kills - p.suicides - p.teamKills;
    let best: MatchPlayerView | undefined;
    for (const p of this.players())
      if (!best || value(p) > value(best) || (value(p) === value(best) && p.deaths < best.deaths))
        best = p;
    if (!best || value(best) <= 0) return null;
    return {
      name: best.name,
      side: this.side(best.entrantId),
      frags: value(best),
      kd: (best.kills / Math.max(1, best.deaths)).toLocaleString(this.i18n.locale(), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
      hs: best.headshots,
      link: best.botId
        ? botRoute(best.botId, this.udt())
        : best.userId
          ? ['/stats/p', 'u:' + best.userId]
          : null,
    };
  });

  protected readonly facts = computed<Fact[]>(() => {
    const ps = this.players();
    const out: Fact[] = [];
    const fb = this.kills().find((e) => e.firstBlood);
    const fbp = ps.find((p) => p.firstBlood);
    if (fb)
      out.push({
        label: 'match.fact.firstBlood',
        value: fb.sec !== undefined ? mmss(fb.sec) : '✓',
        who: fb.killer,
        side: this.side(fb.killerSide ?? ''),
      });
    else if (fbp)
      out.push({
        label: 'match.fact.firstBlood',
        value: fbp.name,
        who: '',
        side: this.side(fbp.entrantId),
      });
    const spree = [...ps].sort((a, b) => b.bestSpree - a.bestSpree)[0];
    if (spree?.bestSpree)
      out.push({
        label: 'match.fact.spree',
        value: String(spree.bestSpree),
        who: spree.name,
        side: this.side(spree.entrantId),
      });
    const far = this.kills()
      .filter((e) => e.distance !== undefined)
      .sort((a, b) => b.distance! - a.distance!)[0];
    if (far)
      out.push({
        label: 'match.fact.longest',
        value: `${meters(far.distance!)} m`,
        who: far.weapon ? `${far.killer} · ${far.weapon}` : far.killer,
        side: this.side(far.killerSide ?? ''),
      });
    else {
      const hs = [...ps].sort((a, b) => b.headshots - a.headshots)[0];
      if (hs?.headshots)
        out.push({
          label: 'match.fact.headshots',
          value: String(hs.headshots),
          who: hs.name,
          side: this.side(hs.entrantId),
        });
    }
    return out;
  });

  private side(entrantId: string): number {
    return entrantId === this.sideA() ? 0 : 1;
  }
}
