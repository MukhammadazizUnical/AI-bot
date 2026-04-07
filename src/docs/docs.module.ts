import { Module } from '@nestjs/common';
import { DocsGitService } from './docs-git.service';
import { DocsIndexService } from './docs-index.service';
import { DocsIngestionService } from './docs-ingestion.service';
import { DocsParserService } from './docs-parser.service';
import { SharedModule } from '../shared/shared.module';

@Module({
  imports: [SharedModule],
  providers: [
    DocsGitService,
    DocsIndexService,
    DocsParserService,
    DocsIngestionService,
  ],
  exports: [
    DocsGitService,
    DocsIndexService,
    DocsParserService,
    DocsIngestionService,
  ],
})
export class DocsModule {}
