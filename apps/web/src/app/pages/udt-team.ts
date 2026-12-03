import { Guide } from '../components/guide';
import { emptyLook, lookBody, UdtBotLook, type UdtLooks } from '../components/udt-bot-look';
import { UdtValuesHelp } from '../components/udt-values-help';
import { UdtKeepersPanel } from '../components/udt-keepers';
import { UdtLeagueNext } from '../components/udt-league-next';
import { UdtStaminaCard } from '../components/udt-stamina-card';
import { DtWelcomeState } from '../components/dt-welcome';
import { UdtCrestMark } from '../components/udt-crest';
import { UdtLineupBoard, type TraitDrop } from '../components/udt-lineup-board';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { teamTodo } from '../core/team-todo';
import { UdtTeamTodo } from '../components/udt-team-todo';
import { type PanelTab, UdtBotPanel } from '../components/udt-bot-panel';
import { Api } from '../core/api';
import { Coin } from '../core/brand';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe, NeuroStore } from '../core/neuro';
import { Toasts } from '../core/toast';
import type { UdtPacks, UdtView } from '../core/types';
import type { LineupDraft } from '../core/udt-lineup';
import {
  baseValue,
  botRarity,
  rosterSalary,
  SKILL_NAMES,
  UdtCard,
  UdtNav,
  valueScore,
  type CardBot,
} from '../core/udt';
import { DEFAULT_ECONOMY, ROSTER_PLACES, STARTER_SKILL } from '@tourney/udt';

/** Dream Team: founding the team (starter bot), the lineups, the roster and the ledger. */
@Component({
  selector: 'app-udt-team',
  imports: [
    Guide,
    FormsModule,
    TPipe,
    NeuroPipe,
    Coin,
    UdtCard,
    UdtNav,
    UdtBotLook,
    UdtLineupBoard,
    UdtBotPanel,
    UdtValuesHelp,
    UdtKeepersPanel,
    UdtLeagueNext,
    UdtCrestMark,
    UdtStaminaCard,
    UdtTeamTodo,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    @if (view(); as v) {
      @if (!v.enabled) {
        <div class="card">
          <p class="muted">{{ 'udt.off' | t }}</p>
        </div>
      } @else if (v.season === null) {
        <div class="card">
          <p class="muted">{{ 'udt.noSeason' | t }}</p>
        </div>
        <app-udt-keepers />
      } @else if (!v.team) {
        <div class="udt-head">
          <div>
            <div class="kpi udt-kick">
              {{ 'udt.area.team' | t }} <span class="sep" aria-hidden="true">›</span>
              {{ 'udt.season' | t: { n: v.season } }}
            </div>
            <h1 class="disp">{{ 'udt.found.title' | t }}</h1>
            <p class="muted">{{ 'udt.found.intro' | t }}</p>
          </div>
          <na-guide page="team" [params]="{ n: restPrice }" />
        </div>
        <form class="card found" (ngSubmit)="found()">
          @if (v.keepers?.length) {
            <p class="udt-keep-coming">
              {{ 'udt.keep.coming' | t: { n: v.season - 1, list: keeperList(v) } }}
            </p>
          }
          <div class="cols">
            <div class="fields">
              <div class="row gap">
                <label
                  >{{ 'udt.found.name' | t }}
                  <input name="tname" [(ngModel)]="teamName" maxlength="32" required />
                </label>
                <label
                  >{{ 'udt.found.tag' | t }}
                  <input
                    name="ttag"
                    [(ngModel)]="teamTag"
                    maxlength="8"
                    placeholder="[TD]"
                    class="narrow"
                    required
                  />
                </label>
              </div>
              <label
                >{{ 'udt.found.bot' | t }}
                <input name="bname" [(ngModel)]="botName" maxlength="17" required />
              </label>
              <p class="small">
                {{ 'udt.found.skill' | t: { skill: skill, name: skillName } }}
              </p>
              @for (k of keys; track k) {
                <label [title]="'udt.vh.' + k + '.d' | t"
                  >{{ 'udt.value.' + k | t }}: <b>{{ pctOf(k) }}</b>
                  <input
                    type="range"
                    [name]="k"
                    min="-1"
                    max="1"
                    step="0.1"
                    [ngModel]="values[k]"
                    (ngModelChange)="setValue(k, $event)"
                  />
                </label>
              }
              <udt-values-help [skill]="skill" [values]="values" />
              <p [class.error]="cost() > budget()" class="small">
                {{ 'udt.found.cost' | t: { cost: cost(), budget: budget() } }}
              </p>
              @if (extra() > 0) {
                <p class="small" [class.error]="cost() > budget()" [class.ok]="cost() <= budget()">
                  {{ 'udt.found.extra' | t: { free: budget() - cost(), extra: extra() } }}
                </p>
              }
            </div>
            <udt-card [bot]="preview()" />
          </div>
          <app-udt-bot-look [draft]="foundLook" [looks]="looks()" />
          <div class="row submit">
            <button type="submit" class="primary" [disabled]="busy() || cost() > budget()">
              {{ 'udt.found.submit' | t }}
            </button>
            <span class="muted small">{{ 'udt.look.later' | t }}</span>
          </div>
        </form>
      } @else {
        <div class="udt-head">
          <div>
            <div class="kpi udt-kick">
              {{ 'udt.area.team' | t }} <span class="sep" aria-hidden="true">›</span>
              {{ 'udt.season' | t: { n: v.season } }}
            </div>
            <h1 class="disp">
              @if (v.crest; as c) {
                <udt-crest [crest]="c" [tag]="v.team.tag" [size]="34" />
              }
              <span class="tm-tag">{{ v.team.tag }}</span> {{ v.team.name }}
            </h1>
            <dl class="udt-facts">
              <div>
                <dt>{{ 'udt.spendable' | t }}</dt>
                <dd class="neuro">
                  <na-coin [size]="14" />
                  {{ spendable() ?? v.wallet?.spendable ?? 0 | neuro: false }}
                </dd>
              </div>
              <div>
                <dt>{{ 'udt.teamValue' | t }}</dt>
                <dd>{{ teamValue() | neuro }}</dd>
              </div>
              <div>
                <dt>{{ 'udt.salary' | t }}</dt>
                <dd class="tm-out">−{{ salary() | neuro }}</dd>
              </div>
              <div class="opt">
                <dt>{{ 'udt.team.roster' | t }}</dt>
                <dd>
                  {{
                    'udt.academy.of' | t: { n: v.roster.length, of: v.places?.max ?? rosterPlaces }
                  }}
                </dd>
              </div>
            </dl>
          </div>
          <na-guide page="team" [params]="{ n: restPrice }" />
        </div>

        <app-udt-league-next />
        <!-- The lineup with the open bot next to it (decision 441), its stamina right below. -->
        <div class="tm-work" [class.wide]="wide()">
          <section class="card tm-board">
            <udt-lineup-board
              #board
              [roster]="v.roster"
              [draft]="draft()"
              [tag]="v.team.tag"
              [inventory]="inventory()"
              [weapons]="weapons()"
              [selected]="panelId()"
              [places]="v.places ?? null"
              (changed)="saveLineup($event)"
              (trait)="assign($event)"
              (open)="openBot($event)"
            />
          </section>
          <aside class="tm-side">
            @if (!wide() || !panelBot()) {
              <udt-team-todo
                [items]="todo()"
                [cards]="inventory().length"
                [max]="wide() ? 0 : 3"
                (open)="openBot($event.botId, $event.tab)"
              />
            }
            <udt-bot-panel
              [bot]="panelBot()"
              [inline]="wide()"
              [prefer]="panelTab()"
              [tag]="v.team.tag"
              [spendable]="spendable() ?? v.wallet?.spendable ?? null"
              [looks]="looks()"
              [index]="v.index"
              [camp]="v.camp ?? null"
              [traitCards]="inventory().length"
              (changed)="load()"
              (closed)="panelId.set(null)"
              (move)="board.pick($event)"
            />
          </aside>
        </div>
        <udt-stamina-card
          [roster]="v.roster"
          [spendable]="spendable() ?? v.wallet?.spendable ?? null"
          (changed)="load()"
          (open)="openBot($event, 'stamina')"
        />
        <app-udt-keepers (changed)="load()" />
      }
    }
  `,
  styles: `
    .found .cols {
      display: flex;
      flex-wrap: wrap;
      gap: 28px;
      align-items: flex-start;
      margin-bottom: 18px;
    }
    .ok {
      color: var(--live);
    }
    .found .submit {
      margin-top: 16px;
    }
    .found .fields {
      flex: 1 1 320px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .udt-keep-coming {
      margin: 0 0 16px;
      padding: 10px 14px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--udt);
      background: color-mix(in srgb, var(--udt) 8%, transparent);
    }
    .tm-tag {
      color: var(--hot-text);
    }
    .tm-out {
      color: var(--danger);
    }
    /* Narrow: what is to do first, then the lineup; the bot opens over the page. */
    .tm-work {
      display: flex;
      flex-direction: column-reverse;
      gap: 16px;
      margin-bottom: 16px;
    }
    .tm-work > * {
      margin: 0;
      min-width: 0;
    }
    /* Wide: the open bot (or the to-do list) stays next to the lineup while the page scrolls. */
    .tm-work.wide {
      display: grid;
      grid-template-columns: minmax(0, 1fr) 372px;
      align-items: start;
    }
    .wide .tm-side {
      position: sticky;
      top: 76px;
      max-height: calc(100vh - 92px);
      overflow-y: auto;
      border-radius: var(--radius);
    }
    .tm-board {
      padding: 14px 12px;
    }
  `,
})
export class UdtTeamPage {
  private readonly dtWelcome = inject(DtWelcomeState);
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  private readonly toasts = inject(Toasts);
  protected readonly view = signal<UdtView | null>(null);
  /** The shared Neuro state (the same as in the navbar). */
  protected readonly spendable = inject(NeuroStore).spendable;
  protected readonly busy = signal(false);
  protected readonly keys = ['accuracy', 'alertness', 'strafing'] as const;
  // Founding form
  protected teamName = '';
  protected teamTag = '';
  protected botName = '';
  /** Every starter has skill 3 (like the blueprints); the points go into the values. */
  protected readonly skill = STARTER_SKILL;
  protected readonly skillName = SKILL_NAMES[STARTER_SKILL];
  protected values: Record<'accuracy' | 'alertness' | 'strafing', number> = {
    accuracy: 0,
    alertness: 0,
    strafing: 0,
  };
  private readonly rev = signal(0);
  // Look and chat lines of the starter (founding); the bot panel edits own bots
  protected readonly foundLook = emptyLook();
  protected readonly looks = signal<UdtLooks | null>(null);
  /** The roster's places without the boarding school. */
  protected readonly rosterPlaces = ROSTER_PLACES;
  /** Neuro per stamina point (rest with Neuro). */
  protected readonly restPrice = DEFAULT_ECONOMY.restPrice;
  /** The saved lineups (bot ids per slot); the board changes and saves them at once. */
  protected readonly draft = signal<LineupDraft>({ dm: [], mh: [], bench: [] });
  private readonly packs = signal<UdtPacks | null>(null);
  protected readonly inventory = computed(() => this.packs()?.inventory ?? []);
  protected readonly weapons = computed(() => this.packs()?.weapons ?? []);
  /** The bot whose details are open (bot panel). */
  protected readonly panelId = signal<string | null>(null);
  /** The tab the bot details open on (from the stamina card: stamina). */
  protected readonly panelTab = signal<PanelTab | null>(null);
  protected readonly panelBot = computed(
    () => this.view()?.roster.find((b) => b.botId === this.panelId()) ?? null,
  );
  /** Wide screens show the open bot next to the lineup, narrow ones over the page. */
  protected readonly wide = signal(false);
  /** What waits: points to give, tired bots, free trait slots (decision 441). */
  protected readonly todo = computed(() =>
    teamTodo(
      this.view()?.roster ?? [],
      this.inventory().length,
      DEFAULT_ECONOMY.stamina.tiredBelow,
    ),
  );
  /** Saves one after the other (fast drops). */
  private saving: Promise<void> = Promise.resolve();
  /** Lineup saves not yet answered; a failed one reloads once all are answered. */
  private pending = 0;
  private failed = false;

  /** Extra points to allocate on top of the default starter (skill 3, average values). */
  protected readonly extra = computed(() => this.view()?.starterExtra ?? 0);
  protected readonly budget = computed(() => (this.view()?.starterBudget ?? 1500) + this.extra());
  protected readonly cost = computed(() => {
    this.rev();
    return Math.round(baseValue(this.skill, valueScore(this.values)));
  });
  protected readonly preview = computed<CardBot>(() => {
    this.rev();
    return {
      name: this.botName || '?',
      skill: this.skill,
      rarity: botRarity(this.skill),
      traits: { ...this.values },
      tag: this.teamTag || undefined,
      value: this.cost(),
      // A new bot starts at level 1 with one trait slot, rested.
      level: 1,
      xp: 0,
      slots: 1,
      stamina: 100,
    };
  });
  protected readonly teamValue = computed(() =>
    (this.view()?.roster ?? []).reduce((s, b) => s + b.value, 0),
  );
  protected readonly salary = computed(() =>
    // Bots a team made draw none, blueprint bots a share (also traded ones).
    (this.view()?.roster ?? []).reduce((s, b) => s + rosterSalary(b, this.view()?.index ?? 1), 0),
  );

  constructor() {
    // ?bot=<id> (e.g. from the academy) opens that bot's details.
    const bot = inject(ActivatedRoute).snapshot.queryParamMap.get('bot');
    if (bot) this.panelId.set(bot);
    const mq = window.matchMedia('(min-width: 1180px)');
    this.wide.set(mq.matches);
    const onMq = (e: MediaQueryListEvent) => this.wide.set(e.matches);
    mq.addEventListener('change', onMq);
    inject(DestroyRef).onDestroy(() => mq.removeEventListener('change', onMq));
    void this.load();
  }

  async load() {
    try {
      const v = await this.api.udt();
      this.view.set(v);
      // Founding again: last season's name and tag as a start.
      if (!v.team && v.lastTeam && !this.teamName && !this.teamTag) {
        this.teamName = v.lastTeam.name;
        this.teamTag = v.lastTeam.tag;
      }
      // While lineup saves run, the board shows the newest change (synced when they are done).
      if (!this.pending) this.resetDraft(v);
      if (v.enabled && v.season !== null && !this.looks())
        this.looks.set(await this.api.udtLooks().catch(() => null));
      if (v.team) {
        this.packs.set(await this.api.udtPacks());
      }
    } catch {
      // the toast shows the error
    }
  }

  private resetDraft(v: UdtView) {
    const at = (key: 'dmSlot' | 'mhSlot' | 'bench', n: number) =>
      Array.from({ length: n }, (_, i) => v.roster.find((b) => b[key] === i + 1)?.botId ?? null);
    this.draft.set({ dm: at('dmSlot', 5), mh: at('mhSlot', 5), bench: at('bench', 2) });
  }

  /** "Mira (Skill 5 → 4), Vex (3)" for the founding form. */
  protected keeperList(v: UdtView): string {
    return (v.keepers ?? [])
      .map(
        (k) => `${k.name} (${k.skill === k.nextSkill ? k.skill : `${k.skill} → ${k.nextSkill}`})`,
      )
      .join(', ');
  }

  protected tick() {
    this.rev.update((n) => n + 1);
  }

  protected pctOf(k: 'accuracy' | 'alertness' | 'strafing') {
    return Math.round((this.values[k] + 1) * 50);
  }

  protected setValue(k: 'accuracy' | 'alertness' | 'strafing', v: number) {
    this.values = { ...this.values, [k]: Number(v) };
    this.tick();
  }

  protected openBot(id: string, tab: PanelTab | null = null) {
    // A second click on the open bot closes it (the board marks it).
    if (tab === null && this.panelId() === id) {
      this.panelId.set(null);
      return;
    }
    this.panelTab.set(tab);
    this.panelId.set(id);
  }

  /** A drop on the board: shown at once, saved, with "undo" in the toast. */
  protected saveLineup(next: LineupDraft, undo = true) {
    const before = this.draft();
    this.draft.set(next);
    this.pending++;
    this.saving = this.saving.then(async () => {
      try {
        const roster = await this.api.udtLineup(next);
        const v = this.view();
        if (v) this.view.set({ ...v, roster });
        this.toasts.success(
          this.i18n.t('ok.udt.lineup'),
          undo
            ? { label: this.i18n.t('udt.board.undo'), run: () => this.saveLineup(before, false) }
            : undefined,
        );
      } catch {
        // the toast shows the error; back to what the server has once all saves are answered
        this.failed = true;
      }
      if (--this.pending) return;
      const v = this.view();
      if (this.failed) {
        this.failed = false;
        await this.load();
      } else if (v) this.resetDraft(v);
    });
  }

  protected async assign(t: TraitDrop) {
    await this.act(async () => {
      this.view.set(await this.api.udtAssign(t.cardId, t.botId, t.weapon));
      this.packs.set(await this.api.udtPacks());
    });
  }

  protected async found() {
    await this.act(async () => {
      const v = await this.api.udtCreateTeam({
        name: this.teamName.trim(),
        tag: this.teamTag.trim(),
        starter: {
          name: this.botName.trim(),
          skill: this.skill,
          ...(this.foundLook.botClass.trim() ? { botClass: this.foundLook.botClass.trim() } : {}),
          ...(this.foundLook.skin.trim() ? { skin: this.foundLook.skin.trim() } : {}),
          ...(this.foundLook.face.trim() ? { face: this.foundLook.face.trim() } : {}),
          traits: {
            ...this.values,
            ...(this.foundLook.voice ? { voice: this.foundLook.voice } : {}),
          },
          personality: lookBody(this.foundLook).personality,
        },
      });
      this.view.set(v);
      this.resetDraft(v);
      this.dtWelcome.founded();
    });
  }

  private async act(fn: () => Promise<void>) {
    this.busy.set(true);
    try {
      await fn();
    } catch {
      // the toast shows the error
    } finally {
      this.busy.set(false);
    }
  }
}
