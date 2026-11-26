import { Controller, Get, HttpCode, UseGuards } from '@nestjs/common';

import { RolesGuard, Roles } from '../../../common/guards/roles.guard';
import { GetDashboardOverviewUseCase } from '../../../application/dashboard/get-dashboard-overview.usecase';

@Controller('admin/dashboard')
@UseGuards(RolesGuard)
@Roles('mjv-admin')
export class DashboardController {
  constructor(private readonly getDashboardOverview: GetDashboardOverviewUseCase) {}

  @Get()
  @HttpCode(200)
  async overview() {
    return this.getDashboardOverview.execute();
  }
}
