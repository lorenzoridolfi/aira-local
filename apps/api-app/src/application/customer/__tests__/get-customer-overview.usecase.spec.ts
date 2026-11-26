import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetCustomerOverviewUseCase } from '../get-customer-overview.usecase';
import { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import { PlanRepository } from '../../../domain/plan/plan.repository';
import { CustomerMemberRepository } from '../../../domain/customer-member/customer-member.repository';
import { MjvAssignmentRepository, MjvAssignmentWithMember } from '../../../domain/mjv-assignment/mjv-assignment.repository';
import { TenantUsageRepository } from '../../../domain/tenant-usage/tenant-usage.repository';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { Plan } from '../../../domain/plan/plan.entity';
import { CustomerMember } from '../../../domain/customer-member/customer-member.entity';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';
import type { TenantUsageRowProps } from '../../../domain/tenant-usage/tenant-usage-row.entity';

class InMemoryCustomerRepository implements CustomerAccountRepository {
  customers: CustomerAccount[] = [];
  async findAll() { return [...this.customers]; }
  async findById(id: string) { return this.customers.find((c) => c.id === id) ?? null; }
  async existsBySlug() { return false; }
  async save(customer: CustomerAccount) {
    const idx = this.customers.findIndex((c) => c.id === customer.id);
    if (idx >= 0) this.customers[idx] = customer; else this.customers.push(customer);
  }
  async disableWithUsers() {}
  async softDeleteWithUsers(_customerId: string): Promise<void> {}
  async enableWithUsers(_customerId: string): Promise<void> {}
}

class InMemoryPlanRepository implements PlanRepository {
  plans: Plan[] = [];
  async findAll() { return [...this.plans]; }
  async findById(id: string) { return this.plans.find((p) => p.id === id) ?? null; }
  async save(plan: Plan) { this.plans.push(plan); }
}

class InMemoryCustomerMemberRepository implements CustomerMemberRepository {
  members: CustomerMember[] = [];
  async findAllByTenant(tenantId: string) { return this.members.filter((m) => m.tenantId === tenantId); }
  async findById(id: string) { return this.members.find((m) => m.id === id) ?? null; }
  async existsByEmail() { return false; }
  async save(member: CustomerMember) { this.members.push(member); }
}

class InMemoryMjvAssignmentRepository implements MjvAssignmentRepository {
  async findAllByMjvUser() {
    return [];
  }

  assignments: MjvAssignmentWithMember[] = [];
  async findAllByCustomer(customerId: string) { return this.assignments.filter((a) => a.customerId === customerId); }
  async save() {}
  async existsAssignment() { return false; }
  async deleteByUserAndCustomer() { return false; }
}

class InMemoryTenantUsageRepository implements TenantUsageRepository {
  findUsage = vi.fn().mockResolvedValue({ data: [], total: 0 });
  findOneByTenantId = vi.fn().mockResolvedValue(null);
}

describe('GetCustomerOverviewUseCase', () => {
  let useCase: GetCustomerOverviewUseCase;
  let customerRepo: InMemoryCustomerRepository;
  let planRepo: InMemoryPlanRepository;
  let memberRepo: InMemoryCustomerMemberRepository;
  let assignmentRepo: InMemoryMjvAssignmentRepository;
  let usageRepo: InMemoryTenantUsageRepository;

  beforeEach(() => {
    customerRepo = new InMemoryCustomerRepository();
    planRepo = new InMemoryPlanRepository();
    memberRepo = new InMemoryCustomerMemberRepository();
    assignmentRepo = new InMemoryMjvAssignmentRepository();
    usageRepo = new InMemoryTenantUsageRepository();
    useCase = new GetCustomerOverviewUseCase(customerRepo, planRepo, memberRepo, assignmentRepo, usageRepo);
  });

  it('happy path: retorna DTO completo com plano, membros customer e MJV', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    const plan = Plan.create({ name: 'Pro', seats: 10, tokens: 5000, storageGb: 50 });
    customer.assignPlan(plan.id);
    customerRepo.customers.push(customer);
    planRepo.plans.push(plan);

    const member = CustomerMember.create({ tenantId: customer.id, name: 'Ana', email: 'ana@acme.com' });
    memberRepo.members.push(member);

    const mjvAssignment: MjvAssignmentWithMember = {
      id: 'assign-1',
      mjvUserId: 'mjv-1',
      customerId: customer.id,
      assignedAt: new Date(),
      mjvUser: {
        id: 'mjv-1',
        email: 'joao@mjv.com.br',
        name: 'João MJV',
        appRole: 'mjv-analyst',
        status: 'active',
        createdAt: new Date(),
        lastAccessAt: new Date('2024-01-15T10:00:00Z'),
      },
    };
    assignmentRepo.assignments.push(mjvAssignment);

    const usage: TenantUsageRowProps = {
      tenant_id: customer.id,
      tenant_name: 'Acme',
      tenant_slug: 'acme',
      status: 'ativo',
      plan_id: plan.id,
      members_used: 3,
      seats_limit: 10,
      workspaces_used: 2,
      ai_tokens_limit: 5000,
      storage_limit_gb: 50,
      created_at: new Date().toISOString(),
      ai_cost_brl: 120,
      mrr_brl: 500,
      margin_brl: 380,
      workspaces_limit: 5,
      personas_this_month: 4,
      interviews_this_month: 10,
      ai_tokens_consumed: 1200,
      ai_tokens_breakdown: { chat: 500, personas_sinteticas: 400, pesquisa_quali: 100, aira_insights: 150, radar_trends: 50, ai_squad: 0 },
      storage_used_gb: 15,
      last_activity_at: new Date().toISOString(),
      next_renewal_at: '2024-02-01T00:00:00Z',
      health_score: 85,
      payment_status: 'ok',
      pending_invites: 1,
      active_jobs: 2,
    };
    usageRepo.findOneByTenantId.mockResolvedValue(usage);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.plan).not.toBeNull();
    expect(result.plan!.id).toBe(plan.id);
    expect(result.plan!.name).toBe('Pro');
    expect(result.plan).toMatchObject({ seats: 10, tokens: 5000, storageGb: 50 });

    expect(result.members).toHaveLength(2);
    const customerMember = result.members.find((m) => m.source === 'customer')!;
    expect(customerMember.email).toBe('ana@acme.com');
    expect(customerMember.status).toBe('active');
    // Membro vindo de `CustomerMember.create()` nunca acessou — `null` aqui é o
    // dado correto, não mais o `null` cravado que existia até 16/09/2026. O caso
    // com data está em "membro de cliente com último acesso", abaixo.
    expect(customerMember.lastAccessAt).toBeNull();

    const mjvMember = result.members.find((m) => m.source === 'mjv')!;
    expect(mjvMember.email).toBe('joao@mjv.com.br');
    expect(mjvMember.lastAccessAt).toBe('2024-01-15T10:00:00.000Z');

    expect(result.kpis.membersUsed).toBe(3);
    expect(result.kpis.aiTokensBreakdown.personasSinteticas).toBe(400);
    expect(result.kpis.aiTokensBreakdown.pesquisaQuali).toBe(100);
    expect(result.payment.status).toBe('ok');
    expect(result.payment.nextRenewalAt).toBe('2024-02-01T00:00:00Z');
  });

  // FT-05 (spec `ferramentas-so-no-tenant`): o plano não carrega mais
  // ferramenta, e o overview deixou de devolver `plan.featureFlags`.
  it('o plano do overview não traz ferramentas', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    const plan = Plan.create({ name: 'Enxuto', seats: 5, tokens: 100, storageGb: 10 });
    customer.assignPlan(plan.id);
    customerRepo.customers.push(customer);
    planRepo.plans.push(plan);

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.plan).not.toHaveProperty('featureFlags');
    expect(Object.keys(result.plan!).sort()).toEqual([
      'id',
      'monthlyPrice',
      'name',
      'seats',
      'storageGb',
      'tokens',
      'yearlyPrice',
    ]);
  });

  it('tenant sem plano: plan retorna null e kpis com zeros', async () => {
    const customer = CustomerAccount.create({ name: 'SemPlano' });
    customerRepo.customers.push(customer);
    // usageRepo retorna null por padrão

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.plan).toBeNull();
    expect(result.kpis.membersUsed).toBe(0);
    expect(result.kpis.aiTokensBreakdown).toEqual({ chat: 0, personasSinteticas: 0, pesquisaQuali: 0, airaInsights: 0, radarTrends: 0, aiSquad: 0 });
    expect(result.payment.status).toBe('ok');
    expect(result.payment.nextRenewalAt).toBeNull();
    expect(result.members).toHaveLength(0);
  });

  // ⚠️ REGRESSÃO QUE ESTE TESTE TRAVA: até 16/09/2026 o ramo `customer` deste use
  // case devolvia `lastAccessAt: null` CRAVADO, ignorando o banco. O efeito
  // chegava à tela — a Visão geral do Customer Admin lia o `null` e mostrava o
  // badge "convite pendente" para TODOS os usuários da organização.
  it('membro de cliente com último acesso: devolve a data em ISO, não null', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);

    const acesso = new Date('2026-09-15T10:30:00Z');
    memberRepo.members.push(
      CustomerMember.reconstitute({
        id: 'u-1',
        tenantId: customer.id,
        email: 'ana@acme.com',
        name: 'Ana',
        appRole: 'customer-member',
        status: 'active',
        keycloakId: null,
        disabledAt: null,
        featureFlags: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        lastAccessAt: acesso,
      }),
    );

    const result = await useCase.execute({ customerId: customer.id });

    const membro = result.members.find((m) => m.source === 'customer')!;
    expect(membro.lastAccessAt).toBe('2026-09-15T10:30:00.000Z');
  });

  // O `id` da linha MJV é o da ATRIBUIÇÃO, e as rotas `/mjv-members/:mjvUserId/*`
  // pedem o usuário MJV. Sem `mjvUserId` o drill-in mandava a flag da linha para
  // `/members/:memberId` e tomava MEMBER_NOT_FOUND.
  it('linha MJV expõe o mjvUserId ao lado do id da atribuição; linha do cliente não', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    memberRepo.members.push(
      CustomerMember.create({ tenantId: customer.id, name: 'Ana', email: 'ana@acme.com' }),
    );
    assignmentRepo.assignments.push({
      id: 'assign-1',
      mjvUserId: 'mjv-1',
      customerId: customer.id,
      assignedAt: new Date(),
      featureFlags: null,
      mjvUser: {
        id: 'mjv-1',
        email: 'joao@mjv.com.br',
        name: 'João MJV',
        appRole: 'mjv-member',
        status: 'active',
        createdAt: new Date(),
        lastAccessAt: null,
      },
    });

    const result = await useCase.execute({ customerId: customer.id });

    const mjv = result.members.find((m) => m.source === 'mjv')!;
    expect(mjv.id).toBe('assign-1');
    expect(mjv.mjvUserId).toBe('mjv-1');
    expect(result.members.find((m) => m.source === 'customer')!.mjvUserId).toBeUndefined();
  });

  it('membro de cliente sem acesso: devolve null — "nunca acessou"', async () => {
    const customer = CustomerAccount.create({ name: 'Acme' });
    customerRepo.customers.push(customer);
    memberRepo.members.push(
      CustomerMember.create({ tenantId: customer.id, name: 'Bia', email: 'bia@acme.com' }),
    );

    const result = await useCase.execute({ customerId: customer.id });

    expect(result.members.find((m) => m.source === 'customer')!.lastAccessAt).toBeNull();
  });

  it('tenant não encontrado: lança CustomerNotFoundError', async () => {
    await expect(
      useCase.execute({ customerId: 'nao-existe' }),
    ).rejects.toThrow(CustomerNotFoundError);
  });
});
