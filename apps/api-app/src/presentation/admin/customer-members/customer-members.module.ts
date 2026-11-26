import { Module } from '@nestjs/common';
import { PersistenceModule } from '../../../infrastructure/persistence/persistence.module';
import { MailerModule } from '../../../infrastructure/mailer/mailer.module';
import { CustomerMembersController } from './customer-members.controller';
import {
  InviteCustomerMembersUseCase,
  ListCustomerMembersUseCase,
  UpdateCustomerMemberRoleUseCase,
  RemoveCustomerMemberUseCase,
  DisableCustomerMemberUseCase,
  EnableCustomerMemberUseCase,
  UpdateCustomerMemberFeatureFlagsUseCase,
} from '../../../application/customer-member';
import { GetMessageUseCase } from '../../../application/email-template/get-message.usecase';
import { AuthProvisionClient } from '../../../infrastructure/auth/auth-provision.client';
import { USER_PROVISION_PORT } from '../../../application/ports/user-provision.port';
import { UserRepository } from '../../../infrastructure/prisma/user.repository';
import { GetSeatUsageUseCase } from '../../../application/organization/get-seat-usage.usecase';
import { SendInvitationEmailService } from '../../../application/invitation/send-invitation-email.service';
import {
  ListInvitationsUseCase,
  ResendInvitationUseCase,
  RevokeInvitationUseCase,
} from '../../../application/invitation/manage-invitations.usecase';

@Module({
  imports: [PersistenceModule, MailerModule],
  controllers: [CustomerMembersController],
  providers: [
    InviteCustomerMembersUseCase,
    ListCustomerMembersUseCase,
    UpdateCustomerMemberRoleUseCase,
    RemoveCustomerMemberUseCase,
    DisableCustomerMemberUseCase,
    EnableCustomerMemberUseCase,
    UpdateCustomerMemberFeatureFlagsUseCase,
    GetMessageUseCase,
    UserRepository,
    { provide: USER_PROVISION_PORT, useClass: AuthProvisionClient },
    GetSeatUsageUseCase,
    SendInvitationEmailService,
    ListInvitationsUseCase,
    ResendInvitationUseCase,
    RevokeInvitationUseCase,
  ],
})
export class CustomerMembersModule {}
