import { Inject, Injectable } from '@nestjs/common';
import {
  EMAIL_MESSAGE_REPOSITORY,
  EMAIL_SCENARIO_REPOSITORY,
  type EmailMessageRepository,
  type EmailScenarioRepository,
} from '../../domain/email-template';

export interface ListScenariosOutput {
  id: string;
  label: string;
  section: string;
  applicableProfiles: string[];
  paused: boolean;
  isCustom: boolean;
  hasOverride: boolean;
}

@Injectable()
export class ListScenariosUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
    @Inject(EMAIL_MESSAGE_REPOSITORY) private readonly messageRepo: EmailMessageRepository,
  ) {}

  async execute(): Promise<ListScenariosOutput[]> {
    const scenarios = await this.scenarioRepo.findAll();

    return Promise.all(
      scenarios.map(async (scenario) => ({
        id: scenario.id,
        label: scenario.label,
        section: scenario.section,
        applicableProfiles: [...scenario.applicableProfiles],
        paused: scenario.paused,
        isCustom: scenario.isCustom,
        hasOverride: await this.messageRepo.hasAnyOverride(scenario.id),
      })),
    );
  }
}
