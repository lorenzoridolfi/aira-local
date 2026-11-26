// Tipos canônicos de uso global (mjv-admin). Extraídos do mock
// (`tenants-usage-mock-data.ts`) — o mock e o hook real (`useTenantsUsage`)
// importam daqui. `data` do endpoint `/app/admin/customers/usage` tem
// exatamente o shape de `TenantUsageRow`.
import type { PlanId } from '@/features/settings/lib/plans-services-storage';
import type { TenantStatus, TenantPausedReason } from '@/features/tenants/types';

export type PaymentStatus = 'ok' | 'pending' | 'overdue' | 'card_declined' | 'trial';

export interface TokenBreakdownByTool {
  chat: number;
  personas_sinteticas: number;
  pesquisa_quali: number;
  aira_insights: number;
  radar_trends: number;
}

export interface TenantUsageRow {
  tenant_id: string;
  tenant_name: string;
  tenant_slug: string;
  avatar_url?: string;
  status: TenantStatus;
  paused_reason?: TenantPausedReason;
  /** Plano contratado. Para trial/pausado, indica o plano vigente ou pré-pausa. */
  plan_id: PlanId;
  members_used: number;
  seats_limit: number;
  ai_cost_brl: number;
  mrr_brl: number;
  margin_brl: number;
  // detalhe expandido (accordion)
  workspaces_used: number;
  workspaces_limit: number;
  personas_this_month: number;
  interviews_this_month: number;
  ai_tokens_consumed: number;        // total no mês corrente
  ai_tokens_limit: number;           // teto do plano no mês
  ai_tokens_breakdown: TokenBreakdownByTool;
  storage_used_gb: number;
  storage_limit_gb: number;
  last_activity_at: string;          // ISO
  created_at: string;                // ISO
  next_renewal_at: string | null;    // ISO ou null
  health_score: number;              // 0-100
  payment_status: PaymentStatus;
  pending_invites: number;
  active_jobs: number;
}

// Shape REAL devolvido por `GET /app/admin/customers/usage` e consumido pela
// UsageTable (linha + accordion). O backend projeta a linha somente nestes
// campos — os demais de `TenantUsageRow` (mrr, breakdown de tokens, datas,
// convites etc.) seguem no tipo canônico porque o mock e os feeds de churn/
// trial os usam, mas NÃO trafegam por este endpoint. Mantenha em sincronia
// com `TenantUsageListItem` do backend.
export type TenantUsageListRow = Pick<
  TenantUsageRow,
  | 'tenant_id'
  | 'tenant_name'
  | 'avatar_url'
  | 'status'
  | 'plan_id'
  | 'members_used'
  | 'seats_limit'
  | 'health_score'
  | 'ai_cost_brl'
  | 'margin_brl'
  | 'ai_tokens_consumed'
  | 'storage_used_gb'
  | 'storage_limit_gb'
  | 'payment_status'
  | 'next_renewal_at'
>;
