import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaTenantUsageRepository } from '../prisma-tenant-usage.repository';

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function tenant(overrides: Record<string, unknown> = {}): any {
  return {
    id: 'tenant-1',
    name: 'Acme',
    slug: 'acme',
    status: 'active',
    planId: 'plan-1',
    createdAt: new Date('2026-01-15T10:00:00Z'),
    _count: { users: 7, workspaces: 3 },
    // `plans.tokens` é a cota em MILHÕES (5 = 5M tokens).
    plan: { seats: 25, storageGb: 100, tokens: 5 },
    ...overrides,
  };
}

// Test double: o `any` é deliberado. Tipar a fábrica com a interface real obrigaria a
// implementar métodos que o teste não usa, e o `vi.fn()` inferiria assinatura vazia —
// que é de onde vinham os erros de `mock.calls[0][0]` e `mockResolvedValue(null)`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function makePrisma(): any {
  return {
    tenant: {
      findMany: vi.fn(async () => [tenant()]),
      findUnique: vi.fn(async () => tenant()),
    },
    // Ledger de uso e tabela de preços: vazios por padrão (consumo/custo 0).
    llmUsageEvent: { groupBy: vi.fn(async () => []) },
    llmModelPrice: {
      findMany: vi.fn(async () => [
        {
          model: 'gpt-5.4',
          inputPerMillion: '2.5',
          cachedInputPerMillion: '0.25',
          cacheWritePerMillion: '2.5',
          outputPerMillion: '15',
        },
      ]),
    },
    $queryRaw: vi.fn(async () => []),
  };
}

/** Linha do `groupBy` do ledger no formato do Prisma. */
function ledgerGroup(over: Record<string, unknown> = {}) {
  return {
    tenantId: 'tenant-1',
    operation: 'squad_spawn',
    model: 'gpt-5.4',
    _sum: { totalTokens: 1_100_000, inputTokens: 1_000_000, cachedTokens: 0, cacheWriteTokens: 0, outputTokens: 100_000 },
    ...over,
  };
}

function makeRepo(prisma = makePrisma()) {
  return { repo: new PrismaTenantUsageRepository(prisma as never), prisma };
}

const consulta = { page: 1, limit: 10, dir: 'desc' as const, onlyIssues: false };

describe('PrismaTenantUsageRepository', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('findUsage', () => {
    it('mapeia os campos reais do tenant e do plano', async () => {
      const { repo } = makeRepo();

      const { data } = await repo.findUsage(consulta);

      expect(data[0]).toMatchObject({
        tenant_id: 'tenant-1',
        tenant_name: 'Acme',
        tenant_slug: 'acme',
        plan_id: 'plan-1',
        members_used: 7,
        workspaces_used: 3,
        seats_limit: 25,
        storage_limit_gb: 100,
        ai_tokens_limit: 5_000_000,
        created_at: '2026-01-15T10:00:00.000Z',
      });
    });

    it.each([
      ['active', 'ativo'],
      ['disabled', 'pausado'],
      ['trial', 'trial'],
      // ⚠️ Qualquer status desconhecido cai em `trial`, não em erro. É o fallback do
      // `prismaStatusToDomain`, e o teste o registra para que a escolha seja visível.
      ['status_novo_no_banco', 'trial'],
    ])('traduz o status persistido %s para %s', async (persistido, dominio) => {
      const prisma = makePrisma();
      prisma.tenant.findMany.mockResolvedValue([tenant({ status: persistido })]);
      const { repo } = makeRepo(prisma);

      const { data } = await repo.findUsage(consulta);

      expect(data[0]!.status).toBe(dominio);
    });

    it.each([
      ['ativo', 'active'],
      ['trial', 'trial'],
      ['pausado', 'disabled'],
    ])('filtro de status %s vira %s no SQL', async (dominio, persistido) => {
      const { repo, prisma } = makeRepo();

      await repo.findUsage({ ...consulta, status: dominio as 'ativo' });

      expect(prisma.tenant.findMany.mock.calls[0]![0].where.status).toBe(persistido);
    });

    it('busca por nome é case-insensitive e por trecho', async () => {
      const { repo, prisma } = makeRepo();

      await repo.findUsage({ ...consulta, search: 'acm' });

      expect(prisma.tenant.findMany.mock.calls[0]![0].where.name).toEqual({
        contains: 'acm',
        mode: 'insensitive',
      });
    });

    it('sem filtros o where só tira os excluídos, não inventa condição', async () => {
      const { repo, prisma } = makeRepo();

      await repo.findUsage(consulta);

      expect(prisma.tenant.findMany.mock.calls[0]![0].where).toEqual({ deletedAt: null });
    });

    it('tenant sem plano: usa 25→10 de assentos padrão e zera os limites', async () => {
      const prisma = makePrisma();
      prisma.tenant.findMany.mockResolvedValue([tenant({ plan: null, planId: null })]);
      const { repo } = makeRepo(prisma);

      const { data } = await repo.findUsage(consulta);

      expect(data[0]).toMatchObject({
        plan_id: '',
        seats_limit: 10,
        ai_tokens_limit: 0,
        storage_limit_gb: 0,
      });
    });

    it('devolve { data, total } — o total é o de ANTES da paginação', async () => {
      const prisma = makePrisma();
      prisma.tenant.findMany.mockResolvedValue(
        Array.from({ length: 12 }, (_, i) => tenant({ id: `t-${i}`, name: `Cliente ${i}` }))
      );
      const { repo } = makeRepo(prisma);

      const out = await repo.findUsage({ ...consulta, page: 1, limit: 10 });

      // ⚠️ O envelope NÃO ecoa page/limit: quem os devolve ao cliente é a camada de cima.
      expect(Object.keys(out).sort()).toEqual(['data', 'total']);
      expect(out.data).toHaveLength(10);
      expect(out.total).toBe(12);
    });

    it('a segunda página traz o resto', async () => {
      const prisma = makePrisma();
      prisma.tenant.findMany.mockResolvedValue(
        Array.from({ length: 12 }, (_, i) => tenant({ id: `t-${i}`, name: `Cliente ${i}` }))
      );
      const { repo } = makeRepo(prisma);

      const out = await repo.findUsage({ ...consulta, page: 2, limit: 10 });

      expect(out.data).toHaveLength(2);
      expect(out.total).toBe(12);
    });

    it('os campos @mock são determinísticos para o mesmo tenant', async () => {
      const { repo } = makeRepo();

      const primeira = await repo.findUsage(consulta);
      const segunda = await repo.findUsage(consulta);

      // Sem determinismo, cada refresh da tela mudaria os números na frente do usuário.
      expect(primeira.data[0]).toEqual(segunda.data[0]);
    });
  });

  describe('findOneByTenantId', () => {
    it('devolve null quando o tenant não existe', async () => {
      const prisma = makePrisma();
      prisma.tenant.findUnique.mockResolvedValue(null);
      const { repo } = makeRepo(prisma);

      await expect(repo.findOneByTenantId('inexistente')).resolves.toBeNull();
    });

    it('busca pelo id e mapeia os mesmos campos da listagem', async () => {
      const { repo, prisma } = makeRepo();

      const row = await repo.findOneByTenantId('tenant-1');

      expect(prisma.tenant.findUnique.mock.calls[0]![0].where).toEqual({ id: 'tenant-1' });
      expect(row).toMatchObject({
        tenant_id: 'tenant-1',
        tenant_name: 'Acme',
        members_used: 7,
        seats_limit: 25,
      });
    });

    it('tenant sem plano também cai nos padrões', async () => {
      const prisma = makePrisma();
      prisma.tenant.findUnique.mockResolvedValue(tenant({ plan: null, planId: null }));
      const { repo } = makeRepo(prisma);

      const row = await repo.findOneByTenantId('tenant-1');

      expect(row).toMatchObject({ plan_id: '', seats_limit: 10, ai_tokens_limit: 0 });
    });

    it('a linha de detalhe é idêntica à da listagem para o mesmo tenant', async () => {
      const { repo } = makeRepo();

      const { data } = await repo.findUsage(consulta);
      const detalhe = await repo.findOneByTenantId('tenant-1');

      // Duas rotas, uma verdade: se divergirem, a tela de detalhe contradiz a lista.
      expect(detalhe).toEqual(data[0]);
    });
  });

  describe('consumo e custo REAIS (ledger × llm_model_prices)', () => {
    it('sobrescreve tokens, breakdown, custo e margem do mock', async () => {
      const prisma = makePrisma();
      prisma.llmUsageEvent.groupBy.mockResolvedValue([ledgerGroup()]);
      const { repo } = makeRepo(prisma);

      const row = await repo.findOneByTenantId('tenant-1');

      expect(row!.ai_tokens_consumed).toBe(1_100_000);
      expect(row!.ai_tokens_breakdown.ai_squad).toBe(1_100_000);
      // (1M × 2.5 + 100k × 15) / 1M = 4.0 USD; sem USD_BRL_RATE no teste → R$ 0.
      expect(row!.ai_cost_brl).toBe(0);
      expect(row!.margin_brl).toBe(row!.mrr_brl - row!.ai_cost_brl);
    });

    it('filtra o ledger pelos tenants e pelo mês corrente', async () => {
      const prisma = makePrisma();
      const { repo } = makeRepo(prisma);

      await repo.findUsage(consulta);

      const args = prisma.llmUsageEvent.groupBy.mock.calls[0]![0];
      expect(args.by).toEqual(['tenantId', 'operation', 'model']);
      expect(args.where.tenantId).toEqual({ in: ['tenant-1'] });
      expect(args.where.occurredAt.gte.getUTCDate()).toBe(1);
    });
  });

  describe('findMonthlyUsage', () => {
    it('6 meses, do mais novo ao mais antigo, com tokens, personas e entrevistas', async () => {
      const prisma = makePrisma();
      const now = new Date();
      const key = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
      prisma.$queryRaw
        .mockResolvedValueOnce([
          { month: key, model: 'gpt-5.4', total: 1_100_000n, input: 1_000_000n, cached: 0n, cache_write: 0n, output: 100_000n },
        ])
        .mockResolvedValueOnce([{ month: key, n: 3n }])
        .mockResolvedValueOnce([{ month: key, n: 2n }]);
      const { repo } = makeRepo(prisma);

      const months = await repo.findMonthlyUsage('tenant-1', 6);

      expect(months).toHaveLength(6);
      expect(months[0]).toMatchObject({ tokens: 1_100_000, personas: 3, interviews: 2 });
      expect(months.slice(1).every((m) => m.tokens === 0 && m.personas === 0)).toBe(true);
    });

    it('schema personas indisponível → colunas 0, sem derrubar o consumo', async () => {
      const prisma = makePrisma();
      prisma.$queryRaw
        .mockResolvedValueOnce([])
        .mockRejectedValueOnce(new Error('relation "personas.personas" does not exist'))
        .mockRejectedValueOnce(new Error('relation "personas.entrevistas" does not exist'));
      const { repo } = makeRepo(prisma);

      const months = await repo.findMonthlyUsage('tenant-1', 6);

      expect(months.every((m) => m.personas === 0 && m.interviews === 0)).toBe(true);
    });
  });
});
