import net from 'node:net';
import { createRng, shuffle, type Rng } from '@tourney/bracket';
import {
  decodeBridgeToMod,
  encodeModLine,
  LineSplitter,
  MOD_PROTOCOL_VERSION,
  type BridgeToMod,
  type ModToBridge,
} from '@tourney/protocol';
import type { Clock, TimerHandle } from '../clock.js';
import type { Logger } from '../log.js';

/**
 * Simulates a UT99 server running the tournament mod, including the human players on it.
 * It speaks the real line protocol over TCP, so it exercises the bridge exactly like the mod.
 */

export interface SimPlayer {
  token: string;
  name: string;
}

export interface SimBehaviour {
  /** Players (tokens) that never connect. */
  absent: string[];
  /** Players that connect but never ready up. */
  neverReady: string[];
  /** One player that disconnects during its next live game; optionally returns after ms. */
  dropDuringLive?: { token: string; returnAfterMs?: number; times?: number };
  readyDelayMs: number;
  voteDelayMs: number;
  /** Players that skip voting (their ballot is filled randomly by the bridge). */
  noVote: string[];
  gameDurationMs: number;
  levelLoadMs: number;
  scoreIntervalMs: number;
  /** Chance that side a wins a game. */
  winChanceA: number;
  /** Team games: players who type !start during the ready check (after captainStartAfterMs). */
  captains: string[];
  captainStartAfterMs: number;
  /**
   * Monster Hunt: results of the runs in the order they are played (time, deaths, exit reached,
   * monster points). Runs beyond the list take gameDurationMs, 0-3 deaths and reach the exit.
   */
  runs: { ms?: number; deaths?: number; done?: boolean; pts?: number }[];
  /**
   * Live map (mod 0.29.0, decision 381): players take hits (`d`) for 4 s and are dead for 3 s,
   * every 18 s (shifted per player); else they never die there.
   */
  spectateDeaths?: boolean;
}

export interface SimOptions {
  host: string;
  port: number;
  sharedKey: string;
  players: SimPlayer[];
  clock: Clock;
  log?: Logger;
  startLevel?: string;
  seed?: string;
  behaviour?: Partial<SimBehaviour>;
}

const DEFAULT_BEHAVIOUR: SimBehaviour = {
  absent: [],
  neverReady: [],
  readyDelayMs: 1_000,
  voteDelayMs: 500,
  noVote: [],
  gameDurationMs: 30_000,
  levelLoadMs: 1_000,
  scoreIntervalMs: 5_000,
  winChanceA: 0.5,
  captains: [],
  captainStartAfterMs: 61_000,
  runs: [],
};

interface Joined {
  pid: number;
  token: string;
  role: 'a' | 'b' | 's';
}

/** Weapons the simulated players take turns with (live map, mod 0.27.0). */
const INSTANT = ['s', 'n', 'm', 'e'];
const PROJECTILE = ['r', 'f', 'g', 'p', 'd', 'b', 'k', 'x'];

/**
 * Items of the demo arena (mod 0.30.0, decision 388): location, respawn seconds and when in a
 * cycle of 60 s it is taken.
 */
const ARENA_ITEMS: [number, number, number, number, number][] = [
  [0, 0, -280, 40, 5],
  [1500, 0, 424, 30, 12],
  [-3200, 600, 40, 25, 20],
  [0, 1500, 424, 20, 8],
  [-1500, 0, 40, 15, 30],
  [700, 0, 40, 12, 3],
];

export class ModSimulator {
  readonly b: SimBehaviour;
  private socket?: net.Socket;
  private level: string;
  private inGame = false;
  private paused = false;
  private nextPid = 1;
  private acl = new Map<string, { name: string; r: 'a' | 'b' | 's' }>();
  private joined = new Map<string, Joined>();
  private voteOptions: string[] = [];
  private match?: { mid: string; g: number; ts: number; ffa?: boolean; fl?: number };
  /** Mod 0.31.0: the level runs last man standing (the travel's game class). */
  private lms = false;
  /** Free for all: kills and deaths per side, the place of a side that is out (mod 0.31.0). */
  private ffaStats = new Map<string, { k: number; d: number; out: number }>();
  /** Monster Hunt: the run on this level (from the race line). */
  private race?: { rs: 'a' | 'b'; n: number };
  private runsPlayed = 0;
  private phase = 'lobby';
  private inSync = false;
  private gameTimers: TimerHandle[] = [];
  private endTimer?: { handle: TimerHandle; due: number };
  private endRemaining?: number;
  private dropped = new Set<string>();
  private rng: Rng;
  private stopped = false;
  /** Bots of the current match (from the `bot` lines), for the statistics lines. */
  private matchBots: { name: string; s: string }[] = [];
  /** Live data ticks of the game (run) on this level (mod 0.16.0 lines). */
  private liveTicks = 0;
  /** Live map (decision 341): samples per second the bridge asked for (`spec`), 0 = off. */
  private specHz = 0;
  private specSeen = false;
  private posTimer?: TimerHandle;
  /** Position lines sent so far (tests look at them). */
  posSent = 0;
  /** The demo items' state as last sent (mod 0.30.0): seconds until back, 0 there. */
  private itemsSent = new Map<number, boolean>();
  private itemsOf = '';
  private itemTick = 0;
  /** Statistics lines sent so far (tests look at them). */
  readonly statsSent: ModToBridge[] = [];
  /** Every line received from the bridge (tests inspect it). */
  readonly received: BridgeToMod[] = [];
  readonly receivedAt: number[] = [];
  /** Travels performed, in order. */
  readonly travels: string[] = [];
  /** Team games: bots that joined running games as stand-ins, and those that left again. */
  readonly botsAdded: string[] = [];
  readonly botsRemoved: string[] = [];

  constructor(private readonly o: SimOptions) {
    this.b = { ...DEFAULT_BEHAVIOUR, ...o.behaviour };
    this.level = o.startLevel ?? 'DM-Lobby';
    this.rng = createRng(o.seed ?? 'sim');
  }

  start(): void {
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.clearGame();
    this.socket?.destroy();
  }

  get currentLevel(): string {
    return this.level;
  }

  private log(msg: string): void {
    this.o.log?.debug(`[sim] ${msg}`);
  }

  private connect(): void {
    if (this.stopped) return;
    const socket = net.connect(this.o.port, this.o.host);
    const splitter = new LineSplitter();
    this.socket = socket;
    socket.setEncoding('latin1');
    socket.setNoDelay(true); // small lines must not wait for Nagle
    socket.on('connect', () => {
      this.joined.clear();
      const beat = () => {
        if (this.socket !== socket || socket.destroyed) return;
        this.send({ t: 'hb', up: 0 });
        this.later(5_000, beat);
      };
      this.later(5_000, beat);
      this.send({
        t: 'hello',
        key: this.o.sharedKey,
        pv: MOD_PROTOCOL_VERSION,
        mv: 'sim',
        eng: 469,
        lvl: this.level,
        gm: this.inGame,
      });
    });
    socket.on('data', (chunk: string) => {
      for (const line of splitter.push(chunk)) {
        try {
          this.handle(decodeBridgeToMod(line));
        } catch (e) {
          this.o.log?.warn(`[sim] bad line from bridge: ${(e as Error).message}`);
        }
      }
    });
    socket.on('error', (e) => this.log(`socket error ${e.message}`));
    socket.on('close', () => {
      if (this.socket === socket) this.socket = undefined;
    });
  }

  private send(msg: ModToBridge): void {
    this.socket?.write(encodeModLine(msg), 'latin1');
  }

  private later(ms: number, fn: () => void): TimerHandle {
    return this.o.clock.setTimeout(() => {
      if (!this.stopped) fn();
    }, ms);
  }

  private handle(msg: BridgeToMod): void {
    this.received.push(msg);
    this.receivedAt.push(this.o.clock.now());
    switch (msg.t) {
      case 'acl':
        this.acl.clear();
        return;
      case 'acle':
      case 'acladd': {
        this.acl.set(msg.tk, { name: msg.name, r: msg.r });
        const j = this.joined.get(msg.tk);
        if (j) j.role = msg.r;
        return;
      }
      case 'acldel':
        this.acl.delete(msg.tk);
        return;
      case 'match':
        this.match = {
          mid: msg.mid,
          g: msg.g,
          ts: msg.ts,
          ...(msg.ffa ? { ffa: true, fl: msg.fl } : {}),
        };
        this.race = undefined;
        this.matchBots = [];
        this.ffaStats.clear();
        return;
      case 'bot':
        this.matchBots.push({ name: msg.name, s: msg.s });
        return;
      case 'race':
        this.race = { rs: msg.rs, n: msg.n };
        return;
      case 'botadd':
        this.botsAdded.push(msg.name);
        return;
      case 'botdel':
        this.botsRemoved.push(msg.name);
        return;
      case 'spec':
        this.specSeen = true;
        this.specHz = msg.hz;
        return;
      case 'sync':
        this.inSync = msg.st === 'begin';
        if (msg.st === 'begin') this.specSeen = false;
        // a snapshot without the line turns the live map off (as the mod does)
        if (msg.st === 'end' && !this.specSeen) this.specHz = 0;
        if (msg.st === 'end') {
          this.joinPlayers();
          this.onPhase();
        }
        return;
      case 'vopen':
        this.voteOptions = [];
        return;
      case 'vmap':
        this.voteOptions.push(msg.map);
        return;
      case 'phase':
        this.phase = msg.p;
        if (!this.inSync) this.onPhase();
        return;
      case 'travel':
        this.travels.push(msg.map);
        this.lms = !!msg.gc?.endsWith('.TournamentLMS');
        this.clearGame();
        this.inGame = false;
        this.level = msg.map;
        this.socket?.destroy();
        this.socket = undefined;
        this.later(this.b.levelLoadMs, () => this.connect());
        return;
      case 'cd':
        this.later(msg.sec * 1000, () => this.startGame());
        return;
      case 'pause':
        this.setPaused(msg.on);
        return;
      case 'abort':
        this.clearGame();
        this.inGame = false;
        return;
      default:
        return;
    }
  }

  /** Players react to a phase like humans would: ready up, vote. */
  private onPhase(): void {
    if (this.phase === 'ready') this.scheduleReady();
    if (this.phase === 'vote') this.scheduleVotes();
  }

  private joinPlayers(): void {
    for (const p of this.o.players) {
      if (this.b.absent.includes(p.token) || this.dropped.has(p.token)) continue;
      const entry = this.acl.get(p.token);
      if (!entry) continue;
      const existing = this.joined.get(p.token);
      if (existing) {
        existing.role = entry.r;
        continue;
      }
      this.join(p, entry.r);
    }
  }

  private join(p: SimPlayer, role: 'a' | 'b' | 's'): void {
    const j: Joined = { pid: this.nextPid++, token: p.token, role };
    this.joined.set(p.token, j);
    this.send({ t: 'join', pid: j.pid, tk: p.token, name: p.name, role });
  }

  /** Kill feed (mod 0.7.3): a frag of a random player of `side` against the other side. */
  private sendKill(m: { mid: string; g: number }, side: 'a' | 'b'): void {
    const names = (s: 'a' | 'b') => [
      ...this.matchPlayers()
        .filter((j) => (j.role === 'b' ? 'b' : 'a') === s)
        .map((j) => this.o.players.find((p) => p.token === j.token)?.name ?? j.token),
      ...this.matchBots.filter((b) => b.s === s).map((b) => b.name),
    ];
    const other = side === 'a' ? 'b' : 'a';
    const k = names(side);
    const v = names(other);
    if (!k.length || !v.length) return;
    const pick = (l: string[]) => l[Math.floor(this.rng() * l.length)]!;
    const weapons = ['Shock Rifle', 'Flak Cannon', 'Rocket Launcher', 'Sniper Rifle', 'Minigun'];
    const w = pick(weapons);
    this.send({
      t: 'kf',
      mid: m.mid,
      g: m.g,
      k: pick(k),
      ks: side === 'a' ? 0 : 1,
      v: pick(v),
      vs: other === 'a' ? 0 : 1,
      w,
      f: w === 'Sniper Rifle' && this.rng() < 0.5 ? 1 : 0,
      sp: 0,
      mk: 0,
      kh: 1 + Math.floor(this.rng() * 100),
      kd: Math.floor(this.rng() * 2000),
    });
  }

  /** Who plays the game (run): match players and the match's bots, a race: the running side. */
  private gamePlayers(
    runSide: 'a' | 'b' | undefined,
  ): { tk: string; bn: string; nm: string; s: string }[] {
    const who: { tk: string; bn: string; nm: string; s: string }[] = [];
    for (const j of this.matchPlayers()) {
      const s = j.role === 'b' ? 'b' : 'a';
      const nm = this.o.players.find((p) => p.token === j.token)?.name ?? j.token;
      if (!runSide || s === runSide) who.push({ tk: j.token, bn: '', nm, s });
    }
    for (const b of this.matchBots)
      if (!runSide || b.s === runSide) who.push({ tk: '', bn: b.name, nm: b.name, s: b.s });
    return who;
  }

  /**
   * Live data like mod 0.16.0 sends it each score interval: the roster first, then state and
   * counters of everybody; the first player takes the damage amplifier, bots report a state; a
   * race: a monster kill by the first hunter.
   */
  private sendLive(m: { mid: string; g: number }, n: number, runSide: 'a' | 'b' | undefined): void {
    const tick = ++this.liveTicks;
    const who = this.gamePlayers(runSide);
    who.forEach((p, i) => {
      const base = { mid: m.mid, g: m.g, n, i };
      if (tick === 1)
        this.send({ t: 'lr', ...base, nm: p.nm, sd: sideNo(p.s), b: !p.tk, tk: p.tk });
      if (tick === 1 && i === 0) this.send({ t: 'pk', ...base, it: 'amp' });
      this.send({
        t: 'st',
        ...base,
        al: !this.ffaStats.get(p.s)?.out,
        h: 40 + Math.floor(this.rng() * 60),
        a: i === 0 ? 150 : 0,
        w: 'Shock Rifle',
        pu: i === 0 && tick < 3 ? 1 : 0,
        ut: i === 0 && tick < 3 ? 30 - tick * 3 : 0,
        // mod 0.28.0: ammo of the weapon held
        am: Math.max(0, 50 - ((tick * 7 + i * 3) % 50)),
      });
      // mod 0.28.0: the bots' vulture episode begins (its `tv` line comes with the statistics)
      if (!p.tk && tick === 2) this.send({ t: 'ts', ...base, c: 'aa', s: 10 });
      const fs = this.ffaStats.get(p.s);
      this.send({
        t: 'sx',
        ...base,
        k: fs ? fs.k : tick + i,
        d: fs ? fs.d : tick,
        su: 0,
        dd: tick * 100 + i,
        dt: tick * 90,
        pg: p.tk ? 40 : 0,
        pl: 0,
      });
      if (!p.tk)
        this.send({
          t: 'bt',
          ...base,
          s: tick % 2 ? 'atk' : 'item',
          tg: tick % 2 ? who[0]!.nm : 'Shield Belt',
        });
    });
    if (runSide && who[0])
      this.send({
        t: 'kf',
        mid: m.mid,
        g: m.g,
        k: who[0].nm,
        ks: runSide === 'a' ? 0 : 1,
        v: 'Krall',
        vs: 2,
        w: 'Flak Cannon',
        f: 16,
        sp: 0,
        mk: 0,
        kh: 80,
        kd: 400,
      });
  }

  /**
   * Live map (mod 0.24.0 lines): while the bridge asks for it, everybody of the game (run) whose
   * roster line went out walks a circle in the demo arena (`fakeArena`); a race: a few monsters.
   */
  private schedulePositions(m: { mid: string; g: number }): void {
    const step = () => {
      this.posTimer = undefined;
      if (!this.inGame || this.stopped) return;
      if (this.specHz > 0 && !this.paused && this.liveTicks > 0) this.sendPositions(m);
      this.posTimer = this.later(Math.round(1000 / Math.max(1, this.specHz || 1)), step);
    };
    if (this.posTimer) this.o.clock.clearTimeout(this.posTimer);
    this.posTimer = this.later(250, step);
  }

  /**
   * The demo items (mod 0.30.0): taken once a minute each, back after their respawn time; sent
   * when they change and every 5 s those away, like the mod.
   */
  private sendItems(m: { mid: string; g: number }, n: number, t: number): void {
    if (this.itemsOf !== `${m.mid}/${m.g}/${n}`) {
      this.itemsOf = `${m.mid}/${m.g}/${n}`;
      this.itemsSent.clear();
    }
    const refresh = ++this.itemTick % 20 === 0;
    const out: string[] = [];
    ARENA_ITEMS.forEach(([x, y, z, respawn, takenAt], k) => {
      const since = (((t - takenAt) % 60) + 60) % 60;
      const away = since < respawn;
      if (away === (this.itemsSent.get(k) ?? false) && !(refresh && away)) return;
      this.itemsSent.set(k, away);
      out.push(`${x} ${y} ${z} ${away ? Math.max(1, Math.round((respawn - since) * 10)) : 0}`);
    });
    if (out.length) this.send({ t: 'it', mid: m.mid, g: m.g, n, k: 0, i: out.join(';') });
  }

  private sendPositions(m: { mid: string; g: number }): void {
    const n = this.race?.n ?? 0;
    const who = this.gamePlayers(this.race?.rs);
    const t = this.o.clock.now() / 1000;
    const shots: string[] = [];
    who.forEach((p, i) => {
      // hits, then dead for a while (not sent, like the mod)
      const life = (t + i * 5) % 18;
      if (this.b.spectateDeaths && life >= 15) return;
      const hit =
        this.b.spectateDeaths && life >= 11 ? 4 + ((Math.floor(t * 4) * 7 + i * 13) % 31) : 0;
      const r = 700 + 250 * (i % 4);
      const a = t * (0.4 + 0.05 * i) + i * 1.3;
      const upper = i % 3 === 2; // some run on the balcony
      const x = Math.round((upper ? 1500 : 0) + Math.cos(a) * (upper ? 300 : r));
      const y = Math.round((upper ? 1500 : 0) + Math.sin(a) * (upper ? 300 : r));
      const yaw = Math.round(((((a + Math.PI / 2) / (2 * Math.PI)) * 256) % 256) + 256) % 256;
      const dir = a + Math.PI / 2;
      const firing = i < 2 && Math.floor(t) % 3 === i;
      // weapons (mod 0.27.0: always sent): the first one changes between the instant hit
      // weapons, the second between the projectile weapons, every 6 s
      const slot = Math.floor(t / 6);
      const w = i === 0 ? INSTANT[slot % INSTANT.length]! : PROJECTILE[slot % PROJECTILE.length]!;
      const z = upper ? 424 : 40;
      this.send({
        t: 'pp',
        mid: m.mid,
        g: m.g,
        n,
        i,
        x,
        y,
        z,
        yw: yaw,
        pi: 0,
        vx: Math.round(-Math.sin(a) * 300),
        vy: Math.round(Math.cos(a) * 300),
        vz: 0,
        f: firing ? 4 : 0,
        w,
        // shots (mod 0.25.0): instant hits along the view
        ...(firing && i === 0
          ? {
              hx: Math.round(x + Math.cos(dir) * 900),
              hy: Math.round(y + Math.sin(dir) * 900),
              hz: z,
            }
          : {}),
        ...(hit ? { d: hit } : {}),
        // single shots (mod 0.32.0): a shock or sniper rifle shot about every 0.75 s
        ...(w === 's' || w === 'n' ? { sh: firing && Math.floor(t * 4) % 3 === 0 ? 1 : 0 } : {}),
      });
      if (firing && i === 1) {
        const fly = (t % 1) * 900;
        // flak: a fan of chunks; grenades and gel fly in an arc; the rest straight
        const fan = w === 'f' ? [-0.15, -0.05, 0.05, 0.15] : [0];
        const vz = w === 'g' || w === 'b' ? Math.round(40 - (t % 1) * 80) : 0;
        for (const d of fan) {
          const dd = dir + d;
          shots.push(
            `${w === 'f' && d !== 0 ? 'f' : w} ${i} ${Math.round(x + Math.cos(dd) * fly)} ${Math.round(y + Math.sin(dd) * fly)} ${z} ${Math.round(Math.cos(dd) * 90)} ${Math.round(Math.sin(dd) * 90)} ${vz}`,
          );
        }
      }
      this.posSent++;
    });
    if (shots.length) this.send({ t: 'pj', mid: m.mid, g: m.g, n, k: 0, p: shots.join(';') });
    // the demo arena's lift (mod 0.26.0): up and down every 8 seconds, resting at both ends
    const phase = (t % 8) / 8;
    const up = Math.min(1, Math.max(0, phase < 0.5 ? phase * 4 - 0.5 : (1 - phase) * 4 - 0.5));
    this.send({
      t: 'mv',
      mid: m.mid,
      g: m.g,
      n,
      k: 0,
      m: `ElevatorMover0 0 0 ${Math.round(-330 + up * 320)} 0 0 0`,
    });
    this.sendItems(m, n, t);
    // monster looks (mod 0.27.0): once in a while, before the monsters; the boss is bigger and
    // has its own skin (a look of its own, mod 0.28.1)
    if (this.race && this.posSent % 40 < who.length) {
      this.send({
        t: 'ml',
        mid: m.mid,
        g: m.g,
        n,
        c: 'SkaarjWarrior',
        m: 'UnrealI.Skaarjw',
        s: 'UnrealI.Skins.Skaarjw1',
        d: 100,
      });
      this.send({
        t: 'ml',
        mid: m.mid,
        g: m.g,
        n,
        c: 'SkaarjWarrior',
        m: 'UnrealI.Skaarjw',
        s: 'UnrealI.Skins.Skaarjw3',
        d: 300,
        l: 1,
      });
    }
    if (this.race)
      for (let k = 0; k < 3; k++)
        this.send({
          t: 'mp',
          mid: m.mid,
          g: m.g,
          n,
          id: `SkaarjWarrior${k}`,
          c: 'SkaarjWarrior',
          x: -2800 + k * 200,
          y: Math.round(Math.sin(t + k) * 400),
          z: 40,
          yw: 64,
          b: k === 2,
          h: k === 2 ? 1500 : 200,
          ...(k === 2 ? { l: 1 } : {}),
        });
  }

  private matchPlayers(): Joined[] {
    return [...this.joined.values()].filter((j) => j.role !== 's');
  }

  private scheduleReady(): void {
    for (const j of this.matchPlayers()) {
      if (this.b.captains.includes(j.token)) {
        this.later(this.b.captainStartAfterMs, () => {
          if (this.joined.get(j.token) === j && this.phase === 'ready')
            this.send({ t: 'cmd', pid: j.pid, c: 'start' });
        });
      }
      if (this.b.neverReady.includes(j.token)) continue;
      this.later(this.b.readyDelayMs, () => {
        if (this.joined.get(j.token) === j) this.send({ t: 'ready', pid: j.pid });
      });
    }
  }

  private scheduleVotes(): void {
    for (const j of this.matchPlayers()) {
      if (this.b.noVote.includes(j.token)) continue;
      this.later(this.b.voteDelayMs, () => {
        const picks = shuffle(this.voteOptions, this.rng).slice(0, 3);
        this.send({
          t: 'vote',
          pid: j.pid,
          m1: picks[0] ?? '',
          m2: picks[1] ?? '',
          m3: picks[2] ?? '',
        });
      });
    }
  }

  private startGame(): void {
    const m = this.match;
    if (!m) return;
    this.inGame = true;
    this.liveTicks = 0;
    this.send({ t: 'live', mid: m.mid, g: m.g });
    this.schedulePositions(m);
    if (this.race) return this.startRun(m, this.race);
    if (m.ffa) return this.startFfa(m);
    let sa = 0;
    let sb = 0;
    const tick = () => {
      if (!this.inGame) return;
      if (!this.paused) {
        const da = Math.floor(this.rng() * 3);
        const db = Math.floor(this.rng() * 3);
        sa += da;
        sb += db;
        if (da && sa <= 19) this.sendKill(m, 'a');
        if (db && sb <= 19) this.sendKill(m, 'b');
        this.sendLive(m, 0, undefined);
        this.send({
          t: 'score',
          mid: m.mid,
          g: m.g,
          sa: Math.min(sa, 19),
          sb: Math.min(sb, 19),
          tl: -1,
          ot: false,
        });
      }
      this.gameTimers.push(this.later(this.b.scoreIntervalMs, tick));
    };
    this.gameTimers.push(this.later(this.b.scoreIntervalMs, tick));
    this.armEnd(this.b.gameDurationMs);

    this.scheduleDrop();
  }

  /** Monster Hunt: one team runs the map; progress lines, then the end of the run. */
  private startRun(m: { mid: string; g: number }, race: { rs: 'a' | 'b'; n: number }): void {
    const spec = this.b.runs[this.runsPlayed++] ?? {};
    const ms = spec.ms ?? this.b.gameDurationMs;
    const deaths = spec.deaths ?? Math.floor(this.rng() * 4);
    const pts = spec.pts ?? 100;
    const started = this.o.clock.now();
    const tick = () => {
      if (!this.inGame) return;
      const elapsed = Math.min(ms, this.o.clock.now() - started);
      const d = Math.floor((deaths * elapsed) / ms);
      this.sendLive(m, race.n, race.rs);
      const left = Math.max(0, 40 - this.liveTicks * 3);
      this.send({
        t: 'rp',
        mid: m.mid,
        g: m.g,
        n: race.n,
        ms: elapsed,
        d,
        pts: 0,
        ml: left,
        mt: 40,
        bl: left > 10 ? 1 : 0,
      });
      // Mod 0.17.0: two objectives, the first done halfway through.
      const half = elapsed >= ms / 2;
      for (const [j, st, text] of [
        [0, half ? 2 : 1, 'Open the castle gate'],
        [1, half ? 1 : 0, 'Kill the Titan'],
      ] as const)
        this.send({ t: 'ob', mid: m.mid, g: m.g, n: race.n, j, of: 2, st, m: text });
      this.gameTimers.push(this.later(this.b.scoreIntervalMs, tick));
    };
    this.gameTimers.push(this.later(this.b.scoreIntervalMs, tick));
    const handle = this.later(this.b.gameDurationMs, () => {
      if (!this.inGame) return;
      this.inGame = false;
      this.clearGame();
      this.sendStats(m, race.n, race.rs, Math.round(ms / 1000));
      this.send({
        t: 'runend',
        mid: m.mid,
        g: m.g,
        n: race.n,
        ms,
        d: deaths,
        pts,
        done: spec.done ?? true,
      });
    });
    this.endTimer = { handle, due: this.o.clock.now() + this.b.gameDurationMs };
    this.scheduleDrop();
  }

  /**
   * Mod 0.31.0, free for all (Neuro Brawl): every bot its own side. Each tick a few kills
   * between random bots still in; last man standing: bots run out of lives over the game (a
   * `lo` line with the place), the last one standing ends it early.
   */
  private startFfa(m: { mid: string; g: number; fl?: number }): void {
    this.ffaStats.clear();
    for (const b of this.matchBots) this.ffaStats.set(b.s, { k: 0, d: 0, out: 0 });
    const n = this.matchBots.length;
    const start = this.o.clock.now();
    const tick = () => {
      if (!this.inGame) return;
      if (!this.paused) {
        const inGame = this.matchBots.filter((b) => !this.ffaStats.get(b.s)?.out);
        for (let x = 0; x < Math.max(1, Math.round(inGame.length / 3)); x++) this.ffaKill(m);
        this.sendLive(m, 0, undefined);
        if (this.lms && n > 1) {
          // outs spread over the game (the last one before the time is up)
          const share = (this.o.clock.now() - start) / this.b.gameDurationMs;
          const due = Math.min(n - 1, Math.ceil(share * 1.3 * (n - 1)));
          let out = n - inGame.length;
          for (const b of shuffle(inGame, this.rng)) {
            if (out >= due) break;
            const st = this.ffaStats.get(b.s)!;
            st.out = n - out;
            out++;
            const i = this.matchBots.indexOf(b);
            this.send({ t: 'lo', mid: m.mid, g: m.g, n: 0, i, sd: sideNo(b.s), pl: st.out });
          }
          if (out >= n - 1) {
            this.inGame = false;
            this.clearGame();
            return this.endFfa(m);
          }
        }
      }
      this.gameTimers.push(this.later(this.b.scoreIntervalMs, tick));
    };
    this.gameTimers.push(this.later(this.b.scoreIntervalMs, tick));
    this.armEnd(this.b.gameDurationMs);
  }

  private ffaKill(m: { mid: string; g: number }): void {
    const inGame = this.matchBots.filter((b) => !this.ffaStats.get(b.s)?.out);
    if (inGame.length < 2) return;
    const pick = () => inGame[Math.floor(this.rng() * inGame.length)]!;
    const k = pick();
    let v = pick();
    for (let t = 0; v === k && t < 8; t++) v = pick();
    if (v === k) return;
    this.ffaStats.get(k.s)!.k++;
    this.ffaStats.get(v.s)!.d++;
    this.send({
      t: 'kf',
      mid: m.mid,
      g: m.g,
      k: k.name,
      ks: sideNo(k.s),
      v: v.name,
      vs: sideNo(v.s),
      w: ['Shock Rifle', 'Flak Cannon', 'Rocket Launcher'][Math.floor(this.rng() * 3)]!,
      f: 0,
      sp: 0,
      mk: 0,
      kh: 1 + Math.floor(this.rng() * 100),
      kd: Math.floor(this.rng() * 2000),
    });
  }

  /** The order of a free for all: in by kills (deathmatch) or lives, then out by place. */
  private ffaOrder(): { s: string; score: number }[] {
    const lives = this.match?.fl ?? 0;
    return this.matchBots
      .map((b) => {
        const st = this.ffaStats.get(b.s) ?? { k: 0, d: 0, out: 0 };
        const score = this.lms ? (st.out ? 0 : Math.max(1, lives - st.d)) : st.k;
        return { s: b.s, score, key: st.out ? -st.out : score * 1000 - st.d };
      })
      .sort((a, b) => b.key - a.key)
      .map(({ s, score }) => ({ s, score }));
  }

  private rankLines(m: { mid: string; g: number }): ModToBridge[] {
    const order = this.ffaOrder();
    const out: ModToBridge[] = [];
    for (let k = 0; k * 8 < order.length; k++)
      out.push({
        t: 'rk',
        mid: m.mid,
        g: m.g,
        k,
        n: order.length,
        r: order
          .slice(k * 8, k * 8 + 8)
          .map((o) => `${o.s}:${o.score}`)
          .join(' '),
      });
    return out;
  }

  private endFfa(m: { mid: string; g: number }): void {
    const order = this.ffaOrder();
    this.sendStats(m, 0, undefined, Math.round(this.b.gameDurationMs / 1000));
    this.send({
      t: 'end',
      mid: m.mid,
      g: m.g,
      sa: order[0]?.score ?? 0,
      sb: order[1]?.score ?? 0,
      w: order[0]?.s ?? '0',
      why: this.lms ? 'lms' : 'frag',
    });
  }

  /** Disconnects the configured player during the running game (and brings them back). */
  private scheduleDrop(): void {
    const m = this.match;
    const drop = this.b.dropDuringLive;
    const dropper = drop && this.matchPlayers().find((j) => j.token === drop.token);
    if (!m || !drop || !dropper || this.dropped.has(drop.token)) return;
    this.gameTimers.push(
      this.later(this.b.gameDurationMs / 4, () => {
        if (!this.inGame) return;
        this.dropped.add(drop.token);
        this.joined.delete(drop.token);
        this.send({ t: 'leave', pid: dropper.pid });
        // 1v1: the mod pauses the game; team games go on (the bridge sends a stand-in bot).
        if (m.ts <= 1) {
          this.send({ t: 'lost', mid: m.mid, s: dropper.role === 'a' ? 'a' : 'b' });
          this.setPaused(true);
        }
        if (drop.returnAfterMs === undefined) return;
        this.gameTimers.push(
          this.later(drop.returnAfterMs, () => {
            const p = this.o.players.find((x) => x.token === drop.token);
            this.dropped.delete(drop.token);
            const times = (drop.times ?? 1) - 1;
            this.b.dropDuringLive = times > 0 ? { ...drop, times } : undefined;
            if (p) this.join(p, dropper.role);
            if (times > 0) this.scheduleDrop();
          }),
        );
      }),
    );
  }

  private armEnd(ms: number): void {
    const m = this.match;
    if (!m) return;
    const handle = this.later(ms, () => {
      if (!this.inGame) return;
      this.inGame = false;
      this.clearGame();
      if (m.ffa) return this.endFfa(m);
      const w = this.rng() < this.b.winChanceA ? 'a' : 'b';
      const loserScore = Math.floor(this.rng() * 20);
      this.sendStats(m, 0, undefined, Math.round(this.b.gameDurationMs / 1000));
      this.send({
        t: 'end',
        mid: m.mid,
        g: m.g,
        sa: w === 'a' ? 20 : loserScore,
        sb: w === 'b' ? 20 : loserScore,
        w,
        why: 'frag',
      });
    });
    this.endTimer = { handle, due: this.o.clock.now() + ms };
  }

  /**
   * Player statistics like the mod sends them before `end`/`runend`: the match players (and the
   * match's bots) of both sides, Monster Hunt: of the running side only.
   */
  private sendStats(
    m: { mid: string; g: number },
    n: number,
    runSide: 'a' | 'b' | undefined,
    sec: number,
  ): void {
    const who: { tk: string; bn: string; s: string }[] = [];
    for (const j of this.matchPlayers()) {
      const s = j.role === 'b' ? 'b' : 'a';
      if (!runSide || s === runSide) who.push({ tk: j.token, bn: '', s });
    }
    for (const b of this.matchBots)
      if (!runSide || b.s === runSide) who.push({ tk: '', bn: b.name, s: b.s });
    who.forEach((p, i) => {
      const fs = this.ffaStats.get(p.s);
      const k = fs ? fs.k : Math.floor(this.rng() * 20);
      const lines: ModToBridge[] = [
        {
          t: 'ps',
          mid: m.mid,
          g: m.g,
          n,
          i,
          tk: p.tk,
          bn: p.bn,
          s: p.s,
          k,
          d: fs ? fs.d : Math.floor(this.rng() * 20),
          su: 0,
          tm: 0,
          sec,
        },
        {
          t: 'px',
          mid: m.mid,
          g: m.g,
          n,
          i,
          hs: Math.min(k, 2),
          fb: i === 0,
          bs: Math.min(k, 5),
          sp: k >= 5 ? 1 : 0,
          m2: k >= 2 ? 1 : 0,
          m3: 0,
          m4: 0,
          m5: 0,
          mk: runSide ? 10 + i : 0,
          mp: runSide ? 100 + i : 0,
          dd: 1000 + i,
          dt: 900 + i,
          ua: i === 0 ? 1 : 0,
          ub: 1,
          ur: 0,
          uk: 2,
        },
      ];
      if (k > 0) lines.push({ t: 'pw', mid: m.mid, g: m.g, n, i, w: 'Shock Rifle', c: k });
      if (p.bn) {
        // Mod 0.17.0, trait log: every bot as a vulture with one episode, and a watchdog.
        const id = { mid: m.mid, g: m.g, n, i };
        lines.push(
          { t: 'tv', ...id, c: 'aa', s: 10, d: 6, k: 1, x: 0 },
          { t: 'pt', ...id, c: 'aa', a: 1, s: 6, k: 1, d: 0, v: 0, w: 0 },
          { t: 'pt', ...id, c: 'wd', a: 0, s: sec, k: 0, d: 0, v: 0, w: 0 },
          // Mod 0.19.0: measures and suicides by damage type.
          {
            t: 'pm',
            ...id,
            ws: 12 + i,
            wf: 8,
            wn: 7,
            wq: 42,
            ef: Math.floor(sec / 2),
            ee: 5,
            es: 4,
            r0k: 1,
            r0d: 1,
            r0n: 2,
            r1k: 0,
            r1d: 1,
            r1n: 1,
            r2k: 0,
            r2d: 2,
            r2n: 0,
            it: 3,
            iw: 25,
            iq: 1,
          },
          { t: 'pu', ...id, u: 'Fell', c: 1 },
        );
      }
      for (const l of lines) {
        this.statsSent.push(l);
        this.send(l);
      }
    });
    if (this.match?.ffa && n === 0) for (const l of this.rankLines(m)) this.send(l);
    const end: ModToBridge = { t: 'pse', mid: m.mid, g: m.g, n, c: who.length, sec };
    this.statsSent.push(end);
    this.send(end);
  }

  private setPaused(on: boolean): void {
    if (on === this.paused) return;
    this.paused = on;
    if (on && this.endTimer) {
      this.endRemaining = Math.max(0, this.endTimer.due - this.o.clock.now());
      this.o.clock.clearTimeout(this.endTimer.handle);
      this.endTimer = undefined;
    } else if (!on && this.inGame && this.endRemaining !== undefined) {
      this.armEnd(this.endRemaining);
      this.endRemaining = undefined;
    }
  }

  private clearGame(): void {
    if (this.posTimer) this.o.clock.clearTimeout(this.posTimer);
    this.posTimer = undefined;
    for (const t of this.gameTimers) this.o.clock.clearTimeout(t);
    this.gameTimers = [];
    if (this.endTimer) this.o.clock.clearTimeout(this.endTimer.handle);
    this.endTimer = undefined;
    this.endRemaining = undefined;
    this.paused = false;
  }
}

/** A side on the wire: "a"/"b" are 0 and 1, a free for all numbers them (mod 0.31.0). */
function sideNo(s: string): number {
  if (s === 'a') return 0;
  if (s === 'b') return 1;
  return Math.max(0, Math.min(31, Number(s) || 0));
}
