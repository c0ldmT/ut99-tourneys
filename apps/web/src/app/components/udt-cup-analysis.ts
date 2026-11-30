import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import type { UdtCupAnalysis as Analysis } from '../core/types';

/**
 * The analysis room in a cup (decision 385): the opponent of the team's next match with its
 * lineup and both lineups' strength in the game model - the league's analysis (same table and
 * bar) for each match of a drawn cup. Without the room a short line says what it would show;
 * nothing before the draw or when the team is out.
 */
@Component({
  selector: 'udt-cup-analysis',
  imports: [TPipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (data(); as d) {
      @if (d.locked) {
        <p class="card lock small">
          <span class="lg-an-chip">{{ 'udt.club.k.analysis' | t }}</span>
          <span>{{ 'udt.cupAn.locked' | t }}</span>
          <a routerLink="/udt/club">{{ 'udt.cupAn.toClub' | t }}</a>
        </p>
      } @else if (d.next; as n) {
        <section class="card can" aria-labelledby="can-title">
          <div class="head">
            <div>
              <div class="kpi">{{ 'udt.cupAn.kick' | t: { match: n.matchId } }}</div>
              <h2 id="can-title">
                @if (n.opponent; as o) {
                  {{ (o.ai ? 'league.an.oppAi' : 'league.an.opp') | t: { name: o.name } }}
                } @else {
                  {{ 'udt.cupAn.waiting' | t }}
                }
              </h2>
            </div>
            <span class="lg-an-chip">{{ 'udt.club.k.analysis' | t }}</span>
          </div>
          @if (n.opponent && n.bots) {
            <div class="lg-an-scroll">
              <table class="lg-an-table">
                <thead>
                  <tr>
                    <th scope="col">{{ 'league.an.bot' | t }}</th>
                    <th scope="col">Skill</th>
                    <th scope="col">ACC / ALT / STR</th>
                    <th scope="col">{{ 'league.an.traits' | t }}</th>
                    <th scope="col">{{ 'league.an.prestige' | t }}</th>
                  </tr>
                </thead>
                <tbody>
                  @for (b of n.bots; track $index) {
                    <tr>
                      <td class="nm">{{ b.name }}</td>
                      <td>{{ b.skill }}</td>
                      <td class="mono">
                        {{ pct(b.accuracy) }} / {{ pct(b.alertness) }} / {{ pct(b.strafing) }}
                      </td>
                      <td class="muted">{{ traits(b.traits) }}</td>
                      <td class="pres">{{ b.prestige || '–' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
            <div class="lg-an-str">
              <div class="lg-an-strhead">
                <b>{{ 'league.an.strength' | t }}</b>
                <span class="muted">{{
                  'league.an.share'
                    | t: { ours: share().ours, name: n.opponent.name, theirs: share().theirs }
                }}</span>
              </div>
              <div class="lg-an-bar" role="img" [attr.aria-label]="'league.an.strength' | t">
                <div class="ours" [style.width.%]="share().ours"></div>
                <div class="theirs" [style.width.%]="share().theirs"></div>
              </div>
              <span class="muted small">{{ 'league.an.model' | t: { chance: chancePct() } }}</span>
            </div>
          } @else {
            <p class="muted small">{{ 'udt.cupAn.waitingHint' | t }}</p>
          }
        </section>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .can {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .head {
      display: flex;
      align-items: flex-start;
      gap: 12px;
    }
    .head > div {
      flex: 1;
      min-width: 0;
    }
    .head h2 {
      margin: 2px 0 0;
    }
    .can p {
      margin: 0;
    }
    .lock {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px 12px;
    }
    .lock .lg-an-chip {
      margin-left: 0;
    }
  `,
})
export class UdtCupAnalysisCard {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  readonly tournamentId = input.required<string>();
  /** Changes when a match ended (the next opponent may be known now): loads again. */
  readonly version = input(0);
  protected readonly data = signal<Analysis | null>(null);

  constructor() {
    effect(() => {
      const id = this.tournamentId();
      this.version();
      untracked(() => void this.load(id));
    });
  }

  private async load(id: string) {
    try {
      const d = await this.api.udtCupAnalysis(id);
      if (id === this.tournamentId()) this.data.set(d);
    } catch {
      this.data.set(null);
    }
  }

  /** Both sides' share of the strength sum (percent, ours first). */
  protected readonly share = computed(() => {
    const s = this.data()?.next?.strength;
    if (!s || s.ours + s.theirs <= 0) return { ours: 50, theirs: 50 };
    const ours = Math.round((100 * s.ours) / (s.ours + s.theirs));
    return { ours, theirs: 100 - ours };
  });

  protected readonly chancePct = computed(() =>
    Math.round(100 * (this.data()?.next?.chance ?? 0.5)),
  );

  protected pct(v: number): number {
    return Math.round((v + 1) * 50);
  }

  protected traits(codes: string[]): string {
    return codes.length ? codes.map((c) => this.i18n.t(`udt.trait.${c}`)).join(', ') : '–';
  }
}
