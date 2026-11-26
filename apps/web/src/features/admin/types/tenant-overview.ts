// Tipos para a Visão geral do customer-admin. Subset de TenantUsageRow
// que remove campos sensíveis (custo IA, MRR, margem, health score).

import type { PlanId } from '@/features/settings/lib/plans-services-storage';
import type { TenantStatus, TenantPausedReason } from '@/features/tenants/types';
import type { AuditAction } from '@/mocks/global-audit-mock-data';

/**
 * Snapshot do tenant para a aba "Visão geral".
 *
 * Excluído deliberadamente (são métricas internas MJV):
 * - ai_cost_brl, mrr_brl, margin_brl
 * - health_score
 */
export interface TenantOverview {
  status: TenantStatus;
  paused_reason?: TenantPausedReason;
  plan_id: PlanId;
  members_used: number;
  seats_limit: number;
  workspaces_used: number;
  workspaces_limit: number;
  ai_tokens_consumed: number;
  ai_tokens_limit: number;
  storage_used_gb: number;
  storage_limit_gb: number;
  personas_this_month: number;
  interviews_this_month: number;
  next_renewal_at: string | null;
  pending_invites: number;
  active_jobs: number;
}

/**
 * Evento de auditoria filtrado pra exibição no tenant.
 * Exclui `impersonate_*` (cliente não precisa ver entradas do MJV).
 */
export interface TenantAuditEvent {
  id: string;
  actor: string;
  action: Exclude<AuditAction, 'impersonate_enter' | 'impersonate_exit'>;
  metadata?: Record<string, unknown>;
  created_at: string;
}

/**
 * Job falhado escopado no tenant. `error_message` é sanitizado —
 * sem stack traces, paths absolutos ou IDs internos.
 */
export interface TenantJobError {
  id: string;
  job_type: string;
  failed_at: string;
  error_message: string;
}
