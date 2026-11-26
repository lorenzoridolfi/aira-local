import { Inject, Injectable } from '@nestjs/common';
import {
  EmailMessage,
  EMAIL_MESSAGE_REPOSITORY,
  EMAIL_SCENARIO_REPOSITORY,
  VALID_LOCALES,
  type EmailLocale,
  type EmailMessageRepository,
  type EmailScenarioRepository,
} from '../../domain/email-template';
import { LocaleInvalidError, ScenarioNotFoundError } from '../../domain/errors';

export interface UpsertMessageInput {
  scenarioId: string;
  locale: string;
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
}

@Injectable()
export class UpsertMessageUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
    @Inject(EMAIL_MESSAGE_REPOSITORY) private readonly messageRepo: EmailMessageRepository,
  ) {}

  async execute(input: UpsertMessageInput): Promise<void> {
    if (!VALID_LOCALES.includes(input.locale as never)) {
      throw new LocaleInvalidError();
    }

    const scenario = await this.scenarioRepo.findById(input.scenarioId);
    if (scenario?.deletedAt !== null) {
      throw new ScenarioNotFoundError();
    }

    const message = EmailMessage.create({
      scenarioId: input.scenarioId,
      locale: input.locale as EmailLocale,
      subject: input.subject,
      bodyHtml: input.bodyHtml,
      ctaLabel: input.ctaLabel,
    });

    await this.messageRepo.save(message);
  }
}
