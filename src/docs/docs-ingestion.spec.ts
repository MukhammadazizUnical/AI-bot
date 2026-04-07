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
});
