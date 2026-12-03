import { Directive, ElementRef, afterNextRender, inject, type OnDestroy } from '@angular/core';

/** Mouse travel in px before a press becomes a drag (below it the press stays a click). */
export const DRAG_SCROLL_SLOP = 5;

/**
 * Rows that scroll sideways without a scrollbar (tab rows, chip strips) follow a finger, but a
 * mouse has nothing to grab. With this directive the mouse drags the row like a finger does;
 * the click that would end a drag is swallowed, a press without travel stays a click. Touch and
 * pen keep the browser's own scrolling. A row that fits does nothing.
 */
export function dragScroll(el: HTMLElement): () => void {
  let startX = 0;
  let startLeft = 0;
  let pointer: number | null = null;
  let dragging = false;

  const swallow = (e: Event): void => {
    e.stopPropagation();
    e.preventDefault();
  };
  const move = (e: PointerEvent): void => {
    if (e.pointerId !== pointer) return;
    const dx = e.clientX - startX;
    if (!dragging) {
      if (Math.abs(dx) < DRAG_SCROLL_SLOP) return;
      dragging = true;
      el.classList.add('drag-scrolling');
      el.ownerDocument.getSelection()?.removeAllRanges();
    }
    el.scrollLeft = startLeft - dx;
  };
  const end = (e: PointerEvent): void => {
    if (e.pointerId !== pointer) return;
    const win = el.ownerDocument.defaultView!;
    pointer = null;
    win.removeEventListener('pointermove', move);
    win.removeEventListener('pointerup', end);
    win.removeEventListener('pointercancel', end);
    if (!dragging) return;
    dragging = false;
    el.classList.remove('drag-scrolling');
    // The click of this release (if any) comes right after pointerup, before the timer.
    win.addEventListener('click', swallow, { capture: true });
    win.setTimeout(() => win.removeEventListener('click', swallow, { capture: true }));
  };
  const down = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || pointer !== null) return;
    if (el.scrollWidth <= el.clientWidth) return;
    const win = el.ownerDocument.defaultView!;
    pointer = e.pointerId;
    startX = e.clientX;
    startLeft = el.scrollLeft;
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', end);
    win.addEventListener('pointercancel', end);
  };
  // Links and images would start the browser's own drag (a ghost of the link) instead.
  const noNativeDrag = (e: Event): void => {
    if (pointer !== null) e.preventDefault();
  };

  el.addEventListener('pointerdown', down);
  el.addEventListener('dragstart', noNativeDrag);
  return () => {
    el.removeEventListener('pointerdown', down);
    el.removeEventListener('dragstart', noNativeDrag);
    el.classList.remove('drag-scrolling');
  };
}

@Directive({ selector: '[naDragScroll]' })
export class DragScroll implements OnDestroy {
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private stop: (() => void) | null = null;

  constructor() {
    afterNextRender(() => (this.stop = dragScroll(this.host.nativeElement)));
  }

  ngOnDestroy(): void {
    this.stop?.();
  }
}
