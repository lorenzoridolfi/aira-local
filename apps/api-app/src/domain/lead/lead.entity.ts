import crypto from 'node:crypto';
import {
  LeadNameRequiredError,
  LeadInvalidEmailError,
  LeadSessionRequiredError,
} from './lead.errors';

/**
 * Origem do lead. String livre no banco (VARCHAR) para que novas origens entrem
 * sem migration; a restrição do que o endpoint aceita vive no DTO da borda.
 */
export type LeadSourceType = 'quali-research' | 'ai-squad-session';

export const DEFAULT_LEAD_SOURCE_TYPE: LeadSourceType = 'quali-research';

export interface LeadProps {
  id: string;
  tenantId: string;
  name: string;
  email: string;
  sourceType: string;
  sessionId: string;
  /** `sub` do Keycloak de quem preencheu o formulário — não é o id de public.users. */
  createdBySub: string | null;
  createdAt: Date;
}

export interface CreateLeadProps {
  tenantId: string;
  name: string;
  email: string;
  sessionId: string;
  sourceType?: string;
  createdBySub?: string | null;
}

// Formato deliberadamente conservador: um `@`, sem espaços, com TLD no domínio.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export class Lead {
  private constructor(private readonly props: LeadProps) {}

  static create(input: CreateLeadProps): Lead {
    const name = input.name?.trim() ?? '';
    if (name.length === 0) throw new LeadNameRequiredError();

    const email = input.email?.trim().toLowerCase() ?? '';
    if (!EMAIL_PATTERN.test(email)) throw new LeadInvalidEmailError();

    const sessionId = input.sessionId?.trim() ?? '';
    if (sessionId.length === 0) throw new LeadSessionRequiredError();

    return new Lead({
      id: crypto.randomUUID(),
      tenantId: input.tenantId,
      name,
      email,
      sourceType: input.sourceType ?? DEFAULT_LEAD_SOURCE_TYPE,
      sessionId,
      createdBySub: input.createdBySub ?? null,
      createdAt: new Date(),
    });
  }

  static reconstitute(props: LeadProps): Lead {
    return new Lead(props);
  }

  get id() { return this.props.id; }
  get tenantId() { return this.props.tenantId; }
  get name() { return this.props.name; }
  get email() { return this.props.email; }
  get sourceType() { return this.props.sourceType; }
  get sessionId() { return this.props.sessionId; }
  get createdBySub() { return this.props.createdBySub; }
  get createdAt() { return this.props.createdAt; }

  toProps(): LeadProps {
    return { ...this.props };
  }
}
