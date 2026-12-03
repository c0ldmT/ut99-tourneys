import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import { type FinalePair, gameState, leagueFinale, playedMatchday } from '../core/league-page';
import type { LeagueClubRef, LeagueView } from '../core/types';
import { UdtClub } from './udt-club';
import { UdtClubMark } from './udt-club-mark';
import { UdtCrestMark } from './udt-crest';

/** A champion of an earlier season (the league's history). */
export interface LeagueChampion {
  season: number;
  name: string;
}

/**
 * The season finale (decision 439), the league's highlight: a stage with the final four of the
 * Pro Series - the semi finals left and right, the final under the cup in the middle, the game
 * for third place below - then the relegation ties, who moves up and down, and the champions so
 * far. While the season runs the stage shows the finale as the tables stand today (dashed, "as
 * it stands"), so the page says all season long what is at stake; with the fixtures it shows
 * the games (each a link to its page, with its bets), and at the end the champion.
 */
@Component({
  selector: 'lg-final',
  imports: [RouterLink, TPipe, NgTemplateOutlet, UdtClub, UdtClubMark, UdtCrestMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    @let f = finale();
    <section class="lgf-stage" [class.won]="!!f.champion" aria-labelledby="lgf-t">
      <div class="lgf-top">
        <div class="lgf-id">
          <div class="lgf-k">{{ 'league.ff.kicker' | t }}</div>
          <h2 id="lgf-t" class="lgf-title">{{ 'league.ff.title' | t }}</h2>
          <dl class="udt-facts">
            <div>
              <dt>{{ 'league.ff.when' | t }}</dt>
              <dd>{{ finalWhen() }}</dd>
            </div>
            <div>
              <dt>{{ 'league.ff.format' | t }}</dt>
              <dd>{{ 'league.ff.bo3' | t }}</dd>
            </div>
            <div>
              <dt>{{ 'league.ff.prize' | t }}</dt>
              <dd>{{ 'league.ff.prizeText' | t }}</dd>
            </div>
          </dl>
        </div>
        @if (f.champion; as c) {
          <div class="lgf-champ">
            <span class="lgf-cup big" aria-hidden="true">
              <ng-container *ngTemplateOutlet="cup; context: { size: 44 }" />
            </span>
            <span>
              <span class="lgf-k gold">{{ 'league.champion' | t }}</span>
              <b class="lgf-cname">{{ c.name }}</b>
              <udt-club-mark [club]="c" />
            </span>
          </div>
        } @else if (live()) {
          <div class="lgf-count live">
            <span class="badge running">{{ 'list.liveNow' | t }}</span>
          </div>
        } @else if (days() !== null) {
          <div class="lgf-count">
            @if (days() === 0) {
              <b>{{ 'when.today' | t }}</b>
            } @else {
              <b>{{ days() }}</b>
              <span>{{ 'league.ff.days' | t: { n: days()! } }}</span>
            }
          </div>
        }
      </div>
      @if (f.projected) {
        <p class="lgf-note">
          <b>{{ 'league.ff.asOf' | t: { md: played() } }}</b>
          <span>{{ 'league.ff.asOfText' | t: { n: v.run?.matchdays ?? 0 } }}</span>
          @if (stake(); as s) {
            <span class="lgf-you"
              ><span class="lg-chip me">{{ 'league.you' | t }}</span> {{ s }}</span
            >
          }
        </p>
      }
      <div class="lgf-four">
        <ng-container
          *ngTemplateOutlet="
            duel;
            context: { p: f.semis[0], label: ('league.ff.semi' | t: { n: 1 }), side: 'l', open: '' }
          "
        />
        <div class="lgf-mid">
          <span class="lgf-cup" aria-hidden="true">
            <ng-container *ngTemplateOutlet="cup; context: { size: 34 }" />
          </span>
          <ng-container
            *ngTemplateOutlet="
              duel;
              context: { p: f.final, label: ('league.finalGame' | t), side: 'gold', open: 'winner' }
            "
          />
          <ng-container
            *ngTemplateOutlet="
              duel;
              context: { p: f.third, label: ('league.third' | t), side: 'small', open: 'loser' }
            "
          />
        </div>
        <ng-container
          *ngTemplateOutlet="
            duel;
            context: { p: f.semis[1], label: ('league.ff.semi' | t: { n: 2 }), side: 'r', open: '' }
          "
        />
      </div>
    </section>

    @for (b of boundaries(); track b.tier) {
      <section class="card lgf-sec" [attr.aria-labelledby]="'lgf-rel' + b.tier">
        <div class="lg-sech">
          <h3 [id]="'lgf-rel' + b.tier">{{ 'league.kind.relegation' | t }}</h3>
          <span class="n">{{ relWhen() }}</span>
        </div>
        <p class="lgf-vs">
          <span class="dn">{{ tierName(b.tier - 1) }}</span>
          <i>{{ 'league.ff.against' | t }}</i>
          <span class="up">{{ tierName(b.tier) }}</span>
        </p>
        <div class="lgf-rels">
          @for (p of b.pairs; track $index) {
            <div>
              <ng-container
                *ngTemplateOutlet="duel; context: { p, label: '', side: 'rel', open: '' }"
              />
              @if (p.game?.winner) {
                <p class="lgf-out">
                  @if (p.game!.winner === p.game!.away.id) {
                    <span class="up">▲</span>
                    {{ 'league.relUp' | t: { a: p.away!.name, b: p.home!.name } }}
                  } @else {
                    {{ 'league.relStay' | t: { b: p.home!.name, tier: tierName(b.tier - 1) } }}
                  }
                </p>
              }
            </div>
          }
        </div>
      </section>
    }

    @if (f.moves.length) {
      <section class="card lgf-sec" aria-labelledby="lgf-mv">
        <div class="lg-sech">
          <h3 id="lgf-mv">{{ 'league.ff.moves' | t }}</h3>
          <span class="n">{{
            (v.run?.status === 'done' ? 'league.ff.nextSeason' : 'league.ff.now')
              | t: { s: v.season + 1 }
          }}</span>
        </div>
        <div class="lgf-moves">
          @for (m of f.moves; track m.tier + '-' + m.up) {
            <div [class.up]="m.up" [class.down]="!m.up">
              <h4>
                <span aria-hidden="true">{{ m.up ? '▲' : '▼' }}</span>
                {{ 'league.ff.into' | t: { tier: tierName(m.tier) } }}
              </h4>
              @for (c of m.clubs; track c.club.club) {
                <div class="lgf-mrow" [class.me]="c.club.me">
                  <ng-container
                    *ngTemplateOutlet="crest; context: { $implicit: c.club, size: 22 }"
                  />
                  <span class="nm"
                    ><udt-club [club]="c.club" /> <udt-club-mark [club]="c.club"
                  /></span>
                  <span class="how">{{ how(c.club.place, c.how) }}</span>
                </div>
              } @empty {
                <p class="muted small">–</p>
              }
            </div>
          }
        </div>
      </section>
    }

    @if (champions().length) {
      <section class="card lgf-sec" aria-labelledby="lgf-ch">
        <div class="lg-sech">
          <h3 id="lgf-ch">{{ 'league.ff.champions' | t }}</h3>
        </div>
        <div class="lgf-champs">
          @for (c of champions(); track c.season) {
            <button
              type="button"
              [class.on]="c.season === v.season"
              [title]="'league.ff.openSeason' | t: { s: c.season }"
              (click)="season.emit(c.season)"
            >
              <span class="lgf-cup mini" aria-hidden="true">
                <ng-container *ngTemplateOutlet="cup; context: { size: 16 }" />
              </span>
              <span>
                <small>{{ 'season.label' | t: { n: c.season } }}</small>
                <b>{{ c.name }}</b>
              </span>
            </button>
          }
        </div>
      </section>
    }
    <p class="muted small">{{ 'league.fallback' | t }}</p>

    <ng-template #cup let-size="size">
      <svg
        [attr.width]="size"
        [attr.height]="size"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path
          d="M7 4h10v5a5 5 0 0 1-10 0zM5 5H3v2a4 4 0 0 0 4 4M19 5h2v2a4 4 0 0 1-4 4M12 14v4M8 21h8"
        />
      </svg>
    </ng-template>

    <ng-template #crest let-c let-size="size">
      @if (c.crest; as cr) {
        <udt-crest [crest]="cr" [tag]="c.tag" [size]="size" />
      } @else {
        <span class="lg-tag" [class.me]="c.me">{{ shortTag(c) }}</span>
      }
    </ng-template>

    <!-- One pairing: a link to its game once the league made it, dashed while it is open. -->
    <ng-template #duel let-p="p" let-label="label" let-side="side" let-open="open">
      @let g = p?.game;
      @let st = g ? state(g) : 'none';
      <div class="lgf-cell" [class]="'lgf-cell ' + side">
        @if (g?.tournament; as t) {
          <a
            class="lgf-duel"
            [class.live]="st === 'live'"
            [class.done]="st === 'done'"
            [class.mine]="mine(p)"
            [routerLink]="['/t', t.id]"
          >
            <ng-container *ngTemplateOutlet="inner" />
          </a>
        } @else {
          <div
            class="lgf-duel"
            [class.wait]="!g"
            [class.done]="st === 'done'"
            [class.mine]="mine(p)"
          >
            <ng-container *ngTemplateOutlet="inner" />
          </div>
        }
      </div>
      <ng-template #inner>
        @if (label) {
          <span class="lgf-dh">
            <b>{{ label }}</b>
            @if (st === 'live') {
              <span class="badge running">{{ 'list.liveNow' | t }}</span>
            } @else if (st === 'open' && g?.tournament?.phase === 'seeded') {
              <span class="lgf-bet">{{ 'league.ff.bets' | t }}</span>
            } @else if (!g && p?.home) {
              <span class="lgf-st">{{ 'league.ff.stand' | t }}</span>
            }
          </span>
        }
        <ng-container
          *ngTemplateOutlet="
            row;
            context: {
              c: p?.home,
              place: p?.homePlace,
              wins: g?.homeWins,
              win: !!g?.winner && g?.winner === p?.home?.id,
              lost: !!g?.winner && g?.winner !== p?.home?.id,
              tier: side === 'rel' ? p.tier - 1 : -1,
              slot: 1,
              open,
            }
          "
        />
        <ng-container
          *ngTemplateOutlet="
            row;
            context: {
              c: p?.away,
              place: p?.awayPlace,
              wins: g?.awayWins,
              win: !!g?.winner && g?.winner === p?.away?.id,
              lost: !!g?.winner && g?.winner !== p?.away?.id,
              tier: side === 'rel' ? p.tier : -1,
              slot: 2,
              open,
            }
          "
        />
      </ng-template>
    </ng-template>

    <ng-template
      #row
      let-c="c"
      let-place="place"
      let-wins="wins"
      let-win="win"
      let-lost="lost"
      let-tier="tier"
      let-slot="slot"
      let-open="open"
    >
      <span class="lgf-r" [class.win]="win" [class.lost]="lost" [class.me]="c?.me">
        @if (c) {
          <ng-container *ngTemplateOutlet="crest; context: { $implicit: c, size: 26 }" />
          <span class="nm">
            <b>{{ c.name }}</b>
            <span class="sub">
              @if (place) {
                <span>{{
                  tier >= 0
                    ? ('league.ff.placeIn' | t: { tier: tierName(tier), p: place })
                    : ('league.place' | t: { p: place })
                }}</span>
              }
              <udt-club-mark [club]="c" />
            </span>
          </span>
          <b class="sc">{{ wins ?? '' }}</b>
        } @else {
          <span class="lg-tag q" aria-hidden="true">?</span>
          <span class="nm"
            ><span class="open">{{
              (open === 'loser' ? 'league.ff.loserOf' : 'league.ff.winnerOf') | t: { n: slot }
            }}</span></span
          >
          <b class="sc"></b>
        }
      </span>
    </ng-template>
  `,
})
export class LeagueFinal {
  private readonly i18n = inject(I18n);
  readonly view = input.required<LeagueView>();
  /** The champions of the finished seasons (newest first). */
  readonly history = input<readonly LeagueChampion[]>([]);
  /** A season picked from the champions. */
  readonly season = output<number>();

  protected readonly finale = computed(() => leagueFinale(this.view()));
  protected readonly played = computed(() => playedMatchday(this.view()));
  protected readonly state = gameState;

  /** The relegation ties per boundary (lower tier). */
  protected readonly boundaries = computed(() => {
    const pairs = this.finale().relegation;
    const tiers = [...new Set(pairs.map((p) => p.tier))].sort((a, b) => a - b);
    return tiers.map((tier) => ({ tier, pairs: pairs.filter((p) => p.tier === tier) }));
  });

  protected readonly champions = computed<LeagueChampion[]>(() => {
    const v = this.view();
    const now = this.finale().champion;
    const list = this.history().filter((c) => c.season !== v.season);
    return [...(now ? [{ season: v.season, name: now.name }] : []), ...list].sort(
      (a, b) => b.season - a.season,
    );
  });

  /** A game of the final four is on the server. */
  protected readonly live = computed(() =>
    (this.view().fixtures ?? []).some(
      (g) => ['semi', 'final', 'third'].includes(g.kind) && gameState(g) === 'live',
    ),
  );

  /** Days until the final day (null: over, or no plan). */
  protected readonly days = computed(() => {
    const v = this.view();
    const day = v.run?.plan.final;
    if (!day || !v.today || v.run?.status === 'done') return null;
    const n = Math.round((Date.parse(day) - Date.parse(v.today)) / 86_400_000);
    return n >= 0 ? n : null;
  });

  protected readonly finalWhen = computed(() => {
    const p = this.view().run?.plan;
    return p ? `${this.i18n.whenDay(p.final, 'day')} ${p.slotTime}` : '';
  });
  protected readonly relWhen = computed(() => {
    const p = this.view().run?.plan;
    return p ? this.i18n.whenDay(p.relegation, 'day') : '';
  });

  /** What the tables of today mean for the viewer's club. */
  protected readonly stake = computed(() => {
    const f = this.finale();
    const t = (k: string, p?: Record<string, string | number>) => this.i18n.t(k, p);
    const other = (p: FinalePair) => (p.home?.me ? p.away : p.home)?.name ?? '';
    const semi = f.semis.find((p) => this.mine(p));
    if (semi) return t('league.ff.youSemi', { name: other(semi) });
    const rel = f.relegation.find((p) => this.mine(p));
    if (rel) return t('league.ff.youRel', { name: other(rel) });
    for (const m of f.moves)
      if (m.clubs.some((c) => c.club.me))
        return t(m.up ? 'league.ff.youUp' : 'league.ff.youDown', { tier: this.tierName(m.tier) });
    return this.view().myClub ? t('league.ff.youStay') : '';
  });

  protected mine(p: FinalePair | undefined): boolean {
    return !!p && (!!p.home?.me || !!p.away?.me);
  }

  protected how(place: number, how: 'direct' | 'won' | 'lost'): string {
    const p = this.i18n.t('league.place', { p: place });
    if (how === 'won') return this.i18n.t('league.viaRel');
    if (how === 'lost') return this.i18n.t('league.relLost');
    return this.view().run?.status === 'done' ? `${p}, ${this.i18n.t('league.direct')}` : p;
  }

  protected tierName(t: number): string {
    return t === 0 ? 'Pro Series' : this.i18n.t('league.division', { n: t });
  }

  protected shortTag(c: LeagueClubRef): string {
    return c.tag.replace(/[[\]]/g, '').slice(0, 3);
  }
}
