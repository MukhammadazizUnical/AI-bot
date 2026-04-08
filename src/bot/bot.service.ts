import { Injectable } from '@nestjs/common';
import { DocsIngestionService } from '../docs/docs-ingestion.service';
import { DocsIndexService } from '../docs/docs-index.service';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { BotReply, UserMessageDto } from './bot.types';
import { FaqMemoryService } from './faq-memory.service';
import { GeminiService } from './gemini.service';
import { languageOptions, resolveLanguage, t } from './i18n';
import { SessionService } from './session.service';

@Injectable()
export class BotService {
  private readonly linkVerificationCache = new Map<
    string,
    { ok: boolean; expiresAt: number }
  >();

  constructor(
    private readonly sessionService: SessionService,
    private readonly docsIndexService: DocsIndexService,
    private readonly docsIngestionService: DocsIngestionService,
    private readonly geminiService: GeminiService,
    private readonly faqMemoryService: FaqMemoryService,
    private readonly configService: AppConfigService,
    private readonly metricsService: MetricsService,
  ) {}

  async handleMessage(input: UserMessageDto): Promise<BotReply> {
    const text = input.text.trim();
    const userImages = input.userImages ?? [];
    const hasUserImages = userImages.length > 0;
    const explicitImageRequest = isImageRequest(text);
    const session = this.sessionService.getOrCreate(input.userId);
    session.lastSeenAt = new Date().toISOString();
    session.inactiveReminderSentAt = undefined;
    this.sessionService.save(session);
    this.metricsService.increment('bot.message.inbound');

    if (text === '/start') {
      if (session.language) {
        return {
          text: t(session.language, 'askQuestion'),
          escalated: false,
        };
      }

      return {
        text: [
          'Assalomu alaykum! Men BITO ERP AI yordamchisiman.',
          t('en', 'askLanguage'),
        ].join('\n\n'),
        options: languageOptions(),
        escalated: false,
      };
    }

    if (text === '/language') {
      session.state = 'new';
      session.language = undefined;
      session.pendingQuestion = undefined;
      session.pendingClarificationAskedAt = undefined;
      session.pendingClarificationStep = undefined;
      session.pendingClarificationAnswers = undefined;
      session.pendingClarificationQuestions = undefined;
      this.sessionService.save(session);
      return {
        text: t('en', 'askLanguage'),
        options: languageOptions(),
        escalated: false,
      };
    }

    if (text === '/help' || text === '/commands') {
      return {
        text: t(session.language ?? 'en', 'commandsHelp'),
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
      session.pendingQuestion = undefined;
      session.pendingClarificationAskedAt = undefined;
      session.pendingClarificationStep = undefined;
      session.pendingClarificationAnswers = undefined;
      session.pendingClarificationQuestions = undefined;
      this.sessionService.save(session);

      return {
        text: `${t(language, 'languageUpdated')}\n${t(language, 'askQuestion')}`,
        escalated: false,
      };
    }

    if (isGreeting(text)) {
      return {
        text: t(session.language, 'greetingHelp'),
        escalated: false,
      };
    }

    if (isQuestionUnclear(text) && !hasUserImages && !explicitImageRequest) {
      return {
        text: this.buildClarificationResponse(),
        escalated: false,
      };
    }

    let effectiveQuestion = text;
    if (
      !hasUserImages &&
      !explicitImageRequest &&
      !session.pendingQuestion &&
      !session.pendingClarificationStep
    ) {
      const dynamicQuestions = this.buildDynamicClarificationQuestions(text);
      session.pendingQuestion = text;
      session.pendingClarificationAskedAt = new Date().toISOString();
      session.pendingClarificationStep = 1;
      session.pendingClarificationAnswers = [];
      session.pendingClarificationQuestions = dynamicQuestions;
      this.sessionService.save(session);
      return {
        text: this.buildFollowUpPrompt(1, dynamicQuestions),
        escalated: false,
      };
    }
    if (
      !hasUserImages &&
      !explicitImageRequest &&
      session.pendingQuestion &&
      session.pendingClarificationStep
    ) {
      const answers = session.pendingClarificationAnswers ?? [];
      answers.push(text);
      session.pendingClarificationAnswers = answers;

      if (session.pendingClarificationStep < 3) {
        const nextStep = (session.pendingClarificationStep + 1) as 1 | 2 | 3;
        session.pendingClarificationStep = nextStep;
        const dynamicQuestions =
          session.pendingClarificationQuestions ??
          this.buildDynamicClarificationQuestions(
            session.pendingQuestion ?? '',
          );
        session.pendingClarificationQuestions = dynamicQuestions;
        this.sessionService.save(session);
        return {
          text: this.buildFollowUpPrompt(nextStep, dynamicQuestions),
          escalated: false,
        };
      }

      const clarificationText = answers
        .map((answer, index) => `${index + 1}. ${answer}`)
        .join('\n');
      effectiveQuestion =
        `${session.pendingQuestion}\n\nAniqlashtirish:\n${clarificationText}`.trim();

      session.pendingQuestion = undefined;
      session.pendingClarificationAskedAt = undefined;
      session.pendingClarificationStep = undefined;
      session.pendingClarificationAnswers = undefined;
      session.pendingClarificationQuestions = undefined;
      this.sessionService.save(session);
    }

    let retrieved = this.docsIndexService.retrieve(
      effectiveQuestion,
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
        effectiveQuestion,
        this.configService.config.retrievalTopK,
      );
    }

    if (retrieved.length === 0) {
      retrieved = this.docsIndexService.retrieveAny(
        this.configService.config.retrievalTopK,
      );
    }

    let imagePaths = this.collectImagePaths(retrieved);
    if (imagePaths.length === 0 && isImageRequest(effectiveQuestion)) {
      const expanded = this.docsIndexService.retrieve(
        `${effectiveQuestion} rasm screenshot image surat`,
        Math.max(this.configService.config.retrievalTopK * 6, 24),
      );
      imagePaths = this.collectImagePaths(expanded);
      if (imagePaths.length === 0) {
        imagePaths = this.collectImagePaths(
          this.docsIndexService.retrieveAny(
            Math.max(this.configService.config.retrievalTopK * 4, 20),
          ),
        );
      }
      if (imagePaths.length === 0) {
        imagePaths = await this.discoverImagesFromDocPages(retrieved);
      }
    }
    const useDefaultImage =
      isImageRequest(effectiveQuestion) && imagePaths.length === 0;
    const memoryHints = this.faqMemoryService.getHints(effectiveQuestion);

    try {
      const answer = await this.geminiService.generateAnswer(
        effectiveQuestion,
        session.language,
        retrieved,
        memoryHints,
        userImages,
      );

      const responseText =
        answer === 'INSUFFICIENT_CONTEXT' || answer === 'NOT_FOUND_EXACT'
          ? await this.buildDocsFallbackAnswer(
              effectiveQuestion,
              retrieved,
              true,
            )
          : await this.buildStructuredAnswer(
              answer,
              effectiveQuestion,
              retrieved,
            );

      this.faqMemoryService.recordExchange(effectiveQuestion, responseText);
      this.metricsService.increment('bot.answer.success');

      return {
        text: responseText,
        escalated: false,
        imagePaths,
        useDefaultImage,
      };
    } catch {
      this.metricsService.increment('bot.answer.failure');

      const fallback = await this.buildDocsFallbackAnswer(
        effectiveQuestion,
        retrieved,
        true,
      );
      this.faqMemoryService.recordExchange(effectiveQuestion, fallback);

      return {
        text: fallback,
        escalated: false,
        imagePaths,
        useDefaultImage,
      };
    }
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

  private collectImagePaths(
    retrieved: ReturnType<DocsIndexService['retrieve']>,
  ): string[] {
    const fromChunkMeta = retrieved.flatMap((chunk) => chunk.imagePaths ?? []);
    const fromChunkText = retrieved.flatMap((chunk) =>
      extractImagePathsFromMarkdown(chunk.content, chunk.path),
    );

    return [...new Set([...fromChunkMeta, ...fromChunkText])].slice(0, 4);
  }

  private async buildDocsFallbackAnswer(
    question: string,
    retrieved: ReturnType<DocsIndexService['retrieve']>,
    includeUncertainSuffix: boolean,
  ): Promise<string> {
    if (this.isCashbackQuestion(question)) {
      const source = await this.resolveBestSourceLink(retrieved);
      return [
        'Qisqa javob:',
        "Cashback odatda xariddan keyin mijoz balansiga bonus sifatida qo'shiladi.",
        '',
        'Batafsil:',
        "Cashback ishlashi uchun sozlama yoqilgan bo'lishi, foiz qiymati belgilanishi va savdo yakunlangan bo'lishi kerak.",
        '',
        'Qanday qilish:',
        "1. Sozlamalar bo'limida cashback yoqilganini tekshiring.",
        '2. Cashback foizi (%) va amal qilish shartlarini tekshiring.',
        '3. Savdo hujjati statusi yakunlanganini va mijoz biriktirilganini tekshiring.',
        '',
        ...(source ? ['Manba:', source, ''] : []),
        'Tavsiya etiladigan keyingi qadamlar:',
        ...this.buildOfferSuggestions(this.isProblemQuestion(question)),
        ...(includeUncertainSuffix ? ['', 'Aniq malumot topilmadi.'] : []),
      ].join('\n');
    }

    const bullets = buildReadableBullets(question, retrieved).slice(0, 4);
    const known =
      bullets[0] ??
      "Savolingiz bo'yicha hujjatda to'g'ridan-to'g'ri javob ko'rinmadi.";
    const details =
      bullets.slice(1, 3).join(' ') ||
      "Bu holat ko'pincha modul sozlamalari, status yoki ruxsatlar bilan bog'liq bo'ladi.";
    const reasons = this.buildProblemReasons(question, bullets);
    const deepDive = this.buildCreationDeepDive(question);
    const steps = [
      '1. Sozlamalar va filtrlarni qayta tekshiring.',
      "2. Hujjat/savdo statusi to'g'ri ekanini tekshiring.",
      '3. Bir test holatda qayta urinib natijani solishtiring.',
    ];
    const source = await this.resolveBestSourceLink(retrieved);

    return [
      'Qisqa javob:',
      known,
      '',
      'Batafsil:',
      details,
      '',
      ...(this.isProblemQuestion(question)
        ? ['Mumkin sabablar:', ...reasons.map((r, i) => `${i + 1}. ${r}`), '']
        : []),
      ...(deepDive.length > 0
        ? ['Maydalab tushuntirish:', ...deepDive, '']
        : []),
      'Qanday qilish:',
      ...steps,
      '',
      ...(source ? ['Manba:', source, ''] : []),
      'Tavsiya etiladigan keyingi qadamlar:',
      ...this.buildOfferSuggestions(this.isProblemQuestion(question)),
      ...(includeUncertainSuffix ? ['', 'Aniq malumot topilmadi.'] : []),
    ].join('\n');
  }

  private async buildStructuredAnswer(
    rawAnswer: string,
    question: string,
    retrieved: ReturnType<DocsIndexService['retrieve']>,
  ): Promise<string> {
    const normalized = this.rewriteDocsReferences(
      this.humanizeAnswer(rawAnswer),
    )
      .replace(/^\s*(source|manba)\s*:[\s\S]*$/gim, '')
      .replace(/^\s*limit\s*:[\s\S]*$/gim, '')
      .replace(/https?:\/\/\S+\.(png|jpe?g|gif|webp)\S*/gi, '')
      .trim();

    const sentences = normalized
      .replace(/\n+/g, ' ')
      .split(/(?<=[.!?。！？])\s+/)
      .map((line) => line.trim())
      .filter(Boolean);

    const shortAnswer = stripSectionPrefix(
      sentences[0] ?? 'Savol bo`yicha tekshiruv natijalari tayyor.',
    );
    const detailed = stripSectionPrefix(
      sentences.slice(1, 3).join(' ') || shortAnswer,
    );

    const stepsFromAnswer = normalized
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => /^([•\-*]|\d+[.)])\s*/.test(line))
      .map((line) => line.replace(/^([•\-*]|\d+[.)])\s*/, ''))
      .slice(0, 3)
      .map((line, i) => `${i + 1}. ${line}`);

    const steps =
      stepsFromAnswer.length > 0
        ? stepsFromAnswer
        : buildReadableBullets(question, retrieved)
            .slice(0, 3)
            .map((line, i) => `${i + 1}. ${line}`);

    const reasons = this.buildProblemReasons(
      question,
      buildReadableBullets(question, retrieved),
    );
    const deepDive = this.buildCreationDeepDive(question);
    const source = await this.resolveBestSourceLink(retrieved);

    return [
      'Qisqa javob:',
      shortAnswer,
      '',
      'Batafsil:',
      detailed,
      '',
      ...(this.isProblemQuestion(question)
        ? ['Mumkin sabablar:', ...reasons.map((r, i) => `${i + 1}. ${r}`), '']
        : []),
      ...(deepDive.length > 0
        ? ['Maydalab tushuntirish:', ...deepDive, '']
        : []),
      'Qanday qilish:',
      ...(steps.length > 0
        ? steps
        : [
            '1. Muammoni aniq qadam bilan qayta tekshiring.',
            '2. Sozlama va statuslarni tekshirib chiqing.',
            '3. Natijani skrinshot bilan yuboring.',
          ]),
      '',
      ...(source ? ['Manba:', source, ''] : []),
      'Tavsiya etiladigan keyingi qadamlar:',
      ...this.buildOfferSuggestions(this.isProblemQuestion(question)),
    ].join('\n');
  }

  private humanizeAnswer(text: string): string {
    return text
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/`{1,3}/g, '')
      .replace(/\*{2,}/g, '')
      .trim();
  }

  private buildProblemReasons(question: string, bullets: string[]): string[] {
    const defaults = [
      "Sozlama yoqilmagan yoki noto'g'ri qiymat berilgan.",
      "Hujjat/savdo statusi yakunlanmagan bo'lishi mumkin.",
      "Filtr yoki davr noto'g'ri tanlangan bo'lishi mumkin.",
      "Foydalanuvchi ruxsati cheklangan bo'lishi mumkin.",
      "Majburiy maydon to'ldirilmagan bo'lishi mumkin.",
    ];
    const fromDocs = bullets.filter((line) => line.length > 0).slice(0, 2);
    const merged = [...fromDocs, ...defaults];

    return this.isProblemQuestion(question)
      ? merged.slice(0, 5)
      : merged.slice(0, 3);
  }

  private async resolveBestSourceLink(
    retrieved: ReturnType<DocsIndexService['retrieve']>,
  ): Promise<string | null> {
    const baseUrl = this.configService.config.docsPublicBaseUrl.replace(
      /\/+$/,
      '',
    );
    const candidates = [...new Set(retrieved.map((chunk) => chunk.path))]
      .slice(0, 5)
      .map((path) => this.toDocsPublicUrl(path, baseUrl));

    for (const candidate of candidates) {
      if (await this.verifyLink(candidate)) {
        return candidate;
      }
    }

    return candidates[0] ?? null;
  }

  private async discoverImagesFromDocPages(
    retrieved: ReturnType<DocsIndexService['retrieve']>,
  ): Promise<string[]> {
    const baseUrl = this.configService.config.docsPublicBaseUrl.replace(
      /\/+$/,
      '',
    );
    const pageCandidates = [...new Set(retrieved.map((chunk) => chunk.path))]
      .slice(0, 3)
      .map((path) => this.toDocsPublicUrl(path, baseUrl));

    const found = new Set<string>();
    for (const pageUrl of pageCandidates) {
      const images = await this.extractImagesFromPage(pageUrl);
      for (const image of images) {
        found.add(image);
        if (found.size >= 3) {
          return [...found];
        }
      }
    }

    return [...found];
  }

  private async extractImagesFromPage(pageUrl: string): Promise<string[]> {
    if (process.env.NODE_ENV === 'test') {
      return [];
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);

    try {
      const response = await fetch(pageUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: controller.signal,
      });
      if (!response.ok) {
        return [];
      }

      const html = await response.text();
      const matches = [
        ...html.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi),
        ...html.matchAll(
          /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["'][^>]*>/gi,
        ),
      ];
      const found = new Set<string>();
      for (const match of matches) {
        const rawSrc = (match[1] ?? '').trim();
        if (!rawSrc || rawSrc.startsWith('data:')) {
          continue;
        }

        try {
          const absolute = new URL(rawSrc, pageUrl).toString();
          if (/\.(png|jpe?g|webp|gif)(\?|#|$)/i.test(absolute)) {
            found.add(absolute);
          }
        } catch {
          continue;
        }
      }

      return [...found].slice(0, 3);
    } catch {
      return [];
    } finally {
      clearTimeout(timeout);
    }
  }

  private async verifyLink(url: string): Promise<boolean> {
    if (process.env.NODE_ENV === 'test') {
      return true;
    }

    const now = Date.now();
    const cached = this.linkVerificationCache.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.ok;
    }

    const ttlMs = 30 * 60 * 1000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 1500);

    try {
      const response = await fetch(url, {
        method: 'HEAD',
        redirect: 'follow',
        signal: controller.signal,
      });
      const ok = response.status >= 200 && response.status < 400;
      this.linkVerificationCache.set(url, { ok, expiresAt: now + ttlMs });
      return ok;
    } catch {
      this.linkVerificationCache.set(url, {
        ok: false,
        expiresAt: now + ttlMs,
      });
      return false;
    } finally {
      clearTimeout(timeout);
    }
  }

  private rewriteDocsReferences(text: string): string {
    const baseUrl = this.configService.config.docsPublicBaseUrl.replace(
      /\/+$/,
      '',
    );
    const markdownRewritten = text.replace(
      /\[([^\]]+)\]\(([^)]+)\)/g,
      (_, label: string, rawHref: string) => {
        const publicUrl = this.toDocsPublicUrl(rawHref, baseUrl);
        return `${label} (${publicUrl})`;
      },
    );

    return markdownRewritten.replace(
      /((?:https?:\/\/)?[^\s)]+?\.(?:md|mdx|txt)(?:#[^\s).,;!?]+)?)([).,;!?]?)/gi,
      (_, link: string, suffix: string) => {
        const publicUrl = this.toDocsPublicUrl(link, baseUrl);
        return `${publicUrl}${suffix ?? ''}`;
      },
    );
  }

  private toDocsPublicUrl(sourceItem: string, baseUrl: string): string {
    const cleaned = sourceItem
      .replace(/[`'"]/g, '')
      .replace(/\\/g, '/')
      .replace(/^\.?\//, '')
      .trim();

    if (/^https?:\/\//i.test(cleaned)) {
      try {
        const parsed = new URL(cleaned);
        const normalizedPath = parsed.pathname
          .replace(/\.(md|mdx|txt)$/i, '')
          .split('/')
          .filter(Boolean)
          .map((segment) => segment.trim());
        const withoutLanguagePrefix =
          normalizedPath[0] &&
          ['uz', 'ru', 'en', 'kz'].includes(normalizedPath[0])
            ? normalizedPath.slice(1)
            : normalizedPath;
        const safePath = withoutLanguagePrefix
          .map((segment) => encodeURIComponent(segment))
          .join('/');
        const fragment = parsed.hash
          ? `#${encodeURIComponent(parsed.hash.slice(1).trim().toLowerCase().replace(/\s+/g, '-'))}`
          : '';
        return `${parsed.origin}${safePath ? `/${safePath}` : ''}${fragment}`;
      } catch {
        return cleaned;
      }
    }

    const [pathPart, fragmentPart] = cleaned.split('#', 2);
    const withoutExtension = pathPart.replace(/\.(md|mdx|txt)$/i, '');
    const pathSegments = withoutExtension
      .split('/')
      .filter(Boolean)
      .map((segment) => segment.trim());
    const withoutLanguagePrefix =
      pathSegments[0] && ['uz', 'ru', 'en', 'kz'].includes(pathSegments[0])
        ? pathSegments.slice(1)
        : pathSegments;
    const normalizedPath = withoutLanguagePrefix
      .map((segment) => encodeURIComponent(segment))
      .join('/');

    if (!normalizedPath) {
      return baseUrl;
    }

    const fragment = fragmentPart
      ? `#${encodeURIComponent(fragmentPart.trim().toLowerCase().replace(/\s+/g, '-'))}`
      : '';

    return `${baseUrl}/${normalizedPath}${fragment}`;
  }

  private isProblemQuestion(text: string): boolean {
    const normalized = normalizeForMatch(text);
    return ['ishlamayapti', 'xato', 'korinmayapti', "ko'rinmayapti"].some(
      (token) => normalized.includes(token),
    );
  }

  private isCashbackQuestion(text: string): boolean {
    const normalized = normalizeForMatch(text);
    return normalized.includes('cashback') || normalized.includes('keshbek');
  }

  private buildClarificationResponse(): string {
    return [
      'Qisqa javob:',
      "Savol juda qisqa, shuning uchun hozircha eng to'g'ri yo'lni tanlab bo'lmadi.",
      '',
      'Batafsil:',
      "Hozirgi matndan qaysi bo'lim yoki qaysi jarayon ekanini aniqlab bo'lmadi.",
      '',
      'Qanday qilish:',
      '1. Qaysi modul yoki oynada ekanini yozing.',
      '2. Qaysi qadamda muammo chiqayotganini yozing.',
      '3. Kutilgan natijani qisqa yozing.',
      '',
      'Tavsiya etiladigan keyingi qadamlar:',
      ...this.buildOfferSuggestions(true),
    ].join('\n');
  }

  private buildOfferSuggestions(isProblem: boolean): string[] {
    const base = [
      "1. Men siz uchun mos bo'lim va amaliy qadamlarni avtomatik chiqardim, shu bo'yicha tekshirib chiqing.",
      '2. Natijani bir xil test holatda qayta sinab, oldingi holat bilan solishtiring.',
      "3. Shu jarayon bo'yicha keyingi amaliy qadamni ham avtomatik tayyorlab beraman.",
    ];

    if (isProblem) {
      return [
        '1. Birinchi navbatda sozlama, status va ruxsatlarni ketma-ket tekshiring.',
        '2. Xato davom etsa, men bergan qadamlarni birma-bir qayta bajaring va natijani taqqoslang.',
        "3. Kerak bo'lsa, men keyingi javobda aynan bitta aniq yechim ssenariysini ham tayyorlab beraman.",
      ];
    }

    return base;
  }

  private buildDynamicClarificationQuestions(
    question: string,
  ): [string, string, string] {
    const normalized = normalizeForMatch(question);
    const focus = this.extractFocusWord(question);

    if (
      ['harid', 'xarid', 'purchase', 'kirim', 'prikhod', 'sotib olish'].some(
        (token) => normalized.includes(token),
      )
    ) {
      return [
        "Xarid qaysi ta'minotchi va qaysi ombor uchun yaratilmoqda?",
        'Narx qayerdan olinishi kerak: kirim narxi, oxirgi xarid narxi yoki moliya/price-listdanmi?',
        "Xarid natijasida qaysi hujjatlar avtomatik chiqishi kerak (kirim, qarzdorlik, to'lov)?",
      ];
    }

    if (
      ['ishlamayapti', 'xato', 'korinmayapti', "ko'rinmayapti"].some((token) =>
        normalized.includes(token),
      )
    ) {
      return [
        `${focus} bilan bog'liq muammo qaysi oynada chiqyapti?`,
        'Muammo aynan qaysi tugma yoki qadamdan keyin boshlanadi?',
        "Siz kutgan natija nima edi va hozir nima bo'lyapti?",
      ];
    }

    if (
      ['hisobot', 'report', 'analiz', 'tahlil', 'kunlik', 'oylik'].some(
        (token) => normalized.includes(token),
      )
    ) {
      return [
        `${focus} uchun qaysi davr kerak: kunlik, haftalik yoki oylik?`,
        "Hisobotni qaysi bo'limda ko'rmoqchisiz?",
        "Hisobotda aynan qaysi ko'rsatkichlarni ko'rish kerak?",
      ];
    }

    if (['cashback', 'keshbek'].some((token) => normalized.includes(token))) {
      return [
        'Cashback qaysi jarayonda ishlamayapti: savdo paytida yoki savdodan keyin?',
        "Qaysi mijoz turi yoki mahsulotga cashback qo'llayapsiz?",
        'Sozlamada cashback foizi va aktiv holati tekshirildimi?',
      ];
    }

    if (
      ['sozlama', 'setting', 'nastroyka', 'ruxsat', 'permission'].some(
        (token) => normalized.includes(token),
      )
    ) {
      return [
        "Bu sozlama qaysi modul yoki oynada o'zgartirilmoqda?",
        'Hozir qaysi qiymat turibdi va qaysi qiymat kerak?',
        "O'zgarishdan keyin qaysi natija chiqishi kerak edi?",
      ];
    }

    return [
      `${focus} bo'yicha savolingiz qaysi bo'limga tegishli?`,
      'Jarayonning qaysi qadamida noaniqlik bor?',
      'Sizga aniq qanday yakuniy natija kerak?',
    ];
  }

  private buildFollowUpPrompt(
    step: 1 | 2 | 3,
    questions: [string, string, string],
  ): string {
    return `Aniqlashtirish ${step}/3: ${questions[step - 1]}`;
  }

  private extractFocusWord(question: string): string {
    const tokens = normalizeTokens(question);
    const picked = tokens.find((token) => token.length >= 4);
    return picked ?? 'savol';
  }

  private buildCreationDeepDive(question: string): string[] {
    const normalized = normalizeForMatch(question);
    const isPurchase = [
      'harid',
      'xarid',
      'purchase',
      'kirim',
      'sotib olish',
    ].some((token) => normalized.includes(token));

    if (isPurchase) {
      return [
        "1. Majburiy maydonlar: ta'minotchi, ombor, mahsulot, miqdor, birlik narx, sana va valuta.",
        "2. Narx qayerdan kelishi aniq belgilanadi: oxirgi kirim narxi, moliya/price-list, shartnoma narxi yoki qo'lda kiritilgan qiymat.",
        "3. Agar narx moliyadan kelsa, tizim odatda aktiv price-list va tanlangan ta'minotchi bo'yicha narxni oladi; topilmasa fallback narx ishlatiladi.",
        '4. Hujjat tasdiqlanganda moliya qismida qarzdorlik/payable yozuvi, omborda esa qoldiq harakati yaratiladi.',
        "5. Keyingi hisob-kitoblar xato bo'lmasligi uchun QQS/chegirma, valuta kursi va hujjat sanasi bir-biriga mos bo'lishi kerak.",
      ];
    }

    const isProcessQuestion = [
      'yarat',
      'create',
      'sozla',
      'setting',
      'qanday',
      'how',
      'jarayon',
      'process',
    ].some((token) => normalized.includes(token));
    if (isProcessQuestion) {
      return [
        "1. Jarayonni doim kirish ma'lumotlari -> tekshiruv -> tasdiqlash -> natija ketma-ketligida ko'ring.",
        "2. Har bir asosiy maydon uchun manbani ajrating: qo'lda kiritilganmi, sozlamadan kelganmi yoki oldingi hujjatdan ko'chganmi.",
        "3. Yakuniy bosqichdan keyin qaysi modulga ta'sir qilishini tekshiring: moliya, ombor, CRM yoki hisobot.",
      ];
    }

    return [];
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
    .slice(0, 5);
}

function normalizeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isQuestionUnclear(text: string): boolean {
  const normalized = normalizeForMatch(text);
  if (!normalized) {
    return true;
  }

  return normalized.split(' ').filter(Boolean).length <= 1;
}

function stripSectionPrefix(value: string): string {
  return value
    .replace(/^\s*(qisqa javob|batafsil|qanday qilish|manba)\s*:\s*/i, '')
    .trim();
}

function isImageRequest(text: string): boolean {
  const normalized = normalizeForMatch(text);
  return [
    'rasm',
    'image',
    'screenshot',
    'surat',
    'foto',
    'picture',
    'img',
  ].some((token) => normalized.includes(token));
}

function extractImagePathsFromMarkdown(
  content: string,
  chunkPath: string,
): string[] {
  const baseDir = chunkPath
    .replace(/\\/g, '/')
    .split('/')
    .slice(0, -1)
    .join('/');
  const refs: string[] = [];

  for (const match of content.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
    const raw = (match[1] ?? '').trim();
    if (!raw) {
      continue;
    }
    const token = raw.split(/\s+/)[0]?.replace(/[<>]/g, '');
    if (!token || /^data:/i.test(token)) {
      continue;
    }
    if (/^https?:\/\//i.test(token)) {
      refs.push(token);
      continue;
    }

    const normalized = [baseDir, token]
      .filter(Boolean)
      .join('/')
      .replace(/\\/g, '/')
      .replace(/\/+/g, '/')
      .replace(/^\/+/, '');
    refs.push(normalized);
  }

  return [...new Set(refs)];
}
