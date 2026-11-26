// Read model de uso por cliente (tab=usage / monitoramento mjv-admin).
// Campos REAIS vêm do Prisma (Tenant + _count + plan); os demais são MOCK
// determinístico no backend (ver infrastructure/persistence/tenant-usage.mock.ts)
// até existir modelagem real de billing/usage. Shape espelha o
// TenantUsageRow do frontend (apps/web/src/features/admin/types/tenant-usage.ts).

export type TenantUsageStatus = 'ativo' | 'trial' | 'pausado';

export type TenantUsagePausedReason = 'inadimplencia' | 'admin';

export type TenantUsagePaymentStatus =
  | 'ok'
  | 'pending'
  | 'overdue'
  | 'card_declined'
  | 'trial';

export interface TenantUsageTokenBreakdown {
  chat: number;
  personas_sinteticas: number;
  pesquisa_quali: number;
  aira_insights: number;
  radar_trends: number;
  /** Motor do AI Squad (operações `squad_*` do ledger). */
  ai_squad: number;
}

export interface TenantUsageRowProps {
  // ---- REAIS (Prisma) ----
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  status: TenantUsageStatus;
  /** Tenant.planId (UUID) — repassado como o customers list faz hoje. */
  plan_id: string;
  members_used: number;
  seats_limit: number;
  workspaces_used: number;
  /** Em tokens (a cota do plano é cadastrada em milhões). */
  ai_tokens_limit: number;
  storage_limit_gb: number;
  /** ISO string. */
  created_at: string;

  // ---- MOCK determinístico (sem origem persistida ainda) ----
  avatar_url?: string;
  paused_reason?: TenantUsagePausedReason;
  /** REAL: custo do mês pelo ledger × llm_model_prices × USD_BRL_RATE. */
  ai_cost_brl: number;
  mrr_brl: number;
  /** Invariante: mrr_brl (mock) - ai_cost_brl (real). */
  margin_brl: number;
  workspaces_limit: number;
  personas_this_month: number;
  interviews_this_month: number;
  /** REAL: soma de `llm_usage_events.total_tokens` no mês corrente (UTC).
      O repositório sobrescreve o valor do mock (ver tenant-token-usage.ts). */
  ai_tokens_consumed: number;
  /** REAL: fatias por produto; operação sem produto conhecido só entra no total. */
  ai_tokens_breakdown: TenantUsageTokenBreakdown;
  /** Invariante: <= storage_limit_gb quando limit > 0. */
  storage_used_gb: number;
  /** ISO string. */
  last_activity_at: string;
  /** ISO string ou null (null quando pausado). */
  next_renewal_at: string | null;
  /** 0..100. */
  health_score: number;
  payment_status: TenantUsagePaymentStatus;
  pending_invites: number;
  active_jobs: number;
}

// Projeção EXPOSTA pelo endpoint GET /admin/customers/usage. A tela de
// monitoramento (UsageTable, apps/web/.../uso-global/UsageTable.tsx) só lê
// estes 15 campos — linha + accordion de detalhe. O read model completo
// (TenantUsageRowProps) segue existindo internamente porque o filtro/ordenação
// server-side (onlyIssues/sort) opera sobre campos mock que NÃO são expostos
// (mrr_brl, ai_tokens_limit, last_activity_at, etc.). Não exponha mais do que a
// UI consome: shape de saída = necessidade do componente.
export interface TenantUsageListItem {
  tenant_id: string;
  tenant_name: string;
  avatar_url?: string;
  status: TenantUsageStatus;
  plan_id: string;
  members_used: number;
  seats_limit: number;
  health_score: number;
  ai_cost_brl: number;
  margin_brl: number;
  ai_tokens_consumed: number;
  storage_used_gb: number;
  storage_limit_gb: number;
  payment_status: TenantUsagePaymentStatus;
  /** ISO string ou null (null quando pausado). */
  next_renewal_at: string | null;
}

/** Projeta o read model interno na linha enxuta exposta pelo endpoint. */
export function toTenantUsageListItem(row: TenantUsageRowProps): TenantUsageListItem {
  return {
    tenant_id: row.tenant_id,
    tenant_name: row.tenant_name,
    avatar_url: row.avatar_url,
    status: row.status,
    plan_id: row.plan_id,
    members_used: row.members_used,
    seats_limit: row.seats_limit,
    health_score: row.health_score,
    ai_cost_brl: row.ai_cost_brl,
    margin_brl: row.margin_brl,
    ai_tokens_consumed: row.ai_tokens_consumed,
    storage_used_gb: row.storage_used_gb,
    storage_limit_gb: row.storage_limit_gb,
    payment_status: row.payment_status,
    next_renewal_at: row.next_renewal_at,
  };
}
