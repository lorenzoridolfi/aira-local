import type { EmailScenario } from './email-scenario.entity';

export interface EmailScenarioRepository {
  findAll(): Promise<EmailScenario[]>;
  findById(id: string): Promise<EmailScenario | null>;
  existsById(id: string): Promise<boolean>;
  save(scenario: EmailScenario): Promise<void>;
  delete(id: string): Promise<void>;
}

export const EMAIL_SCENARIO_REPOSITORY = Symbol('EmailScenarioRepository');
