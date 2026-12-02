import { multiName, SPREES, type FeedEntry } from './live-hud';

/**
 * Marks on the replay's time bar (decision 417): kills in the killer's colour (first blood, multi
 * kills and sprees bigger), bots out of a last man standing, power items taken, trait episodes as
 * bars over their length, Monster Hunt objectives. Pure; the seconds are the game's (`sec`).
 */

export type MarkKind = 'kill' | 'big' | 'out' | 'item' | 'trait' | 'objective';

export interface Mark {
  kind: MarkKind;
  /** Seconds of the game (a trait episode: where it began). */
  sec: number;
  /** Seconds it lasts (trait episodes). */
  dur?: number;
  /** Whose (the killer, the bot, the one who took it) and their side. */
  who: string;
  side: string | null;
  /** The other one (the victim), the item, the trait's code, the place out, the objective. */
  what: string;
  /** UT's words for a big kill ('' none). */
  call: string;
}

const kindOf = (e: FeedEntry) => e.kind ?? (e.chat ? 'chat' : 'kill');

/** The marks of a replay's feed and its objectives (seconds each was done). */
export function marksOf(feed: readonly FeedEntry[], objectives: readonly number[] = []): Mark[] {
  const out: Mark[] = [];
  for (const e of feed) {
    const sec = e.sec;
    if (sec === undefined) continue;
    const k = kindOf(e);
    if (k === 'kill') {
      const call = multiName(e.multi) || SPREES[e.spree] || (e.firstBlood ? 'First Blood' : '');
      out.push({
        kind: call ? 'big' : 'kill',
        sec,
        who: e.suicide ? e.victim : e.killer,
        side: e.suicide ? e.victimSide : e.killerSide,
        what: e.suicide ? '' : e.victim,
        call,
      });
    } else if (k === 'out')
      out.push({
        kind: 'out',
        sec,
        who: e.killer,
        side: e.killerSide,
        what: String(e.place ?? ''),
        call: '',
      });
    else if (k === 'item' && e.item)
      out.push({ kind: 'item', sec, who: e.killer, side: e.killerSide, what: e.item, call: '' });
    else if (k === 'trait' && e.trait)
      out.push({
        kind: 'trait',
        sec: Math.max(0, sec - e.trait.dur),
        dur: e.trait.dur,
        who: e.killer,
        side: e.killerSide,
        what: e.trait.code,
        call: '',
      });
  }
  objectives.forEach((sec, i) =>
    out.push({ kind: 'objective', sec, who: '', side: null, what: String(i + 1), call: '' }),
  );
  return out.sort((a, b) => a.sec - b.sec);
}

/** The second to jump to for the kill before or after `sec` (3 s before it), undefined none. */
export function killNear(marks: readonly Mark[], sec: number, dir: 1 | -1): number | undefined {
  const kills = marks.filter((m) => m.kind === 'kill' || m.kind === 'big' || m.kind === 'out');
  if (dir > 0) {
    const m = kills.find((x) => x.sec - 3 > sec + 0.5);
    return m ? Math.max(0, m.sec - 3) : undefined;
  }
  const before = kills.filter((x) => x.sec - 3 < sec - 0.5);
  const m = before.at(-1);
  return m ? Math.max(0, m.sec - 3) : undefined;
}
