import { Injectable } from '@nestjs/common';
import { DocsIngestionService } from '../docs/docs-ingestion.service';
import { DocsIndexService } from '../docs/docs-index.service';
import { AppConfigService } from '../shared/app-config.service';
import { LanguageCode } from '../shared/app-config';
import { MetricsService } from '../shared/metrics.service';
import { BotReply, SupportPayload, UserMessageDto } from './bot.types';
import { GeminiService } from './gemini.service';
import { languageOptions, resolveLanguage, t } from './i18n';
import { SessionService } from './session.service';
import { SupportService } from './support.service';

@Injectable()
export class BotService {
  constructor(
    private readonly sessionService: SessionService,
    private readonly docsIndexService: DocsIndexService,
    private readonly docsIngestionService: DocsIngestionService,
    private readonly geminiService: GeminiService,
    private readonly supportService: SupportService,
    private readonly configService: AppConfigService,
    private readonly metricsService: MetricsService,
  ) {}

  async handleMessage(input: UserMessageDto): Promise<BotReply> {
    const text = input.text.trim();
    const session = this.sessionService.getOrCreate(input.userId);
    this.metricsService.increment('bot.message.inbound');

    if (text === '/start') {
      session.state = 'new';
      session.language = undefined;
      this.sessionService.save(session);
      return {
        text: t('en', 'askLanguage'),
        options: languageOptions(),
        escalated: false,
      };
    }

    if (!session.language) {
      const language = resolveLanguage(text);
      if (!language) {
        return {
          text: t('en', 'invalidLanguage'),
          options: languageOptions(),
          escalated: false,
        };
      }

      session.language = language;
      session.state = 'active';
      this.sessionService.save(session);

      return {
        text: t(language, 'askQuestion'),
        escalated: false,
      };
    }

    if (isGreeting(text)) {
      return {
        text: t(session.language, 'greetingHelp'),
        escalated: false,
      };
    }

    let retrieved = this.docsIndexService.retrieve(
      text,
      this.configService.config.retrievalTopK,
    );

    if (retrieved.length === 0 && this.docsIndexService.getStats().size === 0) {
      const refreshed = await this.tryRefreshDocsWithTimeout(30000);
      if (!refreshed) {
        return {
          text: t(session.language, 'docsSyncing'),
          escalated: false,
        };
      }

      retrieved = this.docsIndexService.retrieve(
        text,
        this.configService.config.retrievalTopK,
      );
    }

    const topScore = retrieved[0]?.score ?? 0;

    if (retrieved.length === 0) {
      return this.escalate(input.userId, session.language, text, topScore);
    }

    const imagePaths = this.collectImagePaths(retrieved);

    try {
      const answer = await this.geminiService.generateAnswer(
        text,
        session.language,
        retrieved,
      );

      if (answer === 'INSUFFICIENT_CONTEXT') {
        return this.escalate(input.userId, session.language, text, topScore);
      }

      this.metricsService.increment('bot.answer.success');
      return {
        text: answer,
        escalated: false,
        imagePaths,
      };
    } catch {
      this.metricsService.increment('bot.answer.failure');

      if (retrieved.length > 0) {
        return {
          text: this.buildDocsFallbackAnswer(session.language, text, retrieved),
          escalated: false,
          imagePaths,
        };
      }

      await this.supportService.notify({
        userId: input.userId,
        language: session.language,
        question: text,
        timestamp: new Date().toISOString(),
        confidence: topScore,
      });

      return {
        text: t(session.language, 'temporaryError'),
        escalated: true,
      };
    }
  }

  private async escalate(
    userId: string,
    language: LanguageCode,
    question: string,
    confidence: number,
  ): Promise<BotReply> {
    const payload: SupportPayload = {
      userId,
      language,
      question,
      timestamp: new Date().toISOString(),
      confidence,
    };

    await this.supportService.notify(payload);
    this.metricsService.increment('bot.answer.escalated');

    return {
      text: t(language, 'cannotHelp'),
      escalated: true,
    };
  }

  private async tryRefreshDocsWithTimeout(timeoutMs: number): Promise<boolean> {
    try {
      await Promise.race([
        this.docsIngestionService.refresh(),
        new Promise((_, reject) => {
          setTimeout(() => reject(new Error('refresh-timeout')), timeoutMs);
        }),
      ]);

      return true;
    } catch {
      return false;
    }
  }

  private buildDocsFallbackAnswer(
    language: LanguageCode,
    question: string,
    retrieved: ReturnType<DocsIndexService['retrieve']>,
  ): string {
    const introByLanguage: Record<LanguageCode, string> = {
      en: 'AI is temporarily unavailable. Based on the docs:',
      uz: 'AI vaqtincha ishlamayapti. Hujjatlarga asoslangan javob:',
      ru: 'AI временно недоступен. Ответ по документации:',
      kz: 'AI уақытша қолжетімсіз. Құжаттамаға негізделген жауап:',
    };

    const bullets = buildReadableBullets(question, retrieved).slice(0, 4);

    if (bullets.length === 0) {
      return t(language, 'temporaryError');
    }

    return [
      introByLanguage[language],
      ...bullets.map((line) => `• ${line}`),
    ].join('\n');
  }

  private collectImagePaths(
    retrieved: ReturnType<DocsIndexService['retrieve']>,
  ): string[] {
    return [
      ...new Set(retrieved.flatMap((chunk) => chunk.imagePaths ?? [])),
    ].slice(0, 2);
  }
}

function isGreeting(text: string): boolean {
  const normalized = text.trim().toLowerCase();
  return [
    'hello',
    'hi',
    'hey',
    'salom',
    'assalomu alaykum',
    'privet',
    'привет',
    'salam',
    'сәлем',
  ].includes(normalized);
}

function sanitizeForMessage(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<figcaption>[\s\S]*?<\/figcaption>/gi, ' ')
    .replace(/<figure>[\s\S]*?<\/figure>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/`{1,3}/g, '')
    .replace(/\*{1,3}/g, '')
    .replace(/^[-#>\d.\s]+/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function buildReadableBullets(
  question: string,
  retrieved: ReturnType<DocsIndexService['retrieve']>,
): string[] {
  const queryTokens = normalizeTokens(question);
  const candidates: Array<{ text: string; score: number }> = [];

  for (const chunk of retrieved) {
    const cleaned = sanitizeForMessage(chunk.content);
    if (!cleaned) {
      continue;
    }

    const sentences = cleaned
      .split(/(?<=[.!?。！？])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 20 && s.length <= 220);

    for (const sentence of sentences) {
      const sentenceTokens = normalizeTokens(sentence);
      const overlap = queryTokens.length
        ? queryTokens.filter((token) => sentenceTokens.includes(token)).length /
          queryTokens.length
        : 0;

      const score = overlap * 0.7 + chunk.score * 0.3;
      candidates.push({ text: sentence, score });
    }
  }

  return candidates
    .sort((a, b) => b.score - a.score)
    .map((item) => item.text)
    .filter((text, index, arr) => arr.indexOf(text) === index)
    .slice(0, 4);
}

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}
