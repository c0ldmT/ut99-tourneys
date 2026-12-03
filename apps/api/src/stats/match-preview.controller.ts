import { Controller, Get, Inject, Param } from '@nestjs/common';
import { MatchPreviewService } from './match-preview.service.js';

/** The match page's numbers about both sides (decision 424), any logged-in user. */
@Controller('tournaments')
export class MatchPreviewController {
  constructor(@Inject(MatchPreviewService) private readonly svc: MatchPreviewService) {}

  @Get(':id/matches/:matchId/preview')
  preview(@Param('id') id: string, @Param('matchId') matchId: string) {
    return this.svc.preview(id, matchId);
  }
}
