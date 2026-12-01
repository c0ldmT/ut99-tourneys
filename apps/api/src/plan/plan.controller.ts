import { Body, Controller, Get, HttpCode, Inject, Post, Query } from '@nestjs/common';
import type { z } from 'zod';
import { AdminOnly } from '../auth/guard.js';
import { ZodPipe } from '../common/http.js';
import { DurationsQuery, FitBody, PlanQuery, PlanService } from './plan.service.js';

/** The resource plan (decision 408): servers, planned times, free gaps, durations. */
@AdminOnly()
@Controller('admin/plan')
export class PlanController {
  constructor(@Inject(PlanService) private readonly plan: PlanService) {}

  @Get()
  week(@Query(new ZodPipe(PlanQuery)) q: z.infer<typeof PlanQuery>) {
    return this.plan.week(q);
  }

  @Get('durations')
  durations(@Query(new ZodPipe(DurationsQuery)) q: z.infer<typeof DurationsQuery>) {
    return this.plan.durations(q);
  }

  /** Measured game per mode and runs per series: the tournament form's estimate. */
  @Get('pace')
  pace() {
    return this.plan.pace();
  }

  /** Where a new series' starts of the next weeks would run (nothing is saved). */
  @Post('fit')
  @HttpCode(200)
  fit(@Body(new ZodPipe(FitBody)) body: z.infer<typeof FitBody>) {
    return this.plan.fit(body);
  }
}
