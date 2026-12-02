import os from 'node:os';
import path from 'node:path';
import {
  GAME_ADAPTERS,
  gameModeOf,
  parseRules,
  validateAgainstInventory,
} from '@tourney/adapter-ut99';
import { AssetData } from '@tourney/protocol';
import type {
  AccessEntry,
  BotPersonality,
  Dedication,
  MapRecords,
  AgentCommand,
  AgentProfile,
  BotSpec,
  BridgeToWebsite,
  KillFeedEntry,
  LiveState,
  MapInfo,
  PosSample,
  WebsiteToBridge,
} from '@tourney/protocol';
import { mapFile, mapStamp, packLevel, readLevel } from '../ut99/level-preview.js';
import { BotLog } from '../bot-log.js';
import type { Clock, TimerHandle } from '../clock.js';
import type { BridgeConfig } from '../config.js';
import { MatchDirector, type DirectorTiming, type LiveInfo } from '../director.js';
import type { BotThought } from '../live-board.js';
import type { Logger } from '../log.js';
import type { ModHello, ModServer } from '../mod-server.js';
import { readAssets, scanInventory } from '../ut99/inventory.js';
import { LookAssets } from '../ut99/look-preview.js';
import { ModelCatalog, modDescribes } from '../ut99/model-catalog.js';
import { botPackages, prepareServer } from '../ut99/prepare.js';
import { ServerProcess } from '../ut99/server-process.js';
import { WebsiteLink } from './link.js';
import { RemoteEventStore } from './remote-store.js';
import { bridgeLoad } from '../spectate.js';

/** 0.4.0: extra servers for parallel matches (decision 291). */
export const AGENT_VERSION = '0.4.1';

type AssetPayload = Extract<BridgeToWebsite, { type: 'asset.data' }>['payload'];

export interface WebsiteAgentOptions {
  config: BridgeConfig & { website: NonNullable<BridgeConfig['website']> };
  /** Directory of bridge.json; dataDir is relative to it. */
  baseDir: string;
  mod: ModServer;
  clock: Clock;
  log: Logger;
  timing?: Partial<DirectorTiming>;
  /** Tests: keep the mirror in memory. */
  memoryOnly?: boolean;
}

interface Runtime {
  tournamentId: string;
  director: MatchDirector;
  server?: ServerProcess;
  cleanup: () => void;
}

/**
 * Website mode: takes commands from the website, runs one tournament at a time on the local
 * game server and reports status, inventory and live match data back.
 */
export class WebsiteAgent {
  readonly link: WebsiteLink;
  readonly store: RemoteEventStore;
  private access = new Map<string, AccessEntry[]>();
  /** Monster Hunt map records (statistics) per tournament, from the website. */
  private records = new Map<string, MapRecords | undefined>();
  private botPersonas = new Map<string, BotPersonality[] | undefined>();
  private dedications = new Map<string, Dedication[] | undefined>();
  private betWindows = new Map<string, number>();
  /** Bot AI help per tournament (tournament.sync `antiIdle`). */
  private antiIdle = new Map<string, number>();
  /** Bot skill curve per tournament (tournament.sync `skillCurve`, missing = on). */
  private skillCurve = new Map<string, boolean>();
  /** Live map per tournament (tournament.sync `spectateHz`, missing = off), decision 341. */
  private spectateHz = new Map<string, number>();
  /** Parallel matches: extra servers per tournament (tournament.sync `lanes`). */
  private lanes = new Map<string, number>();
  private runtime?: Runtime;
  private level?: string;
  private statusTimer?: NodeJS.Timeout;
  private maps: MapInfo[] = [];
  /** Bot class defaults from the mod (only with a server profile). */
  private readonly models?: ModelCatalog;
  private modelsTimer?: TimerHandle;
  /** New answers the website has not got yet (it was offline). */
  private modelsUnsent = false;
  /** Meshes and textures for the website's 3D look previews (only with a server profile). */
  private readonly lookAssets?: LookAssets;
  /** Look preview requests run one after the other (each reads a package). */
  private assetQueue: Promise<void> = Promise.resolve();
  private assetsWaiting = 0;
  /** What the bots were up to in live games (mod 0.16.0), for calibrating the skill curve. */
  private readonly botLog?: BotLog;

  constructor(private readonly o: WebsiteAgentOptions) {
    const { config, log } = o;
    if (config.server) this.lookAssets = new LookAssets(config.server.installDir);
    if (!o.memoryOnly)
      this.botLog = new BotLog(
        path.resolve(o.baseDir, config.dataDir, 'bot-logs'),
        log,
        config.botLogDays,
      );
    if (config.server)
      this.models = new ModelCatalog({
        installDir: config.server.installDir,
        file: o.memoryOnly ? undefined : path.resolve(o.baseDir, config.dataDir, 'models.json'),
        log,
      });
    this.link = new WebsiteLink({
      url: config.website.url,
      token: config.website.token,
      log,
      hello: () => ({
        agentId: config.agentId,
        agentVersion: AGENT_VERSION,
        os: process.platform === 'win32' ? 'windows' : 'linux',
        arch: os.arch(),
        adapters: [...GAME_ADAPTERS],
        knownSeq: this.store.knownSeq(),
        profiles: this.profiles(),
        ...(this.runtime ? { activeTournamentId: this.runtime.tournamentId } : {}),
      }),
    });
    this.store = new RemoteEventStore(
      this.link,
      log,
      o.memoryOnly ? undefined : path.resolve(o.baseDir, config.dataDir, 'website'),
    );
    this.link.on('message', (m: WebsiteToBridge) => void this.onMessage(m));
    this.link.on('connected', () => {
      this.sendStatus();
      if (this.modelsUnsent) this.sendModels();
    });
    o.mod.on('hello', (h: ModHello) => {
      this.level = h.lvl;
      this.sendStatus();
      // Outside a game the mod may load the bot classes it was not asked about yet (after the
      // director has handled the hello).
      if (!h.gm && modDescribes(h.mv)) setImmediate(() => this.describeModels());
    });
    o.mod.on('message', (m) => {
      if (m.t === 'model' && this.models?.answer(m)) this.queueModels();
    });
    o.mod.on('close', () => this.sendStatus());
  }

  get active(): string | undefined {
    return this.runtime?.tournamentId;
  }

  get director(): MatchDirector | undefined {
    return this.runtime?.director;
  }

  start(): void {
    this.link.start();
    this.statusTimer = setInterval(() => this.sendStatus(), 15_000);
    this.statusTimer.unref?.();
  }

  async stop(): Promise<void> {
    clearInterval(this.statusTimer);
    if (this.modelsTimer) this.o.clock.clearTimeout(this.modelsTimer);
    await this.dispose();
    this.link.stop();
  }

  private profiles(): AgentProfile[] {
    const s = this.o.config.server;
    if (!s) return [];
    return [
      {
        id: s.id,
        name: s.name,
        os: s.os,
        port: s.port,
        lobbyMap: s.lobbyMap,
        ...(s.serverName ? { serverName: s.serverName } : {}),
        ...(s.publicAddress ? { publicAddress: s.publicAddress } : {}),
        manage: s.manage,
      },
    ];
  }

  /** When the copy of a log last asked for a resync (tournament id -> time, known seq). */
  private resyncAsked = new Map<string, { at: number; known: number }>();

  /**
   * A sync started after the end of the copy of a log: events in between are missing, every
   * later sync would be ignored too (the tournament never ended, decision 422). The website
   * sends the log again from where the copy ends; asked again after 5 s at most.
   */
  private resync(tournamentId: string, fromSeq: number): void {
    const known = this.store.knownSeq()[tournamentId] ?? 0;
    const now = this.o.clock.now();
    const last = this.resyncAsked.get(tournamentId);
    if (last && last.known === known && now - last.at < 5_000) return;
    this.resyncAsked.set(tournamentId, { at: now, known });
    this.o.log.warn(
      `sync for ${tournamentId} starts at ${fromSeq}, the copy ends at ${known}: asking for the rest`,
    );
    try {
      this.link.send('tournament.resync', { tournamentId, knownSeq: known });
    } catch {
      // not connected: the hello after the reconnect brings the copy up to date
    }
  }

  private async onMessage(msg: WebsiteToBridge): Promise<void> {
    switch (msg.type) {
      case 'tournament.sync': {
        const p = msg.payload;
        if (this.store.gap(p)) return this.resync(p.tournamentId, p.fromSeq);
        const changed = this.store.applySync(p);
        if (p.eventsOnly) {
          // Parallel matches: events another server of the tournament wrote (decision 291).
          const lanesBefore = this.lanes.get(p.tournamentId) ?? 0;
          if (p.lanes !== undefined) this.lanes.set(p.tournamentId, p.lanes);
          const rt = this.runtime;
          if (rt && rt.tournamentId === p.tournamentId) {
            if ((p.lanes ?? lanesBefore) !== lanesBefore) await rt.director.setLanes(p.lanes);
            if (changed) await rt.director.refresh();
          }
          return;
        }
        const before = JSON.stringify(this.access.get(p.tournamentId) ?? []);
        this.access.set(p.tournamentId, p.access);
        const recordsBefore = JSON.stringify(this.records.get(p.tournamentId));
        this.records.set(p.tournamentId, p.records);
        const botsBefore = JSON.stringify(this.botPersonas.get(p.tournamentId));
        this.botPersonas.set(p.tournamentId, p.bots);
        const dedBefore = JSON.stringify(this.dedications.get(p.tournamentId));
        this.dedications.set(p.tournamentId, p.dedications);
        const betBefore = this.betWindows.get(p.tournamentId) ?? 0;
        this.betWindows.set(p.tournamentId, p.betWindowSec ?? 0);
        const aiBefore = this.antiIdle.get(p.tournamentId) ?? 0;
        this.antiIdle.set(p.tournamentId, p.antiIdle ?? 0);
        const curveBefore = this.skillCurve.get(p.tournamentId) ?? true;
        this.skillCurve.set(p.tournamentId, p.skillCurve ?? true);
        const lanesBefore = this.lanes.get(p.tournamentId) ?? 0;
        this.lanes.set(p.tournamentId, p.lanes ?? 0);
        const specBefore = this.spectateHz.get(p.tournamentId) ?? 0;
        this.spectateHz.set(p.tournamentId, p.spectateHz ?? 0);
        const rt = this.runtime;
        if (rt && rt.tournamentId === p.tournamentId) {
          if (JSON.stringify(p.access) !== before) await rt.director.setAccess(p.access);
          if (JSON.stringify(p.records) !== recordsBefore)
            await rt.director.setMapRecords(p.records);
          if (JSON.stringify(p.bots) !== botsBefore) await rt.director.setBotPersonalities(p.bots);
          if (JSON.stringify(p.dedications) !== dedBefore)
            await rt.director.setDedications(p.dedications);
          if ((p.betWindowSec ?? 0) !== betBefore) await rt.director.setBetWindow(p.betWindowSec);
          if ((p.antiIdle ?? 0) !== aiBefore) await rt.director.setAntiIdle(p.antiIdle);
          if ((p.skillCurve ?? true) !== curveBefore)
            await rt.director.setSkillCurve(p.skillCurve ?? true);
          if ((p.lanes ?? 0) !== lanesBefore) await rt.director.setLanes(p.lanes);
          if ((p.spectateHz ?? 0) !== specBefore) await rt.director.setSpectateHz(p.spectateHz);
          if (changed) await rt.director.refresh();
        }
        return;
      }
      case 'asset.request': {
        const id = msg.id;
        const req = msg.payload;
        // A few at a time: the bridge also drives the games (the website asks again later).
        if (this.assetsWaiting >= 24) {
          this.sendAsset(id, { ok: false, error: 'busy' });
          return;
        }
        this.assetsWaiting++;
        const asked = Date.now();
        this.assetQueue = this.assetQueue
          .then(() => this.answerAsset(id, req, asked))
          .finally(() => this.assetsWaiting--);
        return;
      }
      case 'command': {
        const { commandId, command } = msg.payload;
        try {
          await this.handleCommand(command);
          this.reply(commandId, true);
        } catch (e) {
          this.o.log.warn(`command ${command.kind} failed: ${(e as Error).message}`);
          this.reply(commandId, false, (e as Error).message);
        }
        return;
      }
      default:
        return;
    }
  }

  /** A mesh or texture for a look preview (decision 176), answered with `asset.data`. */
  private async answerAsset(
    re: string,
    req: Extract<WebsiteToBridge, { type: 'asset.request' }>['payload'],
    asked: number,
  ): Promise<void> {
    // Let other messages (the mod, the website) in between two package reads.
    await new Promise((resolve) => setImmediate(resolve));
    // The website gave up after 20 s.
    if (Date.now() - asked > 18_000 || !this.link.connected) return;
    const began = Date.now();
    let payload: AssetPayload;
    try {
      const assets = this.lookAssets;
      if (!assets || this.o.config.server?.id !== req.profileId)
        throw new Error(`no server profile ${req.profileId} on this bridge`);
      if (req.kind === 'level') {
        // Live map (decision 341): the map's geometry, stamped by the map file.
        const file = mapFile(this.o.config.server!.installDir, req.map);
        payload = { ok: true, stamp: mapStamp(file), level: packLevel(readLevel(file)) };
      } else
        payload =
          req.kind === 'mesh'
            ? { ok: true, stamp: assets.stamp(), mesh: assets.mesh(req.mesh, req.pkg, req.anim) }
            : {
                ok: true,
                stamp: assets.stamp(),
                png: assets.texture(req.name).toString('base64'),
              };
    } catch (e) {
      // Missing or broken in the files (not a passing file system error): worth remembering.
      const missing = !(e as NodeJS.ErrnoException).code;
      payload = { ok: false, missing, error: (e as Error).message.slice(0, 300) };
    }
    // decision 350: the reads hold up the bridge (positions wait), the live map's diagnostics show it
    bridgeLoad.noteAsset(Date.now() - began);
    this.sendAsset(re, payload);
  }

  /** Sends a look preview answer if it fits the protocol (else: not usable). */
  private sendAsset(re: string, payload: AssetPayload): void {
    const checked = AssetData.shape.payload.safeParse(payload);
    try {
      this.link.send(
        'asset.data',
        checked.success ? payload : { ok: false, missing: true, error: 'too large or malformed' },
        re,
      );
    } catch {
      // offline: the website gives up on its own
    }
  }

  private reply(commandId: string, ok: boolean, error?: string) {
    try {
      this.link.send('command.ack', { commandId, ok, ...(error ? { error } : {}) });
    } catch {
      // connection lost; the website times the command out
    }
  }

  private requireRuntime(tournamentId: string): Runtime {
    const rt = this.runtime;
    if (!rt || rt.tournamentId !== tournamentId)
      throw new Error(`tournament ${tournamentId} is not running here`);
    return rt;
  }

  private async handleCommand(cmd: AgentCommand): Promise<void> {
    switch (cmd.kind) {
      case 'tournament.run':
        return this.run(cmd.tournamentId, cmd.profileId, cmd.botPool, cmd.lane ?? false);
      case 'tournament.leave':
        // Parallel matches: this extra server is no longer needed (decision 291).
        if (this.runtime?.tournamentId !== cmd.tournamentId) return;
        this.o.log.info(`extra server of ${cmd.tournamentId} released: stopping the game server`);
        return this.dispose();
      case 'tournament.forceStart':
        return this.requireRuntime(cmd.tournamentId).director.forceStart();
      case 'tournament.pause':
        return this.requireRuntime(cmd.tournamentId).director.pause(cmd.reason);
      case 'tournament.resume':
        return this.requireRuntime(cmd.tournamentId).director.resume();
      case 'tournament.abort': {
        const rt = this.requireRuntime(cmd.tournamentId);
        await rt.director.abort(cmd.reason);
        return this.dispose();
      }
      case 'announce': {
        if (!this.runtime) throw new Error('no tournament is running');
        return this.runtime.director.announce(cmd.message);
      }
      case 'access.upsert': {
        const list = [...(this.access.get(cmd.tournamentId) ?? [])];
        for (const e of cmd.entries) {
          const i = list.findIndex((x) => x.userId === e.userId);
          if (i >= 0) list[i] = e;
          else list.push(e);
        }
        this.access.set(cmd.tournamentId, list);
        if (this.runtime?.tournamentId === cmd.tournamentId)
          await this.runtime.director.setAccess(list);
        return;
      }
      case 'access.revoke': {
        const list = (this.access.get(cmd.tournamentId) ?? []).filter(
          (x) => !cmd.userIds.includes(x.userId),
        );
        this.access.set(cmd.tournamentId, list);
        if (this.runtime?.tournamentId === cmd.tournamentId)
          await this.runtime.director.setAccess(list);
        return;
      }
      case 'server.stop':
        await this.runtime?.server?.stop();
        return;
      case 'match.restart':
        if (this.runtime?.tournamentId !== cmd.tournamentId)
          throw new Error(`tournament ${cmd.tournamentId} is not running here`);
        return this.runtime.director.restartGame(cmd.matchId);
      case 'match.forfeitRun':
        if (this.runtime?.tournamentId !== cmd.tournamentId)
          throw new Error(`tournament ${cmd.tournamentId} is not running here`);
        return this.runtime.director.forfeitRun(cmd.matchId);
      case 'inventory.rescan':
        return this.rescan(cmd.profileId);
    }
  }

  private profileConfig(profileId: string) {
    const s = this.o.config.server;
    if (!s || s.id !== profileId) throw new Error(`no server profile ${profileId} on this bridge`);
    return s;
  }

  /** Asks the mod about the bot classes without a current answer. */
  private describeModels(): void {
    const s = this.o.config.server;
    if (!s || !this.models) return;
    try {
      const lines = this.models.requests(readAssets(s.installDir).botClasses.map((c) => c.name));
      if (lines.length) this.o.mod.send(lines);
    } catch (e) {
      this.o.log.warn(`cannot ask the mod about bot classes: ${(e as Error).message}`);
    }
  }

  /** New answers reach the website together, a moment after the last one. */
  private queueModels(): void {
    this.modelsUnsent = true;
    if (this.modelsTimer) this.o.clock.clearTimeout(this.modelsTimer);
    this.modelsTimer = this.o.clock.setTimeout(() => {
      this.modelsTimer = undefined;
      this.sendModels();
    }, 1000);
  }

  private sendModels(): void {
    const s = this.o.config.server;
    if (!s || !this.models) return;
    try {
      this.link.send('agent.classDefaults', {
        profileId: s.id,
        classDefaults: this.models.models(),
      });
      this.modelsUnsent = false;
    } catch {
      // offline: sent when the link is back (or with the next inventory scan)
    }
  }

  private async rescan(profileId: string): Promise<void> {
    const profile = this.profileConfig(profileId);
    const inv = scanInventory(profile, { readMeta: true });
    this.maps = inv.maps;
    this.link.send('agent.inventory', {
      profileId,
      adapter: 'ut99-dm',
      maps: inv.maps,
      bots: inv.bots,
      packages: inv.packages,
      assets: { ...inv.assets, classDefaults: this.models?.models() ?? [] },
      scannedAt: new Date(this.o.clock.now()).toISOString(),
      warnings: inv.warnings,
      ...(this.lookAssets ? { assetStamp: this.lookAssets.stamp() } : {}),
    });
    this.modelsUnsent = false;
  }

  private async run(
    tournamentId: string,
    profileId: string,
    botPool: BotSpec[],
    lane = false,
  ): Promise<void> {
    if (this.runtime?.tournamentId === tournamentId) return; // already running (website resent it)
    if (this.runtime) throw new Error(`busy with tournament ${this.runtime.tournamentId}`);
    const profile = this.profileConfig(profileId);
    const events = await this.store.load(tournamentId);
    const created = events[0];
    if (!created || created.type !== 'tournament.created')
      throw new Error(`no event log for ${tournamentId}`);
    const rules = parseRules(created.data.settings.game.rules);
    const mode = gameModeOf(created.data.settings);

    let server: ServerProcess | undefined;
    const cleanups: (() => void)[] = [];
    if (profile.manage) {
      const inv = scanInventory(profile, { readMeta: false });
      const problems = inv.maps.length ? validateAgainstInventory(rules, inv, mode) : [];
      if (problems.length) throw new Error(`tournament cannot run: ${problems.join('; ')}`);
      const prepared = prepareServer(
        profile,
        rules,
        {
          bridgeHost: this.o.config.mod.host,
          bridgePort: this.o.config.mod.port,
          sharedKey: this.o.config.mod.sharedKey,
        },
        undefined,
        mode,
        created.data.settings.teamSize,
        botPackages(profile.installDir, botRefs(botPool, events)),
      );
      this.o.log.info(`wrote ${prepared.iniPath}`);
      server = new ServerProcess({ log: this.o.log, clock: this.o.clock });
      const markRunning = () => server?.markRunning();
      this.o.mod.on('hello', markRunning);
      cleanups.push(() => this.o.mod.off('hello', markRunning));
      server.on('state', () => this.sendStatus());
      server.start({ binary: prepared.binary, args: prepared.args, cwd: prepared.systemDir });
    }

    const director = new MatchDirector({
      tournamentId,
      agentId: this.o.config.agentId,
      store: this.store,
      mod: this.o.mod,
      clock: this.o.clock,
      log: this.o.log,
      access: this.access.get(tournamentId) ?? [],
      botPool,
      maps: this.maps,
      ...(this.records.get(tournamentId) ? { mapRecords: this.records.get(tournamentId) } : {}),
      ...(this.botPersonas.get(tournamentId)
        ? { botPersonalities: this.botPersonas.get(tournamentId) }
        : {}),
      dedications: this.dedications.get(tournamentId) ?? [],
      betWindowSec: this.betWindows.get(tournamentId) ?? 0,
      antiIdle: this.antiIdle.get(tournamentId) ?? 0,
      skillCurve: this.skillCurve.get(tournamentId) ?? true,
      spectateHz: this.spectateHz.get(tournamentId) ?? 0,
      ...(lane ? { lane: true } : { lanes: this.lanes.get(tournamentId) ?? 0 }),
      ...(this.o.timing ? { timing: this.o.timing } : {}),
    });
    director.on('live', (info: LiveInfo) => {
      try {
        this.link.send('match.live', info);
      } catch {
        // telemetry is best effort
      }
    });
    director.on('feed', (entry: KillFeedEntry) => {
      try {
        this.link.send('match.feed', entry);
      } catch {
        // the kill feed is best effort
      }
    });
    director.on('state', (state: LiveState) => {
      try {
        this.link.send('match.state', state);
      } catch {
        // live data is best effort
      }
    });
    director.on('pos', (sample: PosSample) => {
      try {
        this.link.send('match.pos', sample);
      } catch {
        // the live map is best effort
      }
    });
    director.on('thought', (t: BotThought) => this.botLog?.add(t));
    director.on('finished', (champion: string) =>
      this.o.log.info(`tournament finished, champion ${champion}`),
    );
    director.on('shutdown', () => {
      this.o.log.info('post-tournament time is over, stopping the game server');
      void this.dispose();
    });
    director.on('aborted', () => void this.dispose());
    this.runtime = {
      tournamentId,
      director,
      ...(server ? { server } : {}),
      cleanup: () => cleanups.forEach((f) => f()),
    };
    await director.start();
    if (!lane) await director.openCheckIn(profileId);
    this.o.log.info(`running tournament ${tournamentId}${lane ? ' (extra server)' : ''}`);
    this.sendStatus();
  }

  private async dispose(): Promise<void> {
    const rt = this.runtime;
    if (!rt) return;
    this.runtime = undefined;
    await rt.director.stop();
    await rt.server?.stop();
    rt.cleanup();
    this.sendStatus();
  }

  sendStatus(): void {
    if (!this.link.connected) return;
    const rt = this.runtime;
    const s = this.o.config.server;
    try {
      this.link.send('server.status', {
        state: rt?.server?.state ?? (this.o.mod.connected ? 'running' : 'stopped'),
        ...(s ? { profileId: s.id, port: s.port } : {}),
        ...(rt ? { tournamentId: rt.tournamentId } : {}),
        ...(rt?.server?.pid ? { pid: rt.server.pid } : {}),
        ...(rt?.server ? { uptimeSec: rt.server.uptimeSec } : {}),
        ...(this.level && this.o.mod.connected ? { map: this.level } : {}),
        modConnected: this.o.mod.connected,
        players: rt?.director.connectedPlayers() ?? [],
      });
    } catch {
      // not connected
    }
  }
}

/** Class, skin and face names of the tournament's bots (pool and the seeded entrants). */
export function botRefs(botPool: readonly BotSpec[], events: readonly unknown[]): string[] {
  const refs = botPool.flatMap((b) => [b.botClass, b.skin, b.face]);
  const text = JSON.stringify(events);
  for (const m of text.matchAll(/"(?:botClass|skin|face)":"([^"]{1,128})"/g)) refs.push(m[1]);
  return refs.filter((r): r is string => !!r);
}
