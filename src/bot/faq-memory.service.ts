import { Injectable, Logger } from '@nestjs/common';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { AppConfigService } from '../shared/app-config.service';

interface FaqEntry {
  question: string;
  answer: string;
  updatedAt: string;
  count: number;
}

@Injectable()
export class FaqMemoryService {
  private readonly logger = new Logger(FaqMemoryService.name);
  private readonly storagePath: string;
  private readonly entries: FaqEntry[] = [];
  private readonly persistenceEnabled: boolean;
  private persistTimer?: NodeJS.Timeout;

  constructor(private readonly configService: AppConfigService) {
    this.persistenceEnabled = process.env.NODE_ENV !== 'test';
    this.storagePath = path.resolve(this.configService.config.faqMemoryPath);
    this.loadFromDisk();
  }

  getHints(question: string): string[] {
    const queryTokens = tokenize(question);
    if (queryTokens.length === 0) {
      return [];
    }

    return [...this.entries]
      .map((entry) => ({
        entry,
        score: overlapScore(queryTokens, tokenize(entry.question)),
      }))
      .filter((item) => item.score > 0.2)
      .sort((a, b) => b.score - a.score || b.entry.count - a.entry.count)
      .slice(0, 3)
      .map(
        (item) =>
          `Q: ${item.entry.question}\nA: ${item.entry.answer.slice(0, 220)}`,
      );
  }

  recordExchange(question: string, answer: string): void {
    const normalizedQuestion = question.trim();
    const normalizedAnswer = answer.trim();
    if (!normalizedQuestion || !normalizedAnswer) {
      return;
    }

    const existing = this.entries.find(
      (entry) => normalize(entry.question) === normalize(normalizedQuestion),
    );
    if (existing) {
      existing.answer = normalizedAnswer.slice(0, 800);
      existing.updatedAt = new Date().toISOString();
      existing.count += 1;
    } else {
      this.entries.unshift({
        question: normalizedQuestion.slice(0, 240),
        answer: normalizedAnswer.slice(0, 800),
        updatedAt: new Date().toISOString(),
        count: 1,
      });
      if (this.entries.length > 300) {
        this.entries.length = 300;
      }
    }

    this.schedulePersist();
  }

  private loadFromDisk(): void {
    if (!this.persistenceEnabled || !existsSync(this.storagePath)) {
      return;
    }

    try {
      const raw = readFileSync(this.storagePath, 'utf8');
      const parsed = JSON.parse(raw) as FaqEntry[];
      for (const entry of parsed) {
        if (entry?.question && entry?.answer) {
          this.entries.push({
            question: entry.question,
            answer: entry.answer,
            updatedAt: entry.updatedAt ?? new Date().toISOString(),
            count: Math.max(1, entry.count ?? 1),
          });
        }
      }
    } catch (error) {
      this.logger.warn(
        `Failed to load FAQ memory: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private schedulePersist(): void {
    if (!this.persistenceEnabled) {
      return;
    }

    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
    }

    this.persistTimer = setTimeout(() => {
      void this.persistToDisk();
    }, 100);
  }

  private async persistToDisk(): Promise<void> {
    try {
      mkdirSync(path.dirname(this.storagePath), { recursive: true });
      await fs.writeFile(
        this.storagePath,
        JSON.stringify(this.entries, null, 2),
        'utf8',
      );
    } catch (error) {
      this.logger.warn(
        `Failed to persist FAQ memory: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

function tokenize(text: string): string[] {
  return normalize(text)
    .split(/\s+/)
    .filter((token) => token.length >= 3);
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
}

function overlapScore(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) {
    return 0;
  }

  const uniqueA = [...new Set(a)];
  const uniqueB = new Set(b);
  const hits = uniqueA.filter((token) => uniqueB.has(token)).length;
  return hits / uniqueA.length;
}
