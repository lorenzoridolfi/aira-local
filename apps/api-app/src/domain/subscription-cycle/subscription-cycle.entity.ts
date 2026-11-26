import crypto from 'node:crypto';

export interface SubscriptionCycleProps {
  id: string;
  tenantId: string;
  planId: string;
  createdById: string | null;
  totalMembers: number;
  totalTokens: number;
  storage: number;
  renewalDate: Date;
  paymentType: string;
  totalPersonas: number;
  totalInterviews: number;
  createdAt: Date;
  updatedAt: Date;
}

export class SubscriptionCycle {
  private constructor(private readonly props: SubscriptionCycleProps) {}

  static create(input: {
    tenantId: string;
    planId: string;
    createdById?: string | null;
    totalMembers: number;
    totalTokens: number;
    storage: number;
    renewalDate: Date;
    paymentType: string;
    totalPersonas: number;
    totalInterviews: number;
  }): SubscriptionCycle {
    const now = new Date();
    return new SubscriptionCycle({
      id: crypto.randomUUID(),
      ...input,
      createdById: input.createdById ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: SubscriptionCycleProps): SubscriptionCycle {
    return new SubscriptionCycle(props);
  }

  get id() { return this.props.id; }
  get tenantId() { return this.props.tenantId; }
  get planId() { return this.props.planId; }
  get createdById() { return this.props.createdById; }
  get totalMembers() { return this.props.totalMembers; }
  get totalTokens() { return this.props.totalTokens; }
  get storage() { return this.props.storage; }
  get renewalDate() { return this.props.renewalDate; }
  get paymentType() { return this.props.paymentType; }
  get totalPersonas() { return this.props.totalPersonas; }
  get totalInterviews() { return this.props.totalInterviews; }
  get createdAt() { return this.props.createdAt; }
  get updatedAt() { return this.props.updatedAt; }

  toProps(): SubscriptionCycleProps {
    return { ...this.props };
  }
}
