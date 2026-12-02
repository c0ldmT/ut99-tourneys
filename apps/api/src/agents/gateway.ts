import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  BridgeToWebsiteSchema,
  type BridgeToWebsite,
  type TournamentEvent,
} from '@tourney/protocol';
import { WebSocketServer, type WebSocket } from 'ws';
import { ServerActivity } from '../common/activity.js';
import { LOGGER, type ApiLogger } from '../common/logger.js';
import { EventLogService } from '../tournaments/event-log.service.js';
import { SettingsService } from '../settings/settings.service.js';
import { heldBack, LiveHub } from '../tournaments/hub.js';
import { LiveRecorder } from '../tournaments/live-recorder.js';
import { ACTIVE_PHASES, TournamentsService } from '../tournaments/tournaments.service.js';
import { ServerProblems } from '../admin/problems.js';
import { AgentsService } from './agents.service.js';
import { AgentConnections } from './connections.js';
import { SpectateService } from '../spectate/spectate.service.js';

export const AGENT_PATH = '/api/agent';

/**
 * WebSocket endpoint for bridge agents (see packages/protocol/src/agent.ts). The bridge opens
 * the connection (outbound, works behind NAT) and authenticates with its agent token.
 */
@Injectable()
export class AgentGateway {
  private wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  constructor(
    @Inject(AgentsService) private readonly agents: AgentsService,
    @Inject(AgentConnections) private readonly connections: AgentConnections,
    @Inject(EventLogService) private readonly log: EventLogService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
    @Inject(LiveHub) private readonly hub: LiveHub,
    @Inject(LiveRecorder) private readonly recorder: LiveRecorder,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(LOGGER) private readonly logger: ApiLogger,
    @Inject(ServerProblems) private readonly problems: ServerProblems,
    @Inject(SpectateService) private readonly spectate: SpectateService,
    @Optional() @Inject(ServerActivity) private readonly activity?: ServerActivity,
  ) {
    this.connections.onChange((agentId, online) => {
      for (const t of this.tournaments.byAgent(agentId)) {
        this.hub.publish(t.id, { type: 'agent', online });
      }
    });
  }

  attach(server: Server): void {
    server.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const url = new URL(req.url ?? '/', 'http://x');
      if (url.pathname !== AGENT_PATH) return; // other upgrade handlers may take it
      const auth = req.headers.authorization ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
      const agent = token ? this.agents.byToken(token) : undefined;
      if (!agent) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        this.logger.warn(`agent connection with an invalid token from ${req.socket.remoteAddress}`);
        return;
      }
      this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(agent.id, ws));
    });
  }

  close(): void {
    this.connections.closeAll();
    this.wss.close();
  }

  private onConnection(agentId: string, ws: WebSocket) {
    this.logger.info(`agent ${agentId} connected`);
    let alive = true;
    const ping = setInterval(() => {
      if (!alive) return ws.terminate();
      alive = false;
      ws.ping();
    }, 30_000);
    ws.on('pong', () => (alive = true));
    ws.on('message', (data) => {
      alive = true;
      let msg: BridgeToWebsite;
      try {
        const parsed = BridgeToWebsiteSchema.safeParse(JSON.parse(String(data)));
        if (!parsed.success) {
          this.logger.warn(
            `agent ${agentId}: invalid message: ${parsed.error.message.slice(0, 300)}`,
          );
          return;
        }
        msg = parsed.data;
      } catch {
        this.logger.warn(`agent ${agentId}: message is not JSON`);
        return;
      }
      // a long block names the bridge's message it came with (decision 359)
      const end = this.activity?.track(`agent ${agentId} ${msg.type}`);
      try {
        this.handle(agentId, ws, msg);
      } catch (e) {
        this.logger.error(`agent ${agentId}: ${msg.type}: ${(e as Error).stack ?? e}`);
      } finally {
        end?.();
      }
    });
    ws.on('close', () => {
      clearInterval(ping);
      this.connections.unregister(agentId, ws);
      this.logger.info(`agent ${agentId} disconnected`);
    });
    ws.on('error', (e) => this.logger.warn(`agent ${agentId}: ${e.message}`));
  }

  private handle(agentId: string, ws: WebSocket, msg: BridgeToWebsite) {
    switch (msg.type) {
      case 'agent.hello': {
        const p = msg.payload;
        if (p.agentId !== agentId) {
          this.logger.warn(`agent ${agentId} introduced itself as ${p.agentId}; using ${agentId}`);
        }
        this.connections.register(agentId, ws);
        this.agents.saveHello(agentId, {
          agentVersion: p.agentVersion,
          os: p.os,
          arch: p.arch,
          adapters: p.adapters,
          profiles: p.profiles,
          ...(p.activeTournamentId ? { activeTournamentId: p.activeTournamentId } : {}),
        });
        this.connections.send(agentId, {
          type: 'agent.welcome',
          re: msg.id,
          payload: { agentId, serverTime: Date.now() },
        });
        // Bring the agent's copies of the logs up to date, then resume what it should be running.
        this.tournaments.forgetSynced(agentId);
        for (const t of this.tournaments.byAgent(agentId)) {
          const known = p.knownSeq[t.id];
          if (known === undefined && t.phase === 'draft') continue;
          if (known !== undefined && known === t.headSeq) continue;
          this.tournaments.syncToAgent(t, known ?? 0);
        }
        const active = this.tournaments
          .byAgent(agentId)
          .find((t) => ACTIVE_PHASES.includes(t.phase));
        if (active) {
          this.tournaments
            .run(active.id)
            .catch((e: Error) =>
              this.logger.warn(`resume ${active.id} on ${agentId}: ${e.message}`),
            );
        }
        // An extra server of a running tournament goes on with it (decision 291).
        this.tournaments.resumeLanesOn(agentId, p.knownSeq);
        return;
      }
      case 'events.append': {
        const { tournamentId, baseSeq, events } = msg.payload;
        const t = this.tournaments.get(tournamentId);
        if (!t || !this.tournaments.servesTournament(t, agentId)) {
          this.connections.send(agentId, {
            type: 'events.ack',
            re: msg.id,
            payload: { tournamentId, accepted: false, events: [], reason: 'not your tournament' },
          });
          return;
        }
        const actor = { kind: 'bridge' as const, id: agentId };
        const res = this.log.append(
          tournamentId,
          baseSeq,
          events.map((e) => ({ ...e, actor })),
        );
        if (!res.accepted) this.logger.warn(`events from ${agentId} rejected: ${res.reason}`);
        this.connections.send(agentId, {
          type: 'events.ack',
          re: msg.id,
          payload: res.accepted
            ? { tournamentId, accepted: true, events: res.events }
            : { tournamentId, accepted: false, events: res.missing, reason: res.reason },
        });
        if (res.accepted) {
          this.recordEnds(tournamentId, res.events);
          const head = res.projection.headSeq;
          this.tournaments.markSynced(tournamentId, agentId, head);
          // Parallel matches (decision 291): the other servers of the tournament get the events.
          const now = this.tournaments.get(tournamentId);
          if (now && now.lanesJson !== '[]')
            this.tournaments.syncServers(now, head - res.events.length, agentId);
        }
        if (res.accepted && res.events.some((e) => e.type === 'match.result')) {
          for (const e of res.events)
            if (e.type === 'match.result') this.hub.clearLive(tournamentId, e.data.result.matchId);
          // Bets were decided: the bots' personalities (bet news) go to the bridges.
          const t = this.tournaments.get(tournamentId);
          if (t)
            for (const a of this.tournaments.serversOf(t))
              this.tournaments.syncToAgent(t, res.projection.headSeq, a);
        }
        if (res.accepted) this.tournaments.releaseLanes(tournamentId);
        if (res.accepted && res.events.some((e) => e.type === 'match.called')) {
          // The access list puts the players of the current match first (64 entries at most).
          void this.tournaments.refreshAccessForMatch(tournamentId);
        }
        return;
      }
      case 'tournament.resync': {
        // A server's copy of the log has a gap (decision 422): the log again from its end.
        const { tournamentId, knownSeq } = msg.payload;
        const t = this.tournaments.get(tournamentId);
        if (!t || !this.tournaments.servesTournament(t, agentId)) return;
        this.logger.warn(`agent ${agentId}: copy of ${tournamentId} ends at ${knownSeq}, resync`);
        this.tournaments.markSynced(tournamentId, agentId, knownSeq);
        this.tournaments.syncToAgent(t, knownSeq, agentId, { eventsOnly: agentId !== t.agentId });
        return;
      }
      case 'command.ack':
        this.connections.ack(msg.payload.commandId, msg.payload.ok, msg.payload.error);
        return;
      case 'asset.data':
        this.connections.answer(agentId, msg);
        return;
      case 'server.status': {
        this.connections.setStatus(agentId, msg.payload);
        this.agents.touch(agentId);
        return;
      }
      case 'agent.inventory': {
        const p = msg.payload;
        this.agents.saveInventory(agentId, p.profileId, p, p.scannedAt);
        return;
      }
      case 'agent.classDefaults': {
        const p = msg.payload;
        this.agents.saveClassDefaults(agentId, p.profileId, p.classDefaults);
        return;
      }
      case 'match.live': {
        const t = this.tournaments.get(msg.payload.tournamentId);
        if (!t || !this.tournaments.servesTournament(t, agentId)) return;
        this.hub.publish(t.id, { type: 'live', data: msg.payload });
        this.recorder.telemetry(t.id, msg.payload);
        return;
      }
      case 'match.feed': {
        const t = this.tournaments.get(msg.payload.tournamentId);
        if (!t || !this.tournaments.servesTournament(t, agentId)) return;
        this.recorder.feed(t.id, msg.payload);
        const e = msg.payload;
        const delay = e.humans ? this.delayMs() : 0;
        if (heldBack(e)) this.hub.publish(t.id, { type: 'feed', data: e }, delay);
        else if (delay && e.kind === 'kill') {
          // Kills stay live, without what tells the state (health, amplifier, where); the
          // replay keeps all of it.
          const { killerHealth: _h, distance: _d, amp: _a, ...live } = e;
          this.hub.publish(t.id, { type: 'feed', data: live });
        } else this.hub.publish(t.id, { type: 'feed', data: e });
        return;
      }
      case 'match.state': {
        const t = this.tournaments.get(msg.payload.tournamentId);
        if (!t || !this.tournaments.servesTournament(t, agentId)) return;
        // With the split times of Monster Hunt objectives (decision 340).
        const state = this.recorder.state(t.id, msg.payload);
        // live map (decision 419): health, armour and powerups go into the game's track
        this.spectate.onState(state);
        const delay = state.humans ? this.delayMs() : 0;
        this.hub.publish(t.id, { type: 'state', data: state }, delay);
        return;
      }
      case 'match.pos':
        // Live map (experimental, decision 341).
        this.spectate.onPos(agentId, msg.payload);
        return;
      case 'agent.log': {
        const line = `agent ${agentId}: ${msg.payload.message}`;
        if (msg.payload.level === 'error') this.logger.error(line);
        else if (msg.payload.level === 'warn') this.logger.warn(line);
        else this.logger.debug(line);
        if (msg.payload.level === 'error' || msg.payload.level === 'warn')
          this.problems.add(agentId, msg.payload.level, msg.payload.message);
        return;
      }
    }
  }

  /** Delay of the live state, items and thoughts while a human plays (setting). */
  private delayMs(): number {
    return this.settings.get().live.delaySec * 1000;
  }

  /** Games (runs) that ended get their replay stored. */
  private recordEnds(tournamentId: string, events: readonly TournamentEvent[]): void {
    for (const e of events) {
      if (e.type === 'match.runFinished')
        this.recorder.finish(tournamentId, e.data.matchId, e.data.game, true);
      else if (e.type === 'match.gameFinished')
        this.recorder.finish(tournamentId, e.data.matchId, e.data.game);
      else if (e.type === 'match.result')
        this.recorder.finishMatch(tournamentId, e.data.result.matchId);
      else if (e.type === 'tournament.finished' || e.type === 'tournament.aborted')
        this.recorder.finishAll(tournamentId);
    }
  }
}
