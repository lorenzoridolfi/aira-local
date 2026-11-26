import { Inject, Injectable } from '@nestjs/common';
import {
  EMAIL_SCENARIO_REPOSITORY,
  type EmailScenarioRepository,
} from '../../domain/email-template';
import { ScenarioNotFoundError } from '../../domain/errors';

export interface DeleteScenarioInput {
  id: string;
}

@Injectable()
export class DeleteScenarioUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
  ) {}

  async execute(input: DeleteScenarioInput): Promise<void> {
    const scenario = await this.scenarioRepo.findById(input.id);

    if (scenario?.deletedAt !== null) {
      throw new ScenarioNotFoundError();
    }

    if (scenario.isCustom) {
      await this.scenarioRepo.delete(input.id);
    } else {
      scenario.softDelete();
      await this.scenarioRepo.save(scenario);
    }
  }
}
