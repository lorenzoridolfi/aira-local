import { Module } from '@nestjs/common';
import { DashboardController } from './dashboard.controller';
import { GetDashboardOverviewUseCase } from '../../../application/dashboard/get-dashboard-overview.usecase';
import { DASHBOARD_REPOSITORY } from '../../../domain/dashboard/dashboard.repository';
import { MockDashboardRepository } from '../../../infrastructure/persistence/dashboard/mock-dashboard.repository';

@Module({
  controllers: [DashboardController],
  providers: [
    GetDashboardOverviewUseCase,
    // @mock — trocar useClass por PrismaDashboardRepository quando os models existirem.
    { provide: DASHBOARD_REPOSITORY, useClass: MockDashboardRepository },
  ],
})
export class DashboardModule {}
