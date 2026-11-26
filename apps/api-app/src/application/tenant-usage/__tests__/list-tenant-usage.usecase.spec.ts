import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ListTenantUsageUseCase } from '../list-tenant-usage.usecase';
import type {
  TenantUsageQuery,
  TenantUsageRepository,
  TenantUsageRowProps,
  PaginatedResult,
} from '../../../domain/tenant-usage';

function makeRow(overrides: Partial<TenantUsageRowProps> = {}): TenantUsageRowProps {
  return {
    tenant_id: 't-1',
    tenant_name: 'Acme',
    tenant_slug: 'acme',
    status: 'ativo',
    plan_id: 'plan-1',
    members_used: 3,
    seats_limit: 10,
    workspaces_used: 2,
    ai_tokens_limit: 1000,
    storage_limit_gb: 50,
    created_at: '2026-01-01T00:00:00.000Z',
    ai_cost_brl: 100,
    mrr_brl: 300,
    margin_brl: 200,
    workspaces_limit: 5,
    personas_this_month: 4,
    interviews_this_month: 6,
    ai_tokens_consumed: 500,
    ai_tokens_breakdown: {
      chat: 100,
      personas_sinteticas: 100,
      pesquisa_quali: 100,
      aira_insights: 100,
      radar_trends: 100,
      ai_squad: 0,
    },
    storage_used_gb: 10,
    last_activity_at: '2026-02-01T00:00:00.000Z',
    next_renewal_at: '2026-03-01T00:00:00.000Z',
    health_score: 80,
    payment_status: 'ok',
    pending_invites: 1,
    active_jobs: 0,
    ...overrides,
  };
}

describe('ListTenantUsageUseCase', () => {
  let useCase: ListTenantUsageUseCase;
  let findUsage: ReturnType<typeof vi.fn>;
  let repo: TenantUsageRepository;

  beforeEach(() => {
    findUsage = vi.fn();
    repo = { findUsage } as TenantUsageRepository;
    useCase = new ListTenantUsageUseCase(repo);
  });

  it('deve repassar a query inteira para repo.findUsage', async () => {
    const query: TenantUsageQuery = {
      page: 2,
      limit: 25,
      status: 'trial',
      search: 'acme',
      sort: 'health_score',
      dir: 'desc',
      onlyIssues: true,
    };
    const result: PaginatedResult<TenantUsageRowProps> = { data: [], total: 0 };
    findUsage.mockResolvedValue(result);

    await useCase.execute(query);

    expect(findUsage).toHaveBeenCalledTimes(1);
    expect(findUsage).toHaveBeenCalledWith(query);
  });

  it('deve ecoar page/limit do input e propagar total do repo', async () => {
    const rows = [makeRow({ tenant_id: 't-1' }), makeRow({ tenant_id: 't-2' })];
    findUsage.mockResolvedValue({ data: rows, total: 7 });

    const query: TenantUsageQuery = {
      page: 3,
      limit: 50,
      dir: 'asc',
      onlyIssues: false,
    };

    const output = await useCase.execute(query);

    expect(output.data).toHaveLength(2);
    expect(output.data[0]!.tenant_id).toBe('t-1');
    expect(output.data[1]!.tenant_id).toBe('t-2');
    expect(output.total).toBe(7);
    expect(output.page).toBe(3);
    expect(output.limit).toBe(50);
  });

  it('deve projetar a linha somente nos campos consumidos pela tela (sem vazar mock interno)', async () => {
    findUsage.mockResolvedValue({ data: [makeRow()], total: 1 });

    const output = await useCase.execute({ page: 1, limit: 10, dir: 'desc', onlyIssues: false });

    const item = output.data[0]!;
    // Apenas os 15 campos que a UsageTable lê são expostos.
    expect(Object.keys(item).sort()).toEqual(
      [
        'ai_cost_brl',
        'ai_tokens_consumed',
        'avatar_url',
        'health_score',
        'margin_brl',
        'members_used',
        'next_renewal_at',
        'payment_status',
        'plan_id',
        'seats_limit',
        'status',
        'storage_limit_gb',
        'storage_used_gb',
        'tenant_id',
        'tenant_name',
      ].sort(),
    );
    // Campos internos/mock não devem vazar.
    for (const leaked of [
      'tenant_slug',
      'mrr_brl',
      'ai_tokens_limit',
      'ai_tokens_breakdown',
      'last_activity_at',
      'created_at',
      'pending_invites',
      'active_jobs',
      'workspaces_used',
      'workspaces_limit',
      'personas_this_month',
      'interviews_this_month',
      'paused_reason',
    ]) {
      expect(item).not.toHaveProperty(leaked);
    }
  });
});
