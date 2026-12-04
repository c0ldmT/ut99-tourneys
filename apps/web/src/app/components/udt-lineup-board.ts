import { type Choice, Segment } from './choice';
import {
  CdkDrag,
  CdkDragPlaceholder,
  CdkDropList,
  CdkDropListGroup,
  type CdkDrag as CdkDragT,
  type CdkDragDrop,
  type CdkDropList as CdkDropListT,
} from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { I18n, TPipe } from '../core/i18n';
import type { UdtInventoryCard, UdtRosterBot, UdtRosterPlaces } from '../core/types';
import { rosterCard, UdtCard, type CardBot } from '../core/udt';
import {
  placeBot,
  positionOf,
  sameDraft,
  type LineupDraft,
  type LineupMode,
  type LineupPos,
} from '../core/udt-lineup';
import { UdtBotRow } from './udt-bot-row';

/** What is dragged (or picked to be put by a tap). */
/** `from`: the place the card was taken from (a bench bot may also hold a slot of the mode). */
type Item =
  { kind: 'bot'; id: string; from?: LineupPos } | { kind: 'trait'; card: UdtInventoryCard };
/** Where it can go. */
type Target = LineupPos | { kind: 'roster'; id: string } | { kind: 'traits' };

/** A trait put on a bot (the favourite weapon chosen when the trait needs one). */
export interface TraitDrop {
  cardId: string;
  botId: string;
  weapon?: string;
}

/**
 * The lineup board of My team (decision 441): the five places of the mode, the bench, the bots
 * without a place and the trait cards of the inventory. A click on a bot opens it (`open`: the
 * page shows its details next to the board). Cards are dragged (mouse; on touch after a short
 * hold): between places (they swap), onto the bench, out of the lineup, traits onto bots.
 * Without dragging: `pick(botId)` (the details' "change place") or a tap on a trait card, then
 * a tap on the target. Phones show rows instead of cards. Every change goes out at once
 * (`changed`), the page saves it.
 */
@Component({
  selector: 'udt-lineup-board',
  imports: [
    Segment,
    CdkDropListGroup,
    CdkDropList,
    CdkDrag,
    CdkDragPlaceholder,
    FormsModule,
    NgTemplateOutlet,
    RouterLink,
    TPipe,
    UdtCard,
    UdtBotRow,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <!--
      One bot on a place: the card (wide screens) and the row (phones). Only the inside is shared:
      the element with cdkDrag stands in its drop list's own template - a cdkDrag from a template
      declared outside the list does not find the list (it would drag freely and drop nowhere).
    -->
    <ng-template #botIn let-b let-pos="pos" let-place="place">
      <udt-card
        class="full"
        [bot]="card(b)"
        [small]="true"
        grow
        [note]="noteOf(b, pos)"
        [points]="b.own?.maxed ? 0 : (b.own?.points ?? 0)"
        [prestigeFree]="b.prestige?.free ?? b.own?.prestige?.free ?? 0"
      />
      <udt-bot-row class="line" [bot]="b" [place]="place" [note]="focusOf(b)" />
    </ng-template>

    <div
      class="board"
      cdkDropListGroup
      [class.picking]="picked() !== null"
      [class.has-cards]="inventory().length > 0"
    >
      <div class="row between">
        <h2>{{ 'udt.lineup' | t }}</h2>
        <na-segment [options]="modeOptions" [(value)]="mode" label="udt.board.mode" />
      </div>

      <div class="udt-arena field">
        @for (pos of slotPos; track pos.i) {
          <div
            class="place"
            cdkDropList
            cdkDropListSortingDisabled
            [cdkDropListData]="pos"
            [cdkDropListEnterPredicate]="acceptPlace"
            (cdkDropListDropped)="dropped($event)"
            [class.target]="picked() !== null"
            [attr.tabindex]="picked() !== null ? 0 : null"
            [attr.role]="picked() !== null ? 'button' : null"
            [attr.aria-label]="picked() !== null ? placeName(pos) : null"
            (click)="tapTarget(pos)"
            (keydown.enter)="tapTarget(pos, $event)"
            (keydown.space)="tapTarget(pos, $event)"
          >
            @if (botAt(pos); as b) {
              <div
                class="dcard"
                cdkDrag
                [cdkDragData]="botItem(b.botId, pos)"
                [cdkDragStartDelay]="delay"
                (cdkDragEnded)="dragEnded()"
                [class.sel]="isPicked(b.botId) || selected() === b.botId"
                [class.dup]="dupNote(b.botId, pos) !== ''"
                [title]="dupNote(b.botId, pos)"
                tabindex="0"
                role="button"
                [attr.aria-label]="b.name + ', #' + (pos.i + 1)"
                [attr.aria-pressed]="selected() === b.botId"
                (click)="tapBot(b.botId, pos, $event)"
                (keydown.enter)="tapBot(b.botId, pos, $event)"
                (keydown.space)="tapBot(b.botId, pos, $event)"
              >
                <ng-container
                  [ngTemplateOutlet]="botIn"
                  [ngTemplateOutletContext]="{ $implicit: b, pos: pos, place: '#' + (pos.i + 1) }"
                />
                <div class="ph" *cdkDragPlaceholder></div>
              </div>
            } @else {
              <div class="empty">
                <b>#{{ pos.i + 1 }}</b
                ><span>{{ 'udt.board.free' | t }}</span>
              </div>
            }
            <span class="pno" aria-hidden="true">#{{ pos.i + 1 }}</span>
          </div>
        }
      </div>

      <div class="sub">
        <h3 class="hb">
          {{ 'udt.bench' | t }} <span>{{ 'udt.board.benchHint' | t }}</span>
        </h3>
        @for (pos of benchPos; track pos.i) {
          <div
            class="place"
            cdkDropList
            cdkDropListSortingDisabled
            [cdkDropListData]="pos"
            [cdkDropListEnterPredicate]="acceptPlace"
            (cdkDropListDropped)="dropped($event)"
            [class.target]="picked() !== null"
            [attr.tabindex]="picked() !== null ? 0 : null"
            [attr.role]="picked() !== null ? 'button' : null"
            [attr.aria-label]="picked() !== null ? placeName(pos) : null"
            (click)="tapTarget(pos)"
            (keydown.enter)="tapTarget(pos, $event)"
            (keydown.space)="tapTarget(pos, $event)"
          >
            @if (botAt(pos); as b) {
              <div
                class="dcard"
                cdkDrag
                [cdkDragData]="botItem(b.botId, pos)"
                [cdkDragStartDelay]="delay"
                (cdkDragEnded)="dragEnded()"
                [class.sel]="isPicked(b.botId) || selected() === b.botId"
                [class.dup]="dupNote(b.botId, pos) !== ''"
                [title]="dupNote(b.botId, pos)"
                tabindex="0"
                role="button"
                [attr.aria-label]="b.name + ', ' + placeLabel('', pos)"
                [attr.aria-pressed]="selected() === b.botId"
                (click)="tapBot(b.botId, pos, $event)"
                (keydown.enter)="tapBot(b.botId, pos, $event)"
                (keydown.space)="tapBot(b.botId, pos, $event)"
              >
                <ng-container
                  [ngTemplateOutlet]="botIn"
                  [ngTemplateOutletContext]="{ $implicit: b, pos: pos, place: '' + (pos.i + 1) }"
                />
                <div class="ph" *cdkDragPlaceholder></div>
              </div>
            } @else {
              <div class="empty">
                <b>{{ 'udt.bench' | t }} {{ pos.i + 1 }}</b
                ><span>{{ 'udt.board.free' | t }}</span>
              </div>
            }
          </div>
        }
        <h3 class="hr">
          {{ 'udt.board.rest' | t }}
          <span>{{ 'udt.board.restN' | t: { n: reserve().length, of: roster().length } }}</span>
        </h3>
        <div class="rest">
          @for (b of reserve(); track b.botId) {
            @let rpos = rosterPos(b.botId);
            <div
              class="place"
              cdkDropList
              cdkDropListSortingDisabled
              [cdkDropListData]="rpos"
              [cdkDropListEnterPredicate]="acceptRoster"
              (cdkDropListDropped)="dropped($event)"
              [class.target]="picked() !== null"
              (click)="tapTarget(rpos)"
            >
              <div
                class="dcard"
                cdkDrag
                [cdkDragData]="botItem(b.botId, undefined)"
                [cdkDragStartDelay]="delay"
                (cdkDragEnded)="dragEnded()"
                [class.sel]="isPicked(b.botId) || selected() === b.botId"
                tabindex="0"
                role="button"
                [attr.aria-label]="b.name"
                [attr.aria-pressed]="selected() === b.botId"
                (click)="tapBot(b.botId, null, $event)"
                (keydown.enter)="tapBot(b.botId, null, $event)"
                (keydown.space)="tapBot(b.botId, null, $event)"
              >
                <ng-container
                  [ngTemplateOutlet]="botIn"
                  [ngTemplateOutletContext]="{ $implicit: b, pos: null, place: '' }"
                />
                <div class="ph" *cdkDragPlaceholder></div>
              </div>
            </div>
          }
          @if (places()?.eighth; as e) {
            <!-- The boarding school's 8th roster place while it is free (decision 442). -->
            <div class="place">
              <div class="empty eighth">
                <b>{{ 'udt.board.eighth' | t }}</b>
                <span>{{ 'udt.board.eighth.' + e | t }}</span>
                <a routerLink="/udt/academy">{{ 'udt.nav.academy' | t }}</a>
              </div>
            </div>
          }
          <div
            class="place outzone"
            cdkDropList
            cdkDropListSortingDisabled
            [cdkDropListData]="out"
            [cdkDropListEnterPredicate]="acceptBot"
            (cdkDropListDropped)="dropped($event)"
            [class.target]="picked()?.kind === 'bot'"
            [attr.tabindex]="picked()?.kind === 'bot' ? 0 : null"
            [attr.role]="picked()?.kind === 'bot' ? 'button' : null"
            (click)="tapTarget(out)"
            (keydown.enter)="tapTarget(out, $event)"
            (keydown.space)="tapTarget(out, $event)"
          >
            <div class="empty">
              <span>{{ 'udt.board.outZone' | t }}</span>
              <a routerLink="/udt/market" (click)="$event.stopPropagation()">{{
                'udt.toMarket' | t
              }}</a>
            </div>
          </div>
        </div>
      </div>

      @if (picked(); as p) {
        <div class="pickbar" role="status">
          @if (p.kind === 'bot') {
            <span
              ><b>{{ nameOf(p.id) }}</b
              >: {{ 'udt.board.pickedBot' | t }}</span
            >
            @if (inLineup(p.id)) {
              <button type="button" (click)="tapTarget(out)">
                {{ 'udt.board.out' | t }}
              </button>
            }
          } @else {
            <span
              ><b>{{ 'udt.trait.' + p.card.code | t }}</b
              >: {{ 'udt.board.pickedTrait' | t }}</span
            >
          }
          <button type="button" class="link" (click)="picked.set(null)">
            {{ 'common.cancel' | t }}
          </button>
        </div>
      }

      @if (weaponFor(); as w) {
        <div class="pickbar weapon" role="dialog" [attr.aria-label]="'udt.traits.weapon' | t">
          <span
            >{{ 'udt.trait.' + w.card.code | t }} → <b>{{ nameOf(w.botId) }}</b
            >: {{ 'udt.traits.weapon' | t }}</span
          >
          <select [(ngModel)]="weapon" name="weapon" [attr.aria-label]="'udt.traits.weapon' | t">
            @for (x of weapons(); track x.name) {
              <option [ngValue]="x.name">{{ x.label }}</option>
            }
          </select>
          <button type="button" class="primary" [disabled]="!weapon" (click)="confirmWeapon()">
            {{ 'udt.traits.put' | t }}
          </button>
          <button type="button" class="link" (click)="weaponFor.set(null)">
            {{ 'common.cancel' | t }}
          </button>
        </div>
      }

      <div class="tray">
        <h3>
          {{ 'udt.board.cards' | t }}
          <span>{{ 'udt.board.cardsN' | t: { n: inventory().length } }}</span>
        </h3>
        <div
          class="chips"
          cdkDropList
          cdkDropListSortingDisabled
          [cdkDropListData]="traitsPos"
          [cdkDropListEnterPredicate]="acceptTraitBack"
          (cdkDropListDropped)="dropped($event)"
        >
          @for (c of inventory(); track c.id) {
            <span
              class="tcard r-{{ c.rarity }}"
              cdkDrag
              [cdkDragData]="traitItem(c)"
              [cdkDragStartDelay]="delay"
              (cdkDragEnded)="dragEnded()"
              [class.sel]="pickedCard() === c.id"
              tabindex="0"
              role="button"
              [attr.aria-pressed]="pickedCard() === c.id"
              (click)="tapTrait(c, $event)"
              (keydown.enter)="tapTrait(c, $event)"
              (keydown.space)="tapTrait(c, $event)"
              ><b><i class="udt-pip"></i>{{ 'udt.trait.' + c.code | t }}</b>
              <small>{{ 'udt.traitE.' + c.code | t }}</small>
            </span>
          } @empty {
            <span class="muted small"
              >{{ 'udt.traits.none' | t }}
              <a routerLink="/udt/packs">{{ 'udt.nav.packs' | t }}</a></span
            >
          }
        </div>
      </div>
    </div>
  `,
  styles: `
    .board {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .between {
      justify-content: space-between;
      align-items: center;
    }
    .field,
    .sub {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 10px;
    }
    .field {
      padding: 14px 12px 26px;
    }
    .sub {
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg-2);
    }
    h3 {
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-family: var(--font);
      font-size: var(--fs-2xs);
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--muted);
    }
    h3 span {
      letter-spacing: 0;
      text-transform: none;
      font-weight: 500;
      color: var(--faint);
    }
    .hb {
      grid-column: 1 / span 2;
      grid-row: 1;
    }
    .hr {
      grid-column: 3 / -1;
      grid-row: 1;
    }
    .place {
      position: relative;
      min-width: 0;
      border-radius: var(--radius-lg);
      transition: box-shadow 0.15s;
    }
    /* Bots without a place and the out zone, which takes what is left of the row. */
    .rest {
      grid-column: 3 / -1;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      min-width: 0;
    }
    .rest > .place {
      flex: 0 0 calc((100% - 20px) / 3);
    }
    .rest > .outzone {
      flex-grow: 1;
    }
    .pno {
      position: absolute;
      left: 6px;
      bottom: -18px;
      font-family: var(--font-mono);
      font-size: var(--fs-2xs);
      color: var(--muted);
    }
    .empty {
      box-sizing: border-box;
      height: 100%;
      min-height: 333px;
      padding: 8px;
      border: 2px dashed var(--line);
      border-radius: var(--radius-lg);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 6px;
      text-align: center;
      color: var(--muted);
      font-size: var(--fs-sm);
    }
    .empty.eighth {
      border-color: color-mix(in srgb, var(--live) 55%, transparent);
    }
    .empty.eighth b {
      color: var(--live);
    }
    /* Places that take what is dragged or picked. */
    .cdk-drop-list-receiving,
    .picking .target {
      box-shadow: 0 0 0 2px color-mix(in srgb, var(--udt) 55%, transparent);
      cursor: pointer;
    }
    .picking .target .empty,
    .cdk-drop-list-receiving .empty {
      border-color: var(--udt);
      color: var(--udt);
    }
    .cdk-drop-list-dragging {
      box-shadow:
        0 0 0 3px var(--udt),
        0 0 24px color-mix(in srgb, var(--udt) 45%, transparent);
    }
    .dcard {
      display: block;
      cursor: pointer;
      touch-action: manipulation;
      border-radius: var(--radius-lg);
      transition: transform 0.12s;
    }
    .dcard > .full {
      display: block;
    }
    .dcard > .line {
      display: none;
    }
    .dcard.sel {
      transform: translateY(-4px);
      box-shadow:
        0 0 0 3px var(--accent),
        0 12px 26px rgba(0, 0, 0, 0.5);
    }
    .dcard.dup {
      opacity: 0.55;
    }
    .dcard:focus-visible,
    .tcard:focus-visible,
    .place:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .cdk-drag-preview {
      opacity: 0.92;
      transform: rotate(2deg);
    }
    .cdk-drag-animating {
      transition: transform 180ms cubic-bezier(0, 0, 0.2, 1);
    }
    /* Where the card would land: a frame over the place, the layout does not move. */
    .ph {
      position: absolute;
      inset: 0;
      border-radius: var(--radius);
      border: 2px dashed var(--udt);
      background: color-mix(in srgb, var(--udt) 8%, transparent);
      pointer-events: none;
    }
    .pickbar {
      position: sticky;
      bottom: 8px;
      z-index: 5;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      padding: 10px 12px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--udt);
      background: var(--panel-2);
      box-shadow: 0 10px 30px rgba(0, 0, 0, 0.5);
    }
    .pickbar > span {
      flex: 1 1 200px;
    }
    .tray {
      display: flex;
      flex-direction: column;
      gap: 10px;
      padding: 12px;
      border: 1px solid var(--border);
      border-radius: var(--radius);
      background: var(--bg-2);
    }
    .chips {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      min-height: 40px;
    }
    .tcard {
      display: inline-flex;
      flex-direction: column;
      gap: 2px;
      max-width: 260px;
      padding: 6px 10px;
      border-radius: var(--radius-sm);
      border: 1px solid color-mix(in srgb, var(--rt) 45%, transparent);
      background: var(--rg);
      font-size: var(--fs-sm);
      cursor: grab;
      touch-action: manipulation;
    }
    .tcard b {
      display: flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      color: var(--rt);
    }
    .tcard small {
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .tcard.sel {
      box-shadow: 0 0 0 2px var(--udt);
    }
    @media (max-width: 700px) {
      .field,
      .sub {
        grid-template-columns: minmax(0, 1fr);
        gap: 6px;
        padding: 8px;
      }
      .hb,
      .hr {
        grid-column: auto;
        grid-row: auto;
        margin-top: 6px;
        flex-direction: row;
        justify-content: space-between;
      }
      .rest {
        grid-column: auto;
        flex-direction: column;
        gap: 6px;
      }
      .rest > .place {
        flex: none;
      }
      .dcard > .full,
      .pno {
        display: none;
      }
      .dcard > .line {
        display: block;
      }
      .dcard.sel {
        transform: none;
      }
      .empty {
        min-height: 58px;
        flex-direction: row;
        justify-content: flex-start;
        flex-wrap: wrap;
        padding: 8px 12px;
        border-radius: var(--radius);
        text-align: left;
      }
    }
  `,
})
export class UdtLineupBoard {
  readonly roster = input.required<UdtRosterBot[]>();
  readonly draft = input.required<LineupDraft>();
  readonly tag = input<string | undefined>(undefined);
  readonly inventory = input<UdtInventoryCard[]>([]);
  readonly weapons = input<{ name: string; label: string }[]>([]);
  /** The roster's places: the boarding school's free 8th place shows next to the bots. */
  readonly places = input<UdtRosterPlaces | null>(null);
  /** The bot whose details are open (marked on the board). */
  readonly selected = input<string | null>(null);
  private readonly i18n = inject(I18n);
  /** The lineup changed (a drop or a second tap): save it. */
  readonly changed = output<LineupDraft>();
  readonly trait = output<TraitDrop>();
  /** Open a bot's details (development, traits, rest, look). */
  readonly open = output<string>();

  protected readonly mode = signal<LineupMode>('dm');
  protected readonly modeOptions: Choice<LineupMode>[] = [
    { value: 'dm', text: 'Deathmatch' },
    { value: 'mh', text: 'Monster Hunt' },
  ];
  protected readonly picked = signal<Item | null>(null);
  protected readonly weaponFor = signal<{ card: UdtInventoryCard; botId: string } | null>(null);
  protected weapon: string | null = null;
  protected readonly slotPos: readonly { kind: 'slot'; i: number }[] = [0, 1, 2, 3, 4].map((i) => ({
    kind: 'slot',
    i,
  }));
  protected readonly benchPos: readonly { kind: 'bench'; i: number }[] = [0, 1].map((i) => ({
    kind: 'bench',
    i,
  }));
  private readonly rosterTargets = new Map<string, Target>();
  /** A drag ended just now: the click that follows is not a tap. */
  private dragEnd = 0;
  protected readonly out: LineupPos = { kind: 'out' };
  protected readonly traitsPos: Target = { kind: 'traits' };
  /** Touch: a short hold starts the drag, so the page still scrolls. */
  protected readonly delay = { touch: 250, mouse: 0 };
  protected readonly pickedCard = computed(() => {
    const p = this.picked();
    return p?.kind === 'trait' ? p.card.id : null;
  });

  private readonly byId = computed(() => new Map(this.roster().map((b) => [b.botId, b])));
  /** Bots without a place in this mode (not in its slots, not on the bench). */
  protected readonly reserve = computed(() => {
    const d = this.draft();
    const placed = new Set([...d[this.mode()], ...d.bench]);
    return this.roster().filter((b) => !placed.has(b.botId));
  });

  /** "Change place" without dragging: the bot is picked, the next tap on a place puts it. */
  pick(botId: string) {
    const pos = positionOf(this.draft(), this.mode(), botId);
    this.picked.set(this.botItem(botId, pos.kind === 'out' ? undefined : pos));
  }

  /** In Monster Hunt the bot's focus (set in its details, decision 239). */
  protected focusOf(b: UdtRosterBot): string | null {
    return this.mode() === 'mh' && b.mhFocus ? this.i18n.t(`udt.mhFocus.${b.mhFocus}`) : null;
  }

  /** The card's foot: the Monster Hunt focus, else the bench place. */
  protected noteOf(b: UdtRosterBot, pos: LineupPos | null): string | null {
    return this.focusOf(b) ?? (pos?.kind === 'bench' ? this.placeLabel(b.botId, pos) : null);
  }

  protected card(b: UdtRosterBot): CardBot {
    return rosterCard(b, this.tag());
  }

  protected botAt(pos: LineupPos): UdtRosterBot | undefined {
    const d = this.draft();
    const id =
      pos.kind === 'slot' ? d[this.mode()][pos.i] : pos.kind === 'bench' ? d.bench[pos.i] : null;
    return id ? this.byId().get(id) : undefined;
  }

  protected nameOf(id: string) {
    return this.byId().get(id)?.name ?? '';
  }

  protected inLineup(id: string) {
    return positionOf(this.draft(), this.mode(), id).kind !== 'out';
  }

  protected placeLabel(id: string, at?: LineupPos): string | null {
    const p = at ?? positionOf(this.draft(), this.mode(), id);
    if (p.kind === 'slot') return `#${p.i + 1}`;
    return p.kind === 'bench' ? `${this.i18n.t('udt.bench')} ${p.i + 1}` : null;
  }

  /** A place's name for screen readers (the target of a picked card). */
  protected placeName(pos: LineupPos): string {
    const b = this.botAt(pos);
    const name = this.placeLabel('', pos) ?? '';
    return b ? `${name} · ${b.name}` : `${name} · ${this.i18n.t('udt.board.free')}`;
  }

  /** The slot of the mode a bench bot also holds (then its bench place counts in the other mode). */
  protected dupSlot(id: string): number | null {
    const i = this.draft()[this.mode()].indexOf(id);
    return i >= 0 ? i + 1 : null;
  }

  protected dupNote(id: string, pos: LineupPos): string {
    if (pos.kind !== 'bench') return '';
    const n = this.dupSlot(id);
    return n === null ? '' : this.i18n.t('udt.board.benchDup', { n });
  }

  protected rosterPos(id: string): Target {
    let t = this.rosterTargets.get(id);
    if (!t) this.rosterTargets.set(id, (t = { kind: 'roster', id }));
    return t;
  }

  protected dragEnded() {
    this.dragEnd = Date.now();
  }

  private justDragged() {
    return Date.now() - this.dragEnd < 400;
  }

  protected isPicked(id: string) {
    const p = this.picked();
    return p?.kind === 'bot' && p.id === id;
  }

  protected botItem(id: string, from?: LineupPos): Item {
    return from ? { kind: 'bot', id, from } : { kind: 'bot', id };
  }

  protected traitItem(card: UdtInventoryCard): Item {
    return { kind: 'trait', card };
  }

  // --- what may go where (drag)
  protected readonly acceptPlace = (drag: CdkDragT<Item>, drop: CdkDropListT<Target>) =>
    drag.data.kind === 'bot' || this.botAt(drop.data as LineupPos) !== undefined;
  protected readonly acceptBot = (drag: CdkDragT<Item>) => drag.data.kind === 'bot';
  protected readonly acceptRoster = (drag: CdkDragT<Item>) =>
    drag.data.kind === 'trait' || this.inLineup(drag.data.id);
  protected readonly acceptTraitBack = (drag: CdkDragT<Item>) => drag.data.kind === 'trait';

  protected dropped<T extends Target>(ev: CdkDragDrop<T, unknown, Item>) {
    // Let go outside a place, or back where it came from: nothing happens (the CDK still names
    // the last list the pointer was over).
    if (!ev.isPointerOverContainer || ev.container === ev.previousContainer) return;
    this.apply(ev.item.data, ev.container.data);
  }

  // --- a click opens the bot; with something picked it is the target
  protected tapBot(id: string, pos: LineupPos | null, ev: Event) {
    ev.stopPropagation();
    ev.preventDefault();
    if (this.justDragged()) return;
    const p = this.picked();
    if (!p) {
      this.open.emit(id);
      return;
    }
    if (p.kind === 'bot' && p.id === id) {
      this.picked.set(null);
      return;
    }
    this.apply(p, pos ?? { kind: 'roster', id });
  }

  protected tapTrait(card: UdtInventoryCard, ev: Event) {
    ev.stopPropagation();
    ev.preventDefault();
    if (this.justDragged()) return;
    const p = this.picked();
    this.picked.set(p?.kind === 'trait' && p.card.id === card.id ? null : { kind: 'trait', card });
  }

  protected tapTarget(to: Target, ev?: Event) {
    ev?.preventDefault();
    if (this.justDragged()) return;
    const p = this.picked();
    if (p) this.apply(p, to);
  }

  private apply(item: Item, to: Target) {
    this.picked.set(null);
    if (item.kind === 'trait') {
      const botId =
        to.kind === 'roster'
          ? to.id
          : to.kind === 'slot' || to.kind === 'bench'
            ? this.botAt(to)?.botId
            : undefined;
      if (!botId) return;
      if (item.card.needsWeapon) {
        this.weapon = this.weapons()[0]?.name ?? null;
        this.weaponFor.set({ card: item.card, botId });
        return;
      }
      this.trait.emit({ cardId: item.card.id, botId });
      return;
    }
    // A bot dropped on a roster card or the out zone leaves the lineup.
    const pos: LineupPos | null =
      to.kind === 'roster' || to.kind === 'out'
        ? { kind: 'out' }
        : to.kind === 'traits'
          ? null
          : to;
    if (!pos) return;
    const next = placeBot(this.draft(), this.mode(), item.id, pos, item.from);
    if (!sameDraft(next, this.draft())) this.changed.emit(next);
  }

  protected confirmWeapon() {
    const w = this.weaponFor();
    if (!w || !this.weapon) return;
    this.weaponFor.set(null);
    this.trait.emit({ cardId: w.card.id, botId: w.botId, weapon: this.weapon });
  }
}
