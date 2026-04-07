import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { BotModule } from './bot/bot.module';
import { DocsModule } from './docs/docs.module';
import { SharedModule } from './shared/shared.module';

@Module({
  imports: [SharedModule, DocsModule, BotModule],
  controllers: [AppController],
})
export class AppModule {}
