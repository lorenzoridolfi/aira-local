// @mock — remove when real usage data is persisted
//
// ⚠ ai_tokens_consumed / ai_tokens_breakdown / ai_cost_brl / margin_brl daqui
// NÃO chegam à resposta: o PrismaTenantUsageRepository os sobrescreve com o
// consumo e o custo reais do ledger (tenant-token-usage.ts + tabela llm_model_prices).
//
// Gerador determinístico dos campos MOCK de TenantUsageRowProps. Todos os
// números/datas derivam de um hash sha256 estável do tenantId (sem
// Math.random / Date.now). Datas usam seed.createdAt como base.

import { createHash } from 'node:crypto';

import type {
  TenantUsagePausedReason,
  TenantUsagePaymentStatus,
  TenantUsageStatus,
  TenantUsageTokenBreakdown,
} from '../../domain/tenant-usage';

/**
 * Subconjunto MOCK de TenantUsageRowProps produzido por este gerador.
 * Os campos REAIS (vindos do Prisma) ficam de fora.
 */
export interface MockUsageFields {
  avatar_url?: string;
  paused_reason?: TenantUsagePausedReason;
  ai_cost_brl: number;
  mrr_brl: number;
  margin_brl: number;
  workspaces_limit: number;
  personas_this_month: number;
  interviews_this_month: number;
  ai_tokens_consumed: number;
  ai_tokens_breakdown: TenantUsageTokenBreakdown;
  storage_used_gb: number;
  /** ISO string. */
  last_activity_at: string;
  /** ISO string ou null (null quando pausado). */
  next_renewal_at: string | null;
  health_score: number;
  payment_status: TenantUsagePaymentStatus;
  pending_invites: number;
  active_jobs: number;
}

export interface MockUsageSeed {
  tenantId: string;
  status: TenantUsageStatus;
  planTokens: number;
  planStorageGb: number;
  createdAt: Date;
}

/** Custo (em BRL) por 1.000 tokens de IA consumidos. */
const COST_BRL_PER_1K_TOKENS = 8;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Mapeia 4 bytes do buffer (a partir de offset) para um inteiro no range
 * inclusivo [min, max]. offset faz wrap-around no tamanho do buffer.
 */
function pick(buf: Buffer, offset: number, min: number, max: number): number {
  if (max < min) {
    throw new Error('pick: max must be >= min');
  }
  const span = max - min + 1;
  const len = buf.length;
  let acc = 0;
  for (let i = 0; i < 4; i++) {
    acc = (acc * 256 + (buf[(offset + i) % len] ?? 0)) >>> 0;
  }
  return min + (acc % span);
}

/** Fração estável em [0,1) derivada de 4 bytes. */
function pickFraction(buf: Buffer, offset: number): number {
  // resolução de 10000 passos -> [0, 0.9999]
  return pick(buf, offset, 0, 9999) / 10000;
}

function addMonths(base: Date, months: number): Date {
  const d = new Date(base);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export function buildMockUsageFields(seed: MockUsageSeed): MockUsageFields {
  const { tenantId, status, planTokens, planStorageGb, createdAt } = seed;

  const buf = createHash('sha256').update(tenantId).digest();

  // ---- ai_tokens_consumed ----
  const ai_tokens_consumed = computeAiTokens(buf, planTokens);

  // ---- ai_tokens_breakdown (soma EXATA = ai_tokens_consumed) ----
  const ai_tokens_breakdown = distributeTokens(buf, ai_tokens_consumed);

  // ---- storage_used_gb ----
  const storage_used_gb = computeStorageGb(buf, planStorageGb);

  // ---- ai_cost_brl (derivado dos tokens consumidos) ----
  const ai_cost_brl = Math.round(
    (ai_tokens_consumed / 1000) * COST_BRL_PER_1K_TOKENS,
  );

  // ---- mrr_brl ----
  const mrr_brl = computeMrr(buf, status);

  // ---- margin_brl (EXATO) ----
  const margin_brl = mrr_brl - ai_cost_brl;

  // ---- payment_status ----
  const payment_status = computePaymentStatus(buf, status);

  // ---- paused_reason ----
  const paused_reason: TenantUsagePausedReason | undefined =
    status === 'pausado' ? 'inadimplencia' : undefined;

  // ---- health_score ----
  const health_score = computeHealthScore(buf, status);

  // ---- next_renewal_at ----
  const next_renewal_at = computeNextRenewal(buf, status, createdAt);

  // ---- last_activity_at ----
  const activityDays = pick(buf, 20, 0, 60);
  const last_activity_at = new Date(
    createdAt.getTime() + activityDays * MS_PER_DAY,
  ).toISOString();

  // ---- contadores diversos ----
  const workspaces_limit = pick(buf, 24, 2, 20);
  const personas_this_month = pick(buf, 26, 0, 120);
  const interviews_this_month = pick(buf, 28, 0, 60);
  const pending_invites = pick(buf, 30, 0, 5);
  const active_jobs = pick(buf, 1, 0, 5);

  const result: MockUsageFields = {
    paused_reason,
    ai_cost_brl,
    mrr_brl,
    margin_brl,
    workspaces_limit,
    personas_this_month,
    interviews_this_month,
    ai_tokens_consumed,
    ai_tokens_breakdown,
    storage_used_gb,
    last_activity_at,
    next_renewal_at,
    health_score,
    payment_status,
    pending_invites,
    active_jobs,
  };
  // avatar_url permanece omitido (undefined).
  return result;
}

/** Tokens de IA consumidos: fração [0.1, 0.9] do plano, ou range fixo quando ilimitado. */
function computeAiTokens(buf: Buffer, planTokens: number): number {
  if (planTokens > 0) {
    // frac ∈ [0.1, 0.9]
    const frac = 0.1 + pickFraction(buf, 0) * 0.8;
    const value = Math.round(planTokens * frac);
    return Math.min(value, planTokens);
  }
  return pick(buf, 0, 100_000, 4_000_000);
}

/** Storage usado (GB): fração [0.1, 0.95] do plano, ou range fixo quando ilimitado. */
function computeStorageGb(buf: Buffer, planStorageGb: number): number {
  if (planStorageGb > 0) {
    const frac = 0.1 + pickFraction(buf, 4) * 0.85; // [0.1, 0.95]
    const value = Math.round(planStorageGb * frac * 10) / 10;
    return Math.min(value, planStorageGb);
  }
  return pick(buf, 4, 1, 500) / 10; // [0.1, 50.0]
}

/** MRR (BRL): zero em trial, baixo quando pausado, faixa cheia caso contrário. */
function computeMrr(buf: Buffer, status: TenantUsageStatus): number {
  if (status === 'trial') return 0;
  if (status === 'pausado') return pick(buf, 8, 0, 3_000); // baixo quando pausado
  return pick(buf, 8, 1_000, 50_000);
}

/** Status de pagamento derivado do status do tenant. */
function computePaymentStatus(buf: Buffer, status: TenantUsageStatus): TenantUsagePaymentStatus {
  if (status === 'trial') return 'trial';
  if (status === 'pausado') return 'overdue';
  // fração pequena (~15%) em 'pending'
  return pick(buf, 12, 0, 99) < 15 ? 'pending' : 'ok';
}

/** Health score por faixa conforme o status do tenant. */
function computeHealthScore(buf: Buffer, status: TenantUsageStatus): number {
  if (status === 'pausado') return pick(buf, 14, 20, 40);
  if (status === 'trial') return pick(buf, 14, 50, 75);
  return pick(buf, 14, 78, 99);
}

/** Próxima renovação (ISO) ou null quando pausado. */
function computeNextRenewal(buf: Buffer, status: TenantUsageStatus, createdAt: Date): string | null {
  if (status === 'pausado') return null;
  const months = pick(buf, 16, 1, 12);
  return addMonths(createdAt, months).toISOString();
}

/**
 * Distribui `total` tokens nas 5 chaves com pesos derivados da seed,
 * garantindo que a soma seja EXATAMENTE `total` (ajuste na última chave).
 */
function distributeTokens(
  buf: Buffer,
  total: number,
): TenantUsageTokenBreakdown {
  const weights = [
    pick(buf, 32, 1, 100), // chat
    pick(buf, 34, 1, 100), // personas_sinteticas
    pick(buf, 36, 1, 100), // pesquisa_quali
    pick(buf, 38, 1, 100), // aira_insights
    pick(buf, 40, 1, 100), // radar_trends
  ];
  const weightSum = weights.reduce((a, b) => a + b, 0);

  const [w0, w1, w2, w3] = weights as [number, number, number, number, number];
  const chat = Math.floor((total * w0) / weightSum);
  const personas_sinteticas = Math.floor((total * w1) / weightSum);
  const pesquisa_quali = Math.floor((total * w2) / weightSum);
  const aira_insights = Math.floor((total * w3) / weightSum);
  // última chave absorve o resto para somar EXATAMENTE total.
  const radar_trends =
    total - chat - personas_sinteticas - pesquisa_quali - aira_insights;

  return {
    chat,
    personas_sinteticas,
    pesquisa_quali,
    aira_insights,
    radar_trends,
    ai_squad: 0,
  };
}
