import { Injectable } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { DocChunk } from './types';

@Injectable()
export class DocsParserService {
  async parseDirectory(rootPath: string): Promise<DocChunk[]> {
    const files = await this.collectFiles(rootPath);
    const chunks: DocChunk[] = [];

    for (const filePath of files) {
      const fileContent = await fs.readFile(filePath, 'utf8');
      const relativePath = path.relative(rootPath, filePath);
      chunks.push(...this.chunkContent(relativePath, fileContent));
    }

    return chunks;
  }

  private async collectFiles(dirPath: string): Promise<string[]> {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    const files: string[] = [];

    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);

      if (entry.isDirectory()) {
        files.push(...(await this.collectFiles(fullPath)));
        continue;
      }

      if (entry.isFile() && /\.(md|mdx|txt)$/i.test(entry.name)) {
        files.push(fullPath);
      }
    }

    return files;
  }

  private chunkContent(relativePath: string, content: string): DocChunk[] {
    const paragraphs = content
      .split(/\n\s*\n/g)
      .map((chunk) => chunk.trim())
      .filter(Boolean);

    const chunks: DocChunk[] = [];
    let buffer = '';
    let chunkIndex = 0;

    for (const paragraph of paragraphs) {
      const next = buffer.length > 0 ? `${buffer}\n\n${paragraph}` : paragraph;

      if (next.length > 900 && buffer.length > 0) {
        const imagePaths = this.extractImagePaths(relativePath, buffer);
        chunks.push({
          id: `${relativePath}:${chunkIndex}`,
          path: relativePath,
          content: buffer,
          imagePaths,
        });
        chunkIndex += 1;
        buffer = paragraph;
      } else {
        buffer = next;
      }
    }

    if (buffer.length > 0) {
      const imagePaths = this.extractImagePaths(relativePath, buffer);
      chunks.push({
        id: `${relativePath}:${chunkIndex}`,
        path: relativePath,
        content: buffer,
        imagePaths,
      });
    }

    return chunks;
  }

  private extractImagePaths(relativePath: string, text: string): string[] {
    const fileDir = path.posix.dirname(relativePath.replace(/\\/g, '/'));
    const found = new Set<string>();
    const refs: string[] = [];

    for (const match of text.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      refs.push((match[1] ?? '').trim());
    }
    for (const match of text.matchAll(
      /<img[^>]+src=["']([^"']+)["'][^>]*>/gi,
    )) {
      refs.push((match[1] ?? '').trim());
    }

    for (const rawRef of refs) {
      if (!rawRef) {
        continue;
      }

      const firstToken = rawRef.split(/\s+/)[0]?.replace(/[<>]/g, '');
      if (!firstToken) {
        continue;
      }

      if (/^data:/i.test(firstToken)) {
        continue;
      }

      if (/^https?:/i.test(firstToken)) {
        const marker = '/readme/';
        const lower = firstToken.toLowerCase();
        const idx = lower.indexOf(marker);
        if (idx >= 0) {
          const normalizedRemote = path.posix
            .normalize(firstToken.slice(idx + 1))
            .replace(/^\/+/, '');
          found.add(normalizedRemote);
        } else {
          found.add(firstToken);
        }
        continue;
      }

      const normalized = path.posix.normalize(
        path.posix.join(fileDir, firstToken),
      );
      const trimmed = normalized.replace(/^\/+/, '');
      if (trimmed.startsWith('..')) {
        continue;
      }

      found.add(trimmed);
    }

    return [...found];
  }
}
