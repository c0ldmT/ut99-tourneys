/**
 * Names over the figures of the 3D view (decision 414), drawn as HTML over the canvas in a fixed
 * size (the old sprites shrank with the distance until they were a line): the name in the side's
 * colour, a health bar when the health is known (live from the live state, in a replay from a
 * track v2), what a bot is up to (decision 420) and its traits playing. Far ones show only the bar
 * or a dot, ones behind a wall are dimmed. Updated every frame without Angular (no change
 * detection): the elements are made once per figure and only their style and text change.
 */

export interface LabelSpec {
  key: string;
  name: string;
  colour: string;
  /** CSS pixels on the canvas. */
  x: number;
  y: number;
  /** Only a dot (far away or over the budget). */
  far: boolean;
  /** Behind a wall. */
  hidden: boolean;
  /** The one the camera follows. */
  me: boolean;
  /** 0..1 or undefined (unknown). */
  hp?: number;
  hpColour?: string;
  /** What it is up to (words) and how it looks ('atk', 'ret', …), '' nothing. */
  thought?: string;
  thoughtKind?: string;
  /** Traits playing (their names). */
  traits?: string[];
}

interface El {
  root: HTMLElement;
  name: HTMLElement;
  bar: HTMLElement;
  fill: HTMLElement;
  thought: HTMLElement;
  traits: HTMLElement;
  last: string;
}

export class LabelLayer {
  private readonly els = new Map<string, El>();

  constructor(
    private readonly box: HTMLElement,
    private readonly onPick: (key: string) => void,
  ) {}

  /** Shows these labels (the others are hidden). */
  update(list: readonly LabelSpec[]): void {
    const seen = new Set<string>();
    for (const s of list) {
      seen.add(s.key);
      const el = this.els.get(s.key) ?? this.make(s.key);
      el.root.style.display = '';
      el.root.style.transform = `translate(${Math.round(s.x)}px, ${Math.round(s.y)}px) translate(-50%, -100%)`;
      const sig = [
        s.name,
        s.colour,
        s.far,
        s.hidden,
        s.me,
        s.hp === undefined ? '' : Math.round(s.hp * 100),
        s.hpColour,
        s.thought,
        s.thoughtKind,
        s.traits?.join(','),
      ].join('|');
      if (sig === el.last) continue;
      el.last = sig;
      el.root.className = `lb${s.far ? ' far' : ''}${s.hidden ? ' hid' : ''}${s.me ? ' me' : ''}`;
      el.root.style.setProperty('--c', s.colour);
      el.name.textContent = s.name;
      el.bar.style.display = s.hp === undefined ? 'none' : '';
      if (s.hp !== undefined) {
        el.fill.style.width = `${Math.max(0, Math.min(100, s.hp * 100))}%`;
        el.fill.style.background = s.hpColour ?? '';
      }
      el.thought.style.display = s.thought ? '' : 'none';
      el.thought.textContent = s.thought ?? '';
      el.thought.className = `th ${s.thoughtKind ?? ''}`;
      el.traits.style.display = s.traits?.length ? '' : 'none';
      el.traits.textContent = s.traits?.join(' · ') ?? '';
    }
    for (const [k, el] of this.els) if (!seen.has(k)) el.root.style.display = 'none';
  }

  clear(): void {
    for (const el of this.els.values()) el.root.remove();
    this.els.clear();
  }

  private make(key: string): El {
    const root = document.createElement('div');
    const traits = document.createElement('span');
    traits.className = 'ltr';
    const thought = document.createElement('span');
    const name = document.createElement('span');
    name.className = 'n';
    const bar = document.createElement('i');
    bar.className = 'hp';
    const fill = document.createElement('b');
    bar.append(fill);
    root.append(traits, thought, name, bar);
    root.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onPick(key);
    });
    this.box.append(root);
    const el = { root, name, bar, fill, thought, traits, last: '' };
    this.els.set(key, el);
    return el;
  }
}
