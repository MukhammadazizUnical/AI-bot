import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';

export type LanguageCode = 'uz' | 'ru' | 'en' | 'kz';

export interface AppConfig {
  port: number;
  telegramBotToken: string;
  telegramPollingEnabled: boolean;
  geminiApiKey: string;
  geminiModel: string;
  docsRepoUrl: string;
  docsIngestIntervalMinutes: number;
  docsRepoWorkdir: string;
  docsLocalPath?: string;
  docsPublicBaseUrl: string;
  docsWebBaseUrl: string;
  docsImageCachePath: string;
  defaultFallbackImagePath: string;
  sessionsStoragePath: string;
  faqMemoryPath: string;
  inactiveReminderMinutes: number;
  retrievalTopK: number;
  confidenceThreshold: number;
  supportWebhookUrl?: string;
  supportTelegramChatId?: string;
}

const DEFAULT_DOCS_REPO_URL =
  'https://github.com/boburasrorov-dot/bito-docs.git';

export function loadAppConfig(): AppConfig {
  loadEnvFileIfPresent();

  return {
    port: Number(process.env.PORT ?? '3000'),
    telegramBotToken: process.env.TELEGRAM_BOT_TOKEN ?? '',
    telegramPollingEnabled:
      (process.env.TELEGRAM_POLLING_ENABLED ?? 'true').toLowerCase() !==
      'false',
    geminiApiKey: process.env.GEMINI_API_KEY ?? '',
    geminiModel: process.env.GEMINI_MODEL ?? 'gemini-2.0-flash',
    docsRepoUrl: process.env.DOCS_REPO_URL ?? DEFAULT_DOCS_REPO_URL,
    docsIngestIntervalMinutes: Number(
      process.env.DOCS_INGEST_INTERVAL_MINUTES ?? '60',
    ),
    docsRepoWorkdir:
      process.env.DOCS_REPO_WORKDIR ?? '.cache/bito-docs-repository',
    docsLocalPath: process.env.DOCS_LOCAL_PATH,
    docsPublicBaseUrl:
      process.env.DOCS_PUBLIC_BASE_URL ?? 'https://docs.bito.online',
    docsWebBaseUrl: process.env.DOCS_WEB_BASE_URL ?? 'https://docs.bito.online',
    docsImageCachePath:
      process.env.DOCS_IMAGE_CACHE_PATH ?? '.cache/docs-images',
    defaultFallbackImagePath:
      process.env.DEFAULT_FALLBACK_IMAGE_PATH ?? 'image-1.png',
    sessionsStoragePath:
      process.env.SESSIONS_STORAGE_PATH ?? '.cache/bot-sessions.json',
    faqMemoryPath: process.env.FAQ_MEMORY_PATH ?? '.cache/faq-memory.json',
    inactiveReminderMinutes: Number(
      process.env.INACTIVE_REMINDER_MINUTES ?? '60',
    ),
    retrievalTopK: Number(process.env.RETRIEVAL_TOP_K ?? '5'),
    confidenceThreshold: Number(process.env.CONFIDENCE_THRESHOLD ?? '0.2'),
    supportWebhookUrl: process.env.SUPPORT_WEBHOOK_URL,
    supportTelegramChatId: process.env.SUPPORT_TELEGRAM_CHAT_ID,
  };
}

function loadEnvFileIfPresent(): void {
  const envPath = path.resolve(process.cwd(), '.env');

  if (!existsSync(envPath)) {
    return;
  }

  const content = readFileSync(envPath, 'utf8');
  const lines = content.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.length === 0 || trimmed.startsWith('#')) {
      continue;
    }

    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex <= 0) {
      continue;
    }

    const key = trimmed.slice(0, separatorIndex).trim();
    let value = trimmed.slice(separatorIndex + 1).trim();

    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

export function validateAppConfig(config: AppConfig): void {
  const missing: string[] = [];

  if (!config.telegramBotToken) {
    missing.push('TELEGRAM_BOT_TOKEN');
  }

  if (!config.geminiApiKey) {
    missing.push('GEMINI_API_KEY');
  }

  if (!config.docsRepoUrl) {
    missing.push('DOCS_REPO_URL');
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(', ')}`,
    );
  }

  if (Number.isNaN(config.port) || config.port <= 0) {
    throw new Error('PORT must be a positive number');
  }

  if (
    Number.isNaN(config.docsIngestIntervalMinutes) ||
    config.docsIngestIntervalMinutes <= 0
  ) {
    throw new Error('DOCS_INGEST_INTERVAL_MINUTES must be a positive number');
  }

  if (Number.isNaN(config.retrievalTopK) || config.retrievalTopK <= 0) {
    throw new Error('RETRIEVAL_TOP_K must be a positive number');
  }

  if (
    Number.isNaN(config.inactiveReminderMinutes) ||
    config.inactiveReminderMinutes <= 0
  ) {
    throw new Error('INACTIVE_REMINDER_MINUTES must be a positive number');
  }

  if (
    Number.isNaN(config.confidenceThreshold) ||
    config.confidenceThreshold < 0 ||
    config.confidenceThreshold > 1
  ) {
    throw new Error('CONFIDENCE_THRESHOLD must be between 0 and 1');
  }
}
