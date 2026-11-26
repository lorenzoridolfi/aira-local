export type AuditAction =
  | 'tenant_created'
  | 'tenant_suspended'
  | 'tenant_reactivated'
  | 'plan_changed'
  | 'impersonate_enter'
  | 'impersonate_exit'
  | 'quota_changed'
  | 'login_failed';

/**
 * Evento de auditoria global exibido no feed "Atividades recentes" da tela de
 * monitoramento (tab=usage). Espelha o `GlobalAuditEvent` do frontend
 * (apps/web/src/mocks/global-audit-mock-data.ts), em camelCase.
 */
export interface AuditEvent {
  id: string;
  actor: string;
  action: AuditAction;
  tenantId?: string;
  tenantName?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}
