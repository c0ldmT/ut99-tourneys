import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Auth } from '../core/auth';
import { I18n, TPipe } from '../core/i18n';
import { linkParts, PRIVACY_DATE, privacySections, type LegalFacts } from '../core/privacy-text';

/**
 * Privacy policy and imprint (decision 374), readable without login. The operator comes from
 * the server's settings; the imprint only exists with an address.
 */
@Component({
  selector: 'app-legal',
  imports: [RouterLink, NgTemplateOutlet, TPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <article class="legal">
      @if (kind() === 'imprint') {
        <h1>{{ 'legal.imprint' | t }}</h1>
        @if (facts().address.length && facts().name) {
          <p class="muted">{{ 'legal.imprintLead' | t }}</p>
          <p>
            <ng-container *ngTemplateOutlet="txt; context: { $implicit: postal() }" />
          </p>
          @if (facts().email) {
            <p>
              <ng-container *ngTemplateOutlet="txt; context: { $implicit: mail() }" />
            </p>
          }
        } @else {
          <p>{{ 'legal.noImprint' | t }}</p>
        }
        <p>
          <a routerLink="/privacy">{{ 'legal.privacy' | t }} →</a>
        </p>
      } @else {
        <h1>{{ 'legal.privacy' | t }}</h1>
        <p class="muted small">{{ 'legal.updated' | t: { date: date() } }}</p>
        @for (s of sections(); track s.id) {
          <section>
            <h2>{{ s.h }}</h2>
            @for (p of s.body; track $index) {
              @if (isList(p)) {
                <ul>
                  @for (l of p; track $index) {
                    <li><ng-container *ngTemplateOutlet="txt; context: { $implicit: l }" /></li>
                  }
                </ul>
              } @else {
                <p>
                  <ng-container *ngTemplateOutlet="txt; context: { $implicit: p }" />
                </p>
              }
            }
          </section>
        }
        @if (facts().address.length) {
          <p>
            <a routerLink="/imprint">{{ 'legal.imprint' | t }} →</a>
          </p>
        }
      }
    </article>
    <ng-template #txt let-s>
      @for (x of parts(s); track $index) {
        @if (x.br) {
          <br />
        } @else if (x.href) {
          <a [href]="x.href" [attr.target]="x.mail ? null : '_blank'" rel="noopener">{{ x.t }}</a>
        } @else {
          {{ x.t }}
        }
      }
    </ng-template>
  `,
  styles: `
    .legal {
      max-width: 760px;
      margin: 32px auto 48px;
      padding: 0 20px;
      line-height: 1.6;
    }
    h1 {
      margin-bottom: 4px;
    }
    h2 {
      font-size: var(--fs-xl);
      margin: 28px 0 8px;
    }
    p,
    ul {
      margin: 0 0 10px;
    }
    ul {
      padding-left: 20px;
    }
    li + li {
      margin-top: 4px;
    }
    a {
      overflow-wrap: anywhere;
    }
  `,
})
export class LegalPage {
  private readonly auth = inject(Auth);
  private readonly i18n = inject(I18n);
  /** Route data: which page. */
  readonly kind = input<'privacy' | 'imprint'>('privacy');

  constructor() {
    void this.auth.ready();
  }

  protected readonly facts = computed<LegalFacts>(() => {
    const c = this.auth.config();
    const l = c.legal;
    return {
      site: c.siteName,
      name: l?.name ?? '',
      email: l?.email ?? '',
      address: l?.address ?? [],
      hoster: l?.hoster ?? '',
      sessionDays: l?.sessionDays ?? 30,
      discordGuild: l?.discordGuild ?? false,
    };
  });
  protected readonly sections = computed(() => privacySections(this.i18n.lang(), this.facts()));
  protected readonly date = computed(() => this.i18n.whenDay(PRIVACY_DATE, 'date'));
  protected readonly postal = computed(() =>
    [this.facts().name, ...this.facts().address].join('\n'),
  );
  protected readonly mail = computed(() => `${this.i18n.t('legal.email')}: ${this.facts().email}`);

  protected isList(p: string | string[]): p is string[] {
    return Array.isArray(p);
  }

  /** Text with links; a line break becomes a <br>. */
  protected parts(s: string): { t: string; href?: string; mail?: boolean; br?: boolean }[] {
    return s
      .split('\n')
      .flatMap((line, i) => [
        ...(i ? [{ t: '', br: true }] : []),
        ...linkParts(line).map((x) => ({ ...x, mail: x.href?.startsWith('mailto:') ?? false })),
      ]);
  }
}
