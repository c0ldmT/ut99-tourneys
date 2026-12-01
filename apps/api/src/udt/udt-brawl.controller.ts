import { Body, Controller, Get, Inject, Post, Put } from '@nestjs/common';
import { z } from 'zod';
import { AdminOnly, CurrentUser } from '../auth/guard.js';
import type { User } from '../auth/users.service.js';
import { ZodPipe } from '../common/http.js';
import { UdtBrawlService } from './udt-brawl.service.js';

const BotId = z.string().min(1).max(64).nullable().default(null);
const EnterBody = z.object({ botId: BotId });
const AutoBody = z.object({ auto: z.boolean(), botId: BotId });

/** Neuro Brawl (decision 398): the week's free for all of every manager's bot. */
@Controller('udt/brawl')
export class UdtBrawlController {
  constructor(@Inject(UdtBrawlService) private readonly brawl: UdtBrawlService) {}

  /** The week's brawl: time, mode, map, limits, field, own entry and standing, prizes, hall. */
  @Get()
  view(@CurrentUser() user: User) {
    return this.brawl.view(user);
  }

  /** Enters the team with a bot (null: its strongest of the deathmatch lineup). */
  @Post('enter')
  enter(@CurrentUser() user: User, @Body(new ZodPipe(EnterBody)) body: { botId: string | null }) {
    return this.brawl.enter(user, body.botId);
  }

  /** Leaves the week's brawl ("enter automatically" keeps out of it). */
  @Post('leave')
  leave(@CurrentUser() user: User) {
    return this.brawl.leave(user);
  }

  /** "Enter automatically" and the bot to send. */
  @Put('auto')
  auto(
    @CurrentUser() user: User,
    @Body(new ZodPipe(AutoBody)) body: { auto: boolean; botId: string | null },
  ) {
    return this.brawl.setAuto(user, body.auto, body.botId);
  }

  @AdminOnly()
  @Get('admin')
  admin() {
    return this.brawl.adminView();
  }

  /** The week's brawl in a few minutes (a test, or an evening planned by hand): drawn at once. */
  @AdminOnly()
  @Post('admin/start')
  start(
    @Body(new ZodPipe(z.object({ minutes: z.number().int().min(2).max(240).default(5) })))
    body: {
      minutes: number;
    },
  ) {
    return this.brawl.startSoon(body.minutes);
  }
}
