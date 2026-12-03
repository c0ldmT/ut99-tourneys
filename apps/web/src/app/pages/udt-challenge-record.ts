import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ChallengeRow } from '../components/challenge-row';
import { EmptyState } from '../components/empty-state';
import { Guide } from '../components/guide';
import { UdtClub } from '../components/udt-club';
import { UdtClubMark } from '../components/udt-club-mark';
import { Api } from '../core/api';
import { I18n, TPipe } from '../core/i18n';
import { NeuroPipe, formatNeuro } from '../core/neuro';
import { raceTime } from '../core/race';
import type { UdtChallengeRecord, UdtChallengeRules } from '../core/types';
import { UdtNav } from '../core/udt';

/**
 * The manager's challenge record (decision 440; before: 338): won, lost, the Neuro and the run
 * as facts in the head; the teams played against as rows with the form against each (rivals
 * from three games on) and a way to challenge; the season's Monster Hunt records with a way to
 * chase one; and every result with its score - the one place for results.
 */
@Component({
  selector: 'app-udt-challenge-record',
  imports: [
    RouterLink,
    EmptyState,
    Guide,
    TPipe,
    NeuroPipe,
    UdtNav,
    ChallengeRow,
    UdtClub,
    UdtClubMark,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'ch-page' },
  template: `
    <udt-nav (changed)="load()" />
    @if (data(); as d) {
      <div class="udt-head ch-head">
        <div>
          <div class="kpi udt-kick">
            {{ 'udt.area.chall' | t }}
            <span class="sep" aria-hidden="true">›</span>
            {{ 'udt.ch.rec.all' | t }}
          </div>
          <h1 class="disp">{{ 'udt.ch.rec.title' | t }}</h1>
          <dl class="udt-facts">
            <div>
              <dt>{{ 'udt.ch.rec.wl' | t }}</dt>
              <dd>{{ 'udt.ch.dlg.wl' | t: { w: d.won, l: d.lost } }}</dd>
            </div>
            <div>
              <dt>{{ 'udt.ch.rec.net' | t }}</dt>
              <dd class="ch-net" [class.pos]="d.net > 0" [class.neg]="d.net < 0">
                {{ signed(d.net) }}
              </dd>
            </div>
            @if (d.streak; as s) {
              @if (s.games > 1) {
                <div class="opt">
                  <dt>{{ 'udt.ch.rec.streak' | t }}</dt>
                  <dd>
                    {{ (s.won ? 'udt.ch.rec.streakW' : 'udt.ch.rec.streakL') | t: { n: s.games } }}
                  </dd>
                </div>
              }
            }
            @if (d.records) {
              <div class="opt">
                <dt>{{ 'udt.ch.rec.records' | t }}</dt>
                <dd>{{ d.recordNeuro | neuro }}</dd>
              </div>
            }
          </dl>
        </div>
        <a class="btn ch-go" routerLink="/udt/challenges" [queryParams]="{ new: 1 }">{{
          'udt.ch.challenge' | t
        }}</a>
        <na-guide page="challenges" />
      </div>

      <div class="ch-two" [class.one]="!mhOn()">
        <section class="ch-sec" aria-labelledby="ch-r-riv">
          <div class="lg-sech">
            <h3 id="ch-r-riv">{{ 'udt.ch.rec.rivals' | t }}</h3>
            @if (d.rivals.length) {
              <span class="n">{{ d.rivals.length }}</span>
            }
          </div>
          @if (d.rivals.length) {
            <div class="card lg-list">
              @for (r of d.rivals; track r.userId) {
                <div class="ch-rv">
                  <span class="nm">
                    <span class="lg-tag">{{ shortTag(r.tag) }}</span>
                    <udt-club [club]="r" />
                    <udt-club-mark
                      [club]="{ manager: true, ai: r.ai, managerName: r.managerName }"
                    />
                    @if (r.rival) {
                      <span class="ch-riv">{{ 'udt.ch.rival' | t }}</span>
                    }
                  </span>
                  <span class="wl" [title]="'udt.ch.rec.wl' | t">{{
                    'udt.ch.dlg.wl' | t: { w: r.won, l: r.lost }
                  }}</span>
                  <span class="fm">
                    <span class="lg-form">
                      @for (f of r.form ?? []; track $index) {
                        <span [class]="'f-' + f" [title]="'league.form.' + f | t">{{
                          'league.formShort.' + f | t
                        }}</span>
                      }
                    </span>
                  </span>
                  <span class="ch-net" [class.pos]="r.net > 0" [class.neg]="r.net < 0">{{
                    signed(r.net)
                  }}</span>
                  <span class="act">
                    <a class="lg-go" routerLink="/udt/challenges" [queryParams]="{ to: r.userId }"
                      >{{ 'udt.ch.challenge' | t }} →</a
                    >
                  </span>
                </div>
              }
            </div>
          } @else {
            <na-empty [text]="'udt.ch.rec.noRivals' | t" />
          }
        </section>

        @if (mhOn()) {
          <section class="ch-sec" aria-labelledby="ch-r-mh">
            <div class="lg-sech">
              <h3 id="ch-r-mh">{{ 'udt.ch.rec.mh' | t }}</h3>
              @if (rules()?.mh?.records?.length) {
                <span class="n">{{ rules()!.mh.records.length }}</span>
              }
            </div>
            @if (rules()?.mh?.records?.length) {
              <div class="card lg-list">
                @for (r of rules()!.mh.records; track r.map + r.hardness) {
                  <div class="ch-rec">
                    <span class="m"
                      >{{ r.map }} <span class="lg-t">{{ 'udt.ch.hard.' + r.hardness | t }}</span>
                    </span>
                    <b>{{ time(r.finalMs) }}</b>
                    <a
                      class="lg-go"
                      routerLink="/udt/challenges"
                      [queryParams]="{ mode: 'mh', map: r.map, hard: r.hardness }"
                      >{{ 'udt.ch.rec.chase' | t }} →</a
                    >
                    <small>{{ r.team }}</small>
                  </div>
                }
              </div>
              <p class="muted small ch-note">
                {{ 'udt.ch.rec.mhHint' | t: { bonus: rules()!.mh.recordBonus } }}
              </p>
            } @else {
              <na-empty [text]="'udt.ch.rec.noMh' | t" />
            }
          </section>
        }
      </div>

      @if (d.history.length) {
        <section class="ch-sec" aria-labelledby="ch-r-all">
          <div class="lg-sech">
            <h3 id="ch-r-all">{{ 'udt.ch.rec.history' | t }}</h3>
            <span class="n">{{ d.history.length }}</span>
          </div>
          <div class="card lg-list">
            @for (c of d.history; track c.id) {
              <ch-row
                [c]="c"
                [me]="d.me"
                [plain]="true"
                money="none"
                [net]="c.stake ? c.net : null"
                [label]="day(c.scheduledAt)"
                [when]="clock(c.scheduledAt)"
              >
                @if (c.tournamentId) {
                  <a class="lg-go" [routerLink]="['/t', c.tournamentId]"
                    >{{ 'udt.ch.toMatch' | t }} →</a
                  >
                }
              </ch-row>
            }
          </div>
        </section>
      }
    }
  `,
})
export class UdtChallengeRecordPage {
  private readonly api = inject(Api);
  private readonly i18n = inject(I18n);
  protected readonly data = signal<UdtChallengeRecord | null>(null);
  protected readonly rules = signal<UdtChallengeRules | null>(null);

  constructor() {
    void this.load();
  }

  async load() {
    try {
      const [d, v] = await Promise.all([this.api.udtChallengeRecord(), this.api.udtChallenges()]);
      this.data.set(d);
      this.rules.set(v.rules);
    } catch {
      // the toast shows the error
    }
  }

  /** Monster Hunt challenges are on: the records to chase show. */
  protected mhOn(): boolean {
    return !!this.rules()?.modes.includes('mh');
  }

  protected signed(n: number): string {
    return (n > 0 ? '+' : n < 0 ? '−' : '±') + formatNeuro(Math.abs(n), this.i18n.lang());
  }

  protected time(ms: number): string {
    return raceTime(ms, false);
  }

  protected day(iso: string): string {
    return this.i18n.when(iso, 'date');
  }

  protected clock(iso: string): string {
    return this.i18n.when(iso, 'time');
  }

  protected shortTag(tag: string): string {
    return tag.replace(/[[\]]/g, '').slice(0, 3);
  }
}
