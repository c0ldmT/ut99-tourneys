import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { brawlColor, ringPoints } from '../core/brawl';

/** A bot on the ring: its label, and whether it is a filler (dashed) or out (pale). */
export interface RingBot {
  label: string;
  filler?: boolean;
  out?: boolean;
  /** Highlighted (the own bot). */
  mine?: boolean;
}

/**
 * Neuro Brawl's arena from above (decision 399): every bot of the field a light on the ring, the
 * size in the middle. The picture of the event page.
 */
@Component({
  selector: 'na-brawl-ring',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <svg viewBox="-80 -6 660 412" role="img" [attr.aria-label]="aria()">
      <defs>
        <radialGradient [attr.id]="gid" cx="50%" cy="50%">
          <stop offset="0" stop-color="var(--brawl)" stop-opacity=".2" />
          <stop offset="1" stop-color="var(--brawl)" stop-opacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="250" cy="222" rx="190" ry="80" class="floor" />
      <circle cx="250" cy="200" r="180" [attr.fill]="'url(#' + gid + ')'" />
      <circle cx="250" cy="200" r="150" class="lane" />
      <circle cx="250" cy="200" r="105" class="lane dash" />
      <circle cx="250" cy="200" r="60" class="lane dash" />
      @for (b of dots(); track $index) {
        <line
          x1="250"
          y1="200"
          [attr.x2]="b.x"
          [attr.y2]="b.y"
          [attr.stroke]="b.color"
          class="ray"
        />
        <g [class.out]="b.out" [class.mine]="b.mine">
          <circle
            [attr.cx]="b.x"
            [attr.cy]="b.y"
            r="15"
            class="halo"
            [attr.stroke]="b.color"
            [class.fill]="b.filler"
          />
          <circle [attr.cx]="b.x" [attr.cy]="b.y" r="6" [attr.fill]="b.color" />
          <text [attr.x]="b.lx" [attr.y]="b.ly" [attr.text-anchor]="b.anchor">{{ b.label }}</text>
        </g>
      }
      <text x="250" y="196" text-anchor="middle" class="big">{{ bots().length }}</text>
      <text x="250" y="219" text-anchor="middle" class="sub">{{ caption() }}</text>
    </svg>
  `,
  styles: `
    :host {
      display: block;
      position: relative;
      aspect-ratio: 1.6;
      min-height: 240px;
    }
    svg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
    }
    .floor {
      fill: var(--bg);
      opacity: 0.55;
    }
    .lane {
      fill: none;
      stroke: var(--line);
      stroke-width: 2;
    }
    .lane.dash {
      stroke-width: 1;
      stroke-dasharray: 4 6;
    }
    .ray {
      stroke-opacity: 0.14;
    }
    .halo {
      fill: var(--panel);
      stroke-width: 3;
    }
    .halo.fill {
      stroke-dasharray: 3 3;
    }
    .mine .halo {
      stroke-width: 5;
    }
    .out {
      opacity: 0.3;
    }
    text {
      fill: var(--text-2);
      font:
        600 12px Barlow,
        sans-serif;
    }
    .mine text {
      fill: var(--brawl);
    }
    .big {
      fill: var(--brawl);
      font:
        italic 800 46px 'Barlow Condensed',
        sans-serif;
    }
    .sub {
      fill: var(--muted);
      font-size: var(--fs-sm);
      font-weight: 500;
    }
  `,
})
export class BrawlRing {
  readonly bots = input<RingBot[]>([]);
  readonly caption = input('');
  readonly aria = input('');
  protected readonly gid = `br-${Math.random().toString(36).slice(2, 8)}`;
  protected readonly dots = computed(() => {
    const list = this.bots();
    const pts = ringPoints(list.length);
    return list.map((b, i) => ({
      ...pts[i]!,
      ...b,
      color: b.filler ? 'var(--muted)' : brawlColor(i),
    }));
  });
}
