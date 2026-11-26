import type { DashboardOverview } from './dashboard-overview';

export interface DashboardRepository {
  getOverview(): Promise<DashboardOverview>;
}

export const DASHBOARD_REPOSITORY = Symbol('DashboardRepository');
