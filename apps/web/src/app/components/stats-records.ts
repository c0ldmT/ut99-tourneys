import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe, WhenPipe } from '../core/i18n';
import { recordValue } from '../core/stats-format';
import type { StatsRecord } from '../core/types';

/**
 * The records of a season as cards in groups (single game, career, Monster Hunt) - the statistics'
 * tournaments and its Dream Team world (decision 423). Records held by the viewer (`mine`: their
 * statistics keys) are marked; `link` turns a holder's key into its page.
 */
@Component({
  selector: 'na-stats-records',
  imports: [RouterLink, TPipe, WhenPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (g of groups(); track g.title) {
      @if (g.items.length) {
        <section class="grp">
          <h2>{{ g.title | t }}</h2>
          <div class="recs">
            @for (r of g.items; track r.id) {
              @let held = isMine(r);
              <div class="card rec" [class.held]="held">
                <div class="kpi">
                  {{ 'rec.' + r.id | t }}
                  @if (held) {
                    <span class="badge me">{{ 'stats.yourRecord' | t }}</span>
                  }
                </div>
                <div class="v">{{ value(r) }}</div>
                <div>
                  @for (h of r.holders; track h.key; let last = $last) {
                    @if (link()(h.key); as l) {
                      <a [routerLink]="l.path" [queryParams]="l.query">{{ h.name }}</a>
                    } @else {
                      {{ h.name }}
                    }
                    {{ last ? '' : ', ' }}
                  }
                  @if (r.holders.length > 1) {
                    <span class="muted small">· {{ r.label }}</span>
                  }
                </div>
                @if (r.tournamentName) {
                  <div class="small muted">
                    <a [routerLink]="['/t', r.tournamentId]">{{ r.tournamentName }}</a>
                    @if (r.map) {
                      · {{ r.map }}
                    }
                    @if (r.at) {
                      · {{ r.at | when: 'date' }}
                    }
                  </div>
                }
              </div>
            }
          </div>
        </section>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .grp {
      margin-top: 28px;
    }
    .grp:first-child {
      margin-top: 4px;
    }
    .recs {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 14px;
    }
    .rec {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .rec.held {
      border-color: color-mix(in srgb, var(--accent) 60%, transparent);
    }
    .kpi {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .badge.me {
      height: 18px;
      padding: 0 6px;
      font-size: var(--fs-2xs);
      color: var(--accent-ink);
      background: var(--accent);
      border-color: var(--accent);
    }
    .v {
      font: 700 var(--fs-3xl) / 1.1 var(--font-mono);
      color: var(--accent);
    }
    :host(.dt) .v {
      color: var(--text);
    }
  `,
})
export class StatsRecords {
  readonly records = input.required<readonly StatsRecord[]>();
  /** Statistics keys of the viewer (a player, or the bots of their team). */
  readonly mine = input<ReadonlySet<string>>(new Set());
  readonly link = input<
    (key: string) => { path: unknown[]; query?: Record<string, string | number> } | null
  >(() => null);

  protected readonly groups = computed(() => {
    const r = this.records();
    return [
      { title: 'stats.groupGame', items: r.filter((x) => x.id.startsWith('game.')) },
      { title: 'stats.groupCareer', items: r.filter((x) => x.id.startsWith('career.')) },
      { title: 'stats.groupMh', items: r.filter((x) => x.id.startsWith('run.')) },
    ];
  });

  protected value = recordValue;

  protected isMine(r: StatsRecord): boolean {
    const mine = this.mine();
    return r.holders.some((h) => mine.has(h.key));
  }
}
