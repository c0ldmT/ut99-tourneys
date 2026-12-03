import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import { pathFrom, pathNext } from '../core/match-path';
import type { MatchState, TournamentDetail } from '../core/types';

interface Row {
  matchId: string | null;
  /** i18n key and parameters of the line. */
  key: string;
  params: Record<string, string | number>;
  /** Second line: the pairing with its state. */
  sub?: string;
  live?: boolean;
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
    @for (r of rows(); track $index) {
      @if (r.matchId) {
        <a class="row" [routerLink]="['/t', tournament().id, 'm', r.matchId]">
          <span
            ><span class="mono id">{{ r.matchId }}</span> {{ r.key | t: r.params }}
            @if (r.sub) {
              <span class="muted sub" [class.live]="r.live">{{ r.sub }}</span>
            }
          </span>
          <span aria-hidden="true">→</span>
        </a>
      } @else {
        <div class="row">
          <span class="muted">{{ r.key | t: r.params }}</span>
        </div>
      }
    }
    <a class="row" [routerLink]="['/t', tournament().id]">
      <span>{{ 'match.path.bracket' | t }}</span
      ><span aria-hidden="true">→</span>
    </a>
  `,
  styles: `
    :host {
      display: block;
      margin: 0;
    }
    h2 {
      margin: 0 0 12px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 10px 12px;
      margin-top: 6px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      color: var(--text);
      font-size: var(--fs-sm);
    }
    a.row:hover {
      color: var(--accent);
    }
    .row > span:first-child {
      flex: 1;
      min-width: 0;
    }
    .id {
      color: var(--muted);
      font-size: var(--fs-xs);
      margin-right: 6px;
    }
    .sub {
      display: block;
      margin-top: 2px;
    }
    .sub.live {
      color: var(--live);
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

  private name(id: string | null | undefined): string {
    if (!id) return this.i18n.t('match.tbd');
    return this.tournament().projection?.entrants[id]?.displayName ?? id;
  }

  /** The pairing of a match and its state (live, decided with the series score). */
  private pairing(m: MatchState): { sub: string; live: boolean } {
    const t = this.tournament();
    const live = !!t.projection?.liveMatches?.[m.id];
    const [a, b] = m.entrants;
    let sub = `${this.name(a)} vs ${this.name(b)}`;
    if (live) sub += ` · ${this.i18n.t('match.state.live')}`;
    else if (m.status === 'completed' && m.winnerId)
      sub = this.i18n.t('match.path.won', { name: this.name(m.winnerId), pair: sub });
    return { sub, live };
  }
}
