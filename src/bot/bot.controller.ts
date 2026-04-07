import { Body, Controller, Get, Post } from '@nestjs/common';
import { DocsIngestionService } from '../docs/docs-ingestion.service';
import { DocsIndexService } from '../docs/docs-index.service';
import { MetricsService } from '../shared/metrics.service';
import { BotService } from './bot.service';
import type { UserMessageDto } from './bot.types';

@Controller('bot')
export class BotController {
  constructor(
    private readonly botService: BotService,
    private readonly docsIngestionService: DocsIngestionService,
    private readonly docsIndexService: DocsIndexService,
    private readonly metricsService: MetricsService,
  ) {}

  @Post('message')
  async receiveMessage(@Body() body: UserMessageDto) {
    return this.botService.handleMessage({
      userId: String(body.userId),
      text: body.text ?? '',
    });
  }

  @Post('refresh-docs')
  async refreshDocs() {
    return this.docsIngestionService.refresh();
  }

  @Get('status')
  getStatus() {
    return {
      ingestion: this.docsIngestionService.getMetadata(),
      index: this.docsIndexService.getStats(),
      metrics: this.metricsService.snapshot(),
    };
  }
}
