import { Injectable, Inject } from '@nestjs/common';
import { CustomerAccountRepository, CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import { CustomerNotFoundError } from '../../domain/customer/customer-account.errors';
import { PlanRepository, PLAN_REPOSITORY } from '../../domain/plan/plan.repository';
import { CustomerMemberRepository, CUSTOMER_MEMBER_REPOSITORY } from '../../domain/customer-member/customer-member.repository';
import { MjvAssignmentRepository, MJV_ASSIGNMENT_REPOSITORY } from '../../domain/mjv-assignment/mjv-assignment.repository';
import { TenantUsageRepository, TENANT_USAGE_REPOSITORY } from '../../domain/tenant-usage/tenant-usage.repository';
import type { TenantUsageTokenBreakdown } from '../../domain/tenant-usage/tenant-usage-row.entity';
import type {
  CustomerOverviewDto,
  OverviewMemberDto,
} from '../../presentation/admin/customers/dto/customer-overview.dto';

export interface GetCustomerOverviewInput {
  customerId: string;
}

@Injectable()
export class GetCustomerOverviewUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customerRepo: CustomerAccountRepository,
    @Inject(PLAN_REPOSITORY)
    private readonly planRepo: PlanRepository,
    @Inject(CUSTOMER_MEMBER_REPOSITORY)
    private readonly memberRepo: CustomerMemberRepository,
    @Inject(MJV_ASSIGNMENT_REPOSITORY)
    private readonly assignmentRepo: MjvAssignmentRepository,
    @Inject(TENANT_USAGE_REPOSITORY)
    private readonly usageRepo: TenantUsageRepository,
  ) {}

  async execute(input: GetCustomerOverviewInput): Promise<CustomerOverviewDto> {
    const customer = await this.customerRepo.findById(input.customerId);
    if (!customer) throw new CustomerNotFoundError();

    const [plan, customerMembers, assignments, usage] = await Promise.all([
      customer.planId ? this.planRepo.findById(customer.planId) : Promise.resolve(null),
      this.memberRepo.findAllByTenant(input.customerId),
      this.assignmentRepo.findAllByCustomer(input.customerId),
      this.usageRepo.findOneByTenantId(input.customerId),
    ]);

    const members: OverviewMemberDto[] = [
      ...customerMembers.map((m) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        role: m.appRole,
        status: m.status === 'disabled' ? 'inactive' : 'active',
        // Era `null` CRAVADO até 16/09/2026, e o efeito chegava à tela: a Visão
        // geral do Customer Admin lê `lastAccessAt == null` e, por não ter
        // coluna de status, mostrava o badge "convite pendente" para TODOS os
        // usuários. O badge era impossível de estar certo — desde a D-CLA-01
        // quem tem convite pendente não tem linha em `users` e não aparece
        // nesta lista. Agora o ramo `customer` é simétrico ao `mjv` abaixo.
        lastAccessAt: m.lastAccessAt ? m.lastAccessAt.toISOString() : null,
        source: 'customer' as const,
        featureFlags: m.featureFlags,
      })),
      ...assignments.map((a) => ({
        id: a.id,
        name: a.mjvUser.name,
        email: a.mjvUser.email,
        role: a.mjvUser.appRole,
        status: a.mjvUser.status,
        lastAccessAt: a.mjvUser.lastAccessAt ? a.mjvUser.lastAccessAt.toISOString() : null,
        source: 'mjv' as const,
        mjvUserId: a.mjvUserId,
        featureFlags: a.featureFlags ?? null,
      })),
    ];

    const breakdown: TenantUsageTokenBreakdown | undefined = usage?.ai_tokens_breakdown;

    return {
      kpis: {
        membersUsed: usage?.members_used ?? 0,
        seatsLimit: usage?.seats_limit ?? 0,
        workspacesUsed: usage?.workspaces_used ?? 0,
        aiTokensConsumed: usage?.ai_tokens_consumed ?? 0,
        aiTokensLimit: usage?.ai_tokens_limit ?? 0,
        aiTokensBreakdown: breakdown
          ? {
              chat: breakdown.chat,
              personasSinteticas: breakdown.personas_sinteticas,
              pesquisaQuali: breakdown.pesquisa_quali,
              airaInsights: breakdown.aira_insights,
              radarTrends: breakdown.radar_trends,
              aiSquad: breakdown.ai_squad,
            }
          : { chat: 0, personasSinteticas: 0, pesquisaQuali: 0, airaInsights: 0, radarTrends: 0, aiSquad: 0 },
        storageUsedGb: usage?.storage_used_gb ?? 0,
        storageLimitGb: usage?.storage_limit_gb ?? 0,
        aiCostBrl: usage?.ai_cost_brl ?? 0,
        mrrBrl: usage?.mrr_brl ?? 0,
        marginBrl: usage?.margin_brl ?? 0,
        healthScore: usage?.health_score ?? 0,
        personasThisMonth: usage?.personas_this_month ?? 0,
        interviewsThisMonth: usage?.interviews_this_month ?? 0,
        pendingInvites: usage?.pending_invites ?? 0,
        activeJobs: usage?.active_jobs ?? 0,
      },
      payment: {
        status: usage?.payment_status ?? 'ok',
        nextRenewalAt: usage?.next_renewal_at ?? null,
      },
      plan: plan
        ? {
            id: plan.id,
            name: plan.name,
            seats: plan.seats,
            tokens: plan.tokens,
            storageGb: plan.storageGb,
            monthlyPrice: plan.monthlyPrice,
            yearlyPrice: plan.yearlyPrice,
          }
        : null,
      members,
    };
  }
}
