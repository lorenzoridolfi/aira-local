import { Inject, Injectable } from '@nestjs/common';
import {
  INTERNAL_AUDIT_REPOSITORY,
  type InternalAuditRepository,
} from '../../domain/internal-audit/internal-audit.repository';
import type { InternalAuditEvent } from '../../domain/internal-audit/internal-audit';

export interface GetCustomerAuditInput {
  customerId: string;
  page: number;
  limit: number;
}

export interface GetCustomerAuditOutput {
  items: InternalAuditEvent[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class GetCustomerAuditUseCase {
  constructor(
    @Inject(INTERNAL_AUDIT_REPOSITORY)
    private readonly internalAuditRepo: InternalAuditRepository,
  ) {}

  async execute(input: GetCustomerAuditInput): Promise<GetCustomerAuditOutput> {
    const { customerId, page, limit } = input;
    const paginated = await this.internalAuditRepo.findByTenantId(customerId, page, limit);
    const items: InternalAuditEvent[] = paginated.items.map((e) => ({
      id: e.id,
      timestamp: e.timestamp.toISOString(),
      event: e.event,
      actor: e.actor,
      actorRole: e.actorRole,
      detail: e.detail ?? undefined,
      severity: e.severity,
    }));
    return { items, total: paginated.total, page, limit };
  }
}
