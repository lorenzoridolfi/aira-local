import { Inject, Injectable } from '@nestjs/common';
import {
  EMAIL_SCENARIO_REPOSITORY,
  type EmailScenarioRepository,
} from '../../domain/email-template';
import { ScenarioNotFoundError } from '../../domain/errors';

export interface UpdateScenarioInput {
  id: string;
  paused: boolean;
}

@Injectable()
export class UpdateScenarioUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
  ) {}

  async execute(input: UpdateScenarioInput): Promise<void> {
    const scenario = await this.scenarioRepo.findById(input.id);

    if (scenario?.deletedAt !== null) {
      throw new ScenarioNotFoundError();
    }

    if (input.paused) {
      scenario.pause();
    } else {
      scenario.resume();
    }

    await this.scenarioRepo.save(scenario);
  }
}
