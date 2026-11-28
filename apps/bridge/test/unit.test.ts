import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { computeBracket, createRng } from '@tourney/bracket';
import { encodeModLine, MAX_LINE_BYTES, projectTournament } from '@tourney/protocol';
import { parseRules } from '@tourney/adapter-ut99';
import { FakeClock } from '../src/clock.js';
import { LocalEventStore } from '../src/event-store.js';
import { memoryLogger } from '../src/log.js';
import { ModServer } from '../src/mod-server.js';
import { bracketLines, standingsLines } from '../src/snapshot.js';
import { bootstrapFromFile } from '../src/bootstrap.js';
import { tournamentFile } from './harness.js';

describe('FakeClock', () => {
  it('fires timers in order, including ones scheduled while advancing', () => {
    const c = new FakeClock(0);
    const out: string[] = [];
    c.setTimeout(() => {
      out.push('a');
      c.setTimeout(() => out.push('c'), 5);
    }, 10);
    c.setTimeout(() => out.push('b'), 12);
    const h = c.setTimeout(() => out.push('never'), 11);
    c.clearTimeout(h);
    c.advance(20);
    expect(out).toEqual(['a', 'b', 'c']);
    expect(c.now()).toBe(20);
  });
});

describe('ModServer', () => {
  const connect = (port: number) =>
    new Promise<net.Socket>((resolve) => {
      const s = net.connect(port, '127.0.0.1', () => resolve(s));
    });

  it('rejects a wrong shared key and accepts the right one', async () => {
    const log = memoryLogger();
    const server = new ModServer({ host: '127.0.0.1', port: 0, sharedKey: 'secret-key', log });
    await server.listen();
    const port = server.address!.port;
    const hello = (key: string) =>
      encodeModLine({ t: 'hello', key, pv: 1, mv: 't', eng: 469, lvl: 'DM-Deck16][', gm: false });

    const bad = await connect(port);
    const closed = new Promise((r) => bad.on('close', r));
    bad.write(hello('wrong'));
    await closed;
    expect(server.connected).toBe(false);

    const good = await connect(port);
    const gotHello = new Promise((r) => server.once('hello', r));
    good.write(hello('secret-key'));
    await gotHello;
    expect(server.connected).toBe(true);
    const gotMsg = new Promise((r) => server.once('message', r));
    good.write('garbage\n' + encodeModLine({ t: 'ready', pid: 2 }));
    expect(await gotMsg).toEqual({ t: 'ready', pid: 2 });
    expect(log.lines.some((l) => l.includes('bad line'))).toBe(true);
    good.destroy();
    await server.close();
  });
});

describe('snapshot lines', () => {
  it('a 32 player double elimination bracket with long unicode names fits the line limit', async () => {
    const store = new LocalEventStore(new FakeClock());
    const many = Array.from({ length: 32 }, (_, i) => ({
      userId: `u${i}`,
      displayName: `Ünïcødé Spieler Nummer ${i} mit sehr langem Namen`.slice(0, 32),
      token: `token-${i}-xxxx`,
    }));
    const file = tournamentFile({ players: many }, { size: 32, format: 'double' });
    await bootstrapFromFile(store, file);
    const proj = projectTournament(await store.load(file.tournamentId));
    // Play some random results so scores and winners are filled in.
    const rng = createRng(1);
    let state = proj.bracket!;
    for (let i = 0; i < 40; i++) {
      const m = state.matches.find((x) => x.status === 'ready');
      if (!m) break;
      const [a, b] = m.entrants as [string, string];
      proj.results.push({
        matchId: m.id,
        entrants: [a, b],
        winnerId: rng() < 0.5 ? a : b,
        outcome: 'played',
      });
      state = computeBracket(state.definition, proj.results);
    }
    proj.bracket = state;
    const lines = [...bracketLines(proj, 'W1-1', 1), ...standingsLines(proj, 1)];
    expect(lines).toHaveLength(1 + 63 + 1 + 32);
    for (const l of lines) expect(encodeModLine(l).length).toBeLessThanOrEqual(MAX_LINE_BYTES);
  });

  it('brings the first bot of a bot team onto the server in a game without teams', async () => {
    const { matchLines } = await import('../src/snapshot.js');
    const store = new LocalEventStore(new FakeClock());
    const file = tournamentFile();
    await bootstrapFromFile(store, file);
    const proj = projectTournament(await store.load(file.tournamentId));
    const [a, b] = Object.keys(proj.entrants) as [string, string];
    // a 1v1 challenge locked before decision 346: both sides teams of one bot
    for (const [id, name] of [
      [a, 'NX-Xan'],
      [b, 'IR-Loque'],
    ] as const)
      proj.entrants[id] = {
        id,
        kind: 'team',
        displayName: name,
        tag: name.slice(0, 2),
        members: [],
        bots: [{ name, skill: 5 }],
      };
    const rules = parseRules({ mapPool: ['DM-Deck16]['] });
    const lines = matchLines(proj, rules, 'W1-1', 1, [a, b]);
    expect(lines.flatMap((l) => (l.t === 'bot' ? [[l.s, l.name]] : []))).toEqual([
      ['a', 'NX-Xan'],
      ['b', 'IR-Loque'],
    ]);
  });
});

describe('website bot lines', () => {
  it('sends look, play style and personality before the bot, nothing for ini bots', async () => {
    const { botConfigLines } = await import('../src/snapshot.js');
    const { encodeModLine } = await import('@tourney/protocol');
    expect(botConfigLines({ name: 'Loque', skill: 5 })).toEqual([]);
    const spec = {
      id: 'bAbc',
      name: '[TC]Loque',
      skill: 6,
      skin: 'CommandoSkins.cmdo',
      face: 'CommandoSkins.Blake',
      traits: {
        accuracy: 0.55,
        combatStyle: -1,
        camping: 0.3,
        jumpy: true,
        voice: 'BotPack.VoiceMaleOne',
      },
    };
    const personas = new Map([
      [
        '[tc]loque',
        {
          name: '[TC]Loque',
          talk: 40,
          lines: [
            { kind: 'kill' as const, text: 'Too easy, {victim}!' },
            { kind: 'rivalDeath' as const, text: 'Not you again, {killer}...' },
            { kind: 'betWon' as const, text: '{amount} Neuro on {pick}. Easy money.' },
          ],
          rivals: [{ name: 'Mario', level: 'nemesis' as const }],
          bet: { won: true, amount: 240, pick: 'Xan' },
        },
      ],
    ]);
    const lines = botConfigLines(spec, personas);
    expect(lines).toEqual([
      {
        t: 'bcfg',
        name: '[TC]Loque',
        skn: 'CommandoSkins.cmdo',
        fac: 'CommandoSkins.Blake',
        vc: 'BotPack.VoiceMaleOne',
      },
      {
        t: 'btr',
        name: '[TC]Loque',
        fw: '',
        acc: 55,
        alt: 0,
        cs: -100,
        cmp: 30,
        str: 0,
        jmp: true,
      },
      { t: 'bpers', name: '[TC]Loque', tk: 40 },
      { t: 'bbet', name: '[TC]Loque', w: true, amt: 240, pk: 'Xan' },
      { t: 'bsay', name: '[TC]Loque', k: 'kill', x: 'Too easy, {victim}!' },
      { t: 'bsay', name: '[TC]Loque', k: 'rdeath', x: 'Not you again, {killer}...' },
      { t: 'bsay', name: '[TC]Loque', k: 'bwon', x: '{amount} Neuro on {pick}. Easy money.' },
      { t: 'brv', name: '[TC]Loque', r: 'Mario', lv: 2 },
    ]);
    for (const l of lines) expect(() => encodeModLine(l)).not.toThrow();
  });

  it('sends the Dream Team game traits after the play style (mod 0.9.0)', async () => {
    const { botConfigLines } = await import('../src/snapshot.js');
    const { encodeModLine } = await import('@tourney/protocol');
    const lines = botConfigLines({
      id: 'bX',
      name: '[NX]Mira',
      skill: 4,
      gameTraits: ['px', 'vp'],
    });
    expect(lines.map((l) => l.t)).toEqual(['bcfg', 'btr', 'btrt']);
    expect(lines[2]).toEqual({ t: 'btrt', name: '[NX]Mira', c: 'px,vp' });
    for (const l of lines) expect(() => encodeModLine(l)).not.toThrow();
  });

  it('sends the prestige points after the game traits (mod 0.20.0)', async () => {
    const { botConfigLines } = await import('../src/snapshot.js');
    const { encodeModLine } = await import('@tourney/protocol');
    const lines = botConfigLines({
      id: 'bP',
      name: '[NX]Vex',
      skill: 7,
      gameTraits: ['ee'],
      prestige: '210010000',
    });
    expect(lines.map((l) => l.t)).toEqual(['bcfg', 'btr', 'btrt', 'bprs']);
    expect(lines[3]).toEqual({ t: 'bprs', name: '[NX]Vex', p: '210010000' });
    for (const l of lines) expect(() => encodeModLine(l)).not.toThrow();
    // An AI club's bot of the league (no library id, its own values and traits): lines too.
    const club = botConfigLines({
      name: '[AI]Rook',
      skill: 5,
      traits: { accuracy: 0.4 },
      gameTraits: ['tf'],
      prestige: '100000000',
    });
    expect(club.map((l) => l.t)).toEqual(['bcfg', 'btr', 'btrt', 'bprs']);
    expect(botConfigLines({ name: 'Loque', skill: 5 })).toEqual([]);
    // Without points (or all zero) no line.
    const none = botConfigLines({ id: 'bQ', name: '[NX]Ash', skill: 7, prestige: '000000000' });
    expect(none.map((l) => l.t)).toEqual(['bcfg', 'btr']);
  });

  it("sends a library bot's signature after the prestige (mod 0.21.0)", async () => {
    const { botConfigLines } = await import('../src/snapshot.js');
    const { encodeModLine } = await import('@tourney/protocol');
    const lines = botConfigLines({
      id: 'bS',
      name: '[NX]Loque',
      skill: 6,
      prestige: '200000000',
      signature: { s: 'w2', w: 'ShockRifle' },
    });
    expect(lines.map((l) => l.t)).toEqual(['bcfg', 'btr', 'bprs', 'bsig']);
    expect(lines[3]).toEqual({ t: 'bsig', name: '[NX]Loque', s: 'w2', w: 'ShockRifle' });
    for (const l of lines) expect(() => encodeModLine(l)).not.toThrow();
    const home = botConfigLines({
      name: 'Ash',
      skill: 5,
      signature: { s: 'h1', m: 'DM-Deck16][' },
    });
    expect(home.map((l) => l.t)).toEqual(['bcfg', 'btr', 'bsig']);
    expect(() => encodeModLine(home[2]!)).not.toThrow();
  });

  it('sends the Monster Hunt focus with the game traits, also without traits (mod 0.17.0)', async () => {
    const { botConfigLines } = await import('../src/snapshot.js');
    const { encodeModLine } = await import('@tourney/protocol');
    const runner = botConfigLines({ id: 'bY', name: '[NX]Rex', skill: 4, mhFocus: 2 });
    expect(runner.at(-1)).toEqual({ t: 'btrt', name: '[NX]Rex', c: '', mf: 2 });
    const both = botConfigLines({
      id: 'bZ',
      name: '[NX]Ivy',
      skill: 4,
      gameTraits: ['aa'],
      mhFocus: -2,
    });
    expect(both.at(-1)).toEqual({ t: 'btrt', name: '[NX]Ivy', c: 'aa', mf: -2 });
    for (const l of [...runner, ...both]) expect(() => encodeModLine(l)).not.toThrow();
    expect(botConfigLines({ id: 'bW', name: 'Plain', skill: 4 }).map((l) => l.t)).toEqual([
      'bcfg',
      'btr',
    ]);
  });

  it("sends the players' dedications (Neuro shop), empty lines left out", async () => {
    const { dedicationLines } = await import('../src/snapshot.js');
    const { encodeModLine } = await import('@tourney/protocol');
    const lines = dedicationLines([
      { name: 'Mario', kill: 'Too slow, {victim}!', death: '' },
      { name: 'Anna', kill: '', death: 'Fine, {killer}.' },
    ]);
    expect(lines).toEqual([
      { t: 'ded', to: 'Mario', k: 'kill', x: 'Too slow, {victim}!' },
      { t: 'ded', to: 'Anna', k: 'death', x: 'Fine, {killer}.' },
    ]);
    for (const l of lines) expect(() => encodeModLine(l)).not.toThrow();
    expect(dedicationLines(undefined)).toEqual([]);
  });
});
