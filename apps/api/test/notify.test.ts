import { describe, expect, it } from 'vitest';
import { FakeClock } from '@tourney/bridge';
import { DB, type Db } from '../src/db/database.js';
import { users } from '../src/db/schema.js';
import {
  discordOut,
  isWebhookUrl,
  type DiscordOut,
  type DiscordPost,
} from '../src/notify/discord-out.js';
import * as M from '../src/notify/messages.js';
import { NotificationsService } from '../src/notify/notifications.service.js';
import { Client, memoryLogger, startApi, startSeason, tournamentBody } from './helpers.js';
import { BetsService } from '../src/bets/bets.service.js';
import { EventLogService } from '../src/tournaments/event-log.service.js';
import { eq } from 'drizzle-orm';

const HOOK = 'https://discord.com/api/webhooks/123456/abc-DEF_1';

function fakeFetch(answers: Record<string, (n: number) => { status: number; body?: unknown }>) {
  const calls: { url: string; body: any; auth?: string }[] = [];
  const counts: Record<string, number> = {};
  const fn = async (url: string, init: RequestInit) => {
    const key = Object.keys(answers).find((k) => url.includes(k)) ?? '';
    counts[key] = (counts[key] ?? 0) + 1;
    calls.push({
      url,
      body: JSON.parse(String(init.body)),
      auth: (init.headers as Record<string, string>)['Authorization'],
    });
    const a = answers[key]?.(counts[key]!) ?? { status: 204 };
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status });
  };
  return { fn, calls };
}

describe('discord out', () => {
  it('posts to real webhooks only and retries after a rate limit', async () => {
    const log = memoryLogger();
    const f = fakeFetch({
      webhooks: (n) => (n === 1 ? { status: 429, body: { retry_after: 0 } } : { status: 204 }),
    });
    const out = discordOut({ botToken: '', log, fetchFn: f.fn, gapMs: 0 });
    out.webhook('https://evil.example/api/webhooks/1/x', 'no');
    out.webhook(HOOK, 'hello *world*');
    await out.idle();
    expect(f.calls.map((c) => c.url)).toEqual([`${HOOK}?wait=false`, `${HOOK}?wait=false`]);
    expect(f.calls[1]!.body).toEqual({ content: 'hello *world*', allowed_mentions: { parse: [] } });
    expect(log.lines.some((l) => l.includes('not a Discord webhook'))).toBe(true);
    expect(isWebhookUrl('https://discordapp.com/api/v10/webhooks/1/abc')).toBe(true);
    // Embeds go out with Discord's limits applied.
    out.webhook(HOOK, { embeds: [{ title: 'x'.repeat(300), fields: [{ name: 'a', value: '' }] }] });
    await out.idle();
    expect(f.calls.at(-1)!.body.embeds[0].title).toHaveLength(256);
    expect(f.calls.at(-1)!.body.embeds[0].fields[0].value).toBe('–');
  });

  it('opens a DM channel once, and stops after a rejected token', async () => {
    const log = memoryLogger();
    const f = fakeFetch({
      '@me/channels': () => ({ status: 200, body: { id: '777' } }),
      '/channels/777/messages': () => ({ status: 200, body: {} }),
    });
    const out = discordOut({ botToken: 'tok', log, fetchFn: f.fn, gapMs: 0 });
    out.dm('300000000000000001', 'one');
    out.dm('300000000000000001', 'two');
    out.dm('dev:mario', 'never');
    await out.idle();
    expect(f.calls.map((c) => c.url.replace(/^.*api\/v10/, ''))).toEqual([
      '/users/@me/channels',
      '/channels/777/messages',
      '/channels/777/messages',
    ]);
    expect(f.calls[0]!.auth).toBe('Bot tok');

    const bad = fakeFetch({ '@me/channels': () => ({ status: 401 }) });
    const out2 = discordOut({ botToken: 'wrong', log, fetchFn: bad.fn, gapMs: 0 });
    out2.dm('300000000000000001', 'a');
    out2.dm('300000000000000002', 'b');
    await out2.idle();
    expect(bad.calls).toHaveLength(1);
    expect(log.lines.some((l) => l.includes('bot token was rejected'))).toBe(true);
  });

  it('survives a network error', async () => {
    const log = memoryLogger();
    const out = discordOut({
      botToken: '',
      log,
      fetchFn: async () => {
        throw new Error('ECONNREFUSED');
      },
      gapMs: 0,
    });
    out.webhook(HOOK, 'x');
    await out.idle();
    expect(log.lines.some((l) => l.includes('ECONNREFUSED'))).toBe(true);
  });
});

describe('messages', () => {
  const settings: any = { teamSize: 2, size: 8, format: 'double', game: { adapter: 'ut99-mh' } };
  it('describes results, races and decisions', () => {
    const p: any = {
      settings,
      name: 'Cup',
      entrants: { a: { displayName: 'Red*' }, b: { displayName: 'Blue' } },
    };
    const r = (over: any) => ({ matchId: 'W1-1', entrants: ['a', 'b'], winnerId: 'a', ...over });
    expect(
      M.matchResult(
        'en',
        p,
        r({ outcome: 'played', games: [{ winnerId: 'a', scores: { a: 310_000, b: 315_400 } }] }),
      ),
    ).toBe('`W1-1` **Red\\*** beats Blue – 5:10.0 / 5:15.4');
    expect(M.matchResult('de', p, r({ outcome: 'forfeit' }))).toBe(
      '`W1-1` **Red\\*** gewinnt kampflos gegen Blue',
    );
    expect(M.matchResult('en', p, r({ outcome: 'override', winnerId: 'b' }))).toContain(
      '(set by the organizer)',
    );
    expect(M.modeText('de', settings)).toBe('2on2 Monster Hunt (Zeitrennen)');
    const a = M.announce('en', {
      name: 'Cup',
      link: 'http://x/t/cup',
      settings,
      scheduledAt: '2026-10-13T18:00:00.000Z',
    });
    expect(a).toContain('<t:1791914400:F>');
    expect(M.dmPlacement('de', { name: 'Cup', link: '', settings }, 3, 'Red')).toBe(
      '🏁 **Cup**\n**Red** ist ausgeschieden.\n> Platz 3\n-# Danke fürs Mitspielen!',
    );
    const t = { name: 'Cup', link: '', settings };
    expect(M.dmPlacement('de', t, 1)).toBe('🏆 **Cup**\nGlückwunsch! Du hast gewonnen.');
    expect(M.dmPlacement('de', t, 2)).toBe(
      '🏁 **Cup**\nDu bist ausgeschieden.\n> Platz 2\n-# Danke fürs Mitspielen!',
    );
    expect(M.dmPlacement('en', t, 1)).toBe('🏆 **Cup**\nCongratulations! You won.');
    expect(M.dmPlacement('de', t, 1, 'Red')).toBe('🏆 **Cup**\nGlückwunsch! **Red** hat gewonnen.');
  });

  it('names rounds like the website and draws the split of a pool', () => {
    const node = (id: string, side: string, round: number, index: number, stage: any = null) => ({
      id,
      side,
      round,
      index,
      stage,
      status: 'ready',
      sources: [],
    });
    const matches = [
      ...[1, 2, 3, 4].map((i) => node(`W1-${i}`, 'W', 1, i)),
      node('W2-1', 'W', 2, 1, 'semifinal'),
      node('W2-2', 'W', 2, 2, 'semifinal'),
      node('W3-1', 'W', 3, 1, 'final'),
      node('L1-1', 'L', 1, 1),
      node('L1-2', 'L', 1, 2),
      node('L4-1', 'L', 4, 1, 'lbFinal'),
      node('GF-1', 'GF', 1, 1, 'grandFinal'),
    ];
    const p = (format: string): any => ({
      name: 'Cup',
      bracket: {
        definition: { format },
        matches,
        byId: Object.fromEntries(matches.map((m) => [m.id, m])),
      },
    });
    const de = (id: string, format = 'double') => M.roundText('de', p(format), id);
    expect(de('W1-3')).toBe('Viertelfinale 3');
    expect(de('W2-2')).toBe('Halbfinale 2');
    expect(de('W3-1')).toBe('Winners-Finale');
    expect(de('W3-1', 'single')).toBe('Finale');
    expect(de('L1-2')).toBe('Losers-Runde 1, Match 2');
    expect(de('L4-1')).toBe('Losers-Finale');
    expect(de('GF-1')).toBe('Grand Final');
    expect(de('W1-1', 'fixtures')).toBeNull();
    expect(M.roundText('en', p('double'), 'L1-2')).toBe('Losers round 1, match 2');
    expect(M.matchContext('de', p('double'), 'W2-1')).toBe('Cup › Halbfinale 1');
    expect(M.matchContext('de', p('fixtures'), 'W1-1')).toBe('Cup');
    expect(M.shareBar(600, 300)).toBe('▰▰▰▰▰▰▰▰▱▱▱▱');
    expect(M.shareBar(999, 1)).toBe('▰▰▰▰▰▰▰▰▰▰▰▱');
    expect(M.shareBar(0, 50)).toBe('▱▱▱▱▱▱▱▱▱▱▱▱');
    expect(M.shareBar(0, 0)).toBe('');
  });

  it('keeps every fact on a line of its own: no chains with a middle dot', () => {
    const ch: M.ChallengeInfo = {
      from: 'Nexus',
      to: 'Iron',
      mode: 'dm',
      teamSize: 3,
      bestOf: 3,
      map: 'DM-Codex',
      hardness: 'hard',
      stake: 500,
      pot: 1000,
      prize: 950,
      at: '2026-12-05T19:15:00.000Z',
      expiresAt: '2026-12-05T18:15:00.000Z',
      link: 'https://x/c',
    };
    const t = { name: 'Cup', link: 'https://x/t', settings, scheduledAt: ch.at };
    const brawl = {
      week: 49,
      mode: 'Deathmatch',
      size: 12,
      at: ch.at,
      lock: ch.at,
      link: 'https://x',
    };
    const games = [
      { w: 50, l: 41, map: 'DM-Codex' },
      { w: 38, l: 50, map: 'DM-Deck16][' },
      { w: 50, l: 47, map: 'DM-Codex' },
    ];
    const out = { winner: 'Iron', loser: 'Nexus', forfeit: false, upset: true, games };
    const mh = { ...ch, mode: 'mh' as const };
    const all = (lang: M.Lang) => [
      M.announceEmbed(lang, t),
      M.checkInEmbed(lang, t, ch.at),
      M.betsOpenEmbed(lang, 'A', 'B', 20, 'https://x', 'Cup › Finale'),
      M.challengeEmbed(lang, ch),
      M.challengeEmbed(lang, mh, { record: { finalMs: 601_400, team: 'Red' }, bonus: 360 }),
      M.challengeBetsEmbed(lang, ch, 'https://x'),
      M.challengeResultEmbed(lang, ch, out, 'https://x'),
      M.brawlPlannedEmbed(lang, { ...brawl, map: 'DM-Liandri', prize: 1500 }),
      M.brawlFieldEmbed(lang, brawl, [{ name: 'Nova', team: 'Nexus' }]),
      M.brawlResultEmbed(lang, brawl, [{ place: 1, name: 'Nova', team: 'Nexus', prize: 1500 }]),
      M.dmChallenge(lang, ch, 'new'),
      M.dmChallengeAnswer(lang, ch, true),
      M.dmChallengeReminder(lang, ch, 'Iron', ch.at),
      M.dmCheckIn(lang, t, 'ut.test:7777', 'tok'),
      M.dmMatchCalled(lang, t, 'Finale', 'Blue', 'ut.test:7777', 'tok'),
      M.dmReminder(lang, t),
      M.dmCupDraw(lang, t, { drawn: false, entries: 6, places: 4, ticket: true }),
      M.dmBrawlReminder(lang, { at: ch.at, lock: ch.at, bot: 'Nova', link: 'https://x' }),
    ];
    for (const lang of ['de', 'en'] as const) expect(JSON.stringify(all(lang))).not.toContain('·');
  });

  it('shows the podium, the final and the bets of a finished tournament', () => {
    const final = {
      matchId: 'W2-1',
      entrants: ['a', 'b'],
      winnerId: 'a',
      outcome: 'played',
      games: [
        { winnerId: 'a', scores: { a: 20, b: 11 } },
        { winnerId: 'b', scores: { a: 9, b: 20 } },
        { winnerId: 'a', scores: { a: 20, b: 19 } },
      ],
    };
    const m = {
      id: 'W2-1',
      side: 'W',
      round: 2,
      index: 1,
      stage: 'final',
      sources: [],
      winnerId: 'a',
      result: final,
    };
    const p: any = {
      settings: { game: { adapter: 'ut99' } },
      name: 'Cup',
      championId: 'a',
      entrants: {
        a: { displayName: 'Red_1' },
        b: { displayName: 'Blue' },
        c: { displayName: 'C' },
      },
      bracket: {
        definition: { format: 'single' },
        matches: [m],
        byId: { 'W2-1': m },
        standings: [
          { entrantId: 'b', placement: 2 },
          { entrantId: 'a', placement: 1 },
          { entrantId: 'c', placement: 3 },
        ],
      },
    };
    const bets = M.betsTournamentFields(
      'de',
      { top: { userId: 'Carl', net: 600 }, flop: null, versus: { humans: 210, bots: -215 } },
      { entrant: (x) => x, bettor: (k) => k },
    );
    const e = M.championEmbed('de', p, 'http://x', bets).embeds[0]!;
    expect(e.title).toBe('🏆 Red\\_1 gewinnt Cup!');
    expect(e.description).toBe('🥇 **Red\\_1**\n🥈 Blue\n🥉 C\n\n[Zum Turnierbaum →](http://x)');
    expect(e.fields).toEqual([
      { name: 'Finale', value: '**2 : 1**\n-# gegen Blue', inline: true },
      { name: 'Größter Gewinner', value: 'Carl\n**+600 N**', inline: true },
      {
        name: 'Mensch vs. Maschine',
        value: 'Menschen **+210 N**\nBots **−215 N**',
        inline: true,
      },
    ]);
  });

  it("plays the victory fanfare in the winner's colour", () => {
    const p: any = {
      settings,
      name: 'Cup',
      championId: 'a',
      entrants: { a: { displayName: 'Red' } },
    };
    const plain = M.championEmbed('en', p, 'http://x').embeds![0]!;
    expect(plain.color).toBe(M.COLOR.gold);
    const look = { title: 'Neuro Baron', color: 'linear-gradient(90deg, #ff4d5e, #fbbf24)' };
    const e = M.championEmbed('en', p, 'http://x', null, look).embeds![0]!;
    expect(e.color).toBe(0xff4d5e);
    expect(e.description).toContain('*Neuro Baron*');
    expect(M.fanfareColor('aurora')).toBe(M.COLOR.magenta);
    expect(M.fanfareColor()).toBe(M.COLOR.gold);
  });
});

describe('reminders', () => {
  it('reminds registered players once before the scheduled start', async () => {
    const clock = new FakeClock();
    const dms: string[] = [];
    const out: DiscordOut = {
      webhook: () => {},
      dm: (to) => void dms.push(to),
      idle: async () => {},
    };
    const { api } = await startApi({ DISCORD_BOT_TOKEN: 't' }, { clock, discordOut: out });
    try {
      const admin = await Client.login(api, 'Boss', true);
      await admin.post('/agents', { id: 'pi', name: 'Pi' });
      const mario = await Client.login(api, 'Mario');
      api.app
        .get<Db>(DB)
        .update(users)
        .set({ discordId: '300000000000000001' })
        .where(eq(users.displayName, 'Mario'))
        .run();
      const start = new Date(clock.now() + 60 * 60_000).toISOString();
      const { body } = await admin.post('/tournaments', tournamentBody({ scheduledAt: start }));
      await mario.post(`/tournaments/${body.id}/registration`);
      const svc = api.app.get(NotificationsService);
      svc.remindTick();
      expect(dms).toEqual([]); // an hour ahead: too early
      clock.advance(35 * 60_000);
      svc.remindTick();
      svc.remindTick();
      expect(dms).toEqual(['300000000000000001']);
    } finally {
      await api.close();
    }
  });
});

describe('bets in the channel', () => {
  it('posts bets open, closed with pools, payout and the summary', async () => {
    const posts: DiscordPost[] = [];
    const out: DiscordOut = {
      webhook: (_url, text) =>
        void posts.push(typeof text === 'string' ? { content: text, embeds: [] } : text),
      dm: () => {},
      idle: async () => {},
    };
    const { api } = await startApi(
      { DISCORD_WEBHOOK_URL: HOOK, NOTIFY_LANG: 'de' },
      { discordOut: out },
    );
    try {
      const admin = await Client.login(api, 'Boss', true);
      const carl = await Client.login(api, 'Carl');
      await admin.post('/agents', { id: 'pi', name: 'Pi' });
      await startSeason(admin);
      const t = await admin.post(
        '/tournaments',
        tournamentBody({ name: 'Bet Cup' }, { size: 4, format: 'single' }),
      );
      const id = t.body.id as string;
      const dave = await Client.login(api, 'Dave');
      const eve = await Client.login(api, 'Eve');
      await dave.post(`/tournaments/${id}/registration`);
      await eve.post(`/tournaments/${id}/registration`);
      const seeded = await admin.post(`/tournaments/${id}/seed`, {
        mode: 'auto',
        humanOrder: 'seeded',
        botPlacement: 'byes',
        rngSeed: 's',
      });
      expect(seeded.status, JSON.stringify(seeded.body)).toBe(200);
      const view = (await carl.get(`/bets/tournaments/${id}`)).body;
      const m = view.matches[0] as { matchId: string; entrants: [string, string] };
      const [a, b] = m.entrants;
      const put = (c: Client, pick: string, amount: number) =>
        c.req('PUT', `/bets/tournaments/${id}/${m.matchId}`, { pick, amount });
      expect((await put(admin, a, 600)).status).toBe(200);
      expect((await put(carl, b, 300)).status).toBe(200);
      const proj = (await admin.get(`/tournaments/${id}`)).body.projection;
      const name = (e: string) => proj.entrants[e].displayName as string;
      const log = api.app.get(EventLogService);
      const append = (events: Record<string, unknown>[]) => {
        const r = log.append(
          id,
          log.load(id).length,
          events.map((e) => ({ actor: { kind: 'bridge' }, ...e })),
        );
        if (!r.accepted) throw new Error(r.reason);
      };
      posts.length = 0;
      append([
        { type: 'checkin.opened', data: { serverProfileId: 'local' } },
        { type: 'tournament.started', data: {} },
        { type: 'match.called', data: { matchId: m.matchId, entrants: m.entrants } },
      ]);
      const title = (p: DiscordPost) => p.embeds[0]?.title ?? '';
      const open = posts.find((p) => title(p).startsWith('🎲'))!.embeds[0]!;
      expect(open.description).toContain('Noch mindestens **20 s**');
      expect(open.url).toContain(`/t/${id}/m/${m.matchId}`);
      // The author line says where: the tournament and the round, not the match id.
      expect(open.author?.name).toMatch(/^Bet Cup › Halbfinale [12]$/);
      const checkIn = posts.find((p) => title(p).startsWith('🟢'))!.embeds[0]!;
      expect(checkIn).toMatchObject({ title: '🟢 Check-in läuft', author: { name: 'Bet Cup' } });
      expect(checkIn.fields![1]!.value).toMatch(/^\[Befehl holen →\]\(http.*\/t\/.+\)$/);
      append([{ type: 'match.started', data: { matchId: m.matchId, game: 1 } }]);
      expect(posts.at(-1)!.embeds[0]).toMatchObject({
        title: `🔒 Wetten geschlossen: ${name(a)} vs ${name(b)}`,
        fields: [
          { name: name(a), value: '**1,5x**\n600 N\n-# 1 Wette', inline: true },
          { name: name(b), value: '**3x**\n300 N\n-# 1 Wette', inline: true },
          { name: 'Pool', value: '**900 N**', inline: true },
          { name: 'Größte Wette', value: `**600 N** auf ${name(a)}\n-# Boss`, inline: false },
        ],
      });
      expect(posts.at(-1)!.embeds[0]).toMatchObject({
        author: { name: open.author!.name },
        description: '67 % ▰▰▰▰▰▰▰▰▱▱▱▱ 33 %',
        color: M.COLOR.grey,
      });
      append([{ type: 'match.started', data: { matchId: m.matchId, game: 2 } }]);
      expect(posts.filter((p) => title(p).startsWith('🔒'))).toHaveLength(1); // only the first game
      append([
        {
          type: 'match.gameFinished',
          data: {
            matchId: m.matchId,
            game: 1,
            map: 'DM-Deck16][',
            scores: { [a]: 5, [b]: 20 },
            winnerId: b,
            endReason: 'fragLimit',
          },
        },
        {
          type: 'match.result',
          data: {
            result: { matchId: m.matchId, entrants: m.entrants, winnerId: b, outcome: 'played' },
          },
        },
      ]);
      const result = posts.find((p) => p.embeds[0]?.fields?.some((f) => f.name === '💰 Wetten'))!;
      expect(result.embeds[0]!.fields!.find((f) => f.name === '💰 Wetten')!.value).toBe(
        `**Überraschung!**\n**+600 N**\n1 Wette auf ${name(b)}\n-# Größter Gewinn: Carl +600 N (3x)`,
      );
      expect(result.embeds[0]!.title).toBe(`⚔️ ${name(b)} schlägt ${name(a)}`);
      // What the result means for both, a field each: the next round, the place of the loser.
      expect(result.embeds[0]!.fields!.slice(0, 2)).toEqual([
        { name: name(b), value: 'weiter\n**Finale**', inline: true },
        { name: name(a), value: 'ausgeschieden\n**Platz 3**', inline: true },
      ]);
      expect(result.embeds[0]!.author?.name).toBe(open.author!.name);
      const svc = api.app.get(BetsService);
      const names = { entrant: name, bettor: svc.bettorNames() };
      expect(M.betsTournament('de', svc.discordTournament(id)!, names)).toBe(
        '📊 Wetten: größter Gewinner Carl +600 N · größter Verlierer Boss −600 N',
      );

      // Switched off in the season's betting settings: nothing about bets.
      expect((await admin.req('PUT', '/settings/betting', { discord: false })).status).toBe(200);
      expect(svc.discordMatch(id, m.matchId)).toBeNull();
      expect(svc.discordTournament(id)).toBeNull();
    } finally {
      await api.close();
    }
  });
});

describe('bet texts', () => {
  const names: M.BetNames = { entrant: (e) => e.toUpperCase(), bettor: (k) => k };
  it('formats Neuro, odds and refunds in both languages', () => {
    const s = {
      entrants: ['a', 'b'] as [string, string],
      bettors: 2,
      total: 1240,
      sides: {
        a: { amount: 1000, bettors: 1, odds: 1.24 },
        b: { amount: 240, bettors: 1, odds: null },
      },
      biggest: null,
      outcome: { kind: 'refunded' as const, reason: 'oneSided' as const },
    };
    expect(M.betsClosed('en', s, names)).toBe(
      '🔒 Bets closed: **A** vs **B** – pool 1,240 N · A 1.24x (1 bet) / B – (1 bet)',
    );
    expect(M.betsPayout('de', s, names)).toBe(
      '↩️ Wetten zurückgezahlt (nur auf eine Seite gewettet)',
    );
    expect(M.neuro('de', 12345)).toBe('12.345 N');
    expect(
      M.betsTournament('en', { top: null, flop: null, versus: { humans: 210, bots: -215 } }, names),
    ).toBe('📊 Bets: man vs. machine: players +210 N / bots −215 N');
  });
});

describe('challenge texts (decision 339)', () => {
  const info: M.ChallengeInfo = {
    from: 'Nexus',
    to: 'Iron_Wolves',
    mode: 'dm',
    teamSize: 3,
    bestOf: 3,
    map: null,
    hardness: 'normal',
    stake: 0,
    pot: 0,
    prize: 0,
    at: '2026-11-27T19:15:00.000Z',
    expiresAt: '2026-11-27T18:15:00.000Z',
    link: 'https://x/udt/challenges',
  };

  it('writes the direct messages in English, names escaped, friendlies without stakes', () => {
    const t = Math.floor(Date.parse(info.at) / 1000);
    expect(M.dmChallenge('en', info, 'new')).toBe(
      `⚔️ **Nexus** challenges your team\n> **3v3 deathmatch**\n> Best of 3\n> map vote\n> friendly\n> Start <t:${t}:f>\n\nAnswer by <t:${t - 3600}:R>\n[Open the challenge](<https://x/udt/challenges>)`,
    );
    expect(M.dmChallengeAnswer('en', info, true)).toBe(
      `✅ **Iron\\_Wolves** accepts your challenge\n> Start <t:${t}:f>\n\n[Open the challenge](<https://x/udt/challenges>)`,
    );
    expect(M.dmChallengeExpired('en', { ...info, to: null })).toContain('to **everybody**');
    expect(M.dmChallengeVoid('en', 'Nexus', 'strange')).toContain('> Reason: aborted');
  });

  it('shows the Monster Hunt showcase, a race result and an upset', () => {
    const mh = { ...info, mode: 'mh' as const, map: 'MH-Lonely', hardness: 'nightmare' as const };
    const show = M.challengeEmbed(
      'en',
      { ...mh, stake: 500, pot: 1000, prize: 1000 },
      {
        record: null,
        bonus: 310,
      },
    ).embeds![0]!;
    expect(show.title).toBe('👹 Monster Hunt showcase: Nexus vs Iron\\_Wolves');
    expect(show.author?.name).toBe('Dream Team › Challenge');
    expect(show.fields!.map((f) => f.name)).toEqual([
      'Map',
      'Difficulty',
      'Start',
      'Stake',
      'Winner gets',
      'Record bonus',
      'Season record',
    ]);
    expect(show.fields![5]!.value).toBe('310 N');
    expect(show.fields![6]!.value).toBe('none yet\n-# the first run sets it');
    const race = M.challengeResultEmbed(
      'en',
      mh,
      {
        winner: 'Nexus',
        loser: 'Iron',
        forfeit: false,
        upset: false,
        games: [{ w: 590_000, l: 612_300, map: 'MH-Lonely' }],
      },
      'https://x/t/1',
    ).embeds![0]!;
    expect(race.title).toBe('🏁 Nexus wins the race against Iron');
    expect(race.description).toBe('## 9:50.0 / 10:12.3\n-# MH-Lonely');
    const upset = M.challengeResultEmbed(
      'en',
      { ...info, stake: 100, pot: 200, prize: 190 },
      {
        winner: 'Iron',
        loser: 'Nexus',
        forfeit: false,
        upset: true,
        games: [
          { w: 20, l: 12, map: 'DM-Deck16][' },
          { w: 9, l: 20, map: 'DM-Morpheus' },
          { w: 20, l: 18, map: 'DM-Deck16][' },
        ],
      },
      'https://x/t/1',
    ).embeds![0]!;
    expect(upset.title).toBe('💥 Upset! Iron beats Nexus');
    expect(upset.description).toBe(
      '## 2 : 1\n`1` **20** : 12  *DM-Deck16][*\n`2` 9 : **20**  *DM-Morpheus*\n`3` **20** : 18  *DM-Deck16][*',
    );
    expect(upset.fields!.at(-1)).toMatchObject({ name: 'Prize', value: '**190 N** → Iron' });
  });
});
