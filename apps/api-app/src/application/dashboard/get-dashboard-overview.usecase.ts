import { Inject, Injectable } from '@nestjs/common';
import {
  DASHBOARD_REPOSITORY,
  type DashboardRepository,
} from '../../domain/dashboard/dashboard.repository';
import type { DashboardOverview } from '../../domain/dashboard/dashboard-overview';

@Injectable()
export class GetDashboardOverviewUseCase {
  constructor(
    @Inject(DASHBOARD_REPOSITORY) private readonly repo: DashboardRepository,
  ) {}

  async execute(): Promise<DashboardOverview> {
    return this.repo.getOverview();
  }
}
