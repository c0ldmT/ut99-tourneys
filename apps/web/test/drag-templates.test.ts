import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const APP = path.join(__dirname, '../src/app');
const files = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) =>
      e.isDirectory()
        ? files(path.join(dir, e.name))
        : e.name.endsWith('.ts')
          ? [path.join(dir, e.name)]
          : [],
    );

describe('drag and drop finds its drop lists (decision 444)', () => {
  /*
   * A cdkDrag gets its drop list from the place its template is declared at, not from where
   * ngTemplateOutlet puts it. Inside a shared <ng-template> it finds none: the element drags
   * freely and drops nowhere (the bot cards of My team after decision 441).
   */
  it('has no cdkDrag or drag placeholder inside a shared ng-template', () => {
    const bad: string[] = [];
    for (const file of files(APP)) {
      const src = fs.readFileSync(file, 'utf8');
      if (!src.includes('cdkDrag')) continue;
      for (const m of src.matchAll(/<ng-template\b[^>]*>([\s\S]*?)<\/ng-template>/g))
        if (/\bcdkDrag\b|\*cdkDragPlaceholder|\*cdkDragPreview/.test(m[1]))
          bad.push(path.relative(APP, file));
    }
    expect(bad).toEqual([]);
  });

  it('keeps every bot of the lineup board a drag item of its place', () => {
    const src = fs.readFileSync(path.join(APP, 'components/udt-lineup-board.ts'), 'utf8');
    // Field, bench and the bots without a place.
    expect(src.match(/class="dcard"\s+cdkDrag\b/g)).toHaveLength(3);
  });
});
