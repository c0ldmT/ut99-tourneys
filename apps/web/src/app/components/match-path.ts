import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import { matchLabel, pathFrom, pathNext } from '../core/match-path';
import type { MatchState, TournamentDetail } from '../core/types';

interface Row {
  matchId: string | null;
  /** i18n key and parameters of the line. */
  key: string;
  params: Record<string, string | number>;
  /** Second line: the pairing, the winner marked, and a live tag. */
  pair?: { a: string; b: string; win: 0 | 1 | null; live: boolean };
}

/**
 * Where a match sits in its bracket (decision 424): before it, the earlier matches whose winner
 * or loser fills an open place ("on the way"); after it, where the winner and the loser go and
 * the way back to the bracket ("what's next").
 */
@Component({
  selector: 'na-match-path',
  imports: [RouterLink, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'card' },
  template: `
    <h2>{{ (mode() === 'next' ? 'match.path.next' : 'match.path.from') | t }}</h2>
    <div class="rows">
      @for (r of rows(); track $index) {
        @if (r.matchId) {
          <a class="row" [routerLink]="['/t', tournament().id, 'm', r.matchId]">
            <span class="txt">
              <span class="top"
                ><span class="id">{{ label(r.matchId) }}</span> {{ r.key | t: r.params }}</span
              >
              @if (r.pair; as p) {
                <span class="pair">
                  <span [class.win]="p.win === 0">{{ p.a }}</span>
                  <span class="vs">vs</span>
                  <span [class.win]="p.win === 1">{{ p.b }}</span>
                  @if (p.live) {
                    <span class="badge running">{{ 'match.state.live' | t }}</span>
                  }
                </span>
              }
            </span>
            <span aria-hidden="true">→</span>
          </a>
        } @else {
          <div class="row">
            <span class="txt muted">{{ r.key | t: r.params }}</span>
          </div>
        }
      }
      <!-- The bracket shows this match (decision 432). -->
      <a class="row" [routerLink]="['/t', tournament().id]" [queryParams]="{ m: matchId() }">
        <span class="txt">{{ 'match.path.bracket' | t }}</span
        ><span aria-hidden="true">→</span>
      </a>
    </div>
  `,
  styles: `
    :host {
      display: block;
      margin: 0;
    }
    h2 {
      margin: 0 0 12px;
    }
    .rows {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
      gap: 8px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      color: var(--text);
      font-size: var(--fs-sm);
    }
    a.row:hover {
      color: var(--accent);
    }
    .txt {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 3px;
    }
    .pair {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 6px;
      color: var(--text-2);
    }
    .pair .win {
      color: var(--text);
      font-weight: 700;
    }
    .pair .win::after {
      content: ' ★';
      color: var(--neuro);
    }
    .vs {
      color: var(--muted);
      font-size: var(--fs-xs);
    }
    .id {
      color: var(--muted);
      font-size: var(--fs-xs);
      margin-right: 6px;
    }
  `,
})
export class MatchPath {
  private readonly i18n = inject(I18n);
  readonly tournament = input.required<TournamentDetail>();
  readonly matchId = input.required<string>();
  /** from: the matches that fill this one; next: where its winner and loser go. */
  readonly mode = input<'from' | 'next'>('next');

  protected readonly rows = computed<Row[]>(() => {
    const b = this.tournament().projection?.bracket;
    if (!b) return [];
    if (this.mode() === 'from')
      return pathFrom(b, this.matchId()).map((f) => ({
        matchId: f.matchId,
        key: f.role === 'winner' ? 'match.path.winnerOf' : 'match.path.loserOf',
        params: {},
        ...this.pairing(f.match),
      }));
    const m = b.byId[this.matchId()];
    if (!m?.winnerId) return [];
    const n = pathNext(b, this.matchId());
    const out: Row[] = [];
    const winner = this.name(m.winnerId);
    const loser = m.loserId ? this.name(m.loserId) : '';
    out.push(
      n.winner
        ? {
            matchId: n.winner.id,
            key: 'match.path.plays',
            params: { name: winner },
            ...this.pairing(n.winner),
          }
        : { matchId: null, key: 'match.path.champion', params: { name: winner } },
    );
    if (loser)
      out.push(
        n.loser
          ? {
              matchId: n.loser.id,
              key: 'match.path.plays',
              params: { name: loser },
              ...this.pairing(n.loser),
            }
          : n.loserPlace
            ? {
                matchId: null,
                key: 'match.path.outPlace',
                params: { name: loser, n: n.loserPlace },
              }
            : { matchId: null, key: 'match.path.out', params: { name: loser } },
      );
    return out;
  });

  /** The match by its round (decision 432), not by its technical id. */
  protected label(matchId: string): string {
    const b = this.tournament().projection?.bracket;
    return (b && matchLabel(b, matchId, (k, p) => this.i18n.t(k, p))) || matchId;
  }

  private name(id: string | null | undefined): string {
    if (!id) return this.i18n.t('match.tbd');
    return this.tournament().projection?.entrants[id]?.displayName ?? id;
  }

  /** The pairing of a match, its winner and whether it is being played. */
  private pairing(m: MatchState): { pair: NonNullable<Row['pair']> } {
    const live = !!this.tournament().projection?.liveMatches?.[m.id];
    const [a, b] = m.entrants;
    const win = m.status === 'completed' && m.winnerId ? (m.winnerId === a ? 0 : 1) : null;
    return { pair: { a: this.name(a), b: this.name(b), win, live } };
  }
}
