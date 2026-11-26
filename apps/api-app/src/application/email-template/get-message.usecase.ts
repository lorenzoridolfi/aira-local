import { Inject, Injectable } from '@nestjs/common';
import {
  EMAIL_MESSAGE_REPOSITORY,
  EMAIL_SCENARIO_REPOSITORY,
  VALID_LOCALES,
  type EmailMessageRepository,
  type EmailScenarioRepository,
} from '../../domain/email-template';
import { LocaleInvalidError, ScenarioNotFoundError } from '../../domain/errors';
import { SCENARIO_DEFAULTS } from './scenario-defaults';

export interface GetMessageInput {
  scenarioId: string;
  locale: string;
}

export interface GetMessageOutput {
  scenarioId: string;
  locale: string;
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
  greeting: string;
  title: string;
  isDefault: boolean;
}

@Injectable()
export class GetMessageUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
    @Inject(EMAIL_MESSAGE_REPOSITORY) private readonly messageRepo: EmailMessageRepository,
  ) {}

  async execute(input: GetMessageInput): Promise<GetMessageOutput> {
    if (!VALID_LOCALES.includes(input.locale as never)) {
      throw new LocaleInvalidError();
    }

    const scenario = await this.scenarioRepo.findById(input.scenarioId);
    if (scenario?.deletedAt !== null) {
      throw new ScenarioNotFoundError();
    }

    const defaults =
      SCENARIO_DEFAULTS[input.scenarioId]?.[input.locale as keyof (typeof SCENARIO_DEFAULTS)[string]];

    const override = await this.messageRepo.findByScenarioAndLocale(input.scenarioId, input.locale);
    if (override) {
      return {
        scenarioId: input.scenarioId,
        locale: input.locale,
        subject: override.subject,
        bodyHtml: override.bodyHtml,
        ctaLabel: override.ctaLabel,
        greeting: defaults?.greeting ?? '',
        title: defaults?.title ?? '',
        isDefault: false,
      };
    }

    if (!defaults) {
      throw new ScenarioNotFoundError();
    }

    return {
      scenarioId: input.scenarioId,
      locale: input.locale,
      subject: defaults.subject,
      bodyHtml: defaults.bodyHtml,
      ctaLabel: defaults.ctaLabel,
      greeting: defaults.greeting ?? '',
      title: defaults.title ?? '',
      isDefault: true,
    };
  }
}
