export type InternalAuditSeverity = 'info' | 'warning' | 'critical';

export interface InternalAuditProps {
  id: string;
  event: string;
  actor: string;
  actorRole: string;
  detail: string | null;
  severity: InternalAuditSeverity;
  timestamp: Date;
  createdAt: Date;
  tenantId?: string;
}

export class InternalAudit {
  private constructor(private readonly props: InternalAuditProps) {}

  static create(input: {
    event: string;
    actor: string;
    actorRole?: string;
    detail?: string | null;
    severity: InternalAuditSeverity;
    timestamp: Date;
    tenantId?: string;
  }): InternalAudit {
    const now = new Date();
    return new InternalAudit({
      id: crypto.randomUUID(),
      event: input.event,
      actor: input.actor,
      actorRole: input.actorRole ?? 'mjv-admin',
      detail: input.detail ?? null,
      severity: input.severity,
      timestamp: input.timestamp,
      createdAt: now,
      tenantId: input.tenantId,
    });
  }

  static reconstitute(props: InternalAuditProps): InternalAudit {
    return new InternalAudit(props);
  }

  get id() { return this.props.id; }
  get event() { return this.props.event; }
  get actor() { return this.props.actor; }
  get actorRole() { return this.props.actorRole; }
  get detail() { return this.props.detail; }
  get severity() { return this.props.severity; }
  get timestamp() { return this.props.timestamp; }
  get createdAt() { return this.props.createdAt; }
  get tenantId() { return this.props.tenantId; }

  toProps(): InternalAuditProps {
    return { ...this.props };
  }
}
