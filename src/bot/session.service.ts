import { Injectable } from '@nestjs/common';
import { BotSession } from './bot.types';

@Injectable()
export class SessionService {
  private readonly sessions = new Map<string, BotSession>();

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
  }
}
