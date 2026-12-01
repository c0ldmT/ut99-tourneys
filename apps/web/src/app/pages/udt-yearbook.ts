import { Guide } from '../components/guide';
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
  imports: [Guide, FormsModule, RouterLink, TPipe, NeuroPipe, UdtCard, UdtNav],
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
        <na-guide page="yearbook" />
        <div>
          <div class="kpi udt-kick">{{ 'udt.area.team' | t }}</div>
          <h1 class="disp">{{ 'udt.yearbook.title' | t }}</h1>
          <p class="muted">{{ 'udt.yearbook.intro' | t }}</p>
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
      </div>
      <div class="class">
        @for (b of y.bots; track b.botId) {
          <figure class="entry" [class.grad]="b.status === 'graduated'">
            <udt-card [bot]="card(b)" [small]="true" />
            <figcaption>
              @if (b.status === 'graduated') {
                <span class="udt-mark star">{{
                  (b.honours ? 'udt.yearbook.withHonours' : 'udt.yearbook.graduated') | t
                }}</span>
              }
              @if (b.keptTo; as kt) {
                <span class="udt-mark own">{{ 'udt.keep.keptTo' | t: { n: kt } }}</span>
              }
              @if (b.stage; as st) {
                <span class="udt-mark pres st-{{ st.stage }}" [title]="'udt.yearbook.stage' | t"
                  >{{ 'udt.pres.stage.' + st.stage | t }}{{ st.stars ? ' ★' + st.stars : '' }}</span
                >
              }
              <div class="small">{{ b.tag }} {{ b.team }}</div>
              <div class="muted small">
                {{ 'udt.yearbook.breeder' | t }} {{ b.breeder }} ·
                {{ 'udt.academy.origin.' + b.origin | t }}
              </div>
              <div class="muted small">
                {{ 'udt.level' | t }} {{ b.level }} · {{ b.games }} {{ 'udt.academy.games' | t }}
              </div>
              <a class="small" [routerLink]="['/udt/bot', b.botId]">{{
                'udt.squads.profile' | t
              }}</a>
            </figcaption>
          </figure>
        } @empty {
          <p class="muted">{{ 'udt.yearbook.empty' | t }}</p>
        }
      </div>
    }
    @if (hall(); as h) {
      <section class="card">
        <h2>{{ 'udt.hall.title' | t }}</h2>
        <p class="muted small">{{ 'udt.hall.intro' | t }}</p>
        <div class="class">
          @for (r of h.retired; track r.botId) {
            <figure class="entry grad">
              <udt-card [bot]="hallCard(r)" [small]="true" />
              <figcaption>
                @if (r.homegrown) {
                  <span class="udt-mark star">{{ 'udt.market.homegrown' | t }}</span>
                }
                @if (r.stage; as st) {
                  <div>
                    <span class="udt-mark pres st-{{ st.stage }}" [title]="'udt.hall.stage' | t"
                      >{{ 'udt.pres.stage.' + st.stage | t
                      }}{{ st.stars ? ' ★' + st.stars : '' }}</span
                    >
                  </div>
                }
                @if (r.career; as c) {
                  <div class="muted small">
                    {{ 'udt.career.seasons' | t: { n: c.age } }} · {{ 'udt.career.level' | t }}
                    {{ c.level }}
                  </div>
                  <div class="muted small">
                    {{ c.games }} {{ 'udt.career.games' | t }} · {{ c.wins }}
                    {{ 'udt.career.wins' | t }}
                  </div>
                }
                <a class="small" [routerLink]="['/udt/bot', r.botId]">{{
                  'udt.squads.profile' | t
                }}</a>
              </figcaption>
            </figure>
          } @empty {
            <p class="muted small">{{ 'udt.hall.empty' | t }}</p>
          }
        </div>
        @if (h.candidates.length) {
          <h3>{{ 'udt.hall.candidates' | t }}</h3>
          @for (c of h.candidates; track c.botId) {
            <div class="nrow">
              <span class="grow"
                ><b>{{ c.name }}</b>
                <span class="muted small"
                  >{{ 'udt.career.seasons' | t: { n: c.career.age } }} · {{ c.career.games }}
                  {{ 'udt.career.games' | t }}</span
                ></span
              >
              <button type="button" [disabled]="busy()" (click)="retire(c.botId)">
                {{ 'udt.hall.retire' | t }}
              </button>
            </div>
          }
        }
      </section>
    }
    <!-- Monster Hunt records of the season's challenges (decision 338). -->
    @if (book()?.challengeRecords?.length) {
      <section class="card">
        <h2>{{ 'udt.yearbook.chRecords' | t }}</h2>
        <ul class="chrec">
          @for (r of book()!.challengeRecords!; track r.at) {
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
    @if (book()?.brawls?.length) {
      <section class="card ybrawl">
        <h2>{{ 'udt.yearbook.brawls' | t }}</h2>
        <ul class="chrec">
          @for (b of book()!.brawls!; track b.id) {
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
    <section class="card">
      <h2>{{ 'udt.yearbook.breeders' | t }}</h2>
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
            } @empty {
              <tr>
                <td colspan="5" class="muted">{{ 'udt.yearbook.noBreeders' | t }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </section>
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
    .class {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }
    .entry {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
      align-items: flex-start;
      opacity: 0.8;
    }
    .entry.grad {
      opacity: 1;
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
