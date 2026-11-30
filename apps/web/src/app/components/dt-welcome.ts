import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injectable,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Api } from '../core/api';
import { Auth } from '../core/auth';
import { TPipe } from '../core/i18n';
import { UdtMark } from '../core/brand';

/** Remembered per browser: the welcome was answered ("go" or "later"). */
const SEEN_KEY = 'tourney.dtWelcome';

/**
 * Whether the player has no Dream Team this season (decision 386): the header marks the Dream
 * Team as new and the welcome leads there once. Asked once a session, again after the team is
 * founded (`founded()`).
 */
@Injectable({ providedIn: 'root' })
export class DtWelcomeState {
  private readonly api = inject(Api);
  /** No team in the running season (false until known). */
  readonly fresh = signal(false);
  private asked = false;

  async check(): Promise<void> {
    if (this.asked) return;
    this.asked = true;
    try {
      const hub = await this.api.udtHub();
      this.fresh.set(hub.season !== null && !hub.team);
    } catch {
      this.fresh.set(false);
    }
  }

  /** The team was founded: the marks go. */
  founded(): void {
    this.fresh.set(false);
  }
}

/**
 * The first visit with the Dream Team on (decision 386): a spotlight on the Dream Team in the
 * header and a short card - what it is, three steps, one button that leads there. Once per
 * browser; "Later" keeps the mark in the header until the team is founded. On phones (the
 * header's links are in the menu) the card stands at the bottom without the spotlight.
 */
@Component({
  selector: 'na-dt-welcome',
  imports: [TPipe, UdtMark],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'open() && later()' },
  template: `
    @if (open()) {
      <div class="dtw" role="dialog" aria-modal="true" aria-labelledby="dtw-title">
        @if (spot(); as s) {
          <div
            class="spot"
            [style.left.px]="s.x"
            [style.top.px]="s.y"
            [style.width.px]="s.w"
            [style.height.px]="s.h"
          ></div>
        } @else {
          <div class="veil"></div>
        }
        <section class="card" [class.below]="!!spot()" [style.left.px]="cardX()">
          @if (spot()) {
            <span class="arrow" [style.left.px]="arrowX()"></span>
          }
          <div class="kpi udt-kick"><na-udt-mark [size]="16" /> {{ 'dtw.kick' | t }}</div>
          <h2 id="dtw-title" class="disp">{{ 'dtw.title' | t }}</h2>
          <p class="lead">{{ 'dtw.lead' | t }}</p>
          <ol class="steps">
            <li><b>1</b>{{ 'dtw.s1' | t }}</li>
            <li><b>2</b>{{ 'dtw.s2' | t }}</li>
            <li><b>3</b>{{ 'dtw.s3' | t }}</li>
          </ol>
          <div class="act">
            <button type="button" (click)="later()">{{ 'dtw.later' | t }}</button>
            <button type="button" class="primary udt" (click)="go()">{{ 'dtw.go' | t }}</button>
          </div>
        </section>
      </div>
    }
  `,
  styles: `
    .dtw {
      position: fixed;
      inset: 0;
      z-index: 60;
    }
    .veil {
      position: absolute;
      inset: 0;
      background: color-mix(in srgb, var(--bg) 78%, transparent);
    }
    /* The hole over the header's Dream Team link: the page darkens around it. */
    .spot {
      position: absolute;
      border-radius: var(--radius);
      box-shadow:
        0 0 0 3px var(--udt),
        0 0 0 9999px color-mix(in srgb, var(--bg) 78%, transparent);
      animation: dtw-ring 1.6s ease-in-out infinite;
      pointer-events: none;
    }
    @keyframes dtw-ring {
      0%,
      100% {
        outline: 0 solid color-mix(in srgb, var(--udt) 50%, transparent);
        outline-offset: 0;
      }
      50% {
        outline: 6px solid color-mix(in srgb, var(--udt) 0%, transparent);
        outline-offset: 8px;
      }
    }
    .card {
      position: absolute;
      width: min(420px, calc(100vw - 24px));
      margin: 0;
      padding: 18px 20px;
      border-color: color-mix(in srgb, var(--udt) 55%, transparent);
      background:
        radial-gradient(
          120% 90% at 100% 0%,
          color-mix(in srgb, var(--udt) 16%, transparent),
          transparent 60%
        ),
        var(--panel);
      box-shadow: 0 24px 60px color-mix(in srgb, var(--bg) 70%, transparent);
      animation: dtw-in 0.35s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .card.below {
      top: 76px;
    }
    .card:not(.below) {
      left: 12px !important;
      right: 12px;
      bottom: 12px;
      width: auto;
    }
    @keyframes dtw-in {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
    }
    .arrow {
      position: absolute;
      top: -8px;
      width: 14px;
      height: 14px;
      transform: rotate(45deg);
      background: var(--panel);
      border-left: 1px solid color-mix(in srgb, var(--udt) 55%, transparent);
      border-top: 1px solid color-mix(in srgb, var(--udt) 55%, transparent);
    }
    .udt-kick {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    h2 {
      margin: 4px 0 6px;
      font-size: var(--fs-3xl);
    }
    .lead {
      margin: 0 0 12px;
      color: var(--text-2);
    }
    .steps {
      list-style: none;
      margin: 0 0 16px;
      padding: 0;
      display: grid;
      gap: 6px;
    }
    .steps li {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 7px 10px;
      border-radius: var(--radius-sm);
      background: var(--panel-2);
      font-weight: 600;
    }
    .steps b {
      flex: none;
      width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border-radius: var(--radius-pill);
      background: var(--udt);
      color: var(--bg);
      font-family: var(--font-mono);
      font-size: var(--fs-sm);
    }
    .act {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
    }
  `,
})
export class DtWelcome {
  private readonly auth = inject(Auth);
  private readonly router = inject(Router);
  private readonly state = inject(DtWelcomeState);
  protected readonly open = signal(false);
  protected readonly spot = signal<{ x: number; y: number; w: number; h: number } | null>(null);
  protected readonly cardX = signal(12);
  protected readonly arrowX = signal(24);
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const me = this.auth.me();
      const on = !!this.auth.config().udt;
      untracked(() => {
        if (me && on) void this.state.check();
      });
    });
    // Shown once the state is known and the page is not on the Dream Team already.
    effect(() => {
      const fresh = this.state.fresh();
      untracked(() => {
        if (fresh && !this.seen()) this.tryLater(600);
      });
    });
    const sub = this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd && this.open() && e.urlAfterRedirects.startsWith('/udt'))
        this.close('go');
    });
    const onResize = () => this.open() && this.place();
    window.addEventListener('resize', onResize);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      window.removeEventListener('resize', onResize);
      clearTimeout(this.timer);
    });
  }

  private seen(): boolean {
    try {
      return !!localStorage.getItem(SEEN_KEY);
    } catch {
      return true;
    }
  }

  /** Waits for other dialogs (patch notes, notices) and the Dream Team pages to be gone. */
  private tryLater(ms: number): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (!this.state.fresh() || this.seen()) return;
      if (this.router.url.startsWith('/udt') || this.router.url.startsWith('/login')) return;
      if (document.querySelector('dialog[open]')) return this.tryLater(1500);
      this.place();
      this.open.set(true);
    }, ms);
  }

  /** The spotlight over the header's Dream Team link (none when it is in the closed menu). */
  private place(): void {
    const a = document.querySelector('header.site nav a.udt') as HTMLElement | null;
    const r = a?.getBoundingClientRect();
    if (!r || !r.width || !r.height) {
      this.spot.set(null);
      return;
    }
    const pad = 4;
    this.spot.set({ x: r.left - pad, y: r.top - pad, w: r.width + pad * 2, h: r.height + pad * 2 });
    const w = Math.min(420, window.innerWidth - 24);
    const x = Math.max(12, Math.min(r.left - 12, window.innerWidth - w - 12));
    this.cardX.set(x);
    this.arrowX.set(Math.max(16, Math.min(w - 30, r.left + r.width / 2 - x - 7)));
  }

  protected go(): void {
    this.close('go');
    void this.router.navigateByUrl('/udt');
  }

  protected later(): void {
    this.close('later');
  }

  private close(how: 'go' | 'later'): void {
    this.open.set(false);
    try {
      localStorage.setItem(SEEN_KEY, how);
    } catch {
      // private mode: it may come again next time
    }
  }
}
