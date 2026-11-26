import { Module } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { PrismaUploadRepository } from './prisma-upload.repository';
import { PrismaDocumentRepository } from './prisma-document.repository';
import { PrismaEmailScenarioRepository } from './prisma-email-scenario.repository';
import { PrismaEmailMessageRepository } from './prisma-email-message.repository';
import { UPLOAD_REPOSITORY } from '../../domain/upload';
import { DOCUMENT_REPOSITORY } from '../../domain/document';
import { EMAIL_SCENARIO_REPOSITORY, EMAIL_MESSAGE_REPOSITORY } from '../../domain/email-template';
import { PrismaWorkspaceRepository } from './prisma-workspace.repository';
import { PrismaWorkspaceMemberRepository } from './prisma-workspace-member.repository';
import { WORKSPACE_REPOSITORY } from '../../domain/workspace';
import { WORKSPACE_MEMBER_REPOSITORY } from '../../domain/workspace-member';
import { PLAN_REPOSITORY } from '../../domain/plan/plan.repository';
import { PrismaPlanRepository } from './prisma-plan.repository';
import { CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { PrismaCustomerRepository } from './prisma-customer.repository';
import { CUSTOMER_MEMBER_REPOSITORY } from '../../domain/customer-member/customer-member.repository';
import { PrismaCustomerMemberRepository } from './prisma-customer-member.repository';
import { MJV_ASSIGNMENT_REPOSITORY } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { PrismaMjvAssignmentRepository } from './prisma-mjv-assignment.repository';
import { MJV_MEMBER_REPOSITORY } from '../../domain/mjv-assignment/mjv-member.repository';
import { PrismaMjvMemberRepository } from './prisma-mjv-member.repository';
import { TENANT_USAGE_REPOSITORY } from '../../domain/tenant-usage';
import { PrismaTenantUsageRepository } from './prisma-tenant-usage.repository';
import { SUBSCRIPTION_CYCLE_REPOSITORY } from '../../domain/subscription-cycle/subscription-cycle.repository';
import { PrismaSubscriptionCycleRepository } from './prisma-subscription-cycle.repository';
import { INTERNAL_AUDIT_REPOSITORY } from '../../domain/internal-audit/internal-audit.repository';
import { PrismaInternalAuditRepository } from './prisma-internal-audit.repository';
import { LEAD_REPOSITORY } from '../../domain/lead/lead.repository';
import { PrismaLeadRepository } from './prisma-lead.repository';
import { INVITATION_REPOSITORY } from '../../domain/invitation/invitation.repository';
import { PrismaInvitationRepository } from './prisma-invitation.repository';

@Module({
  providers: [
    PrismaService,
    {
      provide: UPLOAD_REPOSITORY,
      useClass: PrismaUploadRepository,
    },
    {
      provide: DOCUMENT_REPOSITORY,
      useClass: PrismaDocumentRepository,
    },
    {
      provide: EMAIL_SCENARIO_REPOSITORY,
      useClass: PrismaEmailScenarioRepository,
    },
    {
      provide: EMAIL_MESSAGE_REPOSITORY,
      useClass: PrismaEmailMessageRepository,
    },
    {
      provide: WORKSPACE_REPOSITORY,
      useClass: PrismaWorkspaceRepository,
    },
    {
      provide: WORKSPACE_MEMBER_REPOSITORY,
      useClass: PrismaWorkspaceMemberRepository,
    },
    {
      provide: PLAN_REPOSITORY,
      useClass: PrismaPlanRepository,
    },
    {
      provide: CUSTOMER_ACCOUNT_REPOSITORY,
      useClass: PrismaCustomerRepository,
    },
    {
      provide: CUSTOMER_MEMBER_REPOSITORY,
      useClass: PrismaCustomerMemberRepository,
    },
    {
      provide: MJV_ASSIGNMENT_REPOSITORY,
      useClass: PrismaMjvAssignmentRepository,
    },
    {
      provide: MJV_MEMBER_REPOSITORY,
      useClass: PrismaMjvMemberRepository,
    },
    {
      provide: TENANT_USAGE_REPOSITORY,
      useClass: PrismaTenantUsageRepository,
    },
    {
      provide: SUBSCRIPTION_CYCLE_REPOSITORY,
      useClass: PrismaSubscriptionCycleRepository,
    },
    {
      provide: INTERNAL_AUDIT_REPOSITORY,
      useClass: PrismaInternalAuditRepository,
    },
    {
      provide: LEAD_REPOSITORY,
      useClass: PrismaLeadRepository,
    },
    {
      provide: INVITATION_REPOSITORY,
      useClass: PrismaInvitationRepository,
    },
  ],
  exports: [
    UPLOAD_REPOSITORY,
    DOCUMENT_REPOSITORY,
    EMAIL_SCENARIO_REPOSITORY,
    EMAIL_MESSAGE_REPOSITORY,
    WORKSPACE_REPOSITORY,
    WORKSPACE_MEMBER_REPOSITORY,
    PLAN_REPOSITORY,
    CUSTOMER_ACCOUNT_REPOSITORY,
    CUSTOMER_MEMBER_REPOSITORY,
    MJV_ASSIGNMENT_REPOSITORY,
    MJV_MEMBER_REPOSITORY,
    TENANT_USAGE_REPOSITORY,
    SUBSCRIPTION_CYCLE_REPOSITORY,
    INTERNAL_AUDIT_REPOSITORY,
    LEAD_REPOSITORY,
    // Sem esta linha o provider existe e NÃO é injetável fora do módulo — falha
    // em runtime, não no typecheck.
    INVITATION_REPOSITORY,
  ],
})
export class PersistenceModule {}
