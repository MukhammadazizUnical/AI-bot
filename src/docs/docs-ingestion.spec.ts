import { Test, TestingModule } from '@nestjs/testing';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { ConfidenceService } from '../bot/confidence.service';
import { DocsGitService } from './docs-git.service';
import { DocsIndexService } from './docs-index.service';
import { DocsIngestionService } from './docs-ingestion.service';
import { DocsParserService } from './docs-parser.service';

describe('Docs ingestion and confidence', () => {
  let ingestionService: DocsIngestionService;
  let indexService: DocsIndexService;
  let confidenceService: ConfidenceService;
  const gitMock = {
    cloneRepository: jest.fn().mockResolvedValue(undefined),
    getRevision: jest.fn().mockResolvedValue('abc123'),
  };
  const parserMock = {
    parseDirectory: jest.fn().mockResolvedValue([
      {
        id: 'a',
        path: 'guide.md',
        content: 'reset password from settings',
      },
    ]),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DocsIngestionService,
        DocsIndexService,
        MetricsService,
        ConfidenceService,
        {
          provide: AppConfigService,
          useValue: {
            config: {
              docsRepoUrl: 'https://example.com/docs.git',
              docsRepoWorkdir: '.cache/test-repo',
              docsLocalPath: '.',
              confidenceThreshold: 0.5,
            },
          },
        },
        {
          provide: DocsGitService,
          useValue: gitMock,
        },
        {
          provide: DocsParserService,
          useValue: parserMock,
        },
      ],
    }).compile();

    ingestionService = module.get<DocsIngestionService>(DocsIngestionService);
    indexService = module.get<DocsIndexService>(DocsIndexService);
    confidenceService = module.get<ConfidenceService>(ConfidenceService);
    gitMock.cloneRepository.mockClear();
    parserMock.parseDirectory.mockClear();
  });

  it('stores metadata after successful ingestion', async () => {
    await ingestionService.refresh();

    const metadata = ingestionService.getMetadata();
    expect(metadata.sourceRevision).toBe('local');
    expect(metadata.lastSuccessAt).toBeDefined();
    expect(gitMock.cloneRepository).not.toHaveBeenCalled();
    expect(parserMock.parseDirectory).toHaveBeenCalled();
    expect(indexService.getStats().size).toBe(1);
  });

  it('retrieves relevant chunks and applies confidence gate', () => {
    indexService.replaceIndex(
      [
        { id: '1', path: 'doc.md', content: 'how to reset password quickly' },
        { id: '2', path: 'doc.md', content: 'billing and invoices section' },
      ],
      'local',
    );

    const results = indexService.retrieve('reset password', 2);
    expect(results[0]?.content).toContain('reset password');
    expect(confidenceService.canAnswer(results[0]?.score ?? 0, true)).toBe(
      true,
    );
    expect(confidenceService.canAnswer(0.1, true)).toBe(false);
  });

  it('prioritizes chunks with phrase and path relevance', () => {
    indexService.replaceIndex(
      [
        {
          id: '1',
          path: 'guides/security/password-reset.md',
          content: 'To reset password, open settings and choose reset option.',
        },
        {
          id: '2',
          path: 'guides/billing/invoices.md',
          content: 'Billing invoices can be downloaded from the finance page.',
        },
      ],
      'local',
    );

    const results = indexService.retrieve('how to reset password', 2);

    expect(results).toHaveLength(1);
    expect(results[0]?.id).toBe('1');
    expect(results[0]?.score).toBeGreaterThan(0.5);
  });

  it('boosts module-matching paths for module-specific queries', () => {
    indexService.replaceIndex(
      [
        {
          id: '1',
          path: 'uz/readme/hisobotlar/savdo.md',
          content: 'Sales module daily report and order metrics.',
        },
        {
          id: '2',
          path: 'uz/readme/hisobotlar/crm.md',
          content: 'CRM module customer profile and segmentation.',
        },
      ],
      'local',
    );

    const results = indexService.retrieve('savdo moduli hisobot', 2);

    expect(results[0]?.id).toBe('1');
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? 0);
  });

  it('learns module hints dynamically from docs paths', () => {
    indexService.replaceIndex(
      [
        {
          id: '1',
          path: 'uz/readme/warehouse/ombor-qoldiq.md',
          content: 'Inventory balance and stock availability report.',
        },
        {
          id: '2',
          path: 'uz/readme/hisobotlar/crm.md',
          content: 'CRM report with customer activity.',
        },
      ],
      'local',
    );

    const results = indexService.retrieve('ombor qoldiq hisobot', 2);

    expect(results[0]?.id).toBe('1');
    expect(results[0]?.score).toBeGreaterThan(results[1]?.score ?? 0);
  });
});
