// @mock — remove when real API is connected

export type AuditAction =
  | 'tenant_created'
  | 'tenant_suspended'
  | 'tenant_reactivated'
  | 'plan_changed'
  | 'impersonate_enter'
  | 'impersonate_exit'
  | 'quota_changed'
  | 'login_failed';

export interface GlobalAuditEvent {
  id: string;
  actor: string;
  action: AuditAction;
  tenant_id?: string;
  tenant_name?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

const ACTION_LABELS: Record<AuditAction, string> = {
  tenant_created: 'Cliente criado',
  tenant_suspended: 'Cliente suspenso',
  tenant_reactivated: 'Cliente reativado',
  plan_changed: 'Plano alterado',
  impersonate_enter: 'Entrou no modo cliente',
  impersonate_exit: 'Saiu do modo cliente',
  quota_changed: 'Limite alterado',
  login_failed: 'Login falho',
};

export function actionLabel(action: AuditAction): string {
  return ACTION_LABELS[action];
}

export const MOCK_GLOBAL_AUDIT: GlobalAuditEvent[] = [
  { id: 'gau-1',  actor: 'Bruno Lima',     action: 'impersonate_enter', tenant_id: 'tenant-itau',         tenant_name: 'Itaú',            created_at: '2026-04-29T12:30:00.000Z' },
  { id: 'gau-2',  actor: 'Bruno Lima',     action: 'plan_changed',      tenant_id: 'tenant-bradesco',     tenant_name: 'Bradesco',        metadata: { from: 'starter', to: 'pro' }, created_at: '2026-04-29T09:15:00.000Z' },
  { id: 'gau-3',  actor: 'Bruno Lima',     action: 'impersonate_exit',  tenant_id: 'tenant-itau',         tenant_name: 'Itaú',            created_at: '2026-04-29T12:48:00.000Z' },
  { id: 'gau-4',  actor: 'Ana Silva',      action: 'tenant_suspended',  tenant_id: 'tenant-mundo-livre',  tenant_name: 'Mundo Livre',     created_at: '2026-04-28T14:20:00.000Z' },
  { id: 'gau-5',  actor: 'Bruno Lima',     action: 'tenant_created',    tenant_id: 'tenant-vibra',        tenant_name: 'Vibra',           created_at: '2026-04-28T11:15:00.000Z' },
  { id: 'gau-6',  actor: 'Carla Mendes',   action: 'quota_changed',     tenant_id: 'tenant-magalu',       tenant_name: 'Magalu',          metadata: { from: 15, to: 25 }, created_at: '2026-04-28T10:02:00.000Z' },
  { id: 'gau-7',  actor: 'Diego Santos',   action: 'impersonate_enter', tenant_id: 'tenant-natura',       tenant_name: 'Natura',          created_at: '2026-04-28T08:40:00.000Z' },
  { id: 'gau-8',  actor: 'Diego Santos',   action: 'impersonate_exit',  tenant_id: 'tenant-natura',       tenant_name: 'Natura',          created_at: '2026-04-28T09:14:00.000Z' },
  { id: 'gau-9',  actor: 'Ana Silva',      action: 'plan_changed',      tenant_id: 'tenant-globo',        tenant_name: 'Globo',           metadata: { from: 'pro', to: 'enterprise' }, created_at: '2026-04-27T16:30:00.000Z' },
  { id: 'gau-10', actor: 'Eduardo Costa',  action: 'tenant_reactivated', tenant_id: 'tenant-localiza',    tenant_name: 'Localiza',        created_at: '2026-04-27T13:48:00.000Z' },
  { id: 'gau-11', actor: 'desconhecido',   action: 'login_failed',      tenant_id: 'tenant-bb',           tenant_name: 'Banco do Brasil', metadata: { attempts: 5 }, created_at: '2026-04-27T11:22:00.000Z' },
  { id: 'gau-12', actor: 'Fernanda Rocha', action: 'tenant_created',    tenant_id: 'tenant-renner',       tenant_name: 'Renner',          created_at: '2026-04-26T18:55:00.000Z' },
  { id: 'gau-13', actor: 'Bruno Lima',     action: 'impersonate_enter', tenant_id: 'tenant-bradesco',     tenant_name: 'Bradesco',        created_at: '2026-04-26T15:08:00.000Z' },
  { id: 'gau-14', actor: 'Carla Mendes',   action: 'quota_changed',     tenant_id: 'tenant-nubank',       tenant_name: 'Nubank',          metadata: { from: 10, to: 30 }, created_at: '2026-04-26T10:42:00.000Z' },
  { id: 'gau-15', actor: 'Ana Silva',      action: 'tenant_suspended',  tenant_id: 'tenant-ca',           tenant_name: 'C&A',             created_at: '2026-04-25T17:30:00.000Z' },
];
