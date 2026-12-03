import { Body, Controller, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
import { AdminOnly, CurrentUser } from '../auth/guard.js';
import type { User } from '../auth/users.service.js';
import { ZodPipe } from '../common/http.js';
import {
  AdvanceBody,
  ManagersBody,
  NeuroBody,
  RosterBotBody,
  UdtTestService,
} from './udt-test.service.js';

/** Dream Team test mode (TEST_MODE=1 only, admins): time, market days, simulation, managers. */
@AdminOnly()
@Controller('udt/test')
export class UdtTestController {
  constructor(@Inject(UdtTestService) private readonly test: UdtTestService) {}

  @Get()
  state() {
    return this.test.state();
  }

  @Post('advance')
  @HttpCode(200)
  advance(@Body(new ZodPipe(AdvanceBody)) body: { hours: number }) {
    return this.test.advance(body.hours);
  }

  @Post('market-day')
  @HttpCode(200)
  marketDay() {
    return this.test.marketDay();
  }

  @Post('season-end')
  @HttpCode(200)
  seasonEnd() {
    return this.test.endSeason();
  }

  @Post('league/day')
  @HttpCode(200)
  leagueDay(@CurrentUser() user: User) {
    return this.test.leagueDay(user);
  }

  @Post('league/end')
  @HttpCode(200)
  leagueEnd(@CurrentUser() user: User) {
    return this.test.leagueEnd(user);
  }

  @Post('simulate/:id')
  @HttpCode(200)
  simulate(@CurrentUser() user: User, @Param('id') id: string) {
    return this.test.simulate(id, user);
  }

  @Post('managers')
  @HttpCode(200)
  managers(@Body(new ZodPipe(ManagersBody)) body: { count: number }) {
    return this.test.createManagers(body.count);
  }

  /** Neuro for the caller and a roster bot's level and stamina: a full team for UI reviews. */
  @Post('neuro')
  @HttpCode(200)
  neuro(@CurrentUser() user: User, @Body(new ZodPipe(NeuroBody)) body: { amount: number }) {
    return this.test.neuro(user, body.amount);
  }

  @Post('roster/:botId')
  @HttpCode(200)
  rosterBot(
    @CurrentUser() user: User,
    @Param('botId') botId: string,
    @Body(new ZodPipe(RosterBotBody)) body: { level?: number; stamina?: number },
  ) {
    return this.test.rosterBot(user, botId, body);
  }

  @Post('signatures')
  @HttpCode(200)
  signatures() {
    return this.test.signatures();
  }

  @Post('managers/act')
  @HttpCode(200)
  act() {
    return this.test.act();
  }

  /** Test profiles for the game servers and the challenges' tick now (decision 440). */
  @Post('challenges/tick')
  @HttpCode(200)
  challengesTick() {
    return this.test.challengesTick();
  }

  /** The AI managers answer every waiting challenge now and each makes one (decision 336). */
  @Post('challenges/act')
  @HttpCode(200)
  challengesAct() {
    return this.test.challengesAct();
  }
}
