import { Injectable } from '@nestjs/common';
import { DocChunk, RetrievedDocChunk } from './types';

@Injectable()
export class DocsIndexService {
  private chunks: DocChunk[] = [];
  private revision = 'unknown';

  replaceIndex(chunks: DocChunk[], revision: string): void {
    this.chunks = chunks;
    this.revision = revision;
  }

  getStats(): { size: number; revision: string } {
    return { size: this.chunks.length, revision: this.revision };
  }

  retrieve(query: string, topK: number): RetrievedDocChunk[] {
    const normalizedQuery = tokenize(query);

    return this.chunks
      .map((chunk) => ({
        ...chunk,
        score: overlapScore(normalizedQuery, tokenize(chunk.content)),
      }))
      .filter((chunk) => chunk.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function overlapScore(queryTokens: string[], chunkTokens: string[]): number {
  if (queryTokens.length === 0 || chunkTokens.length === 0) {
    return 0;
  }

  let matches = 0;

  for (const queryToken of queryTokens) {
    if (
      chunkTokens.some((chunkToken) =>
        tokensRoughlyMatch(queryToken, chunkToken),
      )
    ) {
      matches += 1;
    }
  }

  return matches / queryTokens.length;
}

function tokensRoughlyMatch(queryToken: string, chunkToken: string): boolean {
  if (queryToken === chunkToken) {
    return true;
  }

  if (queryToken.length >= 3 && chunkToken.includes(queryToken)) {
    return true;
  }

  if (chunkToken.length >= 3 && queryToken.includes(chunkToken)) {
    return true;
  }

  if (queryToken.length >= 4 && chunkToken.startsWith(queryToken.slice(0, 4))) {
    return true;
  }

  if (chunkToken.length >= 4 && queryToken.startsWith(chunkToken.slice(0, 4))) {
    return true;
  }

  if (
    queryToken.length >= 4 &&
    chunkToken.length >= 4 &&
    levenshteinDistance(queryToken, chunkToken) <= 1
  ) {
    return true;
  }

  return false;
}

function levenshteinDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) {
    return 2;
  }

  const dp: number[] = Array.from({ length: b.length + 1 }, (_, i) => i);

  for (let i = 1; i <= a.length; i += 1) {
    let prev = dp[0];
    dp[0] = i;

    for (let j = 1; j <= b.length; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }

  return dp[b.length];
}
