import { describe, expect, it, vi } from 'vitest';
import { DRAG_SCROLL_SLOP, dragScroll } from '../src/app/core/drag-scroll';
import { intoView } from '../src/app/components/choice';

/** A row and its window, as far as dragScroll uses them. */
function fakeRow(scrollWidth: number, clientWidth: number) {
  const win = Object.assign(new EventTarget(), {
    setTimeout: (fn: () => void) => setTimeout(fn, 0),
  });
  const classes = new Set<string>();
  const cleared = vi.fn();
  const row = Object.assign(new EventTarget(), {
    scrollWidth,
    clientWidth,
    scrollLeft: 0,
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
    },
    ownerDocument: { defaultView: win, getSelection: () => ({ removeAllRanges: cleared }) },
  });
  const pointer = (type: string, clientX: number, over: Record<string, unknown> = {}): Event =>
    Object.assign(
      new Event(type),
      { pointerId: 1, pointerType: 'mouse', button: 0, clientX },
      over,
    );
  /** Whether a click that follows now reaches the page. */
  const clickArrives = (): boolean => {
    const click = new Event('click', { cancelable: true });
    win.dispatchEvent(click);
    return !click.defaultPrevented;
  };
  return { row, win, classes, pointer, clickArrives, el: row as unknown as HTMLElement };
}

describe('rows that scroll sideways follow the mouse (decision 443)', () => {
  it('scrolls by the travel of the mouse and swallows the click that ends the drag', async () => {
    const f = fakeRow(505, 354);
    dragScroll(f.el);
    f.row.dispatchEvent(f.pointer('pointerdown', 300));
    f.win.dispatchEvent(f.pointer('pointermove', 300 - DRAG_SCROLL_SLOP + 1));
    expect(f.row.scrollLeft).toBe(0);
    expect(f.classes.has('drag-scrolling')).toBe(false);
    f.win.dispatchEvent(f.pointer('pointermove', 180));
    expect(f.row.scrollLeft).toBe(120);
    expect(f.classes.has('drag-scrolling')).toBe(true);
    f.win.dispatchEvent(f.pointer('pointerup', 180));
    expect(f.classes.has('drag-scrolling')).toBe(false);
    expect(f.clickArrives()).toBe(false);
    // Only the click of this release: the next one is a click again.
    await new Promise((r) => setTimeout(r, 5));
    expect(f.clickArrives()).toBe(true);
    // The drag is over: the mouse moves on without the row.
    f.win.dispatchEvent(f.pointer('pointermove', 20));
    expect(f.row.scrollLeft).toBe(120);
  });

  it('leaves a press without travel a click', () => {
    const f = fakeRow(505, 354);
    dragScroll(f.el);
    f.row.dispatchEvent(f.pointer('pointerdown', 300));
    f.win.dispatchEvent(f.pointer('pointermove', 302));
    f.win.dispatchEvent(f.pointer('pointerup', 302));
    expect(f.row.scrollLeft).toBe(0);
    expect(f.clickArrives()).toBe(true);
  });

  it('does nothing for a finger, another mouse button or a row that fits', () => {
    for (const [over, widths] of [
      [{ pointerType: 'touch' }, [505, 354]],
      [{ button: 2 }, [505, 354]],
      [{}, [354, 354]],
    ] as const) {
      const f = fakeRow(widths[0], widths[1]);
      dragScroll(f.el);
      f.row.dispatchEvent(f.pointer('pointerdown', 300, over));
      f.win.dispatchEvent(f.pointer('pointermove', 100, over));
      expect(f.row.scrollLeft).toBe(0);
    }
  });

  it('stops the browser from dragging a link of the row while the mouse is down', () => {
    const f = fakeRow(505, 354);
    const stop = dragScroll(f.el);
    const dragstart = () => {
      const e = new Event('dragstart', { cancelable: true });
      f.row.dispatchEvent(e);
      return e.defaultPrevented;
    };
    expect(dragstart()).toBe(false);
    f.row.dispatchEvent(f.pointer('pointerdown', 300));
    expect(dragstart()).toBe(true);
    stop();
    f.row.scrollLeft = 0;
    f.win.dispatchEvent(f.pointer('pointerup', 300));
    f.row.dispatchEvent(f.pointer('pointerdown', 300));
    f.win.dispatchEvent(f.pointer('pointermove', 100));
    expect(f.row.scrollLeft).toBe(0);
  });
});

describe('a tab row keeps the chosen tab in view (decision 443)', () => {
  const box = (left: number, right: number) => ({ getBoundingClientRect: () => ({ left, right }) });
  const row = (scrollWidth: number, tabs: ReturnType<typeof box>[]) =>
    ({
      ...box(100, 454),
      scrollWidth,
      clientWidth: 354,
      firstElementChild: tabs[0],
      lastElementChild: tabs[tabs.length - 1],
    }) as unknown as HTMLElement;
  const el = (b: ReturnType<typeof box>) => b as unknown as HTMLElement;

  it('scrolls a tab behind an edge into view, with room for the fade', () => {
    const tabs = [box(100, 250), box(254, 330), box(334, 420), box(424, 500), box(504, 605)];
    const r = row(505, tabs);
    expect(intoView(r, el(tabs[1]))).toBe(0);
    expect(intoView(r, el(tabs[3]))).toBe(500 - 454 + 36);
    // The last tab has nothing behind it: flush with the edge.
    expect(intoView(r, el(tabs[4]))).toBe(605 - 454);
    const scrolled = [box(-51, 99), box(103, 179), box(183, 269)];
    const r2 = row(505, scrolled);
    expect(intoView(r2, el(scrolled[0]))).toBe(-151);
    expect(intoView(r2, el(scrolled[1]))).toBe(103 - 100 - 36);
  });

  it('leaves a row that fits alone', () => {
    const tabs = [box(100, 250), box(254, 330)];
    expect(intoView(row(354, tabs), el(tabs[1]))).toBe(0);
  });
});
