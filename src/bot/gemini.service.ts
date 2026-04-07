import { Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { RetrievedDocChunk } from '../docs/types';
import { AppConfigService } from '../shared/app-config.service';
import { LanguageCode } from '../shared/app-config';

type GeminiPart =
  | { text: string }
  | { inlineData: { mimeType: string; data: string } };

@Injectable()
export class GeminiService {
  constructor(private readonly configService: AppConfigService) {}

  async generateAnswer(
    question: string,
    language: LanguageCode,
    contextChunks: RetrievedDocChunk[],
  ): Promise<string> {
    const apiKey = this.configService.config.geminiApiKey;
    const model = this.configService.config.geminiModel;

    if (apiKey === 'test-key') {
      const preview = contextChunks[0]?.content.slice(0, 120) ?? '';
      return `[${language}] ${preview}`;
    }

    const context = contextChunks
      .map(
        (chunk, index) =>
          `Source ${index + 1} (path: ${chunk.path}, relevance: ${chunk.score.toFixed(2)}):\n${chunk.content}`,
      )
      .join('\n\n');

    const imageReferences = [
      ...new Set(contextChunks.flatMap((chunk) => chunk.imagePaths ?? [])),
    ]
      .slice(0, 3)
      .join(', ');

    const prompt = [
      'You are a documentation support assistant.',
      'Use ONLY the provided context and do not invent details.',
      'Analyze content deeply and provide an understandable answer for the end user.',
      'Consider relevant docs across English, Uzbek, and Russian sections when present in context.',
      'If context is partial but relevant, provide the best possible answer and explicitly state what is missing.',
      'Return exactly INSUFFICIENT_CONTEXT only when none of the context is relevant to the question.',
      `Language/script requirement: ${this.languageInstruction(language)}`,
      'Do not transliterate. Keep the exact writing system requested.',
      `Writing style requirement: ${this.styleInstruction(language)}`,
      imageReferences
        ? `Related images from docs (use them when helpful): ${imageReferences}`
        : 'No relevant images are attached.',
      'Answer format:',
      '1) Short direct answer (1-2 sentences).',
      '2) Practical steps in 3-6 bullet points when action is needed.',
      '3) Optional note about limits if docs are incomplete.',
      `Question: ${question}`,
      `Context:\n${context}`,
    ].join('\n\n');

    const imageParts = await this.loadImageParts(contextChunks);
    const parts: GeminiPart[] = [{ text: prompt }, ...imageParts];

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts }],
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`Gemini API failed with status ${response.status}`);
    }

    const json = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    const text = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    if (!text) {
      throw new Error('Gemini API returned empty response');
    }

    return text;
  }

  private languageInstruction(language: LanguageCode): string {
    switch (language) {
      case 'uz':
        return 'Uzbek language using Latin script only.';
      case 'ru':
        return 'Russian language using Cyrillic script only.';
      case 'kz':
        return 'Kazakh language using Kazakh Cyrillic letters.';
      case 'en':
      default:
        return 'English language.';
    }
  }

  private styleInstruction(language: LanguageCode): string {
    switch (language) {
      case 'uz':
        return 'Use clear Uzbek (Latin), simple words, and short sentences.';
      case 'ru':
        return 'Use clear Russian, simple wording, and short helpful sentences.';
      case 'kz':
        return 'Use clear Kazakh (Cyrillic), simple wording, and short helpful sentences.';
      case 'en':
      default:
        return 'Use clear English, simple wording, and short helpful sentences.';
    }
  }

  private async loadImageParts(
    contextChunks: RetrievedDocChunk[],
  ): Promise<Array<{ inlineData: { mimeType: string; data: string } }>> {
    const config = this.configService.config;
    const rootPath = path.resolve(
      config.docsLocalPath ?? config.docsRepoWorkdir,
    );
    const imagePaths = [
      ...new Set(contextChunks.flatMap((chunk) => chunk.imagePaths ?? [])),
    ].slice(0, 3);

    const parts: Array<{ inlineData: { mimeType: string; data: string } }> = [];

    for (const relativeImagePath of imagePaths) {
      const absolutePath = path.resolve(rootPath, relativeImagePath);
      const mimeType = getMimeTypeFromPath(absolutePath);
      if (!mimeType) {
        continue;
      }

      try {
        const buffer = await fs.readFile(absolutePath);
        if (buffer.length > 2_000_000) {
          continue;
        }

        parts.push({
          inlineData: {
            mimeType,
            data: buffer.toString('base64'),
          },
        });
      } catch {
        continue;
      }
    }

    return parts;
  }
}

function getMimeTypeFromPath(filePath: string): string | null {
  const extension = path.extname(filePath).toLowerCase();

  switch (extension) {
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    default:
      return null;
  }
}
