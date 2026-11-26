import type { EmailMessage } from './email-message.entity';

export interface EmailMessageRepository {
  findByScenarioAndLocale(scenarioId: string, locale: string): Promise<EmailMessage | null>;
  hasAnyOverride(scenarioId: string): Promise<boolean>;
  save(message: EmailMessage): Promise<void>;
  delete(scenarioId: string, locale: string): Promise<void>;
}

export const EMAIL_MESSAGE_REPOSITORY = Symbol('EmailMessageRepository');
