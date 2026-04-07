import { Injectable, Logger } from '@nestjs/common';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { SupportPayload } from './bot.types';

@Injectable()
export class SupportService {
  private readonly logger = new Logger(SupportService.name);

  constructor(
    private readonly configService: AppConfigService,
    private readonly metricsService: MetricsService,
  ) {}

  async notify(payload: SupportPayload): Promise<void> {
    this.metricsService.increment('support.notify.attempt');

    const config = this.configService.config;

    try {
      if (config.supportWebhookUrl) {
        await fetch(config.supportWebhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
      }

      if (config.supportTelegramChatId) {
        await fetch(
          `https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: config.supportTelegramChatId,
              text: JSON.stringify(payload, null, 2),
            }),
          },
        );
      }

      this.metricsService.increment('support.notify.success');
    } catch (error) {
      this.metricsService.increment('support.notify.failure');
      this.logger.error(
        `Failed to notify support: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
