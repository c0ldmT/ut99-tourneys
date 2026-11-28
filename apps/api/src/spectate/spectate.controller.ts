import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  ParseIntPipe,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AdminOnly } from '../auth/guard.js';
import { notFound, PatchPipe } from '../common/http.js';
import { SettingsService } from '../settings/settings.service.js';
import { TournamentsService } from '../tournaments/tournaments.service.js';
import { SpectateSettingsSchema, spectateConfig, type SpectateSettings } from './spectate.js';
import { SpectateService } from './spectate.service.js';

/**
 * Live map (experimental, decision 341), for everybody logged in: the positions of a running
 * game as an event stream, a map's geometry and the stored tracks of played games. Everything
 * answers "not found" while the setting is off. The setting itself: admins.
 */
@Controller()
export class SpectateController {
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
    const first = this.svc.latestOf(id, match || undefined);
    if (first) res.write(`event: pos\ndata: ${JSON.stringify(first)}\n\n`);
    const unsubscribe = this.svc.subscribe(id, (s) => {
      if (match && s.matchId !== match) return;
      res.write(`event: pos\ndata: ${JSON.stringify(s)}\n\n`);
    });
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    req.on('close', () => {
      clearInterval(heartbeat);
      unsubscribe();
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
    const gz = await this.svc.level(map, agents);
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Cache-Control': 'private, max-age=3600',
    });
    res.end(gz);
  }

  /** A texture of the map (3D view, decision 342) as PNG; `name` as the level lists it. */
  @Get('tournaments/:id/spectate/texture')
  async texture(
    @Param('id') id: string,
    @Query('match') match: string,
    @Query('game') game: string | undefined,
    @Query('run') run: string | undefined,
    @Query('name') name: string,
    @Res() res: Response,
  ) {
    this.on();
    if (!match || !name) throw notFound('live map of {name}', { name: id });
    const { agents } = this.svc.mapOf(
      id,
      match,
      game ? Number(game) : undefined,
      run ? Number(run) : undefined,
    );
    const png = await this.svc.texture(name, agents);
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
      'Cache-Control': 'private, max-age=300',
    });
    res.end(gz);
  }

  private on(): void {
    if (!this.svc.enabled()) throw notFound('live map of {name}', { name: '-' });
  }
}
