import { Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

@Injectable()
export class DocsGitService {
  private static readonly GIT_TIMEOUT_MS = 60000;

  async cloneRepository(repoUrl: string, targetPath: string): Promise<void> {
    await fs.rm(targetPath, { recursive: true, force: true });
    await execFileAsync('git', ['clone', '--depth', '1', repoUrl, targetPath], {
      timeout: DocsGitService.GIT_TIMEOUT_MS,
    });
  }

  async getRevision(repoPath: string): Promise<string> {
    const { stdout } = await execFileAsync(
      'git',
      ['-C', repoPath, 'rev-parse', 'HEAD'],
      {
        timeout: DocsGitService.GIT_TIMEOUT_MS,
      },
    );
    return stdout.trim();
  }
}
