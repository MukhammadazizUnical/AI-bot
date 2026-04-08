import { Injectable, Logger } from '@nestjs/common';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { AppConfigService } from '../shared/app-config.service';
import { BotSession } from './bot.types';

@Injectable()
export class SessionService {
  private readonly logger = new Logger(SessionService.name);
  private readonly sessions = new Map<string, BotSession>();
  private readonly storagePath: string;
  private readonly persistenceEnabled: boolean;
  private persistTimer?: NodeJS.Timeout;
  private persistQueue: Promise<void> = Promise.resolve();

  constructor(private readonly configService: AppConfigService) {
    this.persistenceEnabled = process.env.NODE_ENV !== 'test';
    this.storagePath = path.resolve(
      this.configService.config.sessionsStoragePath,
    );
    if (!this.persistenceEnabled) {
      return;
    }

    this.loadFromDisk();
  }

  getOrCreate(userId: string): BotSession {
    const existing = this.sessions.get(userId);
    if (existing) {
      return existing;
    }

    const created: BotSession = { userId, state: 'new' };
    this.sessions.set(userId, created);
    return created;
  }

  save(session: BotSession): void {
    this.sessions.set(session.userId, session);
    this.schedulePersist();
  }

  getInactiveSessions(inactiveThresholdMs: number): BotSession[] {
    const now = Date.now();

    return [...this.sessions.values()].filter((session) => {
      if (!session.lastSeenAt || session.inactiveReminderSentAt) {
        return false;
      }

      const lastSeen = Date.parse(session.lastSeenAt);
      if (Number.isNaN(lastSeen)) {
        return false;
      }

      return now - lastSeen >= inactiveThresholdMs;
    });
  }

  markInactiveReminderSent(userId: string): void {
    const session = this.sessions.get(userId);
    if (!session) {
      return;
    }

    session.inactiveReminderSentAt = new Date().toISOString();
    this.save(session);
  }

  private loadFromDisk(): void {
    if (!this.persistenceEnabled) {
      return;
    }

    if (!existsSync(this.storagePath)) {
      return;
    }

    try {
      const raw = readFileSync(this.storagePath, 'utf8');
      const parsed = JSON.parse(raw) as BotSession[];
      for (const session of parsed) {
        if (session?.userId) {
          this.sessions.set(session.userId, session);
        }
      }
    } catch (error) {
      this.logger.warn(
        `Failed to load persisted sessions: ${error instanceof Error ? error.message : String(error)}`,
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
      this.persistQueue = this.persistQueue
        .then(() => this.persistToDisk())
        .catch((error) => {
          this.logger.warn(
            `Failed to persist sessions: ${error instanceof Error ? error.message : String(error)}`,
          );
        });
    }, 50);
  }

  private async persistToDisk(): Promise<void> {
    mkdirSync(path.dirname(this.storagePath), { recursive: true });
    const payload = JSON.stringify([...this.sessions.values()], null, 2);
    await fs.writeFile(this.storagePath, payload, 'utf8');
  }
}
