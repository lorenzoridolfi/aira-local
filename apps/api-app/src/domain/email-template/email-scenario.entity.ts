import { ScenarioIdInvalidError, ValidationError } from '../errors';

export type EmailSection = 'notifications' | 'security' | 'billing' | 'template';
export type EmailProfile = 'customer-admin' | 'customer-member' | 'mjv-admin' | 'mjv-member';

export const VALID_SECTIONS: readonly EmailSection[] = ['notifications', 'security', 'billing', 'template'];
export const VALID_PROFILES: readonly EmailProfile[] = ['customer-admin', 'customer-member', 'mjv-admin', 'mjv-member'];

const SCENARIO_ID_REGEX = /^[a-z0-9._-]+$/;
const MAX_ID_LENGTH = 32;

export interface EmailScenarioProps {
  id: string;
  label: string;
  section: EmailSection;
  applicableProfiles: EmailProfile[];
  paused: boolean;
  isCustom: boolean;
  deletedAt: Date | null;
}

export class EmailScenario {
  private constructor(private readonly props: EmailScenarioProps) {}

  static create(input: {
    id: string;
    label: string;
    section: EmailSection;
    applicableProfiles: EmailProfile[];
  }): EmailScenario {
    if (!SCENARIO_ID_REGEX.test(input.id) || input.id.length > MAX_ID_LENGTH) {
      throw new ScenarioIdInvalidError(`ID inválido: "${input.id}". Use apenas letras minúsculas, números, pontos, hífens e underscores (máx ${MAX_ID_LENGTH} chars)`);
    }
    if (!VALID_SECTIONS.includes(input.section)) {
      throw new ValidationError(`section inválida: ${input.section}`);
    }
    if (input.applicableProfiles.length === 0) {
      throw new ValidationError('applicableProfiles não pode ser vazio');
    }
    return new EmailScenario({
      id: input.id,
      label: input.label,
      section: input.section,
      applicableProfiles: [...input.applicableProfiles],
      paused: false,
      isCustom: true,
      deletedAt: null,
    });
  }

  static reconstitute(props: EmailScenarioProps): EmailScenario {
    return new EmailScenario({ ...props, applicableProfiles: [...props.applicableProfiles] });
  }

  pause(): void { this.props.paused = true; }
  resume(): void { this.props.paused = false; }
  softDelete(): void { this.props.deletedAt = new Date(); }

  get id(): string { return this.props.id; }
  get label(): string { return this.props.label; }
  get section(): EmailSection { return this.props.section; }
  get applicableProfiles(): readonly EmailProfile[] { return this.props.applicableProfiles; }
  get paused(): boolean { return this.props.paused; }
  get isCustom(): boolean { return this.props.isCustom; }
  get deletedAt(): Date | null { return this.props.deletedAt; }

  toProps(): EmailScenarioProps {
    return { ...this.props, applicableProfiles: [...this.props.applicableProfiles] };
  }
}
