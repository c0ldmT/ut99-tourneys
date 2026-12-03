import { Guide } from '../components/guide';
import { type Choice, Segment } from '../components/choice';
import { EmptyState } from '../components/empty-state';
import { Confirm } from '../components/confirm-dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import type {
  UdtBreeder,
  UdtHall,
  UdtHallEntry,
  UdtYearbook,
  UdtYearbookEntry,
} from '../core/types';
import { botRarity, UdtCard, UdtNav, type CardBot } from '../core/udt';

/**
 * Dream Team yearbook: the class of a season (every bot the managers made, graduates first with
 * their badge), the best breeders, and for admins the graduations waiting for approval.
 */
@Component({
  selector: 'app-udt-yearbook',
  imports: [Guide, FormsModule, RouterLink, TPipe, NeuroPipe, UdtCard, UdtNav, Segment, EmptyState],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    @if (isAdmin() && nominations().length) {
      <!-- Approving moved to the moderation (decision 333). -->
      <p class="notice small">
        {{ 'udt.yearbook.toQueue' | t: { n: nominations().length } }}
        <a routerLink="/moderation" [queryParams]="{ tab: 'grads' }">{{ 'mod.tab.grads' | t }} →</a>
      </p>
    }
    @if (book(); as y) {
      <div class="udt-head">
        <div>
          <div class="kpi udt-kick">
            {{ 'udt.area.team' | t }} <span class="sep" aria-hidden="true">›</span>
            {{ 'udt.season' | t: { n: y.season } }}
          </div>
          <h1 class="disp">{{ 'udt.yearbook.title' | t }}</h1>
          <dl class="udt-facts">
            <div>
              <dt>{{ 'udt.yearbook.f.made' | t }}</dt>
              <dd>{{ y.bots.length }}</dd>
            </div>
            <div>
              <dt>{{ 'udt.yearbook.f.mine' | t }}</dt>
              <dd>{{ mine().length }}</dd>
            </div>
            <div>
              <dt>{{ 'udt.yearbook.graduates' | t }}</dt>
              <dd>{{ graduates() }}</dd>
            </div>
            <div class="opt">
              <dt>{{ 'udt.yearbook.f.retired' | t }}</dt>
              <dd>{{ hall()?.retired?.length ?? 0 }}</dd>
            </div>
          </dl>
        </div>
        @if (y.seasons.length > 1) {
          <label
            >{{ 'udt.yearbook.season' | t }}
            <select [ngModel]="y.season" (ngModelChange)="pick($event)" name="season">
              @for (s of y.seasons; track s) {
                <option [ngValue]="s">{{ s }}</option>
              }
            </select>
          </label>
        }
        <na-guide page="yearbook" />
      </div>
      <na-segment
        class="yb-seg fit"
        [options]="views()"
        [(value)]="view"
        label="udt.yearbook.title"
      />
      @switch (view()) {
        @case ('hall') {
          @if (hall(); as h) {
            <div class="class">
              @for (r of h.retired; track r.botId) {
                <figure class="entry">
                  <a [routerLink]="['/udt/bot', r.botId]" [attr.aria-label]="r.name">
                    <udt-card
                      [bot]="hallCard(r)"
                      [small]="true"
                      [badge]="r.homegrown ? ('udt.market.homegrown' | t) : null"
                    />
                  </a>
                  @if (r.career; as c) {
                    <dl class="under">
                      <dt>{{ 'udt.career.title' | t }}</dt>
                      <dd>{{ 'udt.career.seasons' | t: { n: c.age } }}</dd>
                      <dt>{{ 'udt.yearbook.f.games' | t }}</dt>
                      <dd>{{ c.games }}</dd>
                      <dt>{{ 'udt.yearbook.f.wins' | t }}</dt>
                      <dd>{{ c.wins }}</dd>
                      @if (r.stage; as st) {
                        <dt>{{ 'udt.yearbook.f.stage' | t }}</dt>
                        <dd>
                          {{ 'udt.pres.stage.' + st.stage | t
                          }}{{ st.stars ? ' ★' + st.stars : '' }}
                        </dd>
                      }
                    </dl>
                  }
                </figure>
              }
            </div>
            @if (!h.retired.length) {
              <na-empty [text]="'udt.hall.empty' | t" />
            }
            @if (h.candidates.length) {
              <section class="card">
                <h2>{{ 'udt.hall.candidates' | t }}</h2>
                @for (c of h.candidates; track c.botId) {
                  <div class="nrow">
                    <span class="grow"
                      ><b>{{ c.name }}</b>
                      <span class="muted small">{{
                        'udt.hall.candidate' | t: { n: c.career.age, games: c.career.games }
                      }}</span></span
                    >
                    <button type="button" [disabled]="busy()" (click)="retire(c.botId)">
                      {{ 'udt.hall.retire' | t }}
                    </button>
                  </div>
                }
              </section>
            }
          }
        }
        @case ('breeders') {
          @if (breeders().length) {
            <section class="card">
              <div class="tablepanel">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>{{ 'udt.yearbook.manager' | t }}</th>
                      <th class="num">{{ 'udt.yearbook.graduates' | t }}</th>
                      <th class="num">{{ 'udt.yearbook.honoursCol' | t }}</th>
                      <th class="num">{{ 'udt.yearbook.bonus' | t }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (r of breeders(); track r.userId; let i = $index) {
                      <tr>
                        <td class="mono">{{ i + 1 }}.</td>
                        <td>{{ r.name }}</td>
                        <td class="num mono">{{ r.graduates }}</td>
                        <td class="num mono">{{ r.honours }}</td>
                        <td class="num mono">{{ r.bonus | neuro }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          } @else {
            <na-empty
              [text]="'udt.yearbook.noBreeders' | t"
              link="/udt/academy"
              [action]="'udt.nav.academy' | t"
            />
          }
        }
        @case ('records') {
          <!-- Monster Hunt records of the season's challenges (decision 338). -->
          @if (y.challengeRecords?.length) {
            <section class="card">
              <h2>{{ 'udt.yearbook.chRecords' | t }}</h2>
              <ul class="chrec">
                @for (r of y.challengeRecords!; track r.at) {
                  <li>
                    <span class="mark">{{ 'udt.ch.ev.record' | t }}</span>
                    <b>{{ r.tag }} {{ r.team }}</b>
                    <span>{{ r.map }}</span>
                    <span class="mono">{{ clock(r.finalMs) }}</span>
                  </li>
                }
              </ul>
            </section>
          }
          @if (y.brawls?.length) {
            <section class="card ybrawl">
              <h2>{{ 'udt.yearbook.brawls' | t }}</h2>
              <ul class="chrec">
                @for (b of y.brawls!; track b.id) {
                  <li>
                    <span class="mark brawl">{{
                      (b.mode === 'lms' ? 'udt.brawl.mode.lms' : 'udt.brawl.mode.dm') | t
                    }}</span>
                    <span class="mono small">{{ b.week }}</span>
                    @if (b.winner; as w) {
                      <b>{{ w.name }}</b>
                      @if (w.team) {
                        <span class="muted small">{{ w.team }}</span>
                      }
                    }
                    @if (b.bestManager; as m) {
                      @if (m.entrantId !== b.winner?.entrantId) {
                        <span class="muted small">{{
                          'udt.yearbook.brBest' | t: { name: m.name, place: m.place }
                        }}</span>
                      }
                    }
                    @if (b.tournamentId) {
                      <a class="small" [routerLink]="['/t', b.tournamentId, 'm', 'W1-1']">{{
                        'udt.yearbook.brMatch' | t: { size: b.size }
                      }}</a>
                    }
                  </li>
                }
              </ul>
            </section>
          }
        }
        @default {
          @let list = view() === 'mine' ? mine() : y.bots;
          <div class="class">
            @for (b of list; track b.botId) {
              <figure class="entry">
                <a [routerLink]="['/udt/bot', b.botId]" [attr.aria-label]="b.name">
                  <udt-card
                    [bot]="card(b)"
                    [small]="true"
                    [note]="'udt.academy.origin.' + b.origin | t"
                    [badge]="
                      b.status === 'graduated'
                        ? ((b.honours ? 'udt.yearbook.withHonours' : 'udt.yearbook.graduated') | t)
                        : null
                    "
                  />
                </a>
                <dl class="under">
                  <dt>{{ 'udt.table.team' | t }}</dt>
                  <dd>{{ b.team }}</dd>
                  <dt>{{ 'udt.yearbook.breeder' | t }}</dt>
                  <dd>{{ b.breeder }}</dd>
                  <dt>{{ 'udt.yearbook.f.games' | t }}</dt>
                  <dd>{{ b.games }}</dd>
                  @if (b.keptTo; as kt) {
                    <dt>{{ 'udt.keep.badge' | t }}</dt>
                    <dd>{{ 'udt.keep.keptTo' | t: { n: kt } }}</dd>
                  }
                  @if (b.stage; as st) {
                    <dt [title]="'udt.yearbook.stage' | t">{{ 'udt.yearbook.f.stage' | t }}</dt>
                    <dd>
                      {{ 'udt.pres.stage.' + st.stage | t }}{{ st.stars ? ' ★' + st.stars : '' }}
                    </dd>
                  }
                </dl>
              </figure>
            }
          </div>
          @if (!list.length) {
            <na-empty
              [text]="(view() === 'mine' ? 'udt.yearbook.noneMine' : 'udt.yearbook.empty') | t"
              link="/udt/academy"
              [action]="'udt.nav.academy' | t"
            />
          }
        }
      }
    }
  `,
  styles: `
    .chrec {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: 6px;
    }
    .chrec li {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 12px;
      align-items: baseline;
    }
    .chrec .mark {
      color: var(--chall);
      font-weight: 700;
      font-size: var(--fs-xs);
    }
    .chrec .mark.brawl {
      color: var(--brawl-ink);
      background: var(--brawl);
      padding: 0 6px;
      border-radius: var(--radius-xs);
    }
    .ybrawl {
      border-color: color-mix(in srgb, var(--brawl) 45%, var(--border));
    }
    /* The breeders table scrolls on small screens instead of widening the page. */
    .tablepanel {
      overflow-x: auto;
    }
    .yb-seg {
      margin: 0 0 16px;
    }
    .class {
      display: flex;
      flex-wrap: wrap;
      gap: 18px 14px;
      margin-bottom: 18px;
    }
    .entry {
      margin: 0;
      width: 156px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .entry > a {
      display: block;
      border-radius: var(--radius-lg);
      color: inherit;
      text-decoration: none;
    }
    .entry > a:hover {
      transform: translateY(-3px);
    }
    /* What the card does not say, as label and value (guideline 9). */
    .under {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      gap: 2px 8px;
      margin: 0;
      font-size: var(--fs-xs);
    }
    .under dt {
      color: var(--muted);
    }
    .under dd {
      margin: 0;
      text-align: right;
      overflow-wrap: anywhere;
    }
    .nrow {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 0;
      border-top: 1px solid var(--border);
      flex-wrap: wrap;
    }
    .grow {
      flex: 1 1 220px;
      min-width: 0;
    }
  `,
})
export class UdtYearbookPage {
  private readonly confirm = inject(Confirm);
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  protected readonly book = signal<UdtYearbook | null>(null);

  /** "9:58" from milliseconds. */
  protected clock(ms: number): string {
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  protected readonly breeders = signal<UdtBreeder[]>([]);
  protected readonly nominations = signal<UdtYearbookEntry[]>([]);
  protected readonly hall = signal<UdtHall | null>(null);
  protected readonly busy = signal(false);
  protected readonly isAdmin = computed(() => !!this.auth.me()?.isAdmin);
  /** One part at a time (decision 441): the class, the own bots, the hall, the breeders. */
  protected readonly view = signal<'class' | 'mine' | 'hall' | 'breeders' | 'records'>('class');
  protected readonly views = computed(() => {
    const y = this.book();
    const all: Choice<'class' | 'mine' | 'hall' | 'breeders' | 'records'>[] = [
      { value: 'class', label: 'udt.yearbook.v.class' },
      { value: 'mine', label: 'udt.yearbook.v.mine' },
      { value: 'hall', label: 'udt.hall.title' },
      { value: 'breeders', label: 'udt.yearbook.breeders' },
      { value: 'records', label: 'udt.yearbook.v.records' },
    ];
    const records = !!y?.challengeRecords?.length || !!y?.brawls?.length;
    return records ? all : all.filter((o) => o.value !== 'records');
  });
  /** The bots the viewer made (by the breeder's name, as the yearbook shows it). */
  protected readonly mine = computed(() => {
    const me = this.auth.me()?.displayName;
    return (this.book()?.bots ?? []).filter((b) => b.breeder === me);
  });
  protected readonly graduates = computed(
    () => (this.book()?.bots ?? []).filter((b) => b.status === 'graduated').length,
  );

  constructor() {
    void this.load();
  }

  async load(season?: number) {
    try {
      const [y, b, h] = await Promise.all([
        this.api.udtYearbook(season),
        this.api.udtBreeders(),
        this.api.udtHall(),
      ]);
      this.book.set(y);
      this.breeders.set(b);
      this.hall.set(h);
      if (this.isAdmin()) this.nominations.set(await this.api.udtNominations());
    } catch {
      // the Api shows the error as a toast
    }
  }

  protected pick(s: number) {
    void this.load(Number(s));
  }

  protected card(b: UdtYearbookEntry): CardBot {
    return {
      name: b.name,
      skill: b.skill,
      rarity: botRarity(b.skill),
      traits: b.traits,
      tag: b.tag,
      level: b.level,
      xp: b.xp,
      ...(b.slots !== undefined ? { slots: b.slots } : {}),
      ...(b.udtTraits ? { udtTraits: b.udtTraits } : {}),
      ...(b.stamina !== undefined ? { stamina: b.stamina } : {}),
      ...(b.potential !== null ? { potential: [b.potential, b.potential] as const } : {}),
    };
  }

  protected hallCard(r: UdtHallEntry): CardBot {
    return {
      name: r.name,
      skill: r.skill,
      rarity: botRarity(r.skill),
      traits: r.traits,
      career: r.career,
    };
  }

  protected async retire(id: string) {
    if (!(await this.confirm.ask(this.i18n.t('udt.hall.retireConfirm'), { danger: true }))) return;
    await this.act(async () => {
      await this.api.udtRetire(id);
      this.hall.set(await this.api.udtHall());
    });
  }

  private async act(fn: () => Promise<void>) {
    this.busy.set(true);
    try {
      await fn();
    } catch {
      // the Api shows the error as a toast
    } finally {
      this.busy.set(false);
    }
  }
}
