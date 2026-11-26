import { Inject, Injectable } from '@nestjs/common';
import {
  EMAIL_MESSAGE_REPOSITORY,
  EMAIL_SCENARIO_REPOSITORY,
  VALID_LOCALES,
  type EmailMessageRepository,
  type EmailScenarioRepository,
} from '../../domain/email-template';
import { LocaleInvalidError, ScenarioNotFoundError } from '../../domain/errors';

export interface ResetMessageInput {
  scenarioId: string;
  locale: string;
}

@Injectable()
export class ResetMessageUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
    @Inject(EMAIL_MESSAGE_REPOSITORY) private readonly messageRepo: EmailMessageRepository,
  ) {}

  async execute(input: ResetMessageInput): Promise<void> {
    const scenario = await this.scenarioRepo.findById(input.scenarioId);
    if (scenario?.deletedAt !== null) {
      throw new ScenarioNotFoundError();
    }

    if (!VALID_LOCALES.includes(input.locale as never)) {
      throw new LocaleInvalidError();
    }

    await this.messageRepo.delete(input.scenarioId, input.locale);
  }
}
