import type { TenantUsageRowProps, TenantUsageStatus } from './tenant-usage-row.entity';
import type { InternalUsageMonth } from '../internal-usage/internal-usage';

/** Linha mensal da seção "Consumo" do drill-in — mesmo shape da tela Internos. */
export type TenantUsageMonth = InternalUsageMonth;

export interface PaginatedResult<T> {
  data: T[];
  total: number;
}

export type TenantUsageSortKey = 'health_score' | 'ai_cost_brl' | 'margin_brl';
export type SortDirection = 'asc' | 'desc';

export interface TenantUsageQuery {
  page: number;
  limit: number;
  status?: TenantUsageStatus;
  search?: string;
  sort?: TenantUsageSortKey;
  dir: SortDirection;
  onlyIssues: boolean;
}

export interface TenantUsageRepository {
  findUsage(query: TenantUsageQuery): Promise<PaginatedResult<TenantUsageRowProps>>;
  findOneByTenantId(tenantId: string): Promise<TenantUsageRowProps | null>;
  /** Os `months` meses mais recentes (o corrente incluso), do mais novo ao mais antigo,
      com zero nos meses sem consumo. */
  findMonthlyUsage(tenantId: string, months: number): Promise<TenantUsageMonth[]>;
}

export const TENANT_USAGE_REPOSITORY = Symbol('TenantUsageRepository');
