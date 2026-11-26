import type { InternalAudit } from './internal-audit.entity';

export interface PaginatedInternalAudit {
  items: InternalAudit[];
  total: number;
  page: number;
  limit: number;
}

export interface InternalAuditRepository {
  save(event: InternalAudit): Promise<void>;
  findPaginated(page: number, limit: number): Promise<PaginatedInternalAudit>;
  findByActors(actors: string[], page: number, limit: number): Promise<PaginatedInternalAudit>;
  findByTenantId(tenantId: string, page: number, limit: number): Promise<PaginatedInternalAudit>;
}

export const INTERNAL_AUDIT_REPOSITORY = Symbol('InternalAuditRepository');
