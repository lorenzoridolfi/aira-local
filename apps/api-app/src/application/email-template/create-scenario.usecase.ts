import { Inject, Injectable } from '@nestjs/common';
import { EmailScenario } from '../../domain/email-template';
import {
  EMAIL_SCENARIO_REPOSITORY,
  type EmailScenarioRepository,
  type EmailSection,
  type EmailProfile,
} from '../../domain/email-template';
import { ScenarioIdTakenError } from '../../domain/errors';

export interface CreateScenarioInput {
  id: string;
  label: string;
  section: EmailSection;
  applicableProfiles: EmailProfile[];
}

export interface CreateScenarioOutput {
  id: string;
}

@Injectable()
export class CreateScenarioUseCase {
  constructor(
    @Inject(EMAIL_SCENARIO_REPOSITORY) private readonly scenarioRepo: EmailScenarioRepository,
  ) {}

  async execute(input: CreateScenarioInput): Promise<CreateScenarioOutput> {
    const exists = await this.scenarioRepo.existsById(input.id);
    if (exists) {
      throw new ScenarioIdTakenError();
    }

    const scenario = EmailScenario.create({
      id: input.id,
      label: input.label,
      section: input.section,
      applicableProfiles: input.applicableProfiles,
    });

    await this.scenarioRepo.save(scenario);

    return { id: scenario.id };
  }
}
