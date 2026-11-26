import { Inject, Injectable } from '@nestjs/common';
import {
  INTERNAL_AUDIT_REPOSITORY,
  type InternalAuditRepository,
} from '../../domain/internal-audit/internal-audit.repository';
import type { InternalAuditEvent } from '../../domain/internal-audit/internal-audit';

export interface GetInternalAuditInput {
  page: number;
  limit: number;
}

export interface GetInternalAuditOutput {
  items: InternalAuditEvent[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class GetInternalAuditUseCase {
  constructor(
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly repo: InternalAuditRepository,
  ) {}

  async execute(input: GetInternalAuditInput): Promise<GetInternalAuditOutput> {
    const paginated = await this.repo.findPaginated(input.page, input.limit);
    const items: InternalAuditEvent[] = paginated.items.map((e) => ({
      id: e.id,
      timestamp: e.timestamp.toISOString(),
      event: e.event,
      actor: e.actor,
      actorRole: e.actorRole,
      detail: e.detail ?? undefined,
      severity: e.severity,
    }));
    return { items, total: paginated.total, page: input.page, limit: input.limit };
  }
}
