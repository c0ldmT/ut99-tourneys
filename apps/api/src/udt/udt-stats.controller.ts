import { Controller, Get, Inject, Query } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../common/http.js';
import { UdtStatsService } from './udt-stats.service.js';
import { UdtService } from './udt.service.js';

const Query_ = z.object({
  season: z.coerce.number().int().min(1).optional(),
  comp: z.enum(['league', 'cup', 'challenge']).optional(),
});
type Query_ = z.infer<typeof Query_>;

/** Dream Team statistics (decision 423): a world of the statistics page, any logged-in user. */
@Controller('stats/udt')
export class UdtStatsController {
  constructor(
    @Inject(UdtStatsService) private readonly svc: UdtStatsService,
    @Inject(UdtService) private readonly udt: UdtService,
  ) {}

  @Get()
  view(@Query(new ZodPipe(Query_)) q: Query_) {
    this.udt.assertOn();
    const season = q.season ?? this.svc.defaultSeason();
    if (season === undefined) return null;
    return this.svc.view(season, q.comp ?? null);
  }
}
