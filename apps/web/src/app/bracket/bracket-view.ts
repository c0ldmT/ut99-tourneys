import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Segment, Tabs, type Choice } from '../components/choice';
import { Coin } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import { matchLabel, roundName } from '../core/match-path';
import type { RunView } from '../core/race';
import type { BracketState, Entrant, LiveInfo, MatchState } from '../core/types';
import {
  bracketGrid,
  initials,
  matchScore,
  sideColumns,
  slotSource,
  startColumn,
  type BracketGrid,
  type GridCell,
  type GridColumn,
} from './grid';

type GameRec = { winnerId: string; scores: Record<string, number> };
type Side = 'W' | 'L';

interface Section {
  side: Side;
  title: string | null;
  tabs: Choice<number>[] | null;
  from: number;
  grid: BracketGrid;
}

/** From this width down a round fills the width and the rounds are chosen with tabs. */
const PHONE = '(max-width: 700px)';
/** More rounds than fit side by side on a desktop: the round tabs there too. */
const MANY_ROUNDS = 6;

/**
 * The bracket (decision 432): match cards in a grid, one column per round, lines drawn by the
 * cells. Names wrap instead of being cut, rounds have their names, open places say who comes.
 * On a phone a round fills the width and the next one shows at the edge; tabs choose the round
 * the tree starts with, a segment the side of a double elimination.
 */
@Component({
  selector: 'app-bracket',
  imports: [NgTemplateOutlet, RouterLink, TPipe, Tabs, Segment, Coin],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.race]': 'race()' },
  template: `
    @if (fixtures(); as fx) {
      <div class="bk-head">
        <h2>{{ 'bracket.fixtures' | t }}</h2>
      </div>
      <div class="bk-fx">
        @for (m of fx; track m.id) {
          <ng-container *ngTemplateOutlet="card; context: { $implicit: m }" />
        }
      </div>
    } @else {
      <div class="bk-head">
        <h2>{{ 'bracket.bracket' | t }}</h2>
        @if (mine(); as m) {
          <button type="button" class="bk-me" (click)="reveal(m.id)">
            {{ 'bracket.toMine' | t }}
          </button>
        }
      </div>
      @if (phone() && double()) {
        <na-segment
          class="bk-side fit"
          [options]="sideOptions"
          [value]="side()"
          (valueChange)="pickSide($event)"
          label="bracket.side"
        />
      }
      @for (s of sections(); track s.side) {
        @if (s.title) {
          <h3 class="bk-sec">{{ s.title }}</h3>
        }
        @if (s.tabs) {
          <na-tabs
            class="bk-rt"
            [options]="s.tabs"
            [value]="s.from"
            (valueChange)="pickFrom(s.side, $event)"
            label="bracket.fromRound"
          />
        }
        <div class="bk-scroll">
          <div class="bk-grid" [class.hl]="!!hover()" [style.--cols]="s.grid.columns.length">
            @for (c of s.grid.columns; track c.key; let i = $index) {
              <div class="bk-h" [style.grid-column]="i + 1">
                <b>{{ colName(c) }}</b>
                @if (c.bestOf > 1) {
                  <span class="bk-bo">Bo{{ c.bestOf }}</span>
                }
                @if (colLive(c)) {
                  <span class="badge running">{{ 'list.liveNow' | t }}</span>
                } @else if (colDone(c) && open()) {
                  <span class="bk-ok" [title]="'bracket.played' | t">✓</span>
                }
              </div>
            }
            @for (c of s.grid.cells; track c.match.id) {
              <div
                class="bk-cell"
                [class]="'bk-cell ' + (c.out ? 'o-' + c.out : '')"
                [class.in]="c.fed"
                [class.fed]="fedDone(c)"
                [class.done]="c.match.status === 'completed'"
                [class.mine]="won(c.match)"
                [style.grid-column]="c.col"
                [style.grid-row]="c.row + 1 + ' / span ' + c.span"
              >
                <ng-container *ngTemplateOutlet="card; context: { $implicit: c.match }" />
              </div>
            }
          </div>
        </div>
      }
    }

    <ng-template #card let-m>
      @let sc = score(m);
      <a
        class="bk-m"
        [id]="'bm-' + m.id"
        [class.live]="isLive(m)"
        [class.wait]="!m.entrants[0] || !m.entrants[1]"
        [class.void]="m.status === 'void'"
        [class.own]="has(m, myEntrantId())"
        [class.flash]="flash() === m.id"
        [routerLink]="link(m)"
        [attr.aria-label]="aria(m)"
      >
        @if (isLive(m)) {
          <span class="bk-top"
            ><span class="lv">{{ 'list.liveNow' | t }}</span
            >{{ liveMap(m) }}</span
          >
        } @else if (betOpen().includes(m.id) && !has(m, myEntrantId())) {
          <span class="bk-top"
            ><span class="bet"><na-coin [size]="13" />{{ 'bracket.betsOpen' | t }}</span></span
          >
        }
        @for (slot of SLOTS; track slot) {
          @let id = m.entrants[slot];
          @if (id) {
            <span
              class="bk-r"
              [class.win]="m.winnerId === id"
              [class.lose]="m.loserId === id"
              [class.me]="id === myEntrantId()"
              [class.hl]="hover() === id"
              [title]="tooltip(id)"
              (pointerenter)="over($event, id)"
              (pointerleave)="hover.set(null)"
            >
              <i class="bk-f" [class.crest]="crests()" aria-hidden="true">{{ face(id) }}</i>
              <span class="bk-n"
                >{{ name(id) }}
                @if (isBot(id)) {
                  <span class="bot">BOT</span>
                }
                @if (id === myEntrantId() && mine()?.id === m.id) {
                  <span class="lg-chip me">{{ 'league.you' | t }}</span>
                }
              </span>
              <b class="bk-s" [class.wide]="race()">{{ sc[slot] }}</b>
            </span>
          } @else {
            <span class="bk-r ph">
              <i class="bk-f none" aria-hidden="true"></i>
              <span class="bk-n">{{ placeholder(m, slot) }}</span>
              <b class="bk-s"></b>
            </span>
          }
        }
      </a>
    </ng-template>
  `,
  styles: `
    :host {
      display: block;
      --bw: 172px;
      --gap: 24px;
    }
    /* Monster Hunt: run times need more room than frags. */
    :host(.race) {
      --bw: 216px;
    }
    .bk-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      margin-bottom: 12px;
    }
    .bk-head h2 {
      margin: 0;
    }
    .bk-side {
      margin-bottom: 10px;
    }
    button.bk-me {
      margin-left: auto;
      min-height: 36px;
      padding: 0 12px;
      border-color: color-mix(in srgb, var(--accent) 55%, transparent);
      background: var(--me-bg);
      color: var(--accent);
      font-size: var(--fs-sm);
    }
    .bk-sec {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 18px 0 2px;
      font-family: var(--font-display);
      font-size: var(--fs-sm);
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: var(--text-2);
    }
    .bk-head + .bk-sec {
      margin-top: 0;
    }
    .bk-sec::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--border);
    }
    .bk-rt {
      margin-bottom: 4px;
      mask-image: linear-gradient(90deg, black calc(100% - 32px), transparent);
    }
    .bk-scroll {
      overflow-x: auto;
      scrollbar-width: thin;
      scrollbar-color: var(--line) transparent;
      padding-bottom: 6px;
    }
    .bk-grid {
      display: grid;
      grid-template-columns: repeat(var(--cols), minmax(var(--bw), 1fr));
      column-gap: var(--gap);
      min-width: min-content;
    }
    .bk-fx {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(min(100%, 220px), 1fr));
      gap: 10px;
    }
    .bk-h {
      grid-row: 1;
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 34px;
      margin-bottom: 6px;
      border-bottom: 1px solid var(--border);
      font-family: var(--font-display);
      font-size: var(--fs-xs);
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--text-2);
      scroll-snap-align: start;
    }
    .bk-bo {
      padding: 0 6px;
      border-radius: var(--radius-pill);
      background: var(--panel-2);
      font-size: var(--fs-2xs);
      color: var(--muted);
    }
    .bk-ok {
      color: var(--live);
    }
    /* No row gap: a cell's half height is the middle between the two matches feeding one. */
    .bk-cell {
      position: relative;
      display: flex;
      align-items: center;
      padding: 5px 0;
    }
    .bk-cell::before,
    .bk-cell::after {
      content: '';
      position: absolute;
      width: calc(var(--gap) / 2);
      border: 0 solid var(--line);
      pointer-events: none;
    }
    .bk-cell.in::before {
      left: calc(var(--gap) / -2);
      top: 50%;
      border-top-width: 1.5px;
    }
    .bk-cell.o-straight::after,
    .bk-cell.o-top::after,
    .bk-cell.o-bottom::after {
      right: calc(var(--gap) / -2);
      top: 50%;
      border-top-width: 1.5px;
    }
    .bk-cell.o-top::after {
      bottom: 0;
      border-right-width: 1.5px;
      border-top-right-radius: var(--radius-sm);
    }
    .bk-cell.o-bottom::after {
      top: 0;
      bottom: 50%;
      border-top-width: 0;
      border-bottom-width: 1.5px;
      border-right-width: 1.5px;
      border-bottom-right-radius: var(--radius-sm);
    }
    .bk-cell.done::after,
    .bk-cell.fed::before {
      border-color: var(--accent-dim);
    }
    .bk-cell.mine::after {
      border-color: var(--accent);
    }
    .bk-m {
      flex: 1;
      min-width: 0;
      display: grid;
      overflow: clip;
      border: 1px solid transparent;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      color: var(--text);
      transition: border-color 0.15s;
    }
    a.bk-m[href]:hover {
      border-color: color-mix(in srgb, var(--accent) 60%, transparent);
      color: var(--text);
    }
    .bk-m.wait {
      border: 1px dashed var(--border);
      background: color-mix(in srgb, var(--panel-2) 55%, transparent);
    }
    .bk-m.own {
      border-color: color-mix(in srgb, var(--accent) 55%, transparent);
    }
    .bk-m.live {
      border-color: var(--live);
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--live) 14%, transparent);
    }
    .bk-m.void {
      opacity: 0.35;
    }
    .bk-m.flash {
      animation: bk-flash 1.4s ease-out;
    }
    @keyframes bk-flash {
      0%,
      60% {
        box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 45%, transparent);
      }
    }
    .bk-top,
    .bk-top span {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .bk-top {
      padding: 5px 9px 0;
      font-family: var(--font-display);
      font-size: var(--fs-2xs);
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .bk-top .lv {
      color: var(--live);
    }
    .bk-top .lv::before {
      content: '';
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--live);
      animation: bk-pulse 1.6s infinite;
    }
    @keyframes bk-pulse {
      50% {
        opacity: 0.35;
      }
    }
    .bk-top .bet {
      margin-left: auto;
      color: var(--neuro-text);
    }
    .bk-r {
      display: grid;
      grid-template-columns: 22px minmax(0, 1fr) auto;
      gap: 7px;
      align-items: center;
      min-height: 36px;
      padding: 5px 9px;
      font-size: var(--fs-sm);
      line-height: 1.2;
    }
    .bk-r + .bk-r {
      border-top: 1px solid var(--border);
    }
    .bk-f {
      display: grid;
      place-items: center;
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: var(--panel-3);
      font-family: var(--font-mono);
      font-size: var(--fs-2xs);
      font-style: normal;
      font-weight: 700;
      line-height: 1;
      color: var(--text-2);
    }
    .bk-f.crest {
      border-radius: var(--radius-xs);
      background: color-mix(in srgb, var(--udt) 22%, var(--panel-3));
      color: var(--text);
    }
    .bk-f.none {
      border: 1px dashed var(--line);
      background: none;
    }
    .bk-n {
      overflow-wrap: anywhere;
      font-weight: 500;
    }
    .bk-n .bot {
      margin-left: 3px;
      font-size: var(--fs-2xs);
      font-weight: 600;
      letter-spacing: 0.08em;
      color: var(--faint);
    }
    .bk-n .lg-chip {
      margin-left: 2px;
    }
    .bk-s {
      min-width: 2ch;
      font-family: var(--font-mono);
      font-size: var(--fs-md);
      font-variant-numeric: tabular-nums;
      line-height: 1;
      text-align: right;
      white-space: nowrap;
      color: var(--text-2);
    }
    .bk-s.wide {
      font-size: var(--fs-sm);
    }
    .bk-r.win .bk-n {
      font-weight: 600;
    }
    .bk-r.win .bk-s {
      color: var(--accent);
    }
    .bk-r.win .bk-f {
      box-shadow: 0 0 0 1.5px var(--accent);
    }
    .bk-r.lose,
    .bk-r.lose .bk-s {
      color: var(--muted);
    }
    .bk-r.lose .bk-f {
      opacity: 0.6;
    }
    .bk-r.ph {
      font-size: var(--fs-xs);
      color: var(--faint);
    }
    .bk-r.me {
      background: var(--me-bg);
      box-shadow: inset 3px 0 0 var(--accent);
    }
    .bk-m.live .bk-s {
      color: var(--text);
    }
    .bk-grid.hl .bk-r:not(.hl) {
      opacity: 0.38;
    }
    .bk-grid.hl .bk-r.hl {
      background: color-mix(in srgb, var(--accent) 14%, transparent);
    }
    @media (max-width: 700px) {
      :host {
        --bw: min(72vw, 280px);
        --gap: 22px;
      }
      button.bk-me {
        min-height: 40px;
      }
      .bk-scroll {
        scroll-snap-type: x mandatory;
        scrollbar-width: none;
      }
      .bk-grid {
        grid-template-columns: repeat(var(--cols), var(--bw));
        padding-right: 40px;
      }
      .bk-r {
        min-height: 42px;
        font-size: var(--fs-md);
      }
    }
  `,
})
export class BracketView {
  readonly bracket = input.required<BracketState>();
  readonly entrants = input.required<Record<string, Entrant>>();
  readonly games = input<Record<string, GameRec[]>>({});
  readonly currentMatchId = input<string | undefined>(undefined);
  /** Every match being played (parallel matches, decision 291). */
  readonly liveMatchIds = input<string[]>([]);
  readonly live = input<LiveInfo | null>(null);
  /** Telemetry per match being played (parallel matches). */
  readonly lives = input<Record<string, LiveInfo>>({});
  readonly myEntrantId = input<string | null>(null);
  /** Monster Hunt: scores are run times. */
  readonly race = input(false);
  /** Monster Hunt: finished runs of the game in progress (current match). */
  readonly currentRuns = input<readonly RunView[]>([]);
  /** Rating of each entrant at the seeding (tooltip). */
  readonly ratings = input<Record<string, number> | undefined>(undefined);
  /** The route of a match without its id (`['/t', id, 'm']`): every card links to its page. */
  readonly base = input<readonly unknown[] | null>(null);
  /** Matches that take bets right now. */
  readonly betOpen = input<readonly string[]>([]);
  /** Mark bots with "BOT" (off in the Dream Team, where every entrant is bots). */
  readonly botMarks = input(true);
  /** Dream Team: the entrants are teams, their faces are squares like a crest. */
  readonly crests = input(false);
  /** A match to bring into view (the page's `?m=`). */
  readonly focus = input<string | undefined>(undefined);

  private readonly i18n = inject(I18n);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly SLOTS = [0, 1] as const;

  protected readonly phone = signal(false);
  private readonly sidePick = signal<Side | null>(null);
  private readonly fromPick = signal<Partial<Record<Side, number>>>({});
  /** The entrant under the mouse: its rows stand out, the others step back. */
  protected readonly hover = signal<string | null>(null);
  protected readonly flash = signal<string | null>(null);

  protected readonly sideOptions: Choice<Side>[] = [
    { value: 'W', label: 'bracket.winnersShort' },
    { value: 'L', label: 'bracket.losersShort' },
  ];

  constructor() {
    const mq = typeof matchMedia === 'function' ? matchMedia(PHONE) : null;
    if (mq) {
      this.phone.set(mq.matches);
      const on = (e: MediaQueryListEvent) => this.phone.set(e.matches);
      mq.addEventListener('change', on);
      inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', on));
    }
    effect(() => {
      const id = this.focus();
      if (id && untracked(() => this.bracket().byId[id])) untracked(() => this.reveal(id));
    });
  }

  protected readonly double = computed(() => this.bracket().definition.format === 'double');
  /** Matches are still to play: a round that is through gets its tick. */
  protected readonly open = computed(() =>
    this.bracket().matches.some((m) => m.status !== 'completed' && m.status !== 'void'),
  );

  /** A league matchday: independent pairings, no rounds. */
  protected readonly fixtures = computed(() => {
    const b = this.bracket();
    return b.definition.format === 'fixtures'
      ? [...b.matches].sort((x, y) => x.index - y.index)
      : null;
  });

  private readonly columns = computed(() => {
    const b = this.bracket();
    return { W: sideColumns(b, 'W'), L: this.double() ? sideColumns(b, 'L') : [] };
  });

  /** The viewer's match to play (being played, or next with or without an opponent). */
  protected readonly mine = computed<MatchState | null>(() => {
    const me = this.myEntrantId();
    if (!me || this.fixtures()) return null;
    const open = this.bracket().matches.filter(
      (m) => m.status !== 'completed' && m.status !== 'void' && m.entrants.includes(me),
    );
    return open.find((m) => this.isLive(m)) ?? open[0] ?? null;
  });

  /** A phone shows one side: the picked one, else the side of the viewer's match. */
  protected readonly side = computed<Side>(
    () => this.sidePick() ?? (this.double() && this.mine()?.side === 'L' ? 'L' : 'W'),
  );

  protected readonly sections = computed<Section[]>(() => {
    const cols = this.columns();
    const phone = this.phone();
    const sides: Side[] = !this.double() ? ['W'] : phone ? [this.side()] : ['W', 'L'];
    return sides.map((side) => {
      const all = cols[side];
      const tabbed = phone || all.length > MANY_ROUNDS;
      const first = phone ? startColumn(all, this.myEntrantId()) : 0;
      const from = tabbed ? Math.min(this.fromPick()[side] ?? first, all.length - 1) : 0;
      return {
        side,
        title:
          this.double() && !phone
            ? this.i18n.t(side === 'W' ? 'bracket.winners' : 'bracket.losers')
            : null,
        tabs: tabbed ? all.map((c, i) => ({ value: i, text: this.colName(c) })) : null,
        from,
        grid: bracketGrid(all, from),
      };
    });
  });

  protected pickSide(side: Side) {
    this.sidePick.set(side);
  }

  protected pickFrom(side: Side, from: number) {
    this.fromPick.update((f) => ({ ...f, [side]: from }));
  }

  /** Brings a match into view: its side and round (phone), then scrolls to it and flashes it. */
  protected reveal(matchId: string) {
    const m = this.bracket().byId[matchId];
    if (!m) return;
    const side: Side = m.side === 'L' ? 'L' : 'W';
    const col = this.columns()[side].findIndex((c) => c.matches.some((x) => x.id === matchId));
    if (this.double()) this.sidePick.set(side);
    if (col >= 0 && (this.phone() || (this.fromPick()[side] ?? 0) > col)) this.pickFrom(side, col);
    this.flash.set(null);
    setTimeout(() => {
      this.flash.set(matchId);
      this.host.nativeElement
        .querySelector(`#${CSS.escape('bm-' + matchId)}`)
        ?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
      setTimeout(() => this.flash() === matchId && this.flash.set(null), 1500);
    });
  }

  protected link(m: MatchState): unknown[] | null {
    const base = this.base();
    return base ? [...base, m.id] : null;
  }

  protected over(e: PointerEvent, id: string) {
    if (e.pointerType === 'mouse') this.hover.set(id);
  }

  protected colName(c: GridColumn): string {
    const n = roundName(c.ref);
    return this.i18n.t(n.key, n.params);
  }

  protected colLive(c: GridColumn): boolean {
    return c.matches.some((m) => this.isLive(m));
  }

  protected colDone(c: GridColumn): boolean {
    return c.matches.every((m) => m.status === 'completed');
  }

  protected isLive(m: MatchState): boolean {
    return m.id === this.currentMatchId() || this.liveMatchIds().includes(m.id);
  }

  protected liveMap(m: MatchState): string {
    return this.lives()[m.id]?.map ?? (this.live()?.matchId === m.id ? this.live()?.map : '') ?? '';
  }

  protected has(m: MatchState, id: string | null): boolean {
    return !!id && m.entrants.includes(id);
  }

  /** The viewer won it: the line to their next match is theirs. */
  protected won(m: MatchState): boolean {
    return !!m.winnerId && m.winnerId === this.myEntrantId();
  }

  /** A match shown that feeds this one is played: its half of the line is drawn as done. */
  protected fedDone(c: GridCell): boolean {
    const b = this.bracket();
    return (
      c.fed &&
      c.match.sources.some((s) => s.kind === 'winner' && b.byId[s.matchId]?.status === 'completed')
    );
  }

  protected name(id: string): string {
    return this.entrants()[id]?.displayName ?? id;
  }

  protected face(id: string): string {
    const e = this.entrants()[id];
    const tag = e?.kind === 'team' ? (e.tag ?? '').replace(/[^\p{L}\p{N}]/gu, '') : '';
    return tag ? tag.slice(0, 2).toUpperCase() : initials(this.name(id));
  }

  /** "Quarter final 2", "Losers round 1, match 2": a match by its round (no technical id). */
  protected matchName(m: MatchState): string {
    return matchLabel(this.bracket(), m.id, (k, p) => this.i18n.t(k, p)) ?? m.id;
  }

  /** An open place says who takes it: "Winner of semi final 1". */
  protected placeholder(m: MatchState, slot: 0 | 1): string {
    const s = slotSource(this.bracket(), m, slot);
    if (!s) return this.i18n.t('bracket.open');
    return this.i18n.t(s.role === 'winner' ? 'bracket.winnerOf' : 'bracket.loserOf', {
      match: this.matchName(s.match),
    });
  }

  protected aria(m: MatchState): string {
    const who = this.SLOTS.map((s) =>
      m.entrants[s] ? this.name(m.entrants[s]!) : this.placeholder(m, s),
    );
    return `${this.matchName(m)}: ${who.join(' – ')}`;
  }

  protected isBot(id: string): boolean {
    if (!this.botMarks()) return false;
    const e = this.entrants()[id];
    return e?.kind === 'bot' || (e?.kind === 'team' && e.members.length === 0);
  }

  /** Tooltip: name, rating at the seeding, team line-up. */
  protected tooltip(id: string): string {
    const rating = this.ratings()?.[id];
    const head = rating === undefined ? this.name(id) : `${this.name(id)} (${rating})`;
    const list = this.members(id);
    if (!list && rating === undefined) return '';
    return list ? `${head}: ${list}` : head;
  }

  /** The team line-up (starters, substitutes, bots). */
  protected members(id: string): string {
    const e = this.entrants()[id];
    if (e?.kind !== 'team') return '';
    const people = e.members.map((m) => (m.sub ? `(${m.displayName})` : m.displayName));
    return [...people, ...e.bots.map((b) => `${b.name} [BOT]`)].join(', ');
  }

  protected score(m: MatchState): [string, string] {
    const runs = m.id === this.currentMatchId() ? this.currentRuns() : [];
    const live = this.lives()[m.id] ?? this.live();
    return matchScore(m, this.games()[m.id] ?? [], live, this.race(), runs);
  }
}
