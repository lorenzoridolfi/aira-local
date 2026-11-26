import type { TenantUsageTokenBreakdown } from '../../domain/tenant-usage';
import { costUsd, resolveModelPrice, type PriceTable } from './llm-model-price';

/**
 * Consumo REAL de tokens (e o custo dele) por cliente, a partir de
 * `llm_usage_events` — o ledger que a v4 do squad e a api-personas publicam via
 * `POST /internal/llm-usage`.
 *
 * Antes deste módulo o overview do cliente mostrava consumo e custo do
 * `tenant-usage.mock.ts` (hash do tenantId).
 */

/** A cota do plano (`plans.tokens`) é cadastrada em MILHÕES de tokens. */
export const PLAN_TOKENS_UNIT = 1_000_000;

export interface TenantTokenUsage {
  consumed: number;
  breakdown: TenantUsageTokenBreakdown;
  /** Custo em USD pela tabela `llm_model_prices`; modelo sem preço soma 0. */
  costUsd: number;
}

/** Uma linha do `groupBy([tenantId, operation, model])` sobre `llm_usage_events`. */
export interface TokenUsageGroupRow {
  tenantId: string;
  operation: string;
  model: string;
  totalTokens: number;
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

export interface AggregatedTokenUsage {
  byTenant: Map<string, TenantTokenUsage>;
  /** Modelos com consumo e sem preço na tabela — o custo deles saiu 0. */
  unpricedModels: Set<string>;
}

/** Primeiro instante do mês corrente em UTC — a janela do "consumo do mês". */
export function startOfCurrentMonthUtc(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

export function emptyTokenUsage(): TenantTokenUsage {
  return {
    consumed: 0,
    breakdown: {
      chat: 0,
      personas_sinteticas: 0,
      pesquisa_quali: 0,
      aira_insights: 0,
      radar_trends: 0,
      ai_squad: 0,
    },
    costUsd: 0,
  };
}

/**
 * Produto de uma `operation` do ledger, pelo prefixo que cada serviço usa
 * (`squad_spawn`, `persona_summary`, `quali_synthesis_block`, …). Operação
 * desconhecida conta no total, mas em nenhuma fatia do detalhamento.
 */
export function breakdownKeyForOperation(
  operation: string,
): keyof TenantUsageTokenBreakdown | null {
  if (operation.startsWith('squad_')) return 'ai_squad';
  if (operation.startsWith('persona_')) return 'personas_sinteticas';
  if (operation.startsWith('quali_')) return 'pesquisa_quali';
  if (operation.startsWith('chat')) return 'chat';
  return null;
}

export function aggregateTokenUsage(
  rows: TokenUsageGroupRow[],
  prices: PriceTable,
): AggregatedTokenUsage {
  const byTenant = new Map<string, TenantTokenUsage>();
  const unpricedModels = new Set<string>();
  for (const row of rows) {
    const usage = byTenant.get(row.tenantId) ?? emptyTokenUsage();
    usage.consumed += row.totalTokens;
    const key = breakdownKeyForOperation(row.operation);
    if (key) usage.breakdown[key] += row.totalTokens;

    const price = resolveModelPrice(prices, row.model);
    if (!price) unpricedModels.add(row.model);
    usage.costUsd += costUsd(price, row);

    byTenant.set(row.tenantId, usage);
  }
  return { byTenant, unpricedModels };
}

/** USD → BRL arredondado a centavos; sem câmbio configurado não há custo em reais. */
export function toBrl(usd: number, usdBrlRate: number | undefined): number {
  if (!usdBrlRate) return 0;
  return Math.round(usd * usdBrlRate * 100) / 100;
}

/* ── Histórico mensal (seção "Consumo" do drill-in) ─────────────────── */

const PT_BR_MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Chaves `YYYY-MM` dos `count` meses até o corrente (UTC), do mais novo ao mais antigo. */
export function recentMonthKeys(now: Date, count: number): string[] {
  const keys: string[] = [];
  for (let i = 0; i < count; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return keys;
}

/** `2026-11` → `nov/2026` (mesmo rótulo da tela Internos). */
export function monthLabel(key: string): string {
  const [year, month] = key.split('-');
  return `${PT_BR_MONTHS[Number(month) - 1]}/${year}`;
}

/** Uma linha do ledger agrupada por mês e modelo. */
export interface MonthlyLedgerRow {
  month: string; // YYYY-MM
  model: string;
  totalTokens: number;
  inputTokens: number;
  cachedTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
}

export interface MonthlyUsage {
  month: string; // rótulo, ex. "nov/2026"
  tokens: number;
  costBrl: number;
  personas: number;
  interviews: number;
}

export function buildMonthlyUsage(input: {
  monthKeys: string[];
  ledger: MonthlyLedgerRow[];
  prices: PriceTable;
  usdBrlRate: number | undefined;
  personasByMonth: ReadonlyMap<string, number>;
  interviewsByMonth: ReadonlyMap<string, number>;
}): { months: MonthlyUsage[]; unpricedModels: Set<string> } {
  const unpricedModels = new Set<string>();
  const acc = new Map<string, { tokens: number; usd: number }>();
  for (const row of input.ledger) {
    const entry = acc.get(row.month) ?? { tokens: 0, usd: 0 };
    entry.tokens += row.totalTokens;
    const price = resolveModelPrice(input.prices, row.model);
    if (!price) unpricedModels.add(row.model);
    entry.usd += costUsd(price, row);
    acc.set(row.month, entry);
  }
  const months = input.monthKeys.map((key) => {
    const ledger = acc.get(key);
    return {
      month: monthLabel(key),
      tokens: ledger?.tokens ?? 0,
      costBrl: toBrl(ledger?.usd ?? 0, input.usdBrlRate),
      personas: input.personasByMonth.get(key) ?? 0,
      interviews: input.interviewsByMonth.get(key) ?? 0,
    };
  });
  return { months, unpricedModels };
}
