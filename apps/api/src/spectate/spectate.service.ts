import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { monitorEventLoopDelay, type IntervalHistogram } from 'node:perf_hooks';
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { LevelPreviewSchema, type LiveState, type PosSample } from '@tourney/protocol';
import { AgentConnections } from '../agents/connections.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { notFound } from '../common/http.js';
import { CLOCK, CONFIG, type ApiClock, type ApiConfig } from '../config.js';
import { SettingsService } from '../settings/settings.service.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { TournamentsService } from '../tournaments/tournaments.service.js';
import { MatchDiag, type DiagFile, type SpectateDiagReport } from './spectate-diag.js';

/** A track keeps two samples a second of the players and one of the monsters. */
const TRACK_STEP_SEC = 0.5;
const TRACK_MONSTER_STEP_SEC = 1;
/** A game (run) without samples for this long is over: its track is stored. */
const TRACK_IDLE_MS = 45_000;
/** Asked for a match's tracks: a game without samples this long is over. */
const TRACK_GAME_OVER_MS = 5_000;
/** At most this many samples per track (2 a second: 2 hours). */
const TRACK_MAX = 14_400;
/** Maps kept in memory (packed). */
const LEVELS_IN_MEMORY = 8;
/** A map the server could not read is not asked for again this long. */
const LEVEL_MISS_MS = 10 * 60_000;
/** Games (runs) whose end was logged are remembered this long (late samples are dropped). */
const CLOSED_KEEP_MS = 3 * 3_600_000;
/** Map and server of stored tracks kept in memory (the replay asks for each texture). */
const TRACK_META_MAX = 512;

type Listener = (sample: PosSample) => void;
/** A server and its profile (the map is read from that installation). */
type Server = { agentId: string; profileId: string };

interface Track {
  tournamentId: string;
  matchId: string;
  game: number;
  run: number;
  map?: string;
  agentId: string;
  lastAt: number;
  lastSec: number;
  lastMonSec: number;
  players: Record<number, { name: string; side: string | null; bot: boolean }>;
  /** [sec, i, x, y, z, yaw, i, x, …] */
  samples: number[][];
  /** [sec, [id, boss, x, y, z, yaw, health, look], …] (v1: up to z) */
  monsters: [number, ...MonsterRow[]][];
  /** Track v2 (decision 419): per sample row [i, pitch, flags, …]. */
  pose: number[][];
  /** Track v2: the weapon held when it changes, [sec, i, letter]; the last one per slot. */
  weapons: [number, number, string][];
  lastWeapon: Map<number, string>;
  /** Track v2: health, armour, powerups when they change, [sec, i, h, a, p]; the last per slot. */
  vitals: [number, number, number, number, number][];
  lastVitals: Map<number, string>;
  /** Track v2 (mod 0.32.0): single shots, [sec, i, letter, hit x, y, z]. */
  shots: [number, number, string, number, number, number][];
  /** Track v2: the projectiles of each sample, [sec, [k, i, x, y, z, vx, vy, vz], …]. */
  proj: [number, ...ProjRow[]][];
  /** Track v2: how the monster classes looked (decision 354), by class and look. */
  looks: Map<string, NonNullable<PosSample['monsterLooks']>[number]>;
  /** Lifts and doors (decision 351): [sec, [id, x, y, z, pitch, yaw, roll], …] when they moved. */
  movers: [number, ...MoverRow[]][];
  lastMovSec: number;
  /** Mod 0.29.0 (decision 381): hits of every sample, [sec, i, damage, i, damage, …]. */
  damage: number[][];
  /** Poses since the last row (the last pose of a mover that stopped is kept). */
  moverPending: Map<string, MoverRow>;
  /**
   * Mod 0.30.0 (decision 388): items when they went away or came back, [sec, x, y, z, back]
   * (back: the sec it is there again, 0 there now, -1 gone for good).
   */
  items: ItemRow[];
  /** Each item's state as last stored, by location. */
  itemState: Map<string, number>;
}

type ItemRow = [number, number, number, number, number];

type MonsterRow = [string, number, number, number, number, number?, number?, number?];
type ProjRow = [string, number, number, number, number, number, number, number];

type MoverRow = [string, number, number, number, number, number, number];

/**
 * A stored track as the replay endpoint gives it. Version 2 (decision 419) adds, each only when
 * there is something in it, what a replay needs to look like the live map: the view's pitch and
 * the flags per sample (`pose`, by the row of `samples`), the weapon held, health/armour/powerups,
 * single shots (mod 0.32.0), projectiles, the monsters' view, health and look, and the monster
 * classes' looks. Readers of v1 tracks keep working (the fields are new; the monster rows only
 * grew at their end).
 */
export interface StoredTrack {
  v: 1 | 2;
  matchId: string;
  game: number;
  run: number;
  map?: string;
  agentId: string;
  players: Track['players'];
  samples: number[][];
  monsters: Track['monsters'];
  /** Decision 351 (tracks before have none). */
  movers?: Track['movers'];
  /** Decision 381: hits (mod 0.29.0; tracks before have none). */
  damage?: number[][];
  /** Decision 388: items away and back (mod 0.30.0; tracks before have none). */
  items?: ItemRow[];
  pose?: number[][];
  weapons?: [number, number, string][];
  vitals?: [number, number, number, number, number][];
  shots?: [number, number, string, number, number, number][];
  proj?: [number, ...ProjRow[]][];
  monsterLooks?: NonNullable<PosSample['monsterLooks']>;
}

/** Event loop readings kept for the diagnostics (one a second). */
const LOOP_KEEP = 120;

/**
 * An item's state of a sample (decision 388) as a track row if it changed (noted in `state`, by
 * location): the mod sends those away again every 5 s, the same time back (within a second) is
 * no change. `back`: the sec it is there again, 0 there, -1 gone for good.
 */
export function itemChange(
  state: Map<string, number>,
  sec: number,
  it: NonNullable<PosSample['items']>[number],
): ItemRow | null {
  const back = it.r > 0 ? Math.round((sec + it.r) * 10) / 10 : it.r;
  const key = `${it.x} ${it.y} ${it.z}`;
  const was = state.get(key) ?? 0;
  const same = back > 0 && was > 0 ? Math.abs(back - was) < 1 : back === was;
  if (same) return null;
  state.set(key, back);
  return [sec, it.x, it.y, it.z, back];
}

const safe = (s: string) => s.replace(/[^\w.~-]/g, '_').slice(0, 96);

/**
 * Live map (experimental, decision 341): the positions the bridges send (`match.pos`) go to the
 * browsers that show the map (their own event stream, held back like the live state while a
 * human plays) and into a track per game (run), stored next to the replays (files in the data
 * folder: nothing of it is in the database). The maps' geometry comes from the server that
 * plays them and is kept in the data folder too. With the setting off nothing of this runs.
 */
@Injectable()
export class SpectateService implements OnModuleInit, OnModuleDestroy {
  private listeners = new Map<string, Set<Listener>>();
  private latest = new Map<string, PosSample>();
  private tracks = new Map<string, Track>();
  /** Stored tracks without a data folder (tests). */
  private memoryTracks = new Map<string, StoredTrack>();
  private pending = new Set<NodeJS.Timeout>();
  private levels = new Map<string, Buffer>();
  private levelMiss = new Map<string, number>();
  private levelInflight = new Map<string, Promise<Buffer>>();
  private textureInflight = new Map<string, Promise<Buffer>>();
  /** How monster classes look, per tournament (mod 0.27.0, decision 354). */
  private monsterLooks = new Map<
    string,
    Map<string, NonNullable<PosSample['monsterLooks']>[number]>
  >();
  /** Games (runs) whose end was logged, and when (decision 356). */
  private closed = new Map<string, number>();
  /** Map and server of stored tracks (decision 356): no unpacking of a track per request. */
  private trackMeta = new Map<string, { map?: string; agentId: string }>();
  private timer?: NodeJS.Timeout;
  private readonly dir?: string;
  /** Diagnostics per match (decision 350): of its game (run) in progress. */
  private diags = new Map<string, MatchDiag>();
  /** Diagnostics without a data folder (tests), by match and game. */
  private memoryDiags = new Map<string, DiagFile>();
  /** Streams to browsers per tournament. */
  private streams = new Map<string, number>();
  private loop?: IntervalHistogram;
  private loopTimer?: NodeJS.Timeout;
  /** [ms, longest hold-up of the event loop in the second before] */
  private loops: [number, number][] = [];

  constructor(
    @Inject(CONFIG) config: ApiConfig,
    @Inject(CLOCK) private readonly clock: ApiClock,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
    @Inject(EventLogService) private readonly log: EventLogService,
    @Inject(AgentConnections) private readonly connections: AgentConnections,
    @Inject(LOGGER) private readonly logger: ApiLogger,
  ) {
    if (config.dataDir !== ':memory:') this.dir = path.join(config.dataDir, 'spectate');
  }

  onModuleInit(): void {
    this.tournaments.onRemove((t) => this.removeTournament(t.id));
    // decision 356: a game's (run's) track is stored the moment its end is logged, so the replay
    // is there when the page switches from live to it
    this.log.onAppend((tournamentId, stored, projection) => {
      for (const e of stored) {
        if (e.type === 'match.started') this.reopen(tournamentId, e.data.matchId, e.data.game);
        else if (e.type === 'match.runFinished') {
          // Monster Hunt: the runs finished so far in this game (the next one may have begun)
          const done = projection.liveMatches[e.data.matchId]?.runs?.length ?? 2;
          this.closeGames(tournamentId, e.data.matchId, e.data.game, done);
        } else if (e.type === 'match.gameFinished')
          this.closeGames(tournamentId, e.data.matchId, e.data.game);
        else if (e.type === 'match.result') this.closeGames(tournamentId, e.data.result.matchId);
      }
    }, 'spectate');
    this.timer = setInterval(() => this.sweep(), 15_000);
    this.timer.unref();
    this.loop = monitorEventLoopDelay({ resolution: 20 });
    this.loop.enable();
    this.loopTimer = setInterval(() => this.readLoop(), 1000);
    this.loopTimer.unref();
    this.cleanup();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    if (this.loopTimer) clearInterval(this.loopTimer);
    this.loop?.disable();
    for (const t of this.pending) clearTimeout(t);
    this.pending.clear();
    for (const k of [...this.tracks.keys()]) this.store(k);
  }

  enabled(): boolean {
    return this.settings.get().spectate.enabled;
  }

  // --- live -------------------------------------------------------------------------------

  /** A sample from a bridge (`match.pos`); ignored while the live map is off. */
  onPos(agentId: string, sample: PosSample): void {
    if (!this.enabled()) return;
    const t = this.tournaments.get(sample.tournamentId);
    if (!t || !this.tournaments.servesTournament(t, agentId)) return;
    this.record(sample, agentId);
    this.diagnose(sample, agentId);
    if (sample.monsterLooks?.length) {
      let m = this.monsterLooks.get(sample.tournamentId);
      if (!m) this.monsterLooks.set(sample.tournamentId, (m = new Map()));
      for (const l of sample.monsterLooks) {
        // a class's looks apart (mod 0.28.1: single monsters' own, `look`)
        const key = `${l.cls}~${l.look ?? 0}`;
        if (m.size < 64 || m.has(key)) m.set(key, l);
      }
    }
    const delay = sample.humans ? this.settings.get().live.delaySec * 1000 : 0;
    if (delay <= 0) return this.deliver(sample);
    const timer = setTimeout(() => {
      this.pending.delete(timer);
      this.deliver(sample);
    }, delay);
    timer.unref?.();
    this.pending.add(timer);
  }

  subscribe(tournamentId: string, fn: Listener): () => void {
    let set = this.listeners.get(tournamentId);
    if (!set) this.listeners.set(tournamentId, (set = new Set()));
    set.add(fn);
    return () => {
      set.delete(fn);
      if (!set.size) this.listeners.delete(tournamentId);
    };
  }

  /** The newest sample published of a match (or of the tournament's newest match). */
  latestOf(tournamentId: string, matchId?: string): PosSample | undefined {
    if (matchId) return this.latest.get(`${tournamentId}|${matchId}`);
    let last: PosSample | undefined;
    for (const [k, s] of this.latest)
      if (k.startsWith(`${tournamentId}|`) && (!last || s.at > last.at)) last = s;
    return last;
  }

  private deliver(sample: PosSample): void {
    if (!this.enabled()) return;
    // the bridge's diagnostics are for the file, not the browsers
    if (sample.diag) {
      const { diag: _diag, ...rest } = sample;
      sample = rest;
    }
    this.latest.set(`${sample.tournamentId}|${sample.matchId}`, sample);
    for (const fn of this.listeners.get(sample.tournamentId) ?? []) {
      try {
        fn(sample);
      } catch {
        // a broken stream must not affect the others
      }
    }
  }

  // --- tracks -----------------------------------------------------------------------------

  private record(s: PosSample, agentId: string): void {
    const run = s.run ?? 0;
    const key = `${s.tournamentId}|${s.matchId}|${s.game}|${run}`;
    // a sample after the logged end would start a new, short track over the stored one
    if (this.closed.has(key)) return;
    let tr = this.tracks.get(key);
    if (!tr) {
      // another game (run) of the match began: the one before is over
      for (const k of [...this.tracks.keys()])
        if (k.startsWith(`${s.tournamentId}|${s.matchId}|`)) this.store(k);
      const cm = this.log.projection(s.tournamentId)?.liveMatches[s.matchId];
      tr = {
        tournamentId: s.tournamentId,
        matchId: s.matchId,
        game: s.game,
        run,
        ...(cm?.map && cm.game === s.game ? { map: cm.map } : {}),
        agentId,
        lastAt: 0,
        lastSec: -Infinity,
        lastMonSec: -Infinity,
        players: {},
        samples: [],
        monsters: [],
        pose: [],
        weapons: [],
        lastWeapon: new Map(),
        vitals: [],
        lastVitals: new Map(),
        shots: [],
        proj: [],
        looks: new Map(),
        movers: [],
        damage: [],
        lastMovSec: -Infinity,
        moverPending: new Map(),
        items: [],
        itemState: new Map(),
      };
      this.tracks.set(key, tr);
    }
    tr.lastAt = this.clock.now();
    if (s.pawns.length && s.sec >= tr.lastSec + TRACK_STEP_SEC && tr.samples.length < TRACK_MAX) {
      tr.lastSec = s.sec;
      const row = [s.sec];
      const pose: number[] = [];
      for (const p of s.pawns) {
        tr.players[p.i] = { name: p.name, side: p.side, bot: p.bot };
        row.push(p.i, p.x, p.y, p.z, p.yaw);
        pose.push(p.i, p.pitch, p.flags);
      }
      tr.samples.push(row);
      tr.pose.push(pose);
    }
    // track v2 (decision 419): the weapon held when it changed, single shots, projectiles
    for (const p of s.pawns) {
      if (p.weapon && tr.lastWeapon.get(p.i) !== p.weapon && tr.weapons.length < TRACK_MAX) {
        tr.lastWeapon.set(p.i, p.weapon);
        tr.weapons.push([s.sec, p.i, p.weapon]);
      }
      // the rifles' single shots (a shot of a weapon put away since has no beam to draw)
      if (p.fired && p.hit && (p.weapon === 's' || p.weapon === 'n') && tr.shots.length < TRACK_MAX)
        for (let k = 0; k < p.fired; k++)
          tr.shots.push([
            Math.round((s.sec - ((p.fired - 1 - k) * 0.25) / p.fired) * 100) / 100,
            p.i,
            p.weapon,
            ...p.hit,
          ]);
    }
    if (s.shots?.length && tr.proj.length < TRACK_MAX * 2)
      tr.proj.push([
        s.sec,
        ...s.shots.map((x) => [x.k, x.i, x.x, x.y, x.z, x.vx, x.vy, x.vz] as ProjRow),
      ]);
    for (const l of s.monsterLooks ?? [])
      if (tr.looks.size < 64) tr.looks.set(`${l.cls}~${l.look ?? 0}`, l);
    // hits go into the track from every sample (the positions only every TRACK_STEP_SEC)
    const hits = s.pawns.flatMap((p) => (p.dmg ? [p.i, p.dmg] : []));
    if (hits.length && tr.damage.length < TRACK_MAX) tr.damage.push([s.sec, ...hits]);
    for (const it of s.items ?? []) this.itemRow(tr, s.sec, it);
    for (const m of s.movers ?? [])
      tr.moverPending.set(m.id, [
        m.id,
        Math.round(m.x),
        Math.round(m.y),
        Math.round(m.z),
        m.p,
        m.yw,
        m.r,
      ]);
    if (tr.moverPending.size && s.sec >= tr.lastMovSec + TRACK_STEP_SEC) this.moverRow(tr, s.sec);
    if (s.monsters?.length && s.sec >= tr.lastMonSec + TRACK_MONSTER_STEP_SEC) {
      tr.lastMonSec = s.sec;
      if (tr.monsters.length < TRACK_MAX / 2)
        tr.monsters.push([
          s.sec,
          ...s.monsters.map(
            (m) =>
              [m.id, m.boss ? 1 : 0, m.x, m.y, m.z, m.yaw, m.health, m.look ?? 0] as MonsterRow,
          ),
        ]);
    }
  }

  /**
   * A live state of a game (run) in progress (decision 419): each player's health, armour and
   * powerups into its track when they changed (players by name to their slot of the track).
   */
  onState(state: LiveState): void {
    if (!this.enabled()) return;
    const tr = this.tracks.get(
      `${state.tournamentId}|${state.matchId}|${state.game}|${state.run ?? 0}`,
    );
    if (!tr) return;
    const slots = new Map(
      Object.entries(tr.players).map(([i, p]) => [p.name.toLowerCase(), Number(i)] as const),
    );
    for (const p of state.players) {
      const i = slots.get(p.name.toLowerCase());
      if (i === undefined || !p.alive) continue;
      const sig = `${p.health}|${p.armor}|${p.powerups}`;
      if (tr.lastVitals.get(i) === sig || tr.vitals.length >= TRACK_MAX) continue;
      tr.lastVitals.set(i, sig);
      tr.vitals.push([state.sec, i, p.health, p.armor, p.powerups]);
    }
  }

  /**
   * An item's state of a sample into the track (decision 388) when it changed: the mod sends
   * those away again every 5 s; the same time back (within a second) is no change.
   */
  private itemRow(tr: Track, sec: number, it: NonNullable<PosSample['items']>[number]): void {
    if (tr.items.length >= TRACK_MAX) return;
    const row = itemChange(tr.itemState, sec, it);
    if (row) tr.items.push(row);
  }

  /** The movers that moved since the last row, as a row of the track (decision 351). */
  private moverRow(tr: Track, sec: number): void {
    tr.lastMovSec = sec;
    if (tr.movers.length < TRACK_MAX) tr.movers.push([sec, ...tr.moverPending.values()]);
    tr.moverPending.clear();
  }

  /**
   * The end of a game (run) or match was logged (decision 356): its tracks are stored now and
   * later samples of them are dropped. `game` missing: every game of the match; `runs`: only
   * the runs up to that one (Monster Hunt).
   */
  private closeGames(tournamentId: string, matchId: string, game?: number, runs = 2): void {
    const prefix = `${tournamentId}|${matchId}|${game === undefined ? '' : `${game}|`}`;
    for (const [k, tr] of [...this.tracks])
      if (k.startsWith(prefix) && tr.run <= runs) {
        this.closed.set(k, this.clock.now());
        this.store(k);
      }
  }

  /** A game started (again, e.g. after a restart): its samples count from now. */
  private reopen(tournamentId: string, matchId: string, game: number): void {
    const prefix = `${tournamentId}|${matchId}|${game}|`;
    for (const k of [...this.closed.keys()]) if (k.startsWith(prefix)) this.closed.delete(k);
  }

  /** Stores the tracks of games (runs) that got no samples for a while. */
  sweep(): void {
    const now = this.clock.now();
    for (const [k, at] of [...this.closed]) if (now - at > CLOSED_KEEP_MS) this.closed.delete(k);
    for (const [k, tr] of [...this.tracks]) if (now - tr.lastAt > TRACK_IDLE_MS) this.store(k);
    // loads noted for a match that never sent a sample
    for (const k of [...this.diags.keys()]) {
      if (!k.endsWith('|early')) continue;
      const [t, m] = k.split('|');
      if (!this.log.projection(t!)?.liveMatches[m!]) this.diags.delete(k);
    }
  }

  /** Tracks of a match without samples for a few seconds (the game is over): stored now. */
  private flushIdle(prefix: string): void {
    const now = this.clock.now();
    for (const [k, tr] of [...this.tracks])
      if (k.startsWith(prefix) && now - tr.lastAt > TRACK_GAME_OVER_MS) this.store(k);
  }

  private store(key: string): void {
    const tr = this.tracks.get(key);
    this.tracks.delete(key);
    if (tr) this.storeDiag(tr);
    if (!tr || !tr.samples.length) return;
    if (tr.moverPending.size) this.moverRow(tr, Math.max(tr.lastSec, tr.lastMovSec));
    const out: StoredTrack = {
      v: 2,
      matchId: tr.matchId,
      game: tr.game,
      run: tr.run,
      ...(tr.map ? { map: tr.map } : {}),
      agentId: tr.agentId,
      players: tr.players,
      samples: tr.samples,
      monsters: tr.monsters,
      ...(tr.movers.length ? { movers: tr.movers } : {}),
      ...(tr.damage.length ? { damage: tr.damage } : {}),
      ...(tr.items.length ? { items: tr.items } : {}),
      // track v2 (decision 419)
      ...(tr.pose.some((r) => r.length) ? { pose: tr.pose } : {}),
      ...(tr.weapons.length ? { weapons: tr.weapons } : {}),
      ...(tr.vitals.length ? { vitals: tr.vitals } : {}),
      ...(tr.shots.length ? { shots: tr.shots } : {}),
      ...(tr.proj.length ? { proj: tr.proj } : {}),
      ...(tr.looks.size ? { monsterLooks: [...tr.looks.values()] } : {}),
    };
    this.noteMeta(key, out);
    const file = this.trackFile(tr.tournamentId, tr.matchId, tr.game, tr.run);
    if (!file) {
      this.memoryTracks.set(key, out);
      return;
    }
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(out)));
    } catch (e) {
      this.logger.warn(`cannot store a live map track: ${(e as Error).message}`);
    }
  }

  private noteMeta(key: string, t: { map?: string; agentId: string }): void {
    this.trackMeta.delete(key);
    this.trackMeta.set(key, { ...(t.map ? { map: t.map } : {}), agentId: t.agentId });
    if (this.trackMeta.size > TRACK_META_MAX)
      this.trackMeta.delete(this.trackMeta.keys().next().value!);
  }

  /** Map and server of a stored track (unpacked once, then from memory). */
  private metaOf(tournamentId: string, matchId: string, game: number, run: number) {
    const key = `${tournamentId}|${matchId}|${game}|${run}`;
    const hit = this.trackMeta.get(key);
    if (hit) return hit;
    const raw = this.track(tournamentId, matchId, game, run);
    if (!raw) return undefined;
    const tr = JSON.parse(zlib.gunzipSync(raw).toString('utf8')) as StoredTrack;
    this.noteMeta(key, tr);
    return this.trackMeta.get(key);
  }

  /** A stored track (gzip JSON), or undefined. The track of a game still running is stored first. */
  track(tournamentId: string, matchId: string, game: number, run: number): Buffer | undefined {
    const key = `${tournamentId}|${matchId}|${game}|${run}`;
    this.flushIdle(`${tournamentId}|${matchId}|`);
    const file = this.trackFile(tournamentId, matchId, game, run);
    if (!file) {
      const t = this.memoryTracks.get(key);
      return t ? zlib.gzipSync(JSON.stringify(t)) : undefined;
    }
    try {
      return fs.readFileSync(file);
    } catch {
      return undefined;
    }
  }

  /** Which games (runs) of a match have a track. */
  tracksOf(tournamentId: string, matchId: string): { game: number; run: number }[] {
    this.flushIdle(`${tournamentId}|${matchId}|`);
    const out: { game: number; run: number }[] = [];
    if (!this.dir) {
      for (const k of this.memoryTracks.keys()) {
        const [t, m, g, r] = k.split('|');
        if (t === tournamentId && m === matchId) out.push({ game: Number(g), run: Number(r) });
      }
      return out;
    }
    const dir = path.join(this.dir, 'tracks', safe(tournamentId));
    const prefix = `${safe(matchId)}-`;
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!f.startsWith(prefix) || !f.endsWith('.json.gz')) continue;
        const m = /-(\d+)-(\d+)\.json\.gz$/.exec(f);
        if (m) out.push({ game: Number(m[1]), run: Number(m[2]) });
      }
    } catch {
      // none yet
    }
    return out.sort((a, b) => a.game - b.game || a.run - b.run);
  }

  private trackFile(tournamentId: string, matchId: string, game: number, run: number) {
    if (!this.dir) return undefined;
    return path.join(
      this.dir,
      'tracks',
      safe(tournamentId),
      `${safe(matchId)}-${game}-${run}.json.gz`,
    );
  }

  private removeTournament(tournamentId: string): void {
    for (const k of [...this.tracks.keys()])
      if (k.startsWith(`${tournamentId}|`)) this.tracks.delete(k);
    for (const m of [this.memoryTracks, this.trackMeta, this.closed])
      for (const k of [...m.keys()]) if (k.startsWith(`${tournamentId}|`)) m.delete(k);
    for (const k of [...this.latest.keys()])
      if (k.startsWith(`${tournamentId}|`)) this.latest.delete(k);
    this.monsterLooks.delete(tournamentId);
    for (const m of [this.diags, this.memoryDiags])
      for (const k of [...m.keys()]) if (k.startsWith(`${tournamentId}|`)) m.delete(k);
    if (this.dir)
      for (const sub of ['tracks', 'diag'])
        fs.rmSync(path.join(this.dir, sub, safe(tournamentId)), { recursive: true, force: true });
  }

  /** Deletes tracks older than the replays (setting `live.replayDays`, 0 = keep them). */
  cleanup(): number {
    const days = this.settings.get().live.replayDays;
    if (!days || !this.dir) return 0;
    const before = this.clock.now() - days * 86_400_000;
    let n = 0;
    for (const sub of ['tracks', 'diag']) {
      const root = path.join(this.dir, sub);
      try {
        for (const t of fs.readdirSync(root)) {
          const dir = path.join(root, t);
          for (const f of fs.readdirSync(dir)) {
            const file = path.join(dir, f);
            if (fs.statSync(file).mtimeMs < before) {
              fs.rmSync(file, { force: true });
              n++;
            }
          }
          if (!fs.readdirSync(dir).length) fs.rmSync(dir, { recursive: true, force: true });
        }
      } catch {
        // nothing stored yet
      }
    }
    return n;
  }

  // --- diagnostics (decision 350) ---------------------------------------------------------

  private readLoop(): void {
    const h = this.loop;
    if (!h) return;
    const ms = h.count ? Math.max(0, Math.round(h.max / 1e6 - 20)) : 0;
    h.reset();
    this.loops.push([this.clock.now(), ms]);
    if (this.loops.length > LOOP_KEEP) this.loops.shift();
  }

  /** The longest hold-up of the event loop since `from` (and in the current second). */
  private loopSince(from: number): number {
    let max = this.loop?.count ? Math.max(0, Math.round(this.loop.max / 1e6 - 20)) : 0;
    for (let i = this.loops.length - 1; i >= 0 && this.loops[i]![0] >= from; i--)
      max = Math.max(max, this.loops[i]![1]);
    return max;
  }

  private diagOf(s: { tournamentId: string; matchId: string; game: number; run?: number }) {
    return this.diags.get(`${s.tournamentId}|${s.matchId}|${s.game}|${s.run ?? 0}`);
  }

  private diagnose(s: PosSample, agentId: string): void {
    const key = `${s.tournamentId}|${s.matchId}|${s.game}|${s.run ?? 0}`;
    let d = this.diags.get(key);
    if (!d) {
      const tr = this.tracks.get(key);
      d = new MatchDiag({
        tournamentId: s.tournamentId,
        matchId: s.matchId,
        game: s.game,
        run: s.run ?? 0,
        ...(tr?.map ? { map: tr.map } : {}),
        agentId,
        hz: this.settings.get().spectate.hz,
      });
      // loads of the match before its first sample (the page opened at the countdown)
      const early = this.diags.get(`${s.tournamentId}|${s.matchId}|early`);
      if (early) {
        this.diags.delete(`${s.tournamentId}|${s.matchId}|early`);
        d.adopt(early);
      }
      this.diags.set(key, d);
    }
    const now = this.clock.now();
    d.sample(now, s, {
      streams: this.streams.get(s.tournamentId) ?? 0,
      parallel: this.tracks.size,
      loopMax: () => this.loopSince(now - 10_000),
    });
  }

  /** A stream wrote a sample of a match (`backlog` bytes still waiting) or left it out. */
  noteStream(s: PosSample, backlog: number, dropped: boolean): void {
    this.diagOf(s)?.stream(backlog, dropped);
  }

  /** A stream to a browser opened (+1) or closed (-1). */
  countStream(tournamentId: string, delta: 1 | -1): void {
    const n = (this.streams.get(tournamentId) ?? 0) + delta;
    if (n > 0) this.streams.set(tournamentId, n);
    else this.streams.delete(tournamentId);
  }

  /** The map or a texture of a match was loaded (or failed) in `ms`. */
  noteAsset(
    tournamentId: string,
    matchId: string,
    kind: 'level' | 'texture',
    name: string,
    ms: number,
    ok: boolean,
  ): void {
    const d = this.liveDiag(tournamentId, matchId);
    d?.asset(this.clock.now(), kind, name, ms, ok);
  }

  /** A browser's report about a live match (ignored when nothing of the match is live). */
  report(tournamentId: string, r: SpectateDiagReport): void {
    this.liveDiag(tournamentId, r.match)?.report(this.clock.now(), r);
  }

  /** The diagnostics of the match's game in progress (or of its loads before the first sample). */
  private liveDiag(tournamentId: string, matchId: string): MatchDiag | undefined {
    let last: MatchDiag | undefined;
    for (const [k, d] of this.diags)
      if (k.startsWith(`${tournamentId}|${matchId}|`) && !k.endsWith('|early')) last = d;
    if (last) return last;
    const cm = this.log.projection(tournamentId)?.liveMatches[matchId];
    if (!cm) return undefined;
    const key = `${tournamentId}|${matchId}|early`;
    let d = this.diags.get(key);
    if (!d) {
      if (this.diags.size > 64) return undefined;
      d = new MatchDiag({
        tournamentId,
        matchId,
        game: cm.game,
        run: 0,
        agentId: '',
        hz: this.settings.get().spectate.hz,
      });
      this.diags.set(key, d);
    }
    return d;
  }

  private storeDiag(tr: Track): void {
    const key = `${tr.tournamentId}|${tr.matchId}|${tr.game}|${tr.run}`;
    const d = this.diags.get(key);
    this.diags.delete(key);
    if (!d || d.empty) return;
    const out = d.finish(this.loopSince(this.clock.now() - 10_000));
    if (tr.map && !out.map) out.map = tr.map;
    const file = this.diagFile(tr.tournamentId, tr.matchId, tr.game, tr.run);
    if (!file) {
      this.memoryDiags.set(key, out);
      return;
    }
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, zlib.gzipSync(JSON.stringify(out)));
    } catch (e) {
      this.logger.warn(`cannot store live map diagnostics: ${(e as Error).message}`);
    }
  }

  private diagFile(tournamentId: string, matchId: string, game: number, run: number) {
    if (!this.dir) return undefined;
    return path.join(
      this.dir,
      'diag',
      safe(tournamentId),
      `${safe(matchId)}-${game}-${run}.json.gz`,
    );
  }

  /** Stored diagnostics, newest first (at most `max`). */
  diagList(max = 100): { tournamentId: string; file: string; at: number; size: number }[] {
    if (!this.dir)
      return [...this.memoryDiags.entries()]
        .map(([k, d]) => {
          const [t, m, g, r] = k.split('|');
          return { tournamentId: t!, file: `${safe(m!)}-${g}-${r}.json.gz`, at: d.to, size: 0 };
        })
        .sort((a, b) => b.at - a.at)
        .slice(0, max);
    const out: { tournamentId: string; file: string; at: number; size: number }[] = [];
    const root = path.join(this.dir, 'diag');
    try {
      for (const t of fs.readdirSync(root))
        for (const f of fs.readdirSync(path.join(root, t))) {
          if (!f.endsWith('.json.gz')) continue;
          const st = fs.statSync(path.join(root, t, f));
          out.push({ tournamentId: t, file: f, at: Math.round(st.mtimeMs), size: st.size });
        }
    } catch {
      // none yet
    }
    return out.sort((a, b) => b.at - a.at).slice(0, max);
  }

  /** One stored diagnostics file (gzip JSON), or undefined. */
  diagRead(tournamentId: string, file: string): Buffer | undefined {
    if (!/^[\w.~-]+$/.test(tournamentId) || !/^[\w.~-]+\.json\.gz$/.test(file)) return undefined;
    if (!this.dir) {
      const hit = [...this.memoryDiags.entries()].find(([k]) => {
        const [t, m, g, r] = k.split('|');
        return t === tournamentId && `${safe(m!)}-${g}-${r}.json.gz` === file;
      });
      return hit ? zlib.gzipSync(JSON.stringify(hit[1])) : undefined;
    }
    try {
      return fs.readFileSync(path.join(this.dir, 'diag', tournamentId, file));
    } catch {
      return undefined;
    }
  }

  /** The diagnostics of the last `hours` in one gzip JSON array (to hand in at once). */
  diagBundle(hours: number): Buffer {
    const since = this.clock.now() - hours * 3_600_000;
    const parts: string[] = [];
    for (const e of this.diagList(500)) {
      if (e.at < since) continue;
      const gz = this.diagRead(e.tournamentId, e.file);
      if (!gz) continue;
      try {
        parts.push(zlib.gunzipSync(gz).toString('utf8'));
      } catch {
        // a broken file is left out
      }
    }
    return zlib.gzipSync(`[${parts.join(',')}]`);
  }

  // --- looks (3D models, decision 344) -----------------------------------------------------

  /**
   * The bots' looks by their name in the game (entrants, team bots, the bot pool) and whether
   * the tournament is a team game (then the models wear their team's colours). Players have
   * none (they get the standard model).
   */
  looks(tournamentId: string): {
    team: boolean;
    bots: { name: string; cls: string; skin: string; face: string }[];
    monsters: NonNullable<PosSample['monsterLooks']>;
  } {
    const t = this.tournaments.require(tournamentId);
    const proj = this.log.projection(tournamentId);
    const out = new Map<string, { name: string; cls: string; skin: string; face: string }>();
    const add = (b: { name: string; botClass?: string; skin?: string; face?: string }) => {
      const key = b.name.toLowerCase();
      if (out.has(key) || out.size >= 256) return;
      out.set(key, { name: b.name, cls: b.botClass ?? '', skin: b.skin ?? '', face: b.face ?? '' });
    };
    for (const e of Object.values(proj?.entrants ?? {})) {
      if (e.kind === 'bot') add(e.bot);
      if (e.kind === 'team') for (const b of e.bots) add(b);
    }
    try {
      for (const b of JSON.parse(t.botPoolJson) as { name?: string }[])
        if (b && typeof b.name === 'string') add(b as { name: string });
    } catch {
      // no pool
    }
    return {
      team: (proj?.settings.teamSize ?? 1) > 1,
      bots: [...out.values()],
      // decision 354: as the mod described them (Monster Hunt)
      monsters: [...(this.monsterLooks.get(tournamentId)?.values() ?? [])],
    };
  }

  // --- maps -------------------------------------------------------------------------------

  /** The map of a live match or a stored track and the servers to ask for it. */
  mapOf(
    tournamentId: string,
    matchId: string,
    game?: number,
    run?: number,
  ): { map: string; agents: Server[] } {
    const t = this.tournaments.require(tournamentId);
    const own: Server[] = [
      { agentId: t.agentId, profileId: t.profileId },
      ...this.tournaments.lanesOf(t),
    ];
    const first = (agentId: string) => [
      ...own.filter((x) => x.agentId === agentId),
      ...own.filter((x) => x.agentId !== agentId),
    ];
    const cm = this.log.projection(tournamentId)?.liveMatches[matchId];
    if (cm?.map && (game === undefined || cm.game === game))
      return { map: cm.map, agents: first(cm.server ?? t.agentId) };
    if (game !== undefined) {
      const tr = this.metaOf(tournamentId, matchId, game, run ?? 0);
      if (tr?.map) return { map: tr.map, agents: first(tr.agentId) };
    }
    // from the log: the map selected for the game
    for (const e of [...this.log.load(tournamentId)].reverse())
      if (
        e.type === 'match.mapSelected' &&
        e.data.matchId === matchId &&
        (game === undefined || e.data.game === game)
      )
        return { map: e.data.map, agents: own };
    throw notFound('live map of {name}', { name: matchId });
  }

  /**
   * The servers to ask for a texture of a match's map (decision 356): the one playing it first.
   * Textures are named by package, so live and replay ask the same (one browser cache entry).
   */
  agentsOf(tournamentId: string, matchId: string): Server[] {
    const t = this.tournaments.require(tournamentId);
    const own: Server[] = [
      { agentId: t.agentId, profileId: t.profileId },
      ...this.tournaments.lanesOf(t),
    ];
    const server = this.log.projection(tournamentId)?.liveMatches[matchId]?.server ?? t.agentId;
    return [...own.filter((x) => x.agentId === server), ...own.filter((x) => x.agentId !== server)];
  }

  /** A map's geometry as gzip JSON (`LevelPreview`): memory, data folder or a server. */
  level(map: string, agents: readonly Server[]): Promise<Buffer> {
    const key = map.toLowerCase();
    const mem = this.levels.get(key);
    if (mem) {
      this.levels.delete(key);
      this.levels.set(key, mem);
      return Promise.resolve(mem);
    }
    const running = this.levelInflight.get(key);
    if (running) return running;
    const p = this.loadLevel(map, agents).finally(() => this.levelInflight.delete(key));
    this.levelInflight.set(key, p);
    return p;
  }

  private async loadLevel(map: string, agents: readonly Server[]): Promise<Buffer> {
    const key = map.toLowerCase();
    // .v3: with movers (decision 349; .v2 lights, 343); maps kept before are read again
    const file = this.dir ? path.join(this.dir, 'levels', `${safe(key)}.v3.json.gz`) : undefined;
    let gz: Buffer | undefined;
    if (file)
      try {
        gz = fs.readFileSync(file);
      } catch {
        gz = undefined;
      }
    if (!gz) {
      if ((this.levelMiss.get(key) ?? 0) > this.clock.now())
        throw notFound('live map of {name}', { name: map });
      gz = await this.askLevel(map, agents);
      if (file)
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, gz);
          // the same map in an older format is not read any more
          for (const old of ['.json.gz', '.v2.json.gz'])
            fs.rmSync(path.join(path.dirname(file), `${safe(key)}${old}`), { force: true });
        } catch (e) {
          this.logger.warn(`cannot keep a live map: ${(e as Error).message}`);
        }
    }
    this.levels.set(key, gz);
    for (const k of this.levels.keys()) {
      if (this.levels.size <= LEVELS_IN_MEMORY) break;
      this.levels.delete(k);
    }
    return gz;
  }

  /**
   * A texture of a map for the 3D view (decision 342) as PNG: data folder or a server (the stock
   * packages, or the map's own .unr). Names as the level lists them ("Package.Name").
   */
  async texture(name: string, agents: readonly Server[]): Promise<Buffer> {
    if (name.length > 128 || !/^[\w.\-[\]()!~]+$/.test(name) || !name.includes('.'))
      throw notFound('live map of {name}', { name });
    const key = `tex:${name.toLowerCase()}`;
    if ((this.levelMiss.get(key) ?? 0) > this.clock.now())
      throw notFound('live map of {name}', { name });
    const file = this.dir
      ? path.join(this.dir, 'textures', `${safe(name.toLowerCase())}.png`)
      : undefined;
    if (file)
      try {
        return fs.readFileSync(file);
      } catch {
        // not kept yet
      }
    const running = this.textureInflight.get(key);
    if (running) return running;
    const p = this.askTexture(name, agents, key, file).finally(() =>
      this.textureInflight.delete(key),
    );
    this.textureInflight.set(key, p);
    return p;
  }

  private async askTexture(
    name: string,
    agents: readonly Server[],
    key: string,
    file: string | undefined,
  ): Promise<Buffer> {
    const asked = new Set<string>();
    for (const { agentId, profileId } of agents) {
      if (asked.has(agentId) || !this.connections.isOnline(agentId)) continue;
      asked.add(agentId);
      let msg;
      try {
        msg = await this.connections.request(agentId, {
          type: 'asset.request',
          payload: { kind: 'texture', profileId, name },
        });
      } catch (e) {
        this.logger.debug(`live map texture ${name}: ${(e as Error).message}`);
        continue;
      }
      if (msg.type !== 'asset.data') continue;
      const d = msg.payload;
      if (!d.ok || !d.png) {
        if (d.missing) this.levelMiss.set(key, this.clock.now() + LEVEL_MISS_MS);
        continue;
      }
      const png = Buffer.from(d.png, 'base64');
      if (file)
        try {
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, png);
        } catch (e) {
          this.logger.warn(`cannot keep a live map texture: ${(e as Error).message}`);
        }
      return png;
    }
    throw notFound('live map of {name}', { name });
  }

  private async askLevel(map: string, agents: readonly Server[]): Promise<Buffer> {
    const asked = new Set<string>();
    for (const { agentId, profileId } of agents) {
      if (asked.has(agentId) || !this.connections.isOnline(agentId)) continue;
      asked.add(agentId);
      let msg;
      try {
        msg = await this.connections.request(
          agentId,
          { type: 'asset.request', payload: { kind: 'level', profileId, map } },
          30_000,
        );
      } catch (e) {
        this.logger.debug(`live map ${map}: ${(e as Error).message}`);
        continue;
      }
      if (msg.type !== 'asset.data') continue;
      const d = msg.payload;
      if (!d.ok || !d.level) {
        this.logger.info(`live map ${map}: ${d.error ?? 'not available'}`);
        if (d.missing) this.levelMiss.set(map.toLowerCase(), this.clock.now() + LEVEL_MISS_MS);
        continue;
      }
      try {
        const json = zlib.inflateSync(Buffer.from(d.level, 'base64')).toString('utf8');
        const level = LevelPreviewSchema.parse(JSON.parse(json));
        return zlib.gzipSync(JSON.stringify(level));
      } catch (e) {
        this.logger.warn(`live map ${map}: bad answer (${(e as Error).message.slice(0, 200)})`);
      }
    }
    throw notFound('live map of {name}', { name: map });
  }
}
