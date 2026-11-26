import { Module } from '@nestjs/common';
import { InternalMigrateController } from './internal-migrate.controller';
import { BackfillTenantAdminsUseCase } from '../../application/customer/backfill-tenant-admins.usecase';
import { ProvisionCustomerAdminUseCase } from '../../application/customer/provision-customer-admin.usecase';
import { AuthProvisionClient } from '../../infrastructure/auth/auth-provision.client';
import { USER_PROVISION_PORT } from '../../application/ports/user-provision.port';
import { UserRepository } from '../../infrastructure/prisma/user.repository';
import { GetMessageUseCase } from '../../application/email-template/get-message.usecase';
import { PersistenceModule } from '../../infrastructure/persistence/persistence.module';
import { MailerModule } from '../../infrastructure/mailer/mailer.module';

@Module({
  imports: [PersistenceModule, MailerModule],
  controllers: [InternalMigrateController],
  providers: [
    BackfillTenantAdminsUseCase,
    ProvisionCustomerAdminUseCase,
    { provide: USER_PROVISION_PORT, useClass: AuthProvisionClient },
    UserRepository,
    GetMessageUseCase,
  ],
})
export class InternalMigrateModule {}
