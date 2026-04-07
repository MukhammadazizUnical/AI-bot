import { Test, TestingModule } from '@nestjs/testing';
import { DocsIngestionService } from '../docs/docs-ingestion.service';
import { DocsIndexService } from '../docs/docs-index.service';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { BotService } from './bot.service';
import { ConfidenceService } from './confidence.service';
import { GeminiService } from './gemini.service';
import { SessionService } from './session.service';
import { SupportService } from './support.service';

describe('BotService', () => {
  let botService: BotService;
  let docsIndexService: DocsIndexService;
  const supportMock = {
    notify: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BotService,
        SessionService,
        ConfidenceService,
        MetricsService,
        {
          provide: AppConfigService,
          useValue: {
            config: {
              retrievalTopK: 5,
              confidenceThreshold: 0.2,
              geminiApiKey: 'test-key',
            },
          },
        },
        {
          provide: DocsIndexService,
          useValue: {
            retrieve: jest.fn(),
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
          useValue: {
            generateAnswer: jest.fn().mockResolvedValue('Test answer'),
          },
        },
        {
          provide: SupportService,
          useValue: supportMock,
        },
      ],
    }).compile();

    botService = module.get<BotService>(BotService);
    docsIndexService = module.get<DocsIndexService>(DocsIndexService);
    supportMock.notify.mockClear();
  });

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
  });

  it('escalates when retrieval confidence is low', async () => {
    await botService.handleMessage({ userId: 'u2', text: '/start' });
    await botService.handleMessage({ userId: 'u2', text: 'English' });

    jest.spyOn(docsIndexService, 'retrieve').mockReturnValue([]);

    const reply = await botService.handleMessage({
      userId: 'u2',
      text: 'How to reset password?',
    });

    expect(reply.escalated).toBe(true);
    expect(reply.text).toContain('I redirect you to support');
    expect(supportMock.notify).toHaveBeenCalled();
  });
});
