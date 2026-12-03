import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { botRoute } from '../core/bots';
import { I18n, TPipe } from '../core/i18n';
import { SKILL_NAMES } from '../core/skill-names';
import type {
  MatchDetailView,
  MatchPreviewSide,
  MatchSideView,
  TournamentDetail,
} from '../core/types';
import { type Choice, Tabs } from './choice';
import { UdtCrestMark } from './udt-crest';

/** A fact under a side's name: a small label and its value. */
interface SideItem {
  label: string;
  value: string;
  chip?: 'me' | 'ai' | undefined;
  /** Rating change in 7 days. */
  delta?: number;
  /** Hidden on phones. */
  opt?: boolean;
}

/** What the middle of the scoreboard says (computed by the match page). */
export interface BoardMiddle {
  /** pre: before the match, live: a game (run) is on, done: decided or between games. */
  mode: 'pre' | 'live' | 'done';
  /** The big numbers (left, right); null shows the text instead. */
  score: readonly [string | number, string | number] | null;
  /** Big text instead of a score (start time, "next"). */
  big?: string;
  /** Small line over the score (series, "final score"). */
  over?: string;
  /** Small tags under it (map, limits, how it ended) - each its own tag, no running text. */
  tags?: string[];
  /** The clock under the live score. */
  clock?: string | null;
}

/**
 * The match page's scoreboard (decision 424): one place for the score – side A, the middle
 * (start, live score with clock, result), side B – and under it a tile per game of a series
 * (`na-tabs` with a second line). Sides: crest or initials, the name as a link, one line of
 * context (rating and trend, or manager and league place) and the form.
 */
@Component({
  selector: 'na-match-board',
  imports: [RouterLink, TPipe, Tabs, UdtCrestMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'card mb' },
  template: `
    <div class="row">
      @for (c of cards(); track c.s.id; let i = $index) {
        <div
          class="side"
          [class.b]="i === 1"
          [class.won]="detail().winnerId === c.s.id"
          [class.lost]="!!detail().winnerId && detail().winnerId !== c.s.id"
        >
          @if (c.p?.team?.crest; as cr) {
            <udt-crest class="av crest" [crest]="cr" [tag]="c.p!.team!.tag" [size]="52" />
          } @else {
            <span class="av" [class.bot]="c.s.kind === 'bot'" aria-hidden="true">{{
              c.s.id.startsWith('tbd-') ? '?' : initials(c.s.name)
            }}</span>
          }
          <div class="who">
            <span class="nm">
              @if (c.link; as l) {
                <a [routerLink]="l">{{ c.s.name }}</a>
              } @else {
                {{ c.s.name }}
              }
              @if (detail().winnerId === c.s.id) {
                <span class="star" [title]="'match.winner' | t">★</span>
              }
            </span>
            <span class="sub">
              @for (it of c.items; track $index) {
                <span class="it" [class.opt]="it.opt">
                  <small>{{ it.label }}</small>
                  <b>{{ it.value }}</b>
                  @if (it.chip === 'me') {
                    <span class="lg-chip me">{{ 'league.you' | t }}</span>
                  }
                  @if (it.chip === 'ai') {
                    <span class="lg-chip ai">{{ 'league.aiManager' | t }}</span>
                  }
                  @if (it.delta) {
                    <span [class]="it.delta > 0 ? 'up' : 'down'"
                      >{{ it.delta > 0 ? '▲' : '▼' }}{{ abs(it.delta) }}</span
                    >
                  }
                </span>
              }
              @if (c.p?.form?.length && middle().mode !== 'live') {
                <span class="lg-form opt" [title]="'match.form' | t">
                  @for (w of c.p!.form; track $index) {
                    <span [class]="w ? 'f-W' : 'f-L'">{{
                      (w ? 'league.formShort.W' : 'league.formShort.L') | t
                    }}</span>
                  }
                </span>
              }
            </span>
          </div>
        </div>
        @if (i === 0) {
          @if (middle(); as m) {
            <div class="mid" [class.live]="m.mode === 'live'">
              @if (m.over) {
                <span class="over">{{ m.over }}</span>
              }
              @if (m.score; as sc) {
                <span class="big" role="img" [attr.aria-label]="sc[0] + ' : ' + sc[1]">
                  <b
                    class="a"
                    [class.dim]="m.mode === 'done' && detail().winnerId === sides()[1]?.id"
                    >{{ sc[0] }}</b
                  ><i>:</i
                  ><b
                    class="b"
                    [class.dim]="m.mode === 'done' && detail().winnerId === sides()[0]?.id"
                    >{{ sc[1] }}</b
                  >
                </span>
              } @else if (m.big) {
                <span class="when">{{ m.big }}</span>
              }
              @if (m.clock) {
                <b class="clk mono">{{ m.clock }}</b>
              }
              @if (m.tags?.length) {
                <span class="tags">
                  @for (x of m.tags; track $index) {
                    <span>{{ x }}</span>
                  }
                </span>
              }
            </div>
          }
        }
      }
    </div>
    @if (middle().tags?.length) {
      <div class="tags tags-m">
        @for (x of middle().tags; track $index) {
          <span>{{ x }}</span>
        }
      </div>
    }
    @if (tabs().length > 1) {
      <na-tabs
        class="maps"
        [class.udt]="udt()"
        label="match.games"
        [options]="tabs()"
        [value]="tab()"
        (valueChange)="tabChange.emit($event)"
      />
    }
  `,
  styles: `
    :host {
      display: block;
      padding: 0;
      margin-bottom: 16px;
      overflow: clip;
      container-type: inline-size;
      background:
        linear-gradient(
          90deg,
          color-mix(in srgb, var(--side-a) 12%, transparent),
          transparent 34%,
          transparent 66%,
          color-mix(in srgb, var(--side-b) 12%, transparent)
        ),
        var(--panel);
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
      align-items: center;
      gap: 20px;
      padding: 22px 24px;
    }
    .side {
      display: flex;
      align-items: center;
      gap: 14px;
      min-width: 0;
    }
    .side.b {
      flex-direction: row-reverse;
      text-align: right;
    }
    .side.lost {
      opacity: 0.62;
    }
    .av {
      flex: none;
      width: 56px;
      height: 56px;
      border-radius: var(--radius);
      display: grid;
      place-items: center;
      font: 800 italic var(--fs-xl) var(--font-display);
      background: var(--well);
      border: 2px solid var(--side-a);
      color: var(--side-a);
    }
    .b .av {
      border-color: var(--side-b);
      color: var(--side-b);
    }
    .av.bot {
      border-radius: 50%;
    }
    .av.crest {
      width: auto;
      height: auto;
      border: 0;
      background: none;
    }
    .who {
      min-width: 0;
      display: grid;
      gap: 6px;
    }
    .nm {
      font: 800 italic var(--fs-3xl) / 1 var(--font-display);
      text-transform: uppercase;
      letter-spacing: 0.02em;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .nm a {
      color: var(--text);
    }
    .nm a:hover {
      color: var(--accent);
    }
    .star {
      color: var(--neuro);
      font-style: normal;
      font-size: var(--fs-lg);
      margin: 0 6px;
    }
    .sub {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 10px;
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .b .sub {
      justify-content: flex-end;
    }
    .up {
      color: var(--live);
    }
    .down {
      color: var(--danger);
    }
    .mid {
      display: grid;
      justify-items: center;
      gap: 4px;
      text-align: center;
    }
    .over {
      font: 700 var(--fs-xs) var(--font-display);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .big {
      font: 800 var(--fs-6xl) / 1 var(--font-display);
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .big .a {
      color: var(--side-a);
    }
    .big .b {
      color: var(--side-b);
    }
    .big i {
      color: var(--muted);
      font-style: normal;
      font-size: 0.7em;
    }
    .big .dim {
      opacity: 0.4;
    }
    .when {
      font: 800 italic var(--fs-4xl) / 1 var(--font-display);
      text-transform: uppercase;
    }
    .clk {
      font-size: var(--fs-md);
    }
    .tags {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 4px;
      max-width: 340px;
    }
    .tags span {
      font-size: var(--fs-xs);
      color: var(--text-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-pill);
      padding: 1px 8px;
      white-space: nowrap;
    }
    .tags.tags-m {
      display: none;
    }
    .it {
      display: inline-flex;
      align-items: baseline;
      gap: 5px;
    }
    .it small {
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .it b {
      color: var(--text);
      font-weight: 600;
    }
    na-tabs.maps {
      margin: 0 14px 14px;
    }
    @container (max-width: 640px) {
      .row {
        gap: 8px;
        padding: 16px 12px 12px;
        align-items: start;
      }
      .side,
      .side.b {
        flex-direction: column;
        text-align: center;
        gap: 8px;
      }
      .sub,
      .b .sub {
        justify-content: center;
      }
      .opt,
      .sub > span + span {
        display: none;
      }
      .av {
        width: 42px;
        height: 42px;
        font-size: var(--fs-base);
      }
      .nm {
        font-size: var(--fs-lg);
        white-space: normal;
        overflow-wrap: anywhere;
      }
      .big {
        font-size: var(--fs-4xl);
      }
      .when {
        font-size: var(--fs-2xl);
      }
      .mid {
        align-self: center;
      }
      .mid .tags {
        display: none;
      }
      .tags.tags-m {
        display: flex;
        max-width: none;
        margin: -4px 12px 12px;
      }
      .it {
        flex-wrap: wrap;
        justify-content: center;
      }
    }
  `,
})
export class MatchBoard {
  private readonly i18n = inject(I18n);
  private readonly auth = inject(Auth);
  readonly detail = input.required<MatchDetailView>();
  readonly tournament = input.required<TournamentDetail>();
  readonly preview = input<readonly MatchPreviewSide[]>([]);
  readonly middle = input.required<BoardMiddle>();
  readonly tabs = input<readonly Choice[]>([]);
  readonly tab = input('');
  readonly tabChange = output<string>();

  protected readonly udt = computed(() => this.tournament().kind === 'udt');
  protected readonly meId = computed(() => this.auth.me()?.id ?? null);
  /** Both places, an open one as "–" (the winner of an earlier match comes later). */
  protected readonly sides = computed<MatchSideView[]>(() => {
    const d = this.detail();
    const out = [...d.entrants];
    while (out.length < 2)
      out.push({
        id: `tbd-${out.length}`,
        name: this.i18n.t('match.tbd'),
        kind: 'human',
        members: [],
        bots: [],
      });
    return out;
  });

  /**
   * Per side: its numbers, link and a few facts under the name, each as a label and a value
   * (decision 425: no running text joined with dots).
   */
  protected readonly cards = computed(() =>
    this.sides().map((s) => {
      const p = this.sideOf(s.id);
      const tm = p?.team;
      const items: SideItem[] = [];
      if (tm) {
        items.push({
          label: this.i18n.t('league.manager'),
          value: tm.manager,
          chip: tm.userId === this.meId() ? 'me' : tm.ai ? 'ai' : undefined,
        });
        if (tm.league)
          items.push({
            label: this.tierName(tm.league.tier),
            value: this.i18n.t('match.place', { n: tm.league.place }),
            opt: true,
          });
      } else {
        if (p?.skill !== undefined) items.push({ label: 'Bot', value: this.skillName(p.skill) });
        if (p && p.rating !== null)
          items.push({
            label: this.i18n.t('match.rating'),
            value: String(p.rating),
            delta: p.skill === undefined ? p.delta7d : 0,
            opt: p.skill !== undefined,
          });
        if (!p?.rating && p?.skill === undefined && s.kind === 'team' && !this.udt())
          items.push({ label: this.i18n.t('match.players'), value: this.members(s), opt: true });
      }
      return { s, p, link: this.link(s), items };
    }),
  );

  protected sideOf(id: string): MatchPreviewSide | undefined {
    return this.preview().find((p) => p.entrantId === id);
  }

  protected link(s: MatchSideView): string[] | null {
    const team = this.sideOf(s.id)?.team;
    if (team && !team.ai) return ['/udt/squads', team.userId];
    if (s.kind === 'human' && s.members[0]) return ['/stats/p', 'u:' + s.members[0].userId];
    if (s.kind === 'bot' && s.bots[0]?.id) return botRoute(s.bots[0].id, this.udt());
    return null;
  }

  protected initials(name: string): string {
    const w = name.replace(/[[\]]/g, '').trim().split(/\s+/);
    return (w.length > 1 ? w[0]![0]! + w[1]![0]! : name.slice(0, 2)).toUpperCase();
  }

  protected members(s: MatchSideView): string {
    return [
      ...s.members.filter((m) => !m.sub).map((m) => m.name),
      ...s.bots.map((b) => b.name),
    ].join(', ');
  }

  protected skillName(n: number): string {
    return SKILL_NAMES[Math.max(0, Math.min(7, Math.round(n)))] ?? '';
  }

  protected tierName(t: number): string {
    return t === 0 ? 'Pro Series' : this.i18n.t('league.division', { n: t });
  }

  protected abs(n: number): number {
    return Math.abs(n);
  }
}
