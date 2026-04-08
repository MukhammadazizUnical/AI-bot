import { Injectable } from '@nestjs/common';
import { DocChunk, RetrievedDocChunk } from './types';

@Injectable()
export class DocsIndexService {
  private chunks: DocChunk[] = [];
  private revision = 'unknown';
  private moduleHints: ModuleHint[] = DEFAULT_MODULE_HINTS;

  replaceIndex(chunks: DocChunk[], revision: string): void {
    this.chunks = chunks;
    this.revision = revision;
    this.moduleHints = mergeModuleHints(
      DEFAULT_MODULE_HINTS,
      buildModuleHintsFromChunks(chunks),
    );
  }

  getStats(): { size: number; revision: string } {
    return { size: this.chunks.length, revision: this.revision };
  }

  getAvailableModules(limit = 20): string[] {
    const discovered = buildModuleCatalogFromChunks(this.chunks).slice(
      0,
      limit,
    );
    if (discovered.length > 0) {
      return discovered;
    }

    return ['sales', 'income', 'crm', 'finance'];
  }

  retrieveAny(topK: number): RetrievedDocChunk[] {
    return this.chunks.slice(0, topK).map((chunk) => ({
      ...chunk,
      score: 0,
    }));
  }

  retrieve(query: string, topK: number): RetrievedDocChunk[] {
    const queryTokens = tokenize(query);
    const normalizedQueryText = normalizeText(query);
    const hintedModule = detectModuleHint(queryTokens, this.moduleHints);

    return this.chunks
      .map((chunk) => ({
        ...chunk,
        score: relevanceScore({
          queryTokens,
          normalizedQueryText,
          chunkContent: chunk.content,
          chunkPath: chunk.path,
          hintedModule,
        }),
      }))
      .filter((chunk) => chunk.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}

function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(/\s+/)
    .filter((token) => token.length >= 2);
}

function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
}

function relevanceScore(input: {
  queryTokens: string[];
  normalizedQueryText: string;
  chunkContent: string;
  chunkPath: string;
  hintedModule?: ModuleHint;
}): number {
  const chunkTokens = tokenize(input.chunkContent);
  const pathTokens = tokenize(input.chunkPath);
  const normalizedPath = normalizeText(input.chunkPath);

  const contentCoverage = overlapCoverageScore(input.queryTokens, chunkTokens);
  const pathCoverage = overlapCoverageScore(input.queryTokens, pathTokens);
  if (contentCoverage === 0 && pathCoverage === 0) {
    return 0;
  }

  const density = densityScore(input.queryTokens, chunkTokens);
  const phrase = phraseMatchScore(
    input.normalizedQueryText,
    normalizeText(input.chunkContent),
  );
  const module = moduleMatchScore(input.hintedModule, normalizedPath);

  let score = Math.min(
    1,
    contentCoverage * 0.4 +
      density * 0.2 +
      phrase * 0.15 +
      pathCoverage * 0.1 +
      module * 0.15,
  );

  if (input.hintedModule && module === 0) {
    score *= 0.85;
  }

  return score;
}

function overlapCoverageScore(
  queryTokens: string[],
  chunkTokens: string[],
): number {
  if (queryTokens.length === 0 || chunkTokens.length === 0) {
    return 0;
  }

  const uniqueQueryTokens = [...new Set(queryTokens)];
  let matched = 0;

  for (const queryToken of uniqueQueryTokens) {
    if (
      chunkTokens.some((chunkToken) =>
        tokensRoughlyMatch(queryToken, chunkToken),
      )
    ) {
      matched += 1;
    }
  }

  return matched / uniqueQueryTokens.length;
}

function densityScore(queryTokens: string[], chunkTokens: string[]): number {
  if (queryTokens.length === 0 || chunkTokens.length === 0) {
    return 0;
  }

  const matchedCount = queryTokens.filter((queryToken) =>
    chunkTokens.some((chunkToken) =>
      tokensRoughlyMatch(queryToken, chunkToken),
    ),
  ).length;
  const lengthPenalty = Math.sqrt(Math.max(chunkTokens.length, 1));

  return Math.min(1, matchedCount / lengthPenalty);
}

function phraseMatchScore(
  normalizedQueryText: string,
  normalizedChunkText: string,
): number {
  const query = normalizedQueryText.replace(/\s+/g, ' ').trim();
  if (query.length < 8) {
    return 0;
  }

  if (normalizedChunkText.includes(query)) {
    return 1;
  }

  const queryWords = query.split(/\s+/);
  if (queryWords.length < 2) {
    return 0;
  }

  const twoWordPhrase = `${queryWords[0]} ${queryWords[1]}`;
  return normalizedChunkText.includes(twoWordPhrase) ? 0.5 : 0;
}

interface ModuleHint {
  id: string;
  keywords: string[];
  pathHints: string[];
}

const DEFAULT_MODULE_HINTS: ModuleHint[] = [
  {
    id: 'sales',
    keywords: ['savdo', 'sale', 'sales'],
    pathHints: ['savdo', 'sale', 'sales'],
  },
  {
    id: 'income',
    keywords: ['kirim', 'income', 'entry', 'entries'],
    pathHints: ['kirim', 'income'],
  },
  {
    id: 'crm',
    keywords: ['crm', 'client', 'customer', 'mijoz'],
    pathHints: ['crm', 'client', 'customer'],
  },
  {
    id: 'finance',
    keywords: ['moliya', 'finance', 'invoice', 'billing'],
    pathHints: ['moliya', 'finance', 'billing', 'invoice'],
  },
];

function detectModuleHint(
  queryTokens: string[],
  moduleHints: ModuleHint[],
): ModuleHint | undefined {
  if (queryTokens.length === 0) {
    return undefined;
  }

  return moduleHints.find((hint) =>
    hint.keywords.some((keyword) =>
      queryTokens.some((queryToken) => tokensRoughlyMatch(queryToken, keyword)),
    ),
  );
}

function moduleMatchScore(
  hintedModule: ModuleHint | undefined,
  normalizedPath: string,
): number {
  if (!hintedModule) {
    return 0;
  }

  return hintedModule.pathHints.some((hint) => normalizedPath.includes(hint))
    ? 1
    : 0;
}

const PATH_STOPWORDS = new Set([
  'docs',
  'doc',
  'readme',
  'guides',
  'guide',
  'manual',
  'kb',
  'knowledgebase',
  'module',
  'modules',
  'uz',
  'ru',
  'en',
  'kz',
]);

function buildModuleHintsFromChunks(chunks: DocChunk[]): ModuleHint[] {
  const pathTokenStats = new Map<
    string,
    { count: number; pathHints: Set<string> }
  >();

  for (const chunk of chunks) {
    const pathParts = normalizePathParts(chunk.path);
    const uniqueParts = [...new Set(pathParts)];

    for (const part of uniqueParts) {
      if (PATH_STOPWORDS.has(part) || part.length < 3) {
        continue;
      }

      const entry = pathTokenStats.get(part) ?? {
        count: 0,
        pathHints: new Set<string>(),
      };
      entry.count += 1;
      entry.pathHints.add(part);
      pathTokenStats.set(part, entry);
    }
  }

  return [...pathTokenStats.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, 40)
    .map(([id, entry]) => ({
      id,
      keywords: [id],
      pathHints: [...entry.pathHints],
    }));
}

function buildModuleCatalogFromChunks(chunks: DocChunk[]): string[] {
  const stats = new Map<string, number>();

  for (const chunk of chunks) {
    const pathParts = normalizePathParts(chunk.path);
    const uniqueParts = [...new Set(pathParts)];

    for (const part of uniqueParts) {
      if (PATH_STOPWORDS.has(part) || part.length < 3) {
        continue;
      }

      stats.set(part, (stats.get(part) ?? 0) + 1);
    }
  }

  return [...stats.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([moduleName]) => moduleName);
}

function normalizePathParts(filePath: string): string[] {
  return filePath
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/\.(md|mdx|txt)$/i, '')
    .split('/')
    .flatMap((segment) => segment.split(/[-_]/))
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function mergeModuleHints(
  left: ModuleHint[],
  right: ModuleHint[],
): ModuleHint[] {
  const merged = new Map<string, ModuleHint>();

  for (const hint of [...left, ...right]) {
    const existing = merged.get(hint.id);
    if (!existing) {
      merged.set(hint.id, {
        id: hint.id,
        keywords: [...new Set(hint.keywords)],
        pathHints: [...new Set(hint.pathHints)],
      });
      continue;
    }

    existing.keywords = [...new Set([...existing.keywords, ...hint.keywords])];
    existing.pathHints = [
      ...new Set([...existing.pathHints, ...hint.pathHints]),
    ];
  }

  return [...merged.values()];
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
