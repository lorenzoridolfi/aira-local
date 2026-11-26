import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../../infrastructure/persistence/persistence.module';
import { OrganizationController } from './organization.controller';
import { GetCustomerOverviewUseCase } from '../../../application/customer/get-customer-overview.usecase';
import { GetOrganizationOverviewUseCase } from '../../../application/organization/get-organization-overview.usecase';
import { GetSeatUsageUseCase } from '../../../application/organization/get-seat-usage.usecase';
import { ListInvitationsUseCase } from '../../../application/invitation/manage-invitations.usecase';
import { UpdateCustomerMemberFeatureFlagsUseCase } from '../../../application/customer-member';

@Module({
  imports: [PersistenceModule],
  controllers: [OrganizationController],
  providers: [
    GetCustomerOverviewUseCase,
    GetOrganizationOverviewUseCase,
    GetSeatUsageUseCase,
    ListInvitationsUseCase,
    UpdateCustomerMemberFeatureFlagsUseCase,
  ],
})
export class OrganizationModule {}
