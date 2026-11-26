import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GetOrganizationOverviewUseCase } from '../get-organization-overview.usecase';
import { GetCustomerOverviewUseCase } from '../../customer/get-customer-overview.usecase';
import { CustomerAccount } from '../../../domain/customer/customer-account.entity';
import { CustomerNotFoundError } from '../../../domain/customer/customer-account.errors';
import type { CustomerAccountRepository } from '../../../domain/customer/customer-account.repository';
import type { GetSeatUsageUseCase } from '../get-seat-usage.usecase';
import type { CustomerOverviewDto } from '../../../presentation/admin/customers/dto/customer-overview.dto';

function overviewCompleto(over: Partial<CustomerOverviewDto> = {}): CustomerOverviewDto {
  return {
    kpis: {
      // Cru de `_count.users`: inclui removidos e desabilitados. Não é assento.
      membersUsed: 12,
      seatsLimit: 10,
      workspacesUsed: 3,
      aiTokensConsumed: 100,
      aiTokensLimit: 1000,
      aiTokensBreakdown: {
        chat: 1,
        personasSinteticas: 2,
        pesquisaQuali: 3,
        airaInsights: 4,
        radarTrends: 5,
      },
      storageUsedGb: 1,
      storageLimitGb: 10,
      aiCostBrl: 999,
      mrrBrl: 5000,
      marginBrl: 4001,
      healthScore: 80,
      personasThisMonth: 1,
      interviewsThisMonth: 2,
      pendingInvites: 1,
      activeJobs: 0,
    },
    payment: { status: 'ok', nextRenewalAt: null },
    plan: {
      id: 'plan-1',
      name: 'Growth',
      seats: 10,
      tokens: 1000,
      storageGb: 10,
      // A forma REAL do contrato hoje: sem tools (spec `ferramentas-so-no-tenant`,
      // FT-05). Fixture que modela resposta que o servidor nunca manda não prova
      // nada.
      monthlyPrice: 100,
      yearlyPrice: 1000,
    },
    members: [
      {
        id: 'usr-1',
        name: 'Ana Lima',
        email: 'ana@acme.com',
        role: 'customer-admin',
        status: 'active',
        lastAccessAt: '2026-09-01T12:00:00Z',
        source: 'customer',
        featureFlags: [{ name: 'ai_squad', enable: false }],
      },
      {
        id: 'usr-2',
        name: 'Bruno',
        email: 'bruno@acme.com',
        role: 'customer-member',
        status: 'inactive',
        lastAccessAt: null,
        source: 'customer',
      },
      {
        id: 'asg-1',
        name: 'Consultor MJV',
        email: 'consultor@mjv.com.br',
        role: 'mjv-member',
        status: 'active',
        lastAccessAt: null,
        source: 'mjv',
      },
    ],
    ...over,
  };
}

describe('GetOrganizationOverviewUseCase', () => {
  let useCase: GetOrganizationOverviewUseCase;
  let getCustomerOverview: { execute: ReturnType<typeof vi.fn> };
  let customerRepo: { findById: ReturnType<typeof vi.fn> };
  let getSeatUsage: { execute: ReturnType<typeof vi.fn> };
  let organization: CustomerAccount;

  beforeEach(() => {
    organization = CustomerAccount.create({ name: 'Acme' });
    getCustomerOverview = { execute: vi.fn().mockResolvedValue(overviewCompleto()) };
    customerRepo = { findById: vi.fn().mockResolvedValue(organization) };
    // A conta de assentos saiu do `countActiveByTenant` direto para o
    // `GetSeatUsageUseCase` (11/09/2026): ela agora soma convites pendentes além
    // dos usuários ativos, e precisa ser a MESMA que o cap do convite usa.
    getSeatUsage = { execute: vi.fn().mockResolvedValue({ used: 7, limit: 10 }) };

    useCase = new GetOrganizationOverviewUseCase(
      getCustomerOverview as unknown as GetCustomerOverviewUseCase,
      customerRepo as unknown as CustomerAccountRepository,
      getSeatUsage as unknown as GetSeatUsageUseCase,
    );
  });

  it('organização inexistente lança CustomerNotFoundError', async () => {
    customerRepo.findById.mockResolvedValue(null);

    await expect(useCase.execute({ organizationId: 'nao-existe' })).rejects.toThrow(
      CustomerNotFoundError,
    );
  });

  it('devolve identidade, assentos, plano e membros da própria organização', async () => {
    const result = await useCase.execute({ organizationId: organization.id });

    expect(getCustomerOverview.execute).toHaveBeenCalledWith({ customerId: organization.id });
    expect(result.organization).toEqual({
      id: organization.id,
      name: 'Acme',
      status: organization.status,
    });
    // Do plano só atravessa o nome: ele não carrega mais ferramenta (FT-05), e o
    // resto do recorte é financeiro (`mrrBrl` e afins).
    expect(result.plan).toEqual({ name: 'Growth' });
    expect(result.seats.limit).toBe(10);
  });

  // RN-OAM-010 (substituída por RN-CLA-005) / C4 — a conta exibida tem que ser a
  // mesma que bloqueia o convite. A fonte mudou de `countActiveByTenant` para o
  // `GetSeatUsageUseCase`; a propriedade que o teste guarda é a mesma.
  it('seats vem do GetSeatUsageUseCase, não do kpis.membersUsed', async () => {
    const result = await useCase.execute({ organizationId: organization.id });

    expect(getSeatUsage.execute).toHaveBeenCalledWith({ tenantId: organization.id });
    expect(result.seats.used).toBe(7);
    expect(result.seats.used).not.toBe(12);
  });

  it('o limite também vem da conta de assentos, não do KPI do overview MJV', async () => {
    // Se um dia os dois divergirem, é este número que manda — é o que o cap do
    // convite enxerga.
    getSeatUsage.execute.mockResolvedValue({ used: 4, limit: 25 });

    const result = await useCase.execute({ organizationId: organization.id });

    expect(result.seats).toEqual({ used: 4, limit: 25 });
  });

  it('plano sem teto atravessa como limit null — NÃO vira 0', async () => {
    getSeatUsage.execute.mockResolvedValue({ used: 4, limit: null });

    const result = await useCase.execute({ organizationId: organization.id });

    // ⚠️ Este teste já afirmou `limit: 0`, e o `0` era a origem de um bug real:
    // medido em 14/09/2026, o Customer Admin de um tenant SEM PLANO não
    // conseguia convidar ninguém, porque a tela lia o `0` como "zero assentos" e
    // desabilitava a ação — enquanto o backend aceitava o convite normalmente
    // (o cap de `invite-customer-members.usecase.ts` só roda com `limit != null`).
    // O `null` precisa chegar ao front para que "sem teto" e "zero assentos"
    // deixem de ser o mesmo valor.
    expect(result.seats).toEqual({ used: 4, limit: null });
  });

  it('limite zero de verdade continua sendo 0 — é diferente de sem teto', async () => {
    getSeatUsage.execute.mockResolvedValue({ used: 0, limit: 0 });

    const result = await useCase.execute({ organizationId: organization.id });

    // O par com o teste acima: se os dois valores voltassem a colapsar, um deles
    // passaria a mentir. `0` bloqueia o convite; `null` libera.
    expect(result.seats).toEqual({ used: 0, limit: 0 });
  });

  // D8 — o Customer Admin não tem ação nenhuma sobre um consultor MJV.
  it('filtra os consultores MJV da lista', async () => {
    const result = await useCase.execute({ organizationId: organization.id });

    expect(result.members.map((m) => m.id)).toEqual(['usr-1', 'usr-2']);
    expect(JSON.stringify(result.members)).not.toContain('mjv');
  });

  it('preserva status e último acesso de cada membro', async () => {
    const result = await useCase.execute({ organizationId: organization.id });

    expect(result.members[0]).toEqual({
      id: 'usr-1',
      name: 'Ana Lima',
      email: 'ana@acme.com',
      role: 'customer-admin',
      status: 'active',
      lastAccessAt: '2026-09-01T12:00:00Z',
      featureFlags: [{ name: 'ai_squad', enable: false }],
    });
    expect(result.members[1]!.status).toBe('inactive');
  });

  // Sem as flags individuais a matriz de permissões mostrava as três tools
  // LIGADAS para todo mundo, inclusive para quem tinha uma revogada.
  it('membro sem flag gravada vem com null, não com o campo ausente', async () => {
    const result = await useCase.execute({ organizationId: organization.id });

    expect(result.members[1]!.featureFlags).toBeNull();
  });

  it('não vaza campo financeiro algum do overview MJV', async () => {
    const result = await useCase.execute({ organizationId: organization.id });

    const serializado = JSON.stringify(result);
    for (const campo of ['mrrBrl', 'marginBrl', 'aiCostBrl', 'storageUsedGb', 'kpis', 'payment']) {
      expect(serializado).not.toContain(campo);
    }
  });

  it('organização sem plano devolve plan nulo', async () => {
    getCustomerOverview.execute.mockResolvedValue(overviewCompleto({ plan: null }));

    const result = await useCase.execute({ organizationId: organization.id });

    expect(result.plan).toBeNull();
  });
});
