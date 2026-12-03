import type { UdtRosterBot } from './types';

/** What waits on My team (decision 441): one line per bot and reason, the tab it opens. */
export interface TeamTodo {
  kind: 'points' | 'prestige' | 'tired' | 'slots';
  botId: string;
  name: string;
  /** Points to give, the stamina, or the free trait slots. */
  n: number;
  tab: 'dev' | 'stamina' | 'traits';
}

/** At most this many bots with free trait slots are listed (the rest shows on the cards). */
const SLOT_LINES = 3;

/**
 * The to-do list next to the lineup: points to give, tired bots of the lineup or bench, free
 * trait slots while trait cards wait in the inventory. A bot that plays has nothing to do until
 * its tournament is over (decision 431), except resting.
 */
export function teamTodo(
  roster: readonly UdtRosterBot[],
  cards: number,
  tiredBelow: number,
): TeamTodo[] {
  const out: TeamTodo[] = [];
  const of = (b: UdtRosterBot) => ({ botId: b.botId, name: b.name });
  for (const b of roster) {
    if (b.playing) continue;
    const points = b.own && !b.own.maxed ? b.own.points : 0;
    const prestige = b.prestige?.free ?? b.own?.prestige?.free ?? 0;
    if (points > 0) out.push({ kind: 'points', ...of(b), n: points, tab: 'dev' });
    else if (prestige > 0) out.push({ kind: 'prestige', ...of(b), n: prestige, tab: 'dev' });
  }
  for (const b of roster)
    if (b.stamina < tiredBelow && (b.dmSlot || b.mhSlot || b.bench))
      out.push({ kind: 'tired', ...of(b), n: b.stamina, tab: 'stamina' });
  if (cards > 0) {
    const free = roster
      .filter((b) => !b.playing && b.udtTraits.length < b.slots)
      .sort((a, b) => b.slots - b.udtTraits.length - (a.slots - a.udtTraits.length));
    for (const b of free.slice(0, SLOT_LINES))
      out.push({ kind: 'slots', ...of(b), n: b.slots - b.udtTraits.length, tab: 'traits' });
  }
  return out;
}
