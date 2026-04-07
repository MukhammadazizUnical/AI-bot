import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { DocsIngestionService } from '../docs/docs-ingestion.service';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { BotService } from './bot.service';
import { BotReply } from './bot.types';

interface TelegramUpdate {
  update_id: number;
  message?: {
    text?: string;
    chat?: {
      id: number;
    };
  };
}

@Injectable()
export class TelegramPollingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TelegramPollingService.name);
  private running = false;
  private offset = 0;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly configService: AppConfigService,
    private readonly botService: BotService,
    private readonly docsIngestionService: DocsIngestionService,
    private readonly metricsService: MetricsService,
  ) {}

  onModuleInit(): void {
    const config = this.configService.config;
    const isTest = process.env.NODE_ENV === 'test';

    if (isTest || !config.telegramPollingEnabled) {
      return;
    }

    this.running = true;
    void this.docsIngestionService.refresh();
    this.scheduleNextPoll(0);
    this.logger.log('Telegram polling started');
  }

  onModuleDestroy(): void {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
    }
  }

  private scheduleNextPoll(delayMs: number): void {
    if (!this.running) {
      return;
    }

    this.timer = setTimeout(() => {
      void this.pollOnce();
    }, delayMs);
  }

  private async pollOnce(): Promise<void> {
    try {
      const updates = await this.fetchUpdates();

      for (const update of updates) {
        this.offset = Math.max(this.offset, update.update_id + 1);
        await this.handleUpdate(update);
      }
    } catch (error) {
      this.metricsService.increment('telegram.poll.failure');
      this.logger.error(
        `Telegram poll error: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    } finally {
      this.scheduleNextPoll(500);
    }
  }

  private async fetchUpdates(): Promise<TelegramUpdate[]> {
    const token = this.configService.config.telegramBotToken;
    const url = new URL(`https://api.telegram.org/bot${token}/getUpdates`);
    url.searchParams.set('timeout', '20');
    url.searchParams.set('offset', String(this.offset));

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`getUpdates failed with status ${response.status}`);
    }

    const body = (await response.json()) as {
      ok: boolean;
      result?: TelegramUpdate[];
    };

    if (!body.ok) {
      throw new Error('getUpdates returned ok=false');
    }

    this.metricsService.increment('telegram.poll.success');
    return body.result ?? [];
  }

  private async handleUpdate(update: TelegramUpdate): Promise<void> {
    const chatId = update.message?.chat?.id;
    const text = update.message?.text;

    if (!chatId || !text) {
      return;
    }

    const reply = await this.botService.handleMessage({
      userId: String(chatId),
      text,
    });

    await this.sendMessage(chatId, reply);
  }

  private async sendMessage(chatId: number, reply: BotReply): Promise<void> {
    const token = this.configService.config.telegramBotToken;
    const payload: {
      chat_id: number;
      text: string;
      reply_markup?: {
        keyboard?: Array<Array<{ text: string }>>;
        resize_keyboard?: boolean;
        one_time_keyboard?: boolean;
        remove_keyboard?: boolean;
      };
    } = {
      chat_id: chatId,
      text: this.decorateMessage(reply),
    };

    if (reply.options && reply.options.length > 0) {
      payload.reply_markup = {
        keyboard: reply.options.map((option) => [{ text: option }]),
        resize_keyboard: true,
        one_time_keyboard: true,
      };
    } else {
      payload.reply_markup = {
        remove_keyboard: true,
      };
    }

    const response = await fetch(
      `https://api.telegram.org/bot${token}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    );

    if (!response.ok) {
      this.metricsService.increment('telegram.send.failure');
      throw new Error(`sendMessage failed with status ${response.status}`);
    }

    this.metricsService.increment('telegram.send.success');

    if (reply.imagePaths && reply.imagePaths.length > 0) {
      await this.sendImages(chatId, reply.imagePaths);
    }
  }

  private decorateMessage(reply: BotReply): string {
    if (reply.options && reply.options.length > 0) {
      return `🌐 ${reply.text}`;
    }

    if (reply.escalated) {
      return `🆘 ${reply.text}`;
    }

    return `✨ ${reply.text}`;
  }

  private async sendImages(
    chatId: number,
    imagePaths: string[],
  ): Promise<void> {
    for (const imagePath of imagePaths.slice(0, 2)) {
      try {
        await this.sendSingleImage(chatId, imagePath);
      } catch (error) {
        this.logger.warn(
          `Failed to send image ${imagePath}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  private async sendSingleImage(
    chatId: number,
    relativeImagePath: string,
  ): Promise<void> {
    const config = this.configService.config;
    const root = path.resolve(config.docsLocalPath ?? config.docsRepoWorkdir);
    const absolutePath = path.resolve(root, relativeImagePath);
    const fileBuffer = await fs.readFile(absolutePath);
    const mimeType = getMimeType(absolutePath);

    if (!mimeType) {
      return;
    }

    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', 'From docs image');
    form.append(
      'photo',
      new Blob([fileBuffer], { type: mimeType }),
      path.basename(absolutePath),
    );

    const response = await fetch(
      `https://api.telegram.org/bot${config.telegramBotToken}/sendPhoto`,
      {
        method: 'POST',
        body: form,
      },
    );

    if (!response.ok) {
      throw new Error(`sendPhoto failed with status ${response.status}`);
    }
  }
}

function getMimeType(filePath: string): string | null {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return null;
}
