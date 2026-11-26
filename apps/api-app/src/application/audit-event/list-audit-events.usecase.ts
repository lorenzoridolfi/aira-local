import { Inject, Injectable } from '@nestjs/common';
import {
  AUDIT_EVENT_REPOSITORY,
  type AuditEventRepository,
  type AuditEventQuery,
} from '../../domain/audit-event/audit-event.repository';
import type { AuditEvent } from '../../domain/audit-event/audit-event';

export type ListAuditEventsInput = AuditEventQuery;

export interface ListAuditEventsOutput {
  data: AuditEvent[];
  total: number;
  page: number;
  limit: number;
}

@Injectable()
export class ListAuditEventsUseCase {
  constructor(
    @Inject(AUDIT_EVENT_REPOSITORY) private readonly repo: AuditEventRepository,
  ) {}

  async execute(input: ListAuditEventsInput): Promise<ListAuditEventsOutput> {
    const result = await this.repo.findEvents(input);

    return {
      data: result.data,
      total: result.total,
      page: input.page,
      limit: input.limit,
    };
  }
}
