import { LanguageCode } from '../shared/app-config';

export interface BotSession {
  userId: string;
  language?: LanguageCode;
  state: 'new' | 'active';
}

export interface UserMessageDto {
  userId: string;
  text: string;
}

export interface BotReply {
  text: string;
  options?: string[];
  escalated: boolean;
  imagePaths?: string[];
}

export interface SupportPayload {
  userId: string;
  language: LanguageCode;
  question: string;
  timestamp: string;
  confidence: number;
}
