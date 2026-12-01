import { Guide } from '../components/guide';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { UdtPickDialog } from '../components/udt-pick-dialog';
import { UdtDrawHelp } from '../components/udt-draw-help';
import { RouterLink } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe } from '../core/neuro';
import type { UdtEvent, UdtTableRow } from '../core/types';
import { UdtNav } from '../core/udt';

/** Dream Team tournaments: sign the team up, see which lineup would play (and why not). */
@Component({
  selector: 'app-udt-events',
  imports: [Guide, RouterLink, TPipe, NeuroPipe, UdtNav, UdtPickDialog, UdtDrawHelp],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    <div class="udt-head">
      <na-guide page="cups" />
      <div>
        <div class="kpi udt-kick">{{ 'udt.area.cups' | t }}</div>
        <h1 class="disp">{{ 'udt.events.title' | t }}</h1>
        <p class="muted">{{ 'udt.events.lineupNote' | t }}</p>
      </div>
    </div>
    @if (hasTeam()) {
      <section class="card auto" [class.on]="autoEnter()">
        <label class="switch big"
          ><input
            type="checkbox"
            name="auto"
            [checked]="autoEnter()"
            [disabled]="busy()"
            (change)="setAuto($any($event.target).checked)"
          /><span class="tr"></span><b>{{ 'udt.events.auto' | t }}</b></label
        >
        <p class="small muted">{{ 'udt.events.autoHint' | t }}</p>
      </section>
    }
    <div class="evs">
      @for (e of events(); track e.id) {
        <section class="card ev" [class.done]="e.phase === 'finished'">
          <div class="row between">
            <div>
              <a [routerLink]="['/t', e.id]" class="disp name">{{ e.name }}</a>
              <div class="muted small">
                {{ e.teamSize === 1 ? '1v1' : e.teamSize + 'v' + e.teamSize }} ·
                {{ e.game === 'mh' ? 'Monster Hunt' : 'Deathmatch' }} ·
                @if (crowded(e)) {
                  {{ 'udt.draw.crowd' | t: { n: e.humans ?? 0, size: e.size } }}
                } @else {
                  {{ e.entries }}/{{ e.size }}
                }
                @if (e.aiEntries) {
                  ({{ 'udt.events.aiIn' | t: { n: e.aiEntries } }})
                }
                @if (e.scheduledAt) {
                  · {{ when(e.scheduledAt) }}
                }
              </div>
            </div>
            <span class="badge {{ e.phase }}">{{ 'phase.' + e.phase | t }}</span>
          </div>
          <div class="rules">
            @if (e.valueCapNow !== null) {
              <span class="udt-mark">{{ 'udt.events.cap' | t }} {{ e.valueCapNow | neuro }}</span>
            }
            @if (e.rules.skillCap !== null && e.rules.skillCap !== undefined) {
              <span class="udt-mark star">{{
                'udt.events.skillCap' | t: { n: e.rules.skillCap }
              }}</span>
            }
            @if (e.rules.ratingCap) {
              <span class="udt-mark">{{
                'udt.events.ratingCap' | t: { n: e.rules.ratingCap }
              }}</span>
            }
            @if (e.rules.starLimit !== null) {
              <span class="udt-mark star">{{
                'udt.events.stars' | t: { n: e.rules.starLimit }
              }}</span>
            }
            @if (e.rules.finale) {
              <span class="udt-mark hs">{{ 'udt.events.finale' | t }}</span>
            }
            @if (e.ticketNow) {
              <span class="udt-mark hs"
                >{{ 'udt.events.highStakes' | t }} · {{ 'udt.events.ticket' | t }}
                {{ e.ticketNow | neuro }}</span
              >
              <span class="udt-mark">{{ 'udt.events.pot' | t }} {{ e.pot | neuro }}</span>
              <span class="udt-mark">{{
                'udt.events.minTeams' | t: { n: e.rules.minTeams ?? 4 }
              }}</span>
            }
            @if (e.place) {
              <!-- Finished: the own place instead of "entered" (decision 296). -->
              <span class="udt-mark own" [class.star]="e.place === 1">{{
                (e.place === 1 ? 'udt.events.won' : 'udt.events.place') | t: { n: e.place }
              }}</span>
            } @else if (e.entered) {
              <span class="udt-mark own">{{ 'udt.events.entered' | t }}</span>
            }
          </div>
          @if (crowded(e) && e.forecast; as f) {
            <!-- Decision 393: the standing of a cup with more players than places, the rule behind "?". -->
            <div class="draw">
              <span class="dchip" [class.in]="f.inNow">{{
                f.inNow
                  ? ('udt.draw.in' | t: { n: f.rank, size: e.size })
                  : ('udt.draw.wait' | t: { n: f.rank - e.size })
              }}</span>
              <udt-draw-help />
              <p class="small muted">
                {{ 'udt.draw.inHint' | t }}
                @if (!f.inNow) {
                  {{ 'udt.draw.waitHint' | t }}
                }
              </p>
            </div>
          } @else if (e.missed) {
            <div class="draw">
              <span class="dchip out">{{ 'udt.draw.missed' | t }}</span>
              <udt-draw-help />
              <p class="small muted">{{ 'udt.draw.missedHint' | t }}</p>
            </div>
          }
          @if (e.qualified; as q) {
            <p class="small muted">
              {{ 'udt.events.qualified' | t: { n: q.length } }}
              @if (q.includes(myId())) {
                <b class="up">{{ 'udt.events.youQualified' | t }}</b>
              }
            </p>
          }
          @if (e.lineup; as l) {
            @if (l.problems.length) {
              <p class="small" style="color: var(--danger)">{{ l.problems.join(' · ') }}</p>
            } @else if (e.phase === 'draft') {
              <!-- Who would play (decision 383): picked bots, else the lineup. -->
              <div class="plays small">
                <span class="muted">{{ 'udt.events.plays' | t }}:</span>
                @for (n of l.bots; track $index) {
                  <span class="bchip" [class.tired]="l.tired?.includes(n)">{{ n }}</span>
                }
                <span class="muted"
                  >{{ (l.picks ? 'udt.pick.picked' : 'udt.pick.lineup') | t }} ·
                  {{ l.value | neuro }}</span
                >
              </div>
              @if (l.tired?.length) {
                <p class="small warn">
                  {{ 'udt.pick.tiredShort' | t: { list: l.tired!.join(', ') } }}
                </p>
              }
            }
            @if (l.busyIn?.length) {
              <p class="small" style="color: var(--hot-text)">
                {{ 'udt.events.busyIn' | t: { list: l.busyIn!.join(', ') } }}
              </p>
            }
          }
          <div class="row">
            @if (e.open && !e.entered) {
              <button
                type="button"
                class="primary"
                [disabled]="busy() || !!e.lineup?.problems?.length"
                (click)="enter(e)"
              >
                {{ 'udt.events.enter' | t }}
                @if (e.ticketNow) {
                  · {{ e.ticketNow | neuro }}
                }
              </button>
            }
            @if (e.open && e.entered) {
              <button type="button" [disabled]="busy()" (click)="leave(e)">
                {{ 'udt.events.leave' | t }}
              </button>
            }
            @if (e.phase === 'draft' && e.lineup && !e.rules.finale) {
              <button type="button" [disabled]="busy()" (click)="pick(e)">
                {{ (e.lineup.picks ? 'udt.pick.change' : 'udt.pick.open') | t }}
              </button>
            }
            @if (testMode() && e.phase !== 'finished') {
              <button type="button" [disabled]="busy()" (click)="simulate(e)">
                {{ 'udt.test.simulate' | t }}
              </button>
            }
          </div>
        </section>
      } @empty {
        <p class="muted">{{ 'udt.events.none' | t }}</p>
      }
    </div>
    <udt-pick-dialog (saved)="load()" />
  `,
  styles: `
    .auto {
      border-color: var(--border);
    }
    .auto.on {
      border-color: color-mix(in srgb, var(--udt) 50%, transparent);
      background:
        radial-gradient(
          120% 90% at 100% 0%,
          color-mix(in srgb, var(--udt) 12%, transparent),
          transparent 55%
        ),
        var(--panel);
    }
    .auto p {
      margin: 8px 0 0;
    }
    .evs {
      display: grid;
      gap: 14px;
      grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
    }
    .ev {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .ev.done {
      opacity: 0.7;
    }
    .draw {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0 6px;
    }
    .draw p {
      flex-basis: 100%;
      margin: 2px 0 0;
    }
    .between {
      justify-content: space-between;
      align-items: flex-start;
    }
    .name {
      font-size: var(--fs-xl);
      font-weight: 700;
    }
    .up {
      color: var(--live);
    }
    .hs {
      color: var(--neuro-text);
      border-color: color-mix(in srgb, var(--neuro-text) 45%, transparent);
    }
    .rules {
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
    }
    .plays {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .warn {
      margin: 0;
      color: var(--hot-text);
    }
  `,
})
export class UdtEventsPage {
  private readonly api = inject(Api);
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  protected readonly events = signal<UdtEvent[]>([]);
  protected readonly busy = signal(false);
  protected readonly myId = computed(() => this.auth.me()?.id ?? '');
  protected readonly hasTeam = signal(false);
  protected readonly autoEnter = signal(false);
  protected readonly testMode = computed(
    () => !!this.auth.config().testMode && !!this.auth.me()?.isAdmin,
  );

  constructor() {
    void this.load();
  }

  async load() {
    try {
      const [events, view] = await Promise.all([this.api.udtEvents(), this.api.udt()]);
      this.events.set(events);
      this.hasTeam.set(!!view.team);
      this.autoEnter.set(!!view.team?.autoEnter);
    } catch {
      // the Api shows the error as a toast
    }
  }

  /** The switch "enter automatically": on enters right away where the team can play. */
  protected setAuto(on: boolean) {
    void this.act(async () => {
      const r = await this.api.udtAutoEnter(on);
      this.autoEnter.set(!!r.team.autoEnter);
      this.events.set(r.events);
    });
  }

  /** Decision 393: more players entered than there are places (the standing shows). */
  protected crowded(e: UdtEvent): boolean {
    return e.phase === 'draft' && (e.humans ?? 0) > e.size;
  }

  protected when(iso: string) {
    return this.i18n.date(iso);
  }

  protected enter(e: UdtEvent) {
    void this.act(async () => this.events.set(await this.api.udtEnter(e.id)));
  }

  private readonly pickDlg = viewChild.required(UdtPickDialog);

  /** Picks the bots for a cup (decision 383). */
  protected pick(e: UdtEvent) {
    void this.pickDlg().open({
      kind: 'cup',
      id: e.id,
      title: e.name,
      teamSize: e.teamSize,
      mode: e.game,
      picks: e.lineup?.picks ?? null,
      starLimit: e.rules.starLimit,
      skillCap: e.rules.skillCap ?? null,
    });
  }

  protected leave(e: UdtEvent) {
    void this.act(async () => this.events.set(await this.api.udtLeave(e.id)));
  }

  protected simulate(e: UdtEvent) {
    void this.act(async () => {
      await this.api.udtTestDo(`simulate/${encodeURIComponent(e.id)}`);
      await this.load();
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

/** Dream Team season table. */
@Component({
  selector: 'app-udt-table',
  imports: [Guide, TPipe, UdtNav, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <udt-nav (changed)="load()" />
    <div class="udt-head">
      <na-guide page="cups" />
      <div>
        <div class="kpi udt-kick">{{ 'udt.area.cups' | t }}</div>
        <h1 class="disp">{{ 'udt.table.title' | t }}</h1>
      </div>
    </div>
    <div class="tablepanel">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>{{ 'udt.table.team' | t }}</th>
            <th class="num">{{ 'udt.table.points' | t }}</th>
            <th class="num">{{ 'udt.table.titles' | t }}</th>
            <th class="num">{{ 'udt.table.events' | t }}</th>
          </tr>
        </thead>
        <tbody>
          @for (r of rows(); track r.userId; let i = $index) {
            <tr>
              <td class="mono">{{ i + 1 }}.</td>
              <td>
                <a [routerLink]="['/udt/squads', r.userId]"
                  ><b style="color: var(--hot-text)">{{ r.tag }}</b> {{ r.name }}</a
                >
                @if (r.ai) {
                  <span class="udt-mark">{{ 'udt.ai' | t }}</span>
                }
              </td>
              <td class="num mono">{{ r.points }}</td>
              <td class="num mono">{{ r.titles }}</td>
              <td class="num mono">{{ r.events }}</td>
            </tr>
          } @empty {
            <tr>
              <td colspan="5" class="muted">{{ 'udt.table.empty' | t }}</td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  `,
})
export class UdtTablePage {
  private readonly api = inject(Api);
  protected readonly rows = signal<UdtTableRow[]>([]);

  constructor() {
    void this.load();
  }

  async load() {
    try {
      this.rows.set(await this.api.udtTable());
    } catch {
      // the Api shows the error as a toast
    }
  }
}
