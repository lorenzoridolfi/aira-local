import type { SubscriptionCycle } from './subscription-cycle.entity';
import type { InternalUsageMonth } from '../internal-usage/internal-usage';

export interface MjvUserSummary {
  id: string;
  email: string;
  name: string;
  appRole: string;
  createdAt: Date;
  lastAccessAt: Date | null;
}

export interface PaginatedMjvUsers {
  data: MjvUserSummary[];
  total: number;
}

export interface FindMjvUsersFilter {
  page: number;
  limit: number;
}

export interface SubscriptionCycleRepository {
  findInternalUsageRecentMonths(limit: number): Promise<InternalUsageMonth[]>;
  findById(id: string): Promise<SubscriptionCycle | null>;
  findByTenantId(tenantId: string): Promise<SubscriptionCycle[]>;
  findByMjvUserId(mjvUserId: string): Promise<SubscriptionCycle[]>;
  findMjvUsers(filter: FindMjvUsersFilter): Promise<PaginatedMjvUsers>;
  save(cycle: SubscriptionCycle): Promise<void>;
}

export const SUBSCRIPTION_CYCLE_REPOSITORY = Symbol('SubscriptionCycleRepository');
