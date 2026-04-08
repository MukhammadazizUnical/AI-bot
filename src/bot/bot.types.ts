import { LanguageCode } from '../shared/app-config';

export interface BotSession {
  userId: string;
  language?: LanguageCode;
  state: 'new' | 'active';
  pendingQuestion?: string;
  pendingClarificationAskedAt?: string;
  pendingClarificationStep?: 1 | 2 | 3;
  pendingClarificationAnswers?: string[];
  pendingClarificationQuestions?: [string, string, string];
  lastSeenAt?: string;
  inactiveReminderSentAt?: string;
}

export interface UserMessageDto {
  userId: string;
  text: string;
  userImages?: Array<{
    mimeType: string;
    dataBase64: string;
  }>;
}

export interface BotReply {
  text: string;
  options?: string[];
  escalated: boolean;
  imagePaths?: string[];
  useDefaultImage?: boolean;
}

export interface SupportPayload {
  userId: string;
  language: LanguageCode;
  question: string;
  timestamp: string;
  confidence: number;
}
