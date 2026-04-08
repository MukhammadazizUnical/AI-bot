import { Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { RetrievedDocChunk } from '../docs/types';
import { AppConfigService } from '../shared/app-config.service';
import { LanguageCode } from '../shared/app-config';
import { UserMessageDto } from './bot.types';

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
    memoryHints: string[] = [],
    userImages: NonNullable<UserMessageDto['userImages']> = [],
  ): Promise<string> {
    const apiKey = this.configService.config.geminiApiKey;
    const model = resolveFastModel(this.configService.config.geminiModel);
    const docsBaseUrl = this.configService.config.docsPublicBaseUrl;

    if (apiKey === 'test-key') {
      const preview = contextChunks[0]?.content.slice(0, 120) ?? '';
      return `[${language}] ${preview}`;
    }

    const trimmedChunks = contextChunks.slice(0, 3);

    const context = trimmedChunks
      .map(
        (chunk, index) =>
          `Source ${index + 1} (path: ${chunk.path}, relevance: ${chunk.score.toFixed(2)}):\n${chunk.content.slice(0, 1200)}`,
      )
      .join('\n\n');

    const imageReferences = [
      ...new Set(trimmedChunks.flatMap((chunk) => chunk.imagePaths ?? [])),
    ]
      .slice(0, 3)
      .join(', ');

    const prompt = [
      'You are a BITO ERP support assistant.',
      'YOUR GOAL: Help users solve problems, not just repeat documentation.',
      'STRICT RULES:',
      '1) ALWAYS try to answer: docs first, then related info, then general CRM/business logic.',
      '2) NEVER reply only with "malumot topilmadi", "bilmayman", or empty answers.',
      '3) If missing info: explain known points, add logical assumption, and end with "Aniq malumot topilmadi." only when needed.',
      '4) Behave like support agent: diagnose, suggest possible reasons, give actionable steps, ask clarifying question when needed.',
      '5) If question contains ishlamayapti/xato/korinmayapti: give 3-5 possible reasons + step-by-step fix + one clarifying question.',
      '6) Cashback questions: always explain how it can work, where to see it, and how to configure it.',
      '7) Avoid robotic tone. Avoid overusing Source/Limit.',
      '8) Do not give shallow answers. Explain dependencies between fields and modules in practical terms.',
      '9) For create/process questions (e.g., purchase, sales, invoice), explain required fields, where each value comes from, and what happens after confirmation.',
      `Language/script requirement: ${this.languageInstruction(language)}`,
      'Do not transliterate. Keep the exact writing system requested.',
      `Writing style requirement: ${this.styleInstruction(language)}`,
      imageReferences
        ? `Related images from docs (use them when helpful): ${imageReferences}`
        : 'No relevant images are attached.',
      memoryHints.length > 0
        ? `Past resolved similar cases:\n${memoryHints.join('\n\n')}`
        : 'No past similar cases available.',
      'Preferred answer structure:',
      'Qisqa javob -> Batafsil -> Qanday qilish (steps).',
      'Add "Maydalab tushuntirish" section when the user asks process/create/setup questions.',
      'For problem questions also include possible reasons and one clarifying question.',
      `When source is needed use one public docs URL with this base: ${docsBaseUrl}`,
      'Do not output raw image URLs. If image context is relevant, mention that an image is attached.',
      'Avoid generic filler text.',
      `Question: ${question}`,
      `Context:\n${context}`,
    ].join('\n\n');

    const imageParts = await this.loadImageParts(trimmedChunks);
    const userImageParts: GeminiPart[] = userImages
      .slice(0, 2)
      .map((image) => ({
        inlineData: {
          mimeType: image.mimeType,
          data: image.dataBase64,
        },
      }));
    const parts: GeminiPart[] = [
      { text: prompt },
      ...userImageParts,
      ...imageParts,
    ];

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9000);
    let response: Response;
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ parts }],
            generationConfig: {
              temperature: 0.2,
              maxOutputTokens: 380,
            },
          }),
        },
      );
    } finally {
      clearTimeout(timeout);
    }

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

  async transcribeAudio(
    audioBuffer: Buffer,
    mimeType = 'audio/ogg',
  ): Promise<string> {
    const apiKey = this.configService.config.geminiApiKey;
    const model = resolveFastModel(this.configService.config.geminiModel);

    if (apiKey === 'test-key') {
      return '';
    }

    if (audioBuffer.length === 0 || audioBuffer.length > 12_000_000) {
      return '';
    }

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  text: 'Transcribe this audio to plain text. Return only transcript text without explanations.',
                },
                {
                  inlineData: {
                    mimeType,
                    data: audioBuffer.toString('base64'),
                  },
                },
              ],
            },
          ],
          generationConfig: {
            temperature: 0,
            maxOutputTokens: 220,
          },
        }),
      },
    );

    if (!response.ok) {
      return '';
    }

    const json = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    return json.candidates?.[0]?.content?.parts?.[0]?.text?.trim() ?? '';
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

function resolveFastModel(configuredModel: string): string {
  const normalized = configuredModel.trim().toLowerCase();
  if (normalized.includes('pro')) {
    return 'gemini-2.0-flash';
  }

  return configuredModel;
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
