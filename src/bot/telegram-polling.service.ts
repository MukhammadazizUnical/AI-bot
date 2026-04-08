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
import { GeminiService } from './gemini.service';
import { SessionService } from './session.service';

interface TelegramUpdate {
  update_id: number;
  message?: {
    text?: string;
    caption?: string;
    photo?: Array<{
      file_id: string;
      width?: number;
      height?: number;
    }>;
    document?: {
      file_id: string;
      mime_type?: string;
      file_name?: string;
    };
    voice?: {
      file_id: string;
      mime_type?: string;
    };
    audio?: {
      file_id: string;
      mime_type?: string;
    };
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
  private webhookResetTried = false;
  private lastInactiveCheckAt = 0;

  constructor(
    private readonly configService: AppConfigService,
    private readonly botService: BotService,
    private readonly geminiService: GeminiService,
    private readonly sessionService: SessionService,
    private readonly docsIngestionService: DocsIngestionService,
    private readonly metricsService: MetricsService,
  ) {}

  async onModuleInit(): Promise<void> {
    const config = this.configService.config;
    const isTest = process.env.NODE_ENV === 'test';

    if (isTest || !config.telegramPollingEnabled) {
      return;
    }

    this.running = true;
    await this.configureTelegramCommands();
    await this.initializeOffsetToLatest();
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
      await this.processInactivityReminders();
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
      if (response.status === 409) {
        await this.ensurePollingMode(token);
        return [];
      }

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

  private async initializeOffsetToLatest(): Promise<void> {
    const token = this.configService.config.telegramBotToken;
    const url = new URL(`https://api.telegram.org/bot${token}/getUpdates`);
    url.searchParams.set('timeout', '0');
    url.searchParams.set('limit', '1');

    try {
      const response = await fetch(url);
      if (!response.ok) {
        return;
      }

      const body = (await response.json()) as {
        ok: boolean;
        result?: TelegramUpdate[];
      };

      const latest = body.result?.[0];
      if (body.ok && latest) {
        this.offset = latest.update_id + 1;
      }
    } catch {
      return;
    }
  }

  private async ensurePollingMode(token: string): Promise<void> {
    if (this.webhookResetTried) {
      throw new Error(
        'Telegram polling conflict (409). Another polling process or active webhook still exists.',
      );
    }

    this.webhookResetTried = true;
    this.logger.warn(
      'Telegram returned 409. Deleting webhook and retrying polling.',
    );

    const response = await fetch(
      `https://api.telegram.org/bot${token}/deleteWebhook?drop_pending_updates=false`,
      {
        method: 'POST',
      },
    );

    if (!response.ok) {
      throw new Error(`deleteWebhook failed with status ${response.status}`);
    }
  }

  private async configureTelegramCommands(): Promise<void> {
    const token = this.configService.config.telegramBotToken;

    try {
      const commandsResponse = await fetch(
        `https://api.telegram.org/bot${token}/setMyCommands`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            commands: [
              { command: 'start', description: 'Start bot' },
              { command: 'language', description: 'Change language' },
              { command: 'help', description: 'Show help' },
            ],
          }),
        },
      );

      if (!commandsResponse.ok) {
        throw new Error(
          `setMyCommands failed with status ${commandsResponse.status}`,
        );
      }

      const menuResponse = await fetch(
        `https://api.telegram.org/bot${token}/setChatMenuButton`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            menu_button: {
              type: 'commands',
            },
          }),
        },
      );

      if (!menuResponse.ok) {
        throw new Error(
          `setChatMenuButton failed with status ${menuResponse.status}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Failed to configure Telegram commands: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async handleUpdate(update: TelegramUpdate): Promise<void> {
    const chatId = update.message?.chat?.id;
    const text = update.message?.text ?? update.message?.caption;
    const voice = update.message?.voice;
    const audio = update.message?.audio;

    if (!chatId) {
      return;
    }

    if (
      !text &&
      !voice &&
      !audio &&
      !update.message?.photo &&
      !update.message?.document
    ) {
      return;
    }

    const processingMessageId = await this.sendProcessingMessage(chatId);
    let effectiveText = text?.trim();
    let userImages: Array<{ mimeType: string; dataBase64: string }> = [];

    try {
      const media = voice ?? audio;
      if (!effectiveText && media) {
        effectiveText = await this.transcribeMessageAudio(media);

        if (!effectiveText) {
          await this.sendPlainMessage(
            chatId,
            "Audio xabarni o'qib bo'lmadi. Iltimos, qisqa matn ko'rinishida yuboring.",
          );
          return;
        }
      }

      userImages = await this.extractUserImages(update.message);
      if (!effectiveText && userImages.length > 0) {
        effectiveText = 'Rasmni tahlil qilib tushuntirib bering.';
      }

      if (!effectiveText) {
        return;
      }

      const reply = await this.botService.handleMessage({
        userId: String(chatId),
        text: effectiveText,
        userImages,
      });

      await this.sendMessage(chatId, reply);
    } finally {
      if (processingMessageId) {
        await this.deleteMessageSafe(chatId, processingMessageId);
      }
    }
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
      if (response.status === 403) {
        this.logger.warn(
          'Telegram returned 403 on sendMessage. Bot may be blocked by user/chat permissions.',
        );
        return;
      }

      throw new Error(`sendMessage failed with status ${response.status}`);
    }

    this.metricsService.increment('telegram.send.success');

    if (reply.imagePaths && reply.imagePaths.length > 0) {
      await this.sendImages(chatId, reply.imagePaths);
      return;
    }

    if (reply.useDefaultImage) {
      const fallbackPath = path.resolve(
        this.configService.config.defaultFallbackImagePath,
      );
      await this.sendSingleImage(chatId, fallbackPath);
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
    for (const imagePath of imagePaths.slice(0, 3)) {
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
    const resolved = await this.resolveImageBuffer(relativeImagePath);
    if (!resolved) {
      return;
    }

    const { buffer: fileBuffer, mimeType, fileName } = resolved;
    const binary = new Uint8Array(fileBuffer);

    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('caption', 'From docs image');
    form.append('photo', new Blob([binary], { type: mimeType }), fileName);

    const response = await fetch(
      `https://api.telegram.org/bot${config.telegramBotToken}/sendPhoto`,
      {
        method: 'POST',
        body: form,
      },
    );

    if (!response.ok) {
      if (response.status === 403) {
        this.logger.warn(
          'Telegram returned 403 on sendPhoto. Bot may be blocked by user/chat permissions.',
        );
        return;
      }

      throw new Error(`sendPhoto failed with status ${response.status}`);
    }
  }

  private async sendProcessingMessage(chatId: number): Promise<number | null> {
    const token = this.configService.config.telegramBotToken;

    try {
      const response = await fetch(
        `https://api.telegram.org/bot${token}/sendMessage`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: chatId,
            text: 'Tahlil qilinmoqda...',
          }),
        },
      );

      if (!response.ok) {
        return null;
      }

      const body = (await response.json()) as {
        ok?: boolean;
        result?: { message_id?: number };
      };

      return body.result?.message_id ?? null;
    } catch {
      return null;
    }
  }

  private async deleteMessageSafe(
    chatId: number,
    messageId: number,
  ): Promise<void> {
    const token = this.configService.config.telegramBotToken;

    try {
      await fetch(`https://api.telegram.org/bot${token}/deleteMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          message_id: messageId,
        }),
      });
    } catch {
      return;
    }
  }

  private async processInactivityReminders(): Promise<void> {
    const now = Date.now();
    if (now - this.lastInactiveCheckAt < 60_000) {
      return;
    }

    this.lastInactiveCheckAt = now;
    const inactiveThresholdMs =
      this.configService.config.inactiveReminderMinutes * 60 * 1000;
    const inactiveSessions =
      this.sessionService.getInactiveSessions(inactiveThresholdMs);

    for (const session of inactiveSessions) {
      const chatId = Number(session.userId);
      if (!Number.isFinite(chatId)) {
        continue;
      }

      await this.sendPlainMessage(chatId, 'Botni boshlang');
      this.sessionService.markInactiveReminderSent(session.userId);
    }
  }

  private async sendPlainMessage(chatId: number, text: string): Promise<void> {
    const token = this.configService.config.telegramBotToken;

    try {
      await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text,
        }),
      });
    } catch {
      return;
    }
  }

  private async transcribeMessageAudio(audio: {
    file_id: string;
    mime_type?: string;
  }): Promise<string> {
    const token = this.configService.config.telegramBotToken;

    try {
      const getFileResponse = await fetch(
        `https://api.telegram.org/bot${token}/getFile`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_id: audio.file_id }),
        },
      );

      if (!getFileResponse.ok) {
        return '';
      }

      const getFileBody = (await getFileResponse.json()) as {
        ok?: boolean;
        result?: { file_path?: string };
      };
      const filePath = getFileBody.result?.file_path;
      if (!filePath) {
        return '';
      }

      const downloadResponse = await fetch(
        `https://api.telegram.org/file/bot${token}/${filePath}`,
      );
      if (!downloadResponse.ok) {
        return '';
      }

      const buffer = Buffer.from(await downloadResponse.arrayBuffer());
      const mimeType =
        audio.mime_type ??
        (filePath.endsWith('.ogg') ? 'audio/ogg' : 'audio/mpeg');

      return this.geminiService.transcribeAudio(buffer, mimeType);
    } catch {
      return '';
    }
  }

  private async extractUserImages(
    message: TelegramUpdate['message'],
  ): Promise<Array<{ mimeType: string; dataBase64: string }>> {
    if (!message) {
      return [];
    }

    const refs: Array<{ fileId: string; mimeTypeHint?: string }> = [];
    const photo = message.photo;
    if (photo && photo.length > 0) {
      const best = [...photo].sort((a, b) => {
        const areaA = (a.width ?? 0) * (a.height ?? 0);
        const areaB = (b.width ?? 0) * (b.height ?? 0);
        return areaB - areaA;
      })[0];
      if (best?.file_id) {
        refs.push({ fileId: best.file_id, mimeTypeHint: 'image/jpeg' });
      }
    }

    const doc = message.document;
    if (doc?.file_id && (doc.mime_type?.startsWith('image/') ?? false)) {
      refs.push({ fileId: doc.file_id, mimeTypeHint: doc.mime_type });
    }

    const images: Array<{ mimeType: string; dataBase64: string }> = [];
    for (const ref of refs.slice(0, 2)) {
      const loaded = await this.downloadTelegramFileBase64(
        ref.fileId,
        ref.mimeTypeHint,
      );
      if (loaded) {
        images.push(loaded);
      }
    }

    return images;
  }

  private async downloadTelegramFileBase64(
    fileId: string,
    mimeTypeHint?: string,
  ): Promise<{ mimeType: string; dataBase64: string } | null> {
    const token = this.configService.config.telegramBotToken;

    try {
      const getFileResponse = await fetch(
        `https://api.telegram.org/bot${token}/getFile`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ file_id: fileId }),
        },
      );
      if (!getFileResponse.ok) {
        return null;
      }

      const getFileBody = (await getFileResponse.json()) as {
        result?: { file_path?: string };
      };
      const filePath = getFileBody.result?.file_path;
      if (!filePath) {
        return null;
      }

      const downloadResponse = await fetch(
        `https://api.telegram.org/file/bot${token}/${filePath}`,
      );
      if (!downloadResponse.ok) {
        return null;
      }

      const buffer = Buffer.from(await downloadResponse.arrayBuffer());
      if (buffer.length === 0 || buffer.length > 8_000_000) {
        return null;
      }

      const mimeType =
        mimeTypeHint ??
        downloadResponse.headers.get('content-type')?.split(';')[0]?.trim() ??
        getMimeType(filePath) ??
        'image/jpeg';

      return {
        mimeType,
        dataBase64: buffer.toString('base64'),
      };
    } catch {
      return null;
    }
  }

  private async resolveImageBuffer(
    relativeImagePath: string,
  ): Promise<{ buffer: Buffer; mimeType: string; fileName: string } | null> {
    const config = this.configService.config;
    const root = path.resolve(config.docsLocalPath ?? config.docsRepoWorkdir);
    const cleanedInput = relativeImagePath.trim().replace(/\\/g, '/');
    const isRemote = /^https?:\/\//i.test(cleanedInput);
    const sanitizedRelativePath = isRemote
      ? cleanedInput
      : cleanedInput.replace(/^\/+/, '');
    const decodedRelativePath = isRemote
      ? sanitizedRelativePath
      : safeDecodeURIComponent(sanitizedRelativePath);
    const absolutePath = isRemote
      ? ''
      : path.resolve(root, decodedRelativePath);

    if (!isRemote) {
      try {
        const localBuffer = await fs.readFile(absolutePath);
        const localMime = getMimeType(absolutePath);
        if (!localMime) {
          return null;
        }

        return {
          buffer: localBuffer,
          mimeType: localMime,
          fileName: path.basename(absolutePath),
        };
      } catch {
        try {
          const workspaceFallbackPath = path.resolve(
            process.cwd(),
            decodedRelativePath,
          );
          const workspaceBuffer = await fs.readFile(workspaceFallbackPath);
          const workspaceMime = getMimeType(workspaceFallbackPath);
          if (workspaceMime) {
            return {
              buffer: workspaceBuffer,
              mimeType: workspaceMime,
              fileName: path.basename(workspaceFallbackPath),
            };
          }
        } catch {
          // try next fallback
        }

        try {
          const fallbackPath = path.resolve(
            root,
            `readme/${decodedRelativePath}`,
          );
          const fallbackBuffer = await fs.readFile(fallbackPath);
          const fallbackMime = getMimeType(fallbackPath);
          if (fallbackMime) {
            return {
              buffer: fallbackBuffer,
              mimeType: fallbackMime,
              fileName: path.basename(fallbackPath),
            };
          }
        } catch {
          // fall through to web fetch
        }
      }
    }

    if (process.env.NODE_ENV === 'test') {
      return null;
    }

    const normalizedRelativePath = sanitizedRelativePath;
    const webBase = config.docsWebBaseUrl.replace(/\/+$/, '');
    const imageUrl = isRemote
      ? cleanedInput
      : `${webBase}/${normalizedRelativePath
          .split('/')
          .map((segment) => encodeURIComponent(segment))
          .join('/')}`;

    try {
      const response = await fetch(imageUrl, {
        method: 'GET',
      });
      if (!response.ok) {
        return null;
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const mimeType =
        response.headers.get('content-type')?.split(';')[0]?.trim() ??
        getMimeType(normalizedRelativePath);
      if (!mimeType) {
        return null;
      }

      if (!isRemote && normalizedRelativePath.length > 0) {
        const cachePath = path.resolve(
          config.docsImageCachePath,
          normalizedRelativePath,
        );
        await fs.mkdir(path.dirname(cachePath), { recursive: true });
        await fs.writeFile(cachePath, buffer);
      }

      return {
        buffer,
        mimeType,
        fileName: path.basename(normalizedRelativePath || 'docs-image'),
      };
    } catch {
      this.logger.warn(`Image fetch failed for path: ${relativeImagePath}`);
      return null;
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

function safeDecodeURIComponent(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
