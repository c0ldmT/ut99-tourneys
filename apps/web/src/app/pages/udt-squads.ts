import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { type Choice, Segment } from '../components/choice';
import { UdtBotPanel } from '../components/udt-bot-panel';
import { UdtClubMark } from '../components/udt-club-mark';
import { UdtCrestMark } from '../components/udt-crest';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import type { UdtRosterBot, UdtSquad, UdtSquadRow } from '../core/types';
import { rosterCard, UdtCard, UdtNav, type CardBot } from '../core/udt';

/**
 * Every team of the Dream Team season (decision 441): one row per team with its crest, who runs
 * it, its bots as small marks (the lineup first), the number of bots and the team value.
 */
@Component({
  selector: 'app-udt-squads',
  imports: [RouterLink, TPipe, NeuroPipe, UdtNav, UdtCrestMark, UdtClubMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    <div class="udt-head">
      <div>
        <div class="kpi udt-kick">{{ 'udt.area.trans' | t }}</div>
        <h1 class="disp">{{ 'udt.squads.title' | t }}</h1>
        <dl class="udt-facts">
          <div>
            <dt>{{ 'udt.squads.title' | t }}</dt>
            <dd>{{ rows().length }}</dd>
          </div>
          <div>
            <dt>{{ 'udt.squads.bots' | t }}</dt>
            <dd>{{ botCount() }}</dd>
          </div>
          <div>
            <dt>{{ 'udt.squads.top' | t }}</dt>
            <dd>{{ topValue() | neuro }}</dd>
          </div>
          @if (myRank(); as r) {
            <div class="opt">
              <dt>{{ 'udt.squads.rank' | t }}</dt>
              <dd>{{ 'udt.squads.rankOf' | t: { n: r, of: rows().length } }}</dd>
            </div>
          }
        </dl>
      </div>
    </div>
    <section class="card list">
      @for (r of rows(); track r.userId) {
        <a class="row" [class.mine]="r.mine" [routerLink]="['/udt/squads', r.userId]">
          <span class="who">
            @if (r.crest; as c) {
              <udt-crest [crest]="c" [tag]="r.tag" [size]="30" />
            }
            <span class="nm"
              ><b
                ><span class="tag">{{ r.tag }}</span> {{ r.name }}</b
              >
              <udt-club-mark
                [club]="{ me: r.mine, manager: true, ai: r.ai, managerName: r.manager }"
            /></span>
          </span>
          <span class="faces" [attr.aria-label]="'udt.squads.bots' | t">
            @for (f of r.faces ?? []; track $index) {
              <span class="udt-chip r-{{ f.rarity }}" [title]="f.name"
                ><span>{{ f.skill }}</span></span
              >
            }
          </span>
          <dl class="nums">
            <div>
              <dt>{{ 'udt.squads.bots' | t }}</dt>
              <dd>{{ r.bots }}</dd>
            </div>
            <div>
              <dt>{{ 'udt.teamValue' | t }}</dt>
              <dd>{{ r.value | neuro }}</dd>
            </div>
          </dl>
        </a>
      } @empty {
        <p class="muted none">{{ 'udt.squads.empty' | t }}</p>
      }
    </section>
  `,
  styles: `
    .list {
      padding: 0;
      overflow: hidden;
    }
    .none {
      margin: 0;
      padding: 16px;
    }
    .row {
      display: grid;
      grid-template-columns: minmax(0, 5fr) minmax(0, 6fr) auto;
      align-items: center;
      gap: 8px 16px;
      min-height: 62px;
      padding: 8px 16px;
      margin: 0;
      border-top: 1px solid var(--border);
      color: var(--text);
      text-decoration: none;
    }
    .row:first-child {
      border-top: 0;
    }
    .row:hover {
      background: var(--panel-2);
    }
    .row.mine {
      background: var(--me-bg);
    }
    .who {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .nm {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      min-width: 0;
    }
    .nm b {
      overflow-wrap: anywhere;
    }
    .tag {
      color: var(--hot-text);
    }
    .faces {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }
    .faces .udt-chip {
      width: 30px;
      height: 36px;
    }
    .nums {
      display: grid;
      grid-template-columns: 56px 104px;
      gap: 0 16px;
      margin: 0;
      text-align: right;
    }
    .nums dt {
      font-size: var(--fs-2xs);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .nums dd {
      margin: 0;
      font-family: var(--font-mono);
      font-size: var(--fs-sm);
    }
    @media (max-width: 760px) {
      .row {
        grid-template-columns: minmax(0, 1fr) auto;
      }
      .faces {
        grid-column: 1 / -1;
        grid-row: 2;
      }
      .nums {
        grid-template-columns: auto;
      }
      .nums div:first-child {
        display: none;
      }
    }
  `,
})
export class UdtSquadsPage {
  private readonly api = inject(Api);
  protected readonly rows = signal<UdtSquadRow[]>([]);
  protected readonly botCount = computed(() => this.rows().reduce((n, r) => n + r.bots, 0));
  protected readonly topValue = computed(() => Math.max(0, ...this.rows().map((r) => r.value)));
  /** The own team's place by team value (0: no team). */
  protected readonly myRank = computed(() => {
    const mine = this.rows().find((r) => r.mine);
    return mine ? this.rows().filter((r) => r.value > mine.value).length + 1 : 0;
  });

  constructor() {
    void this.load();
  }

  async load() {
    try {
      this.rows.set(await this.api.udtSquads());
    } catch {
      // the Api shows the error as a toast
    }
  }
}

/**
 * One manager's squad (decision 441): the lineup of the chosen mode in the order of its places,
 * the bench and the bots without a place, all as bot cards. A card opens the bot, read only.
 */
@Component({
  selector: 'app-udt-squad',
  imports: [
    RouterLink,
    TPipe,
    NeuroPipe,
    UdtNav,
    UdtCard,
    UdtBotPanel,
    UdtCrestMark,
    UdtClubMark,
    Segment,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    <p>
      <a routerLink="/udt/squads">← {{ 'udt.squads.title' | t }}</a>
    </p>
    @if (squad(); as s) {
      <div class="udt-head">
        <div>
          <div class="kpi udt-kick">
            {{ 'udt.area.trans' | t }} <span class="sep" aria-hidden="true">›</span>
            {{ 'udt.squads.title' | t }}
          </div>
          <h1 class="disp">
            @if (s.crest; as c) {
              <udt-crest [crest]="c" [tag]="s.team.tag" [size]="34" />
            }
            <span class="tag">{{ s.team.tag }}</span> {{ s.team.name }}
          </h1>
          <dl class="udt-facts">
            <div>
              <dt>{{ 'udt.squads.manager' | t }}</dt>
              <dd>
                <udt-club-mark
                  [club]="{ me: mine(), manager: true, ai: s.ai, managerName: s.manager }"
                />
              </dd>
            </div>
            <div>
              <dt>{{ 'udt.squads.bots' | t }}</dt>
              <dd>{{ s.roster.length }}</dd>
            </div>
            <div>
              <dt>{{ 'udt.teamValue' | t }}</dt>
              <dd>{{ value(s) | neuro }}</dd>
            </div>
            <div class="opt">
              <dt>{{ 'udt.squads.best' | t }}</dt>
              <dd>{{ best(s) }}</dd>
            </div>
          </dl>
        </div>
        <!-- Challenges (decision 337): the dialog opens with this team. -->
        @if (canChallenge()) {
          <a class="btn primary" routerLink="/udt/challenges" [queryParams]="{ to: userId() }">{{
            'udt.ch.challenge' | t
          }}</a>
        } @else if (mine()) {
          <a class="btn" routerLink="/udt/team">{{ 'udt.squads.toMine' | t }}</a>
        }
      </div>
      <div class="sech">
        <h2>{{ 'udt.lineup' | t }}</h2>
        <na-segment [options]="modes" [(value)]="mode" label="udt.board.mode" />
      </div>
      @for (g of groups(); track g.key) {
        @if (g.bots.length) {
          @if (g.key !== 'slots') {
            <h3 class="gh">{{ g.label | t }}</h3>
          }
          <div class="cards">
            @for (b of g.bots; track b.botId) {
              <!-- The card opens the bot's details, read only (decision 326). -->
              <button
                type="button"
                class="cardbtn"
                [attr.aria-label]="'udt.panel.open' | t: { name: b.name }"
                (click)="openId.set(b.botId)"
              >
                <udt-card [bot]="card(b, s.team.tag)" [small]="true" [note]="noteOf(b, g.key)" />
              </button>
            }
          </div>
        }
      }
      @if (!s.roster.length) {
        <p class="muted">{{ 'udt.squads.noBots' | t }}</p>
      }
      <udt-bot-panel
        [bot]="openBot()"
        [tag]="s.team.tag"
        [view]="true"
        [team]="teamInfo()"
        (closed)="openId.set(null)"
      />
    }
  `,
  styles: `
    .tag {
      color: var(--hot-text);
    }
    .sech {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin: 4px 0 14px;
    }
    .sech h2 {
      margin: 0;
    }
    .gh {
      margin: 22px 0 12px;
      font-family: var(--font);
      font-size: var(--fs-2xs);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    .cards {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
    }
    .cardbtn,
    .cardbtn:hover:not(:disabled) {
      display: block;
      height: auto;
      min-height: 0;
      padding: 0;
      border: 0;
      border-radius: var(--radius-lg);
      background: none;
      text-align: inherit;
      font-weight: inherit;
      white-space: normal;
    }
    .cardbtn:hover {
      transform: translateY(-3px);
    }
    .cardbtn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 3px;
    }
  `,
})
export class UdtSquadPage {
  private readonly api = inject(Api);
  readonly userId = input.required<string>();
  protected readonly squad = signal<UdtSquad | null>(null);
  /** The bot whose details are open (read only). */
  protected readonly openId = signal<string | null>(null);
  protected readonly openBot = computed(
    () => this.squad()?.roster.find((b) => b.botId === this.openId()) ?? null,
  );
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  /** Another manager's team while challenges are on. */
  protected readonly canChallenge = computed(
    () => !!this.auth.config().udtChallenges && this.auth.me()?.id !== this.userId(),
  );
  protected readonly mine = computed(() => this.auth.me()?.id === this.userId());
  protected readonly mode = signal<'dm' | 'mh'>('dm');
  protected readonly modes: Choice<'dm' | 'mh'>[] = [
    { value: 'dm', text: 'Deathmatch' },
    { value: 'mh', text: 'Monster Hunt' },
  ];
  /** The lineup of the mode by place, the bench, the bots without a place. */
  protected readonly groups = computed(() => {
    const key = this.mode() === 'dm' ? 'dmSlot' : 'mhSlot';
    const roster = this.squad()?.roster ?? [];
    const slots = roster.filter((b) => b[key]).sort((a, b) => a[key]! - b[key]!);
    const bench = roster.filter((b) => !b[key] && b.bench).sort((a, b) => a.bench! - b.bench!);
    const rest = roster.filter((b) => !b[key] && !b.bench);
    return [
      { key: 'slots' as const, label: 'udt.lineup', bots: slots },
      { key: 'bench' as const, label: 'udt.bench', bots: bench },
      { key: 'rest' as const, label: 'udt.board.rest', bots: rest },
    ];
  });
  protected readonly teamInfo = computed(() => {
    const s = this.squad();
    return s ? { name: s.team.name, tag: s.team.tag, manager: s.manager } : null;
  });

  constructor() {
    effect(() => {
      this.userId();
      void this.load();
    });
  }

  async load() {
    try {
      this.squad.set(await this.api.udtSquad(this.userId()));
    } catch {
      // the Api shows the error as a toast
    }
  }

  protected value(s: UdtSquad): number {
    return s.roster.reduce((n, b) => n + b.value, 0);
  }

  /** The strongest bot's skill ("6"), a dash without bots. */
  protected best(s: UdtSquad): string {
    return s.roster.length ? String(Math.max(...s.roster.map((b) => b.effective.skill))) : '–';
  }

  /** The card's foot: the place in the lineup or on the bench. */
  protected noteOf(b: UdtRosterBot, group: 'slots' | 'bench' | 'rest'): string | null {
    if (group === 'slots') return `#${this.mode() === 'dm' ? b.dmSlot : b.mhSlot}`;
    return group === 'bench' ? `${this.i18n.t('udt.bench')} ${b.bench}` : null;
  }

  protected card(b: UdtRosterBot, tag: string): CardBot {
    return rosterCard(b, tag);
  }
}
