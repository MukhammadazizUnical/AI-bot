import { Module } from '@nestjs/common';
import { DocsModule } from '../docs/docs.module';
import { SharedModule } from '../shared/shared.module';
import { BotController } from './bot.controller';
import { FaqMemoryService } from './faq-memory.service';
import { BotService } from './bot.service';
import { ConfidenceService } from './confidence.service';
import { GeminiService } from './gemini.service';
import { SessionService } from './session.service';
import { SupportService } from './support.service';
import { TelegramPollingService } from './telegram-polling.service';

@Module({
  imports: [SharedModule, DocsModule],
  controllers: [BotController],
  providers: [
    BotService,
    FaqMemoryService,
    SessionService,
    ConfidenceService,
    GeminiService,
    SupportService,
    TelegramPollingService,
  ],
  exports: [BotService],
})
export class BotModule {}
