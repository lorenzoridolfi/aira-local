import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { env } from '../../config/env';
import type {
  TenantUsageRepository,
  TenantUsageQuery,
  PaginatedResult,
  TenantUsageRowProps,
  TenantUsageStatus,
  TenantUsageMonth,
} from '../../domain/tenant-usage';
import { buildMockUsageFields } from './tenant-usage.mock';
import { applyUsageQuery } from './tenant-usage.query';
import {
  PLAN_TOKENS_UNIT,
  aggregateTokenUsage,
  emptyTokenUsage,
  startOfCurrentMonthUtc,
  toBrl,
  buildMonthlyUsage,
  recentMonthKeys,
  type MonthlyLedgerRow,
  type TenantTokenUsage,
} from './tenant-token-usage';
import type { ModelPrice, PriceTable } from './llm-model-price';

/** Campos de custo/consumo REAIS que sobrescrevem os do mock. */
function realUsageFields(tokens: TenantTokenUsage, mrrBrl: number, planTokens: number) {
  const aiCostBrl = toBrl(tokens.costUsd, env.USD_BRL_RATE);
  return {
    ai_tokens_limit: planTokens * PLAN_TOKENS_UNIT,
    ai_tokens_consumed: tokens.consumed,
    ai_tokens_breakdown: tokens.breakdown,
    ai_cost_brl: aiCostBrl,
    // MRR ainda é mock; a margem acompanha o custo real.
    margin_brl: Math.round((mrrBrl - aiCostBrl) * 100) / 100,
  };
}

// Mapeamento status do domínio (frontend) ↔ status persistido (Prisma).
const STATUS_TO_PRISMA: Record<TenantUsageStatus, string> = {
  ativo: 'active',
  trial: 'trial',
  pausado: 'disabled',
};

function prismaStatusToDomain(status: string): TenantUsageStatus {
  if (status === 'active') return 'ativo';
  if (status === 'disabled') return 'pausado';
  return 'trial';
}

@Injectable()
export class PrismaTenantUsageRepository implements TenantUsageRepository {
  private readonly logger = new Logger(PrismaTenantUsageRepository.name);
  private readonly warnedModels = new Set<string>();
  private warnedMissingRate = false;

  constructor(private readonly prisma: PrismaService) {}

  /** Consumo do mês corrente (UTC) por tenant, lido do ledger `llm_usage_events`. */
  private async loadMonthTokenUsage(tenantIds: string[]): Promise<Map<string, TenantTokenUsage>> {
    if (tenantIds.length === 0) return new Map();
    const [groups, prices] = await Promise.all([
      this.prisma.llmUsageEvent.groupBy({
        by: ['tenantId', 'operation', 'model'],
        where: {
          tenantId: { in: tenantIds },
          occurredAt: { gte: startOfCurrentMonthUtc(new Date()) },
        },
        _sum: {
          totalTokens: true,
          inputTokens: true,
          cachedTokens: true,
          cacheWriteTokens: true,
          outputTokens: true,
        },
      }),
      this.loadPriceTable(),
    ]);
    const { byTenant, unpricedModels } = aggregateTokenUsage(
      groups.map((g) => ({
        tenantId: g.tenantId,
        operation: g.operation,
        model: g.model,
        totalTokens: g._sum.totalTokens ?? 0,
        inputTokens: g._sum.inputTokens ?? 0,
        cachedTokens: g._sum.cachedTokens ?? 0,
        cacheWriteTokens: g._sum.cacheWriteTokens ?? 0,
        outputTokens: g._sum.outputTokens ?? 0,
      })),
      prices,
    );
    this.warnPricingGaps(unpricedModels, byTenant.size > 0);
    return byTenant;
  }

  /** Preços da tabela `llm_model_prices` (poucas linhas; lida a cada consulta). */
  private async loadPriceTable(): Promise<PriceTable> {
    const rows = await this.prisma.llmModelPrice.findMany();
    return new Map<string, ModelPrice>(
      rows.map((r) => [
        r.model.trim().toLowerCase(),
        {
          input: Number(r.inputPerMillion),
          cachedInput: Number(r.cachedInputPerMillion),
          cacheWrite: Number(r.cacheWritePerMillion),
          output: Number(r.outputPerMillion),
        },
      ]),
    );
  }

  /** Avisa UMA vez por processo: custo zerado sem aviso passaria por custo real. */
  private warnPricingGaps(unpricedModels: Set<string>, hasUsage: boolean): void {
    for (const model of unpricedModels) {
      if (this.warnedModels.has(model)) continue;
      this.warnedModels.add(model);
      this.logger.warn(`llm_price_missing: modelo "${model}" sem preço em llm_model_prices — custo contado como 0`);
    }
    if (hasUsage && !env.USD_BRL_RATE && !this.warnedMissingRate) {
      this.warnedMissingRate = true;
      this.logger.warn('USD_BRL_RATE ausente — Custo de IA sai R$ 0');
    }
  }

  async findUsage(query: TenantUsageQuery): Promise<PaginatedResult<TenantUsageRowProps>> {
    // Filtros REAIS (status/search) vão no SQL. onlyIssues/sort/paginação são
    // aplicados em memória por applyUsageQuery, pois dependem de campos @mock.
    const where: Prisma.TenantWhereInput = { deletedAt: null };
    if (query.status) {
      where.status = STATUS_TO_PRISMA[query.status];
    }
    if (query.search) {
      where.name = { contains: query.search, mode: 'insensitive' };
    }

    const tenants = await this.prisma.tenant.findMany({
      where,
      include: {
        _count: { select: { users: true, workspaces: true } },
        plan: { select: { seats: true, storageGb: true, tokens: true } },
      },
    });

    const tokenUsage = await this.loadMonthTokenUsage(tenants.map((t) => t.id));

    const rows: TenantUsageRowProps[] = tenants.map((t) => {
      const status = prismaStatusToDomain(t.status);
      const planTokens = t.plan?.tokens ?? 0;
      const planStorageGb = t.plan?.storageGb ?? 0;
      const mock = buildMockUsageFields({
        tenantId: t.id,
        status,
        planTokens,
        planStorageGb,
        createdAt: t.createdAt,
      });
      const tokens = tokenUsage.get(t.id) ?? emptyTokenUsage();
      return {
        // ---- MOCK determinístico ----
        ...mock,
        // ---- REAIS (depois do mock: sobrescrevem tokens, custo e margem dele) ----
        ...realUsageFields(tokens, mock.mrr_brl, planTokens),
        tenant_id: t.id,
        tenant_name: t.name,
        tenant_slug: t.slug,
        status,
        plan_id: t.planId ?? '',
        members_used: t._count.users,
        seats_limit: t.plan?.seats ?? 10,
        workspaces_used: t._count.workspaces,
        storage_limit_gb: planStorageGb,
        created_at: t.createdAt.toISOString(),
      };
    });

    return applyUsageQuery(rows, query);
  }

  async findOneByTenantId(tenantId: string): Promise<TenantUsageRowProps | null> {
    const t = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        _count: { select: { users: true, workspaces: true } },
        plan: { select: { seats: true, storageGb: true, tokens: true } },
      },
    });

    if (!t) return null;

    const status = prismaStatusToDomain(t.status);
    const planTokens = t.plan?.tokens ?? 0;
    const planStorageGb = t.plan?.storageGb ?? 0;
    const mock = buildMockUsageFields({
      tenantId: t.id,
      status,
      planTokens,
      planStorageGb,
      createdAt: t.createdAt,
    });

    const tokens = (await this.loadMonthTokenUsage([t.id])).get(t.id) ?? emptyTokenUsage();

    return {
      // ---- MOCK determinístico ----
      ...mock,
      // ---- REAIS (depois do mock: sobrescrevem tokens, custo e margem dele) ----
      ...realUsageFields(tokens, mock.mrr_brl, planTokens),
      tenant_id: t.id,
      tenant_name: t.name,
      tenant_slug: t.slug,
      status,
      plan_id: t.planId ?? '',
      members_used: t._count.users,
      seats_limit: t.plan?.seats ?? 10,
      workspaces_used: t._count.workspaces,
      storage_limit_gb: planStorageGb,
      created_at: t.createdAt.toISOString(),
    };
  }
  async findMonthlyUsage(tenantId: string, months: number): Promise<TenantUsageMonth[]> {
    const monthKeys = recentMonthKeys(new Date(), months);
    const oldest = monthKeys[monthKeys.length - 1]!;
    const since = new Date(`${oldest}-01T00:00:00.000Z`);

    const [ledger, prices, personasByMonth, interviewsByMonth] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          month: string;
          model: string;
          total: bigint;
          input: bigint;
          cached: bigint;
          cache_write: bigint;
          output: bigint;
        }>
      >`
        SELECT to_char(date_trunc('month', occurred_at), 'YYYY-MM') AS month,
               model,
               SUM(total_tokens)::bigint                    AS total,
               SUM(input_tokens)::bigint                    AS input,
               SUM(COALESCE(cached_tokens, 0))::bigint      AS cached,
               SUM(COALESCE(cache_write_tokens, 0))::bigint AS cache_write,
               SUM(output_tokens)::bigint                   AS output
          FROM llm_usage_events
         WHERE tenant_id = ${tenantId}::uuid
           AND occurred_at >= ${since}
         GROUP BY 1, 2`,
      this.loadPriceTable(),
      // Personas e entrevistas são da api-personas (schema `personas`, mesmo banco).
      // `criado_em` é texto ISO, então o recorte por prefixo `YYYY-MM` é seguro.
      this.countPersonasSchemaByMonth('personas', tenantId, oldest),
      this.countPersonasSchemaByMonth('entrevistas', tenantId, oldest),
    ]);

    const rows: MonthlyLedgerRow[] = ledger.map((r) => ({
      month: r.month,
      model: r.model,
      totalTokens: Number(r.total),
      inputTokens: Number(r.input),
      cachedTokens: Number(r.cached),
      cacheWriteTokens: Number(r.cache_write),
      outputTokens: Number(r.output),
    }));
    const { months: result, unpricedModels } = buildMonthlyUsage({
      monthKeys,
      ledger: rows,
      prices,
      usdBrlRate: env.USD_BRL_RATE,
      personasByMonth,
      interviewsByMonth,
    });
    this.warnPricingGaps(unpricedModels, rows.length > 0);
    return result;
  }

  /**
   * Contagem por mês (`YYYY-MM`) em `personas.personas` ou `personas.entrevistas`.
   * Entrevista apagada (`deletado_em`) CONTA: os tokens dela já foram gastos e
   * aparecem na mesma linha. Se o schema não existir no ambiente, devolve vazio
   * (zeros na tela) e avisa no log — sem derrubar a seção inteira.
   */
  private async countPersonasSchemaByMonth(
    table: 'personas' | 'entrevistas',
    tenantId: string,
    oldestMonthKey: string,
  ): Promise<Map<string, number>> {
    try {
      const rows =
        table === 'personas'
          ? await this.prisma.$queryRaw<Array<{ month: string; n: bigint }>>`
              SELECT left(criado_em, 7) AS month, COUNT(*)::bigint AS n
                FROM personas.personas
               WHERE tenant_id = ${tenantId} AND criado_em >= ${oldestMonthKey}
               GROUP BY 1`
          : await this.prisma.$queryRaw<Array<{ month: string; n: bigint }>>`
              SELECT left(criado_em, 7) AS month, COUNT(*)::bigint AS n
                FROM personas.entrevistas
               WHERE tenant_id = ${tenantId} AND criado_em >= ${oldestMonthKey}
               GROUP BY 1`;
      return new Map(rows.map((r) => [r.month, Number(r.n)]));
    } catch (err) {
      this.logger.warn(
        `consumo mensal: não foi possível contar personas.${table} (${(err as Error).message}) — coluna sai 0`,
      );
      return new Map();
    }
  }
}
