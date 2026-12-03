import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TPipe } from '../core/i18n';
import { NameTag } from '../core/looks';

/** What the tournament page knows about a tournament that is over. */
export interface TournamentResultView {
  name: string;
  userId: string | null;
  /** The winner bought the victory fanfare in the Neuro shop. */
  fanfare: boolean;
  title?: string;
  /** The deciding match as two lines, the winner first. */
  final: {
    matchId: string;
    label: string;
    lines: { name: string; score: string; win: boolean }[];
  } | null;
  podium: { id: string; place: number; name: string }[];
  /** The viewer's own place. */
  mine: { place: number; wins: number; losses: number } | null;
}

/**
 * The result of a tournament (decision 434): the winner, the final as two lines with the way to
 * its match page, the places behind and the viewer's own place - instead of a banner with the
 * winner's name alone.
 */
@Component({
  selector: 'na-tournament-result',
  imports: [RouterLink, TPipe, NameTag],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let r = result();
    <div class="card tp-win" [class.confetti]="r.fanfare">
      <div class="who">
        <span class="cup">
          <svg width="30" height="30" viewBox="0 0 24 24" aria-hidden="true">
            <path
              d="M7 4h10v5a5 5 0 0 1-10 0zM5 5H3v2a4 4 0 0 0 4 4M19 5h2v2a4 4 0 0 1-4 4M12 14v4M8 21h8"
              fill="none"
              stroke="var(--neuro)"
              stroke-width="2"
              stroke-linecap="round"
            />
          </svg>
        </span>
        <span>
          <span class="kpi">{{ 'tp.res.winner' | t }}</span>
          <b>
            @if (r.userId) {
              <na-name [name]="r.name" [id]="r.userId" [badgeSize]="24" />
            } @else {
              {{ r.name }}
            }
          </b>
          @if (r.title) {
            <small>{{ r.title }}</small>
          }
        </span>
      </div>
      @if (r.final; as f) {
        <div class="fin">
          <span class="kpi">{{ f.label }}</span>
          <a class="board" [routerLink]="['/t', tournamentId(), 'm', f.matchId]">
            @for (l of f.lines; track $index) {
              <span class="bl" [class.win]="l.win">
                <span>{{ l.name }}</span>
                <b class="mono">{{ l.score }}</b>
              </span>
            }
          </a>
        </div>
      }
      @if (r.podium.length) {
        <ol class="tp-pod">
          @for (p of r.podium; track p.id) {
            <li>
              <span class="p mono">{{ p.place }}</span>
              <span>{{ p.name }}</span>
            </li>
          }
        </ol>
      }
      @if (r.mine; as m) {
        <div class="tp-you">
          <span class="lg-chip me">{{ 'league.you' | t }}</span>
          <b>{{ 'tp.res.place' | t: { n: m.place } }}</b>
          <span class="muted">{{ 'tp.res.of' | t: { n: size() } }}</span>
          <span class="rec">{{ 'tp.res.record' | t: { w: m.wins, l: m.losses } }}</span>
        </div>
      }
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    /* The result: the winner, the final, the places behind, the viewer. */
    .tp-win {
      display: grid;
      grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr) minmax(0, 0.8fr);
      gap: 16px 22px;
      align-items: center;
      padding: 20px 22px;
      border-color: color-mix(in srgb, var(--neuro) 40%, transparent);
      background:
        radial-gradient(
          120% 160% at 0% 0%,
          color-mix(in srgb, var(--neuro) 13%, transparent),
          transparent 55%
        ),
        var(--panel);
    }
    .tp-win .who {
      display: flex;
      align-items: center;
      gap: 16px;
    }
    .cup {
      flex: none;
      display: grid;
      place-items: center;
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: color-mix(in srgb, var(--neuro) 16%, transparent);
    }
    .who b {
      display: block;
      font-family: var(--font-display);
      font-size: var(--fs-4xl);
      font-style: italic;
      font-weight: 800;
      line-height: 1;
      text-transform: uppercase;
      color: var(--neuro-text);
      overflow-wrap: anywhere;
    }
    .who small {
      font-size: var(--fs-sm);
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--hot-text);
    }
    .fin {
      display: grid;
      gap: 6px;
    }
    .board {
      display: grid;
      gap: 2px;
      padding: 8px 12px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      color: var(--text);
    }
    .bl {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 10px;
      align-items: center;
      min-height: 26px;
      font-size: var(--fs-sm);
      color: var(--muted);
      overflow-wrap: anywhere;
    }
    .bl.win {
      font-weight: 700;
      color: var(--text);
    }
    .bl.win b {
      color: var(--accent);
    }
    .tp-pod {
      display: grid;
      gap: 6px;
      margin: 0;
      padding: 0;
      list-style: none;
    }
    .tp-pod li {
      display: grid;
      grid-template-columns: 26px minmax(0, 1fr);
      gap: 8px;
      align-items: center;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    .tp-pod .p {
      display: grid;
      place-items: center;
      width: 26px;
      height: 26px;
      border-radius: 50%;
      background: var(--panel-2);
      color: var(--text-2);
    }
    .tp-you {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: 6px 12px;
      padding-top: 14px;
      border-top: 1px solid color-mix(in srgb, var(--neuro) 22%, transparent);
    }
    .tp-you b {
      font-family: var(--font-display);
      font-size: var(--fs-xl);
      letter-spacing: 0.03em;
      text-transform: uppercase;
    }
    .tp-you .rec {
      margin-left: auto;
      font-weight: 600;
    }
    @media (max-width: 700px) {
      .tp-win {
        grid-template-columns: minmax(0, 1fr);
        padding: 16px;
      }
      .who b {
        font-size: var(--fs-3xl);
      }
      .tp-you .rec {
        margin-left: 0;
        flex-basis: 100%;
      }
    }
  `,
})
export class TournamentResult {
  readonly result = input.required<TournamentResultView>();
  readonly tournamentId = input.required<string>();
  /** Places of the tournament ("place 5 of 16"). */
  readonly size = input.required<number>();
}
