import { Test, TestingModule } from '@nestjs/testing';
import { DocsIngestionService } from '../docs/docs-ingestion.service';
import { DocsIndexService } from '../docs/docs-index.service';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { BotService } from './bot.service';
import { ConfidenceService } from './confidence.service';
import { FaqMemoryService } from './faq-memory.service';
import { GeminiService } from './gemini.service';
import { SessionService } from './session.service';
import { SupportService } from './support.service';

describe('BotService', () => {
  let botService: BotService;
  let docsIndexService: DocsIndexService;
  let geminiService: GeminiService;
  const supportMock = {
    notify: jest.fn().mockResolvedValue(undefined),
  };
  const geminiMock = {
    generateAnswer: jest.fn().mockResolvedValue('Test answer'),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BotService,
        SessionService,
        ConfidenceService,
        {
          provide: FaqMemoryService,
          useValue: {
            getHints: jest.fn().mockReturnValue([]),
            recordExchange: jest.fn(),
          },
        },
        MetricsService,
        {
          provide: AppConfigService,
          useValue: {
            config: {
              retrievalTopK: 5,
              confidenceThreshold: 0.2,
              geminiApiKey: 'test-key',
              docsPublicBaseUrl: 'https://docs.bito.uz',
              sessionsStoragePath: '.cache/test-bot-sessions.json',
            },
          },
        },
        {
          provide: DocsIndexService,
          useValue: {
            retrieve: jest.fn(),
            retrieveAny: jest.fn().mockReturnValue([]),
            getStats: jest.fn().mockReturnValue({ size: 1, revision: 'test' }),
          },
        },
        {
          provide: DocsIngestionService,
          useValue: {
            refresh: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: GeminiService,
          useValue: geminiMock,
        },
        {
          provide: SupportService,
          useValue: supportMock,
        },
      ],
    }).compile();

    botService = module.get<BotService>(BotService);
    docsIndexService = module.get<DocsIndexService>(DocsIndexService);
    geminiService = module.get<GeminiService>(GeminiService);
    supportMock.notify.mockClear();
    geminiMock.generateAnswer.mockReset();
    geminiMock.generateAnswer.mockResolvedValue('Test answer');
  });

  async function askWithClarification(
    userId: string,
    question: string,
    clarifications = [
      'Hisobotlar oynasi',
      'Filtr bosqichida',
      "Natija jadvalda ko'rinishi kerak",
    ],
  ) {
    let followUp1 = await botService.handleMessage({
      userId,
      text: question,
    });
    if (followUp1.text.includes('Please choose one of')) {
      await botService.handleMessage({
        userId,
        text: 'English',
      });
      followUp1 = await botService.handleMessage({
        userId,
        text: question,
      });
    }
    expect(followUp1.text).toContain('Aniqlashtirish 1/3');

    const followUp2 = await botService.handleMessage({
      userId,
      text: clarifications[0],
    });
    expect(followUp2.text).toContain('Aniqlashtirish 2/3');

    const followUp3 = await botService.handleMessage({
      userId,
      text: clarifications[1],
    });
    expect(followUp3.text).toContain('Aniqlashtirish 3/3');

    return botService.handleMessage({
      userId,
      text: clarifications[2],
    });
  }

  it('handles language selection and saves flow state', async () => {
    const startReply = await botService.handleMessage({
      userId: 'u1',
      text: '/start',
    });
    expect(startReply.options).toEqual([
      'Uzbek',
      'Russian',
      'English',
      'Kazakh',
    ]);

    const invalidReply = await botService.handleMessage({
      userId: 'u1',
      text: 'francais',
    });
    expect(invalidReply.text).toContain('Please choose one of');

    const selectReply = await botService.handleMessage({
      userId: 'u1',
      text: 'English',
    });
    expect(selectReply.text).toContain('What question do you want to ask?');
    expect(selectReply.options).toBeUndefined();
  });

  it('does not escalate when no exact retrieval match is found', async () => {
    await botService.handleMessage({ userId: 'u2', text: '/start' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([]);
    jest.spyOn(docsIndexService, 'retrieveAny').mockReturnValue([
      {
        id: 'fallback',
        path: 'guide.md',
        content: 'Reset password is available in account security settings.',
        score: 0,
      },
    ]);

    const reply = await askWithClarification('u2', 'How to reset password?');

    expect(reply.escalated).toBe(false);
    expect(reply.text.length).toBeGreaterThan(0);
    expect(supportMock.notify).not.toHaveBeenCalled();
  });

  it('does not escalate when retrieved score is below confidence threshold', async () => {
    await botService.handleMessage({ userId: 'u3', text: '/start' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([
      {
        id: '1',
        path: 'doc.md',
        content: 'generic information',
        score: 0.1,
      },
    ]);

    const reply = await askWithClarification(
      'u3',
      'Where can I update billing contact?',
    );

    expect(reply.escalated).toBe(false);
    expect(supportMock.notify).not.toHaveBeenCalled();
  });

  it('formats a single-line model answer into a readable response', async () => {
    await botService.handleMessage({ userId: 'u4', text: '/start' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([
      {
        id: '1',
        path: 'doc.md',
        content: 'reset your password in account settings',
        score: 0.9,
      },
    ]);
    jest
      .spyOn(geminiService, 'generateAnswer')
      .mockResolvedValue(
        'You can reset your password from Account Settings. Open Security tab and click Reset Password.',
      );

    const reply = await askWithClarification('u4', 'How do I reset password?');

    expect(reply.escalated).toBe(false);
    expect(reply.text).toContain('Qisqa javob:');
    expect(reply.text).toContain('Open Security tab and click Reset Password.');
  });

  it('keeps selected language after /start and supports /language reset', async () => {
    await botService.handleMessage({ userId: 'u6', text: '/start' });
    await botService.handleMessage({ userId: 'u6', text: 'English' });

    const startAgainReply = await botService.handleMessage({
      userId: 'u6',
      text: '/start',
    });
    expect(startAgainReply.options).toBeUndefined();
    expect(startAgainReply.text).toContain('What question do you want to ask?');

    const languageReply = await botService.handleMessage({
      userId: 'u6',
      text: '/language',
    });
    expect(languageReply.options).toEqual([
      'Uzbek',
      'Russian',
      'English',
      'Kazakh',
    ]);
  });

  it('returns command help for /help', async () => {
    const reply = await botService.handleMessage({
      userId: 'u7',
      text: '/help',
    });
    expect(reply.escalated).toBe(false);
    expect(reply.text).toContain('/language');
    expect(reply.text).toContain('/start');
  });

  it('rewrites source file paths to public docs URLs', async () => {
    await botService.handleMessage({ userId: 'u5', text: '/start' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([
      {
        id: '1',
        path: 'uz/readme/hisobotlar/moliya.md',
        content: 'Moliya bo`limi bo`yicha ma`lumot.',
        score: 0.9,
      },
    ]);

    jest
      .spyOn(geminiService, 'generateAnswer')
      .mockResolvedValue(
        'Moliya hisobotlari mavjud. Source: uz\\readme\\hisobotlar\\moliya.md, uz\\readme\\hisobotlar\\crm.md',
      );

    const reply = await askWithClarification('u5', 'hisobotlar qayerda?');

    expect(reply.text).toContain('Manba:');
    expect(reply.text).toContain(
      'https://docs.bito.uz/readme/hisobotlar/moliya',
    );
  });

  it('rewrites markdown docs links to public docs URL', async () => {
    await botService.handleMessage({ userId: 'u9', text: '/start' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([
      {
        id: '1',
        path: 'uz/readme/hisobotlar/moliya.md',
        content: 'Hisobot mavjud.',
        score: 0.9,
      },
    ]);

    jest
      .spyOn(geminiService, 'generateAnswer')
      .mockResolvedValue(
        'Batafsil: [moliya](uz/readme/hisobotlar/moliya.md#Kunlik-hisobot)',
      );

    const reply = await askWithClarification('u9', 'kunlik hisobot qayerda');

    expect(reply.text).toContain(
      'https://docs.bito.uz/readme/hisobotlar/moliya#kunlik-hisobot',
    );
    expect(reply.text).not.toContain('.md');
  });

  it('keeps source links for regular questions', async () => {
    await botService.handleMessage({ userId: 'u10', text: '/start' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([
      {
        id: '1',
        path: 'uz/readme/hisobotlar/moliya.md',
        content: 'Hisobot bor.',
        score: 0.9,
      },
    ]);

    jest
      .spyOn(geminiService, 'generateAnswer')
      .mockResolvedValue(
        'Bu javob. Source: uz/readme/hisobotlar/moliya.md, uz/readme/hisobotlar/crm.md',
      );

    const reply = await askWithClarification('u10', 'savolim bor');

    expect(reply.text).toContain('Manba:');
    expect(reply.text).toContain('https://docs.bito.uz/readme/');
  });
});
