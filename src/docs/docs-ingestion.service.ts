import { Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { AppConfigService } from '../shared/app-config.service';
import { MetricsService } from '../shared/metrics.service';
import { DocsGitService } from './docs-git.service';
import { DocsIndexService } from './docs-index.service';
import { DocsParserService } from './docs-parser.service';
import { IngestionMetadata } from './types';

const CLEANUP_RETRIES = 5;
const CLEANUP_RETRY_DELAY_MS = 300;

@Injectable()
export class DocsIngestionService {
  private readonly logger = new Logger(DocsIngestionService.name);
  private metadata: IngestionMetadata = {};

  constructor(
    private readonly configService: AppConfigService,
    private readonly gitService: DocsGitService,
    private readonly parserService: DocsParserService,
    private readonly indexService: DocsIndexService,
    private readonly metricsService: MetricsService,
  ) {}

  getMetadata(): IngestionMetadata {
    return this.metadata;
  }

  async refresh(): Promise<IngestionMetadata> {
    const config = this.configService.config;
    const targetPath = path.resolve(config.docsRepoWorkdir);
    const tempPath = `${targetPath}-tmp-${Date.now()}`;

    this.metricsService.increment('ingestion.attempt');

    try {
      let sourcePath = tempPath;
      let revision = 'local';

      if (config.docsLocalPath) {
        sourcePath = path.resolve(config.docsLocalPath);
      } else {
        await this.gitService.cloneRepository(config.docsRepoUrl, tempPath);
        revision = await this.gitService.getRevision(tempPath);
      }

      const chunks = await this.parserService.parseDirectory(sourcePath);
      this.indexService.replaceIndex(chunks, revision);

      if (!config.docsLocalPath) {
        await this.safeRemove(targetPath);
        await fs.rename(tempPath, targetPath);
      }

      this.metadata = {
        lastSuccessAt: new Date().toISOString(),
        sourceRevision: revision,
      };

      this.metricsService.increment('ingestion.success');
      return this.metadata;
    } catch (error) {
      this.metricsService.increment('ingestion.failure');
      this.metadata = {
        ...this.metadata,
        lastError:
          error instanceof Error ? error.message : 'Unknown ingestion error',
      };

      this.logger.error(`Ingestion failed: ${this.metadata.lastError}`);
      await this.safeRemove(tempPath);
      return this.metadata;
    }
  }

  private async safeRemove(targetPath: string): Promise<void> {
    for (let attempt = 1; attempt <= CLEANUP_RETRIES; attempt += 1) {
      try {
        await fs.rm(targetPath, { recursive: true, force: true });
        return;
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code)
            : 'UNKNOWN';

        if (
          (code === 'EBUSY' || code === 'EPERM') &&
          attempt < CLEANUP_RETRIES
        ) {
          await sleep(CLEANUP_RETRY_DELAY_MS * attempt);
          continue;
        }

        this.logger.warn(
          `Failed to cleanup path ${targetPath}: ${error instanceof Error ? error.message : String(error)}`,
        );
        return;
      }
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
