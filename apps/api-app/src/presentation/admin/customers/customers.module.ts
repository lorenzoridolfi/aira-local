import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../../infrastructure/persistence/persistence.module';
import { MailerModule } from '../../../infrastructure/mailer/mailer.module';
import { CustomersController } from './customers.controller';
import { CreateCustomerUseCase } from '../../../application/customer/create-customer.usecase';
import { ListCustomersUseCase } from '../../../application/customer/list-customers.usecase';
import { AssignPlanUseCase } from '../../../application/customer/assign-plan.usecase';
import { DisableCustomerUseCase } from '../../../application/customer/disable-customer.usecase';
import { EnableCustomerUseCase } from '../../../application/customer/enable-customer.usecase';
import { DeleteCustomerUseCase } from '../../../application/customer/delete-customer.usecase';
import { UpdateCustomerUseCase } from '../../../application/customer/update-customer.usecase';
import { UpdateTenantToolsUseCase } from '../../../application/customer/update-tenant-tools.usecase';
import { UpdateTenantCapacityUseCase } from '../../../application/customer/update-tenant-capacity.usecase';
import { ListTenantUsageUseCase } from '../../../application/tenant-usage/list-tenant-usage.usecase';
import { GetMessageUseCase } from '../../../application/email-template/get-message.usecase';
import { GetCustomerOverviewUseCase } from '../../../application/customer/get-customer-overview.usecase';
import { GetCustomerUsageHistoryUseCase } from '../../../application/customer/get-customer-usage-history.usecase';
import { ProvisionCustomerAdminUseCase } from '../../../application/customer/provision-customer-admin.usecase';
import { GetCustomerAuditUseCase } from '../../../application/customer/get-customer-audit.usecase';
import { AuthProvisionClient } from '../../../infrastructure/auth/auth-provision.client';
import { USER_PROVISION_PORT } from '../../../application/ports/user-provision.port';
import { UserRepository } from '../../../infrastructure/prisma/user.repository';

@Module({
  imports: [PersistenceModule, MailerModule],
  controllers: [CustomersController],
  providers: [
    CreateCustomerUseCase,
    GetMessageUseCase,
    ListCustomersUseCase,
    AssignPlanUseCase,
    DisableCustomerUseCase,
    EnableCustomerUseCase,
    DeleteCustomerUseCase,
    UpdateCustomerUseCase,
    UpdateTenantToolsUseCase,
    UpdateTenantCapacityUseCase,
    ListTenantUsageUseCase,
    GetCustomerOverviewUseCase,
    GetCustomerUsageHistoryUseCase,
    ProvisionCustomerAdminUseCase,
    GetCustomerAuditUseCase,
    { provide: USER_PROVISION_PORT, useClass: AuthProvisionClient },
    UserRepository,
  ],
})
export class CustomersModule {}
