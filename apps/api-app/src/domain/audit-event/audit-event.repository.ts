import type { AuditEvent } from './audit-event';

export interface PaginatedResult<T> {
  data: T[];
  total: number;
}

export interface AuditEventQuery {
  page: number;
  limit: number;
}

export interface AuditEventRepository {
  findEvents(query: AuditEventQuery): Promise<PaginatedResult<AuditEvent>>;
}

export const AUDIT_EVENT_REPOSITORY = Symbol('AuditEventRepository');
