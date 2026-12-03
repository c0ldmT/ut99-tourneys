import { slotSource } from '../bracket/grid';
import { matchLabel, sideLabel } from './match-path';
import type { Tr } from './start-page';
import type { TournamentDetail } from './types';

/**
 * "For you" on the tournament page (decision 436): the one thing the viewer needs to know about
 * their part in this tournament, as a slim strip above what is live – the check-in, the own
 * match (being played, next, the first one once drawn), being out, or the own league game or
 * challenge before it starts. Pure: the page adds the connect command (during check-in and
 * while the tournament runs; once drawn it is in the fold below the bracket, decision 437).
 */
export interface PageForYou {
  kind: 'checkIn' | 'live' | 'next' | 'waiting' | 'first' | 'out' | 'fixture';
  /** Colour: urgent, the tournaments', the Dream Team's, the challenges', or none (out). */
  tone: 'hot' | 't' | 'dt' | 'chall' | 'off';
  /** The small line on top ("Your match is on"). */
  label: string;
  /** The main line ("against Brock"). */
  title: string;
  /** One sentence below, where it helps. */
  note: string | null;
  /** Small facts: the round, best of, the record. */
  tags: string[];
  /** The check-in's end. */
  until: string | null;
  /** The viewer plays on the server: the page shows the connect command. */
  connect: boolean;
  /** The match the viewer plays (its server has the command). */
  matchId: string | null;
  /** Check-in: who has to be on the server and who is. */
  people: { id: string; name: string; done: boolean }[];
  /** One way on: an i18n key and a route. */
  action: { key: string; link: unknown[]; tone: '' | 'udt' } | null;
}

export function pageForYou(
  t: TournamentDetail,
  /** The viewer's entrant (player, team or Dream Team lineup). */
  me: string | null,
  tr: Tr,
): PageForYou | null {
  const p = t.projection;
  const b = p?.bracket;
  if (t.brawl) return null;
  const tone: PageForYou['tone'] = t.challenge ? 'chall' : t.kind === 'udt' ? 'dt' : 't';
  const plays = !!t.me.entrantId;
  const base = { note: null, tags: [], until: null, connect: false, matchId: null, people: [] };

  // The check-in is for everyone: who has to come and who is there (bots do not check in).
  if (t.phase === 'checkIn' && t.checkIn && p) {
    const people = Object.values(p.entrants)
      .filter((e) => e.kind === 'human' || (e.kind === 'team' && e.members.length > 0))
      .map((e) => ({ id: e.id, name: e.displayName, done: p.checkedIn.includes(e.id) }));
    if (people.length) {
      const ci = t.checkIn;
      const count = { n: people.filter((x) => x.done).length, total: people.length };
      return {
        ...base,
        kind: 'checkIn',
        tone: 'hot',
        label: tr('list.fy.checkIn'),
        title: !ci.plays
          ? tr(t.settings.teamSize > 1 ? 'tp.checkedInTeams' : 'tp.checkedIn', count)
          : tr(ci.done ? 'tp.fy.ciDone' : 'tp.fy.ciGo'),
        note: ci.plays ? tr('tp.fy.ciNote') : null,
        until: ci.until,
        connect: ci.plays,
        people,
        action: null,
      };
    }
  }

  const running = t.phase === 'running' || t.phase === 'paused';
  const fixture = !!(t.league || t.challenge);
  const mm = t.myMatch;
  const m = mm && b ? b.byId[mm.matchId] : undefined;

  // The own league game or challenge before it starts: the lineup is what the manager can do.
  if (fixture && !running) {
    if (!(t.league ?? t.challenge)!.mine || !['draft', 'seeded', 'checkIn'].includes(t.phase))
      return null;
    const drawn = t.phase !== 'draft';
    return {
      ...base,
      kind: 'fixture',
      tone,
      label: tr(t.challenge ? 'tp.fy.challenge' : 'tp.fy.league'),
      title: mm?.opponent ? tr('list.fy.against', { opp: mm.opponent }) : tr('tp.fy.lineupOpen'),
      note: tr(drawn ? 'tp.fy.drawn' : t.challenge ? 'tp.fy.chLineup' : 'tp.fy.lgLineup'),
      action: drawn ? null : { key: 'list.fy.lineup', link: ['/udt/team'], tone: 'udt' },
    };
  }

  if (mm && m && b) {
    // An open place says who takes it ("winner of semi final 1").
    const open = m.entrants.findIndex((id) => !id);
    const from = open >= 0 ? slotSource(b, m, open as 0 | 1) : null;
    const opp =
      mm.opponent ??
      (from
        ? tr(from.role === 'winner' ? 'bracket.winnerOf' : 'bracket.loserOf', {
            match: matchLabel(b, from.match.id, tr) ?? '',
          })
        : null);
    const side = sideLabel(b, m.id);
    const round = matchLabel(b, m.id, tr);
    const kind = running ? mm.state : 'first';
    return {
      ...base,
      kind,
      tone,
      label: tr(running ? `list.fy.${mm.state}` : 'tp.fy.first'),
      title: opp ? tr('list.fy.against', { opp }) : tr('list.fy.openOpp'),
      note: plays && running && kind !== 'live' ? tr('tp.fy.stay') : null,
      tags: [
        ...(side ? [tr(side)] : []),
        ...(round ? [round] : []),
        ...(mm.bestOf > 1 ? ['Bo' + mm.bestOf] : []),
      ],
      // Once drawn the bracket comes first: the command waits in the fold below it (437).
      connect: plays && running,
      matchId: m.id,
      // The match being played is the tile below the strip: it has the way to the match.
      action:
        kind === 'live'
          ? null
          : { key: 'list.fy.toMatch', link: ['/t', t.id, 'm', m.id], tone: '' },
    };
  }

  // Out while the tournament goes on: the place and the record.
  const own = running && me && b ? b.standings.find((s) => s.entrantId === me) : undefined;
  if (own && own.placement !== null && !fixture)
    return {
      ...base,
      kind: 'out',
      tone: 'off',
      label: tr('tp.fy.out'),
      title: tr('tp.res.place', { n: own.placement }),
      tags: [tr('tp.res.record', { w: own.wins, l: own.losses })],
      action: null,
    };
  return null;
}
