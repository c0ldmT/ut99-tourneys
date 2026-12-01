import { afterEach, describe, expect, it } from 'vitest';
import type { KillFeedEntry, LiveState } from '@tourney/protocol';
import { setup, tournamentFile } from './harness.js';

type Env = Awaited<ReturnType<typeof setup>>;
let env: Env | undefined;
afterEach(async () => {
  await env?.close();
  env = undefined;
});

const events = (e: Env, type: string) =>
  (e.director as any).events.filter((x: { type: string }) => x.type === type) as any[];

const pool = Array.from({ length: 12 }, (_, i) => ({
  name: `Brawler${i + 1}`,
  skill: 3 + (i % 4),
}));
const brawl = (rules: Record<string, unknown> = {}) =>
  tournamentFile(
    { players: [], spectators: [], botPool: pool, name: 'Neuro Brawl' },
    { format: 'ffa', size: 12, rules: { fragLimit: 60, timeLimitMin: 60, ...rules } },
  );

describe('Neuro Brawl: free for all (decision 397)', () => {
  it('deathmatch: every bot its own side, the standing of all twelve, one game decides', async () => {
    env = await setup({ file: brawl() });
    const sent: any[] = [];
    const feed: KillFeedEntry[] = [];
    const states: LiveState[] = [];
    env.director.on('feed', (x: KillFeedEntry) => feed.push(x));
    env.director.on('state', (x: LiveState) => states.push(x));
    const orig = (env.director as any).send.bind(env.director);
    (env.director as any).send = (lines: any[]) => {
      sent.push(...lines);
      return orig(lines);
    };
    await env.run(() => events(env!, 'tournament.finished').length > 0);
    const head = sent.find((l) => l.t === 'match');
    expect(head).toMatchObject({ ffa: true, ts: 1, na: 'Neuro Brawl', nb: '' });
    expect(head.ai).toBeUndefined();
    const bots = sent.filter((l) => l.t === 'bot');
    expect(new Set(bots.map((b) => b.s)).size).toBe(12);
    expect(bots.map((b) => b.s)).toContain('11');
    const travel = sent.find((l) => l.t === 'travel');
    expect(travel.gc).toBe('UTTourney_v1.TournamentDM');

    const fin = events(env, 'match.gameFinished');
    expect(fin).toHaveLength(1);
    const g = fin[0].data;
    expect(g.ranking).toHaveLength(12);
    expect(new Set(g.ranking).size).toBe(12);
    expect(g.winnerId).toBe(g.ranking[0]);
    expect(Object.keys(g.scores)).toHaveLength(12);
    expect(g.scores[g.ranking[0]]).toBeGreaterThanOrEqual(g.scores[g.ranking[11]]);
    const result = events(env, 'match.result')[0].data.result;
    expect(result.ranking).toEqual(g.ranking);
    const done = events(env, 'tournament.finished')[0].data;
    expect(done.championId).toBe(g.winnerId);
    const standings = env.director.projection.bracket!.standings;
    expect(standings.map((s) => s.entrantId)).toEqual(g.ranking);
    expect(standings.map((s) => s.placement)).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    // live: all twelve with their own entrant as side, kills between them in the feed
    const last = states.at(-1)!;
    expect(last.players).toHaveLength(12);
    expect(new Set(last.players.map((p) => p.side)).size).toBe(12);
    const kill = feed.find((f) => f.kind === 'kill');
    expect(kill?.killerSide).toBeTruthy();
    expect(kill?.victimSide).toBeTruthy();
    expect(kill?.killerSide).not.toBe(kill?.victimSide);
    // statistics: every bot with its entrant
    const stats = events(env, 'match.playerStats')[0].data.players;
    expect(stats).toHaveLength(12);
    expect(new Set(stats.map((p: any) => p.entrantId)).size).toBe(12);
  });

  it('last man standing: travels with TournamentLMS, bots go out with their place, the last one wins', async () => {
    env = await setup({ file: brawl({ lastManStanding: true, fragLimit: 30 }) });
    const sent: any[] = [];
    const feed: KillFeedEntry[] = [];
    const states: LiveState[] = [];
    env.director.on('feed', (x: KillFeedEntry) => feed.push(x));
    env.director.on('state', (x: LiveState) => states.push(x));
    const orig = (env.director as any).send.bind(env.director);
    (env.director as any).send = (lines: any[]) => {
      sent.push(...lines);
      return orig(lines);
    };
    await env.run(() => events(env!, 'tournament.finished').length > 0);
    expect(sent.find((l) => l.t === 'travel').gc).toBe('UTTourney_v1.TournamentLMS');
    expect(sent.find((l) => l.t === 'match').fl).toBe(30);
    const g = events(env, 'match.gameFinished')[0].data;
    expect(g.endReason).toBe('lastMan');
    expect(g.ranking).toHaveLength(12);
    const outs = feed.filter((f) => f.kind === 'out');
    expect(outs.length).toBe(11);
    expect(outs.map((o) => o.place).sort((a, b) => a! - b!)).toEqual(
      Array.from({ length: 11 }, (_, i) => i + 2),
    );
    // the one never out is the winner; the order of the ranking follows the places
    const placeOf = new Map(outs.map((o) => [o.killerSide, o.place]));
    expect(placeOf.has(g.winnerId)).toBe(false);
    g.ranking.slice(1).forEach((id: string, i: number) => expect(placeOf.get(id)).toBe(i + 2));
    const outState = states.at(-1)!.players.filter((p) => p.out);
    expect(outState.length).toBeGreaterThan(0);
    expect(outState.every((p) => !p.alive)).toBe(true);
  });
});
