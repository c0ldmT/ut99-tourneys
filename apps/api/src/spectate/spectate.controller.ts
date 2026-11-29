import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminOnly } from '../auth/guard.js';
import { notFound, PatchPipe, ZodPipe } from '../common/http.js';
import { SettingsService } from '../settings/settings.service.js';
import { TournamentsService } from '../tournaments/tournaments.service.js';
import { SpectateSettingsSchema, spectateConfig, type SpectateSettings } from './spectate.js';
import { SpectateService } from './spectate.service.js';
import { SpectateDiagReportSchema, type SpectateDiagReport } from './spectate-diag.js';

/**
 * A stream to a browser with this much unsent (it does not keep up): samples are left out until
 * it caught up (decision 350; old positions are worth nothing, the next sample replaces them).
 */
export const STREAM_BACKLOG_MAX = 64 * 1024;
/** The streams send a `ping` event this often (the browser reopens a silent stream). */
export const STREAM_PING_MS = 10_000;
/** A browser's diagnostics are taken at most this often per page and match. */
const REPORT_EVERY_MS = 5000;

/**
 * Live map (experimental, decision 341), for everybody logged in: the positions of a running
 * game as an event stream, a map's geometry and the stored tracks of played games. Everything
 * answers "not found" while the setting is off. The setting itself: admins.
 */
@Controller()
export class SpectateController {
  /** When a page last reported (client|match). */
  private readonly reported = new Map<string, number>();

  constructor(
    @Inject(SpectateService) private readonly svc: SpectateService,
    @Inject(SettingsService) private readonly settings: SettingsService,
    @Inject(TournamentsService) private readonly tournaments: TournamentsService,
  ) {}

  /** On or off and samples per second; the running servers get it at once. */
  @AdminOnly()
  @Put('spectate/settings')
  set(@Body(new PatchPipe(SpectateSettingsSchema.partial())) body: Partial<SpectateSettings>) {
    const s = this.settings.setSpectate(body);
    this.tournaments.resyncActive();
    return { ...s.spectate, ...spectateConfig(s) };
  }

  /**
   * Server-sent events `pos` (one sample of the match's positions, held back like the live state
   * while a human plays). `match`: of that match, else every match of the tournament.
   */
  @Get('tournaments/:id/spectate/stream')
  stream(
    @Param('id') id: string,
    @Query('match') match: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    this.on();
    this.tournaments.require(id);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');
    // each sample with the time it is written (`st`, decision 360): the browser tells pauses of
    // the network from pauses of the website
    const pos = (s: unknown) =>
      `event: pos\ndata: ${JSON.stringify(s).slice(0, -1)},"st":${Date.now()}}\n\n`;
    const first = this.svc.latestOf(id, match || undefined);
    if (first) res.write(pos(first));
    this.svc.countStream(id, 1);
    const unsubscribe = this.svc.subscribe(id, (s) => {
      if (match && s.matchId !== match) return;
      // a browser that does not keep up gets no backlog of old positions (decision 350)
      if (res.writableLength > STREAM_BACKLOG_MAX)
        return this.svc.noteStream(s, res.writableLength, true);
      res.write(pos(s));
      this.svc.noteStream(s, res.writableLength, false);
    });
    // an event (not a comment): the browser sees it and reopens a stream that fell silent
    const heartbeat = setInterval(() => res.write('event: ping\ndata: 1\n\n'), STREAM_PING_MS);
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
      this.svc.countStream(id, -1);
    });
  }

  /**
   * The geometry of the map a match plays (a live match: its game now; else `game`/`run` of a
   * stored track), gzip JSON (`LevelPreview`).
   */
  @Get('tournaments/:id/spectate/level')
  async level(
    @Param('id') id: string,
    @Query('match') match: string,
    @Query('game') game: string | undefined,
    @Query('run') run: string | undefined,
    @Res() res: Response,
  ) {
    this.on();
    if (!match) throw notFound('live map of {name}', { name: id });
    const g = game ? Number(game) : undefined;
    const { map, agents } = this.svc.mapOf(id, match, g, run ? Number(run) : undefined);
    const began = Date.now();
    let gz: Buffer;
    try {
      gz = await this.svc.level(map, agents);
    } catch (e) {
      if (g === undefined) this.svc.noteAsset(id, match, 'level', map, Date.now() - began, false);
      throw e;
    }
    if (g === undefined) this.svc.noteAsset(id, match, 'level', map, Date.now() - began, true);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      // never from the browser's cache (decision 365): the live map changes with the game, and a
      // tournament made again under the same name has the same id and match ids
      'Cache-Control': 'private, no-cache',
    });
    res.end(gz);
  }

  /**
   * A texture of the map (3D view, decision 342) as PNG; `name` as the level lists it. Live and
   * replay ask the same URL (decision 356); `game` only says that it is not for a live game.
   */
  @Get('tournaments/:id/spectate/texture')
  async texture(
    @Param('id') id: string,
    @Query('match') match: string,
    @Query('game') game: string | undefined,
    @Query('name') name: string,
    @Res() res: Response,
  ) {
    this.on();
    if (!match || !name) throw notFound('live map of {name}', { name: id });
    const agents = this.svc.agentsOf(id, match);
    const began = Date.now();
    const live = game === undefined;
    let png: Buffer;
    try {
      png = await this.svc.texture(name, agents);
    } catch (e) {
      if (live) this.svc.noteAsset(id, match, 'texture', name, Date.now() - began, false);
      throw e;
    }
    if (live) this.svc.noteAsset(id, match, 'texture', name, Date.now() - began, true);
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=86400' });
    res.end(png);
  }

  /** The bots' looks for the 3D models (decision 344) and whether it is a team game. */
  @Get('tournaments/:id/spectate/looks')
  looks(@Param('id') id: string) {
    this.on();
    return this.svc.looks(id);
  }

  /** Games (runs) of a match with a stored track. */
  @Get('tournaments/:id/matches/:match/tracks')
  tracks(@Param('id') id: string, @Param('match') match: string) {
    this.on();
    this.tournaments.require(id);
    return this.svc.tracksOf(id, match);
  }

  /** The track of a game (run): gzip JSON, two samples a second. */
  @Get('tournaments/:id/matches/:match/tracks/:game/:run')
  track(
    @Param('id') id: string,
    @Param('match') match: string,
    @Param('game', ParseIntPipe) game: number,
    @Param('run', ParseIntPipe) run: number,
    @Res() res: Response,
  ) {
    this.on();
    this.tournaments.require(id);
    const gz = this.svc.track(id, match, game, run);
    if (!gz) throw notFound('live map of {name}', { name: match });
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Cache-Control': 'private, no-cache',
    });
    res.end(gz);
  }

  /**
   * A browser's diagnostics of a live match (decision 350), kept with the game's file. At most
   * one per page and match every few seconds; nothing is answered.
   */
  @Post('tournaments/:id/spectate/diag')
  @HttpCode(204)
  report(
    @Param('id') id: string,
    @Body(new ZodPipe(SpectateDiagReportSchema)) body: SpectateDiagReport,
  ): void {
    this.on();
    this.tournaments.require(id);
    const key = `${body.client}|${id}|${body.match}`;
    const now = Date.now();
    if (now - (this.reported.get(key) ?? 0) < REPORT_EVERY_MS) return;
    this.reported.set(key, now);
    if (this.reported.size > 2000)
      for (const [k, at] of this.reported) if (now - at > 60_000) this.reported.delete(k);
    this.svc.report(id, body);
  }

  /** Stored diagnostics (newest first), for the owner to hand in. */
  @AdminOnly()
  @Get('spectate/diag')
  diagList() {
    return this.svc.diagList();
  }

  /** The diagnostics of the last `hours` (default 24) in one file. */
  @AdminOnly()
  @Get('spectate/diag/bundle')
  diagBundle(@Query('hours') hours: string | undefined, @Res() res: Response) {
    const h = Math.min(24 * 14, Math.max(1, Number(hours) || 24));
    res.writeHead(200, {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="live-map-diag-${h}h.json.gz"`,
      'Cache-Control': 'no-store',
    });
    res.end(this.svc.diagBundle(h));
  }

  /** One stored diagnostics file. */
  @AdminOnly()
  @Get('spectate/diag/:tournament/:file')
  diagFile(
    @Param('tournament') tournament: string,
    @Param('file') file: string,
    @Res() res: Response,
  ) {
    const gz = this.svc.diagRead(tournament, file);
    if (!gz) throw notFound('live map of {name}', { name: file });
    res.writeHead(200, {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="${tournament}-${file}"`,
      'Cache-Control': 'no-store',
    });
    res.end(gz);
  }

  private on(): void {
    if (!this.svc.enabled()) throw notFound('live map of {name}', { name: '-' });
  }
}
