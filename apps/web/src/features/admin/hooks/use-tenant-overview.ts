// Hooks de Visão geral do customer-admin (auditoria e jobs do tenant).
// Filtra eventos de impersonação, sanitiza mensagens de erro e escopa no tenant do user.

import { useMemo } from 'react';
import { useMockResource, type MockResourceState } from '@/hooks/use-mock-resource';
import { useTenant } from '@/providers/TenantProvider';
import { MOCK_GLOBAL_AUDIT, type AuditAction } from '@/mocks/global-audit-mock-data';
import { MOCK_JOBS } from '@/mocks/tenant-detail-mock-data';
import type {
  TenantAuditEvent,
  TenantJobError,
} from '../types/tenant-overview';

const HIDDEN_ACTIONS: AuditAction[] = ['impersonate_enter', 'impersonate_exit'];

export function useTenantAuditEvents(limit?: number): MockResourceState<TenantAuditEvent[]> {
  const { currentTenantId: tenantId } = useTenant();

  const events = useMemo<TenantAuditEvent[]>(() => {
    if (!tenantId) return [];
    const filtered = MOCK_GLOBAL_AUDIT
      .filter((e) => e.tenant_id === tenantId)
      .filter((e) => !(HIDDEN_ACTIONS as string[]).includes(e.action))
      .map<TenantAuditEvent>((e) => ({
        id: e.id,
        actor: e.actor,
        action: e.action as TenantAuditEvent['action'],
        metadata: e.metadata,
        created_at: e.created_at,
      }))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return limit ? filtered.slice(0, limit) : filtered;
  }, [tenantId, limit]);

  return useMockResource(events);
}

// Sanitiza mensagens de erro removendo paths absolutos, stack traces e
// IDs internos. O cliente recebe apenas uma mensagem legível.
// Exportada só para o teste de guarda de ReDoS medir esta função, não uma cópia.
export function sanitizeErrorMessage(raw: string | undefined): string {
  if (!raw) return 'Falha durante o processamento. Tente novamente ou contate o suporte.';
  // Remove paths absolutos tipo C:\... ou /var/... ou file://
  const withoutPaths = raw.replaceAll(/[A-Za-z]:\\[^\s]+|\/(?:var|usr|home|etc|opt|tmp)\/[^\s]+|file:\/\/[^\s]+/g, '[arquivo]');
  // Remove stack trace markers
  // O `(?<!\s)` impede que o match comece no MEIO de um bloco de espaços: sem
  // ele, cada posição do bloco era um ponto de partida válido e o `\s+` varria
  // até o fim antes de falhar — custo quadrático (typescript:S5852, medido em
  // 89ms para 8k caracteres). Com o lookbehind há um único ponto de partida por
  // bloco, e o resultado do replaceAll é idêntico.
  const withoutStack = withoutPaths.replaceAll(/(?<!\s)\s+at\s+[^\n]+/g, '');
  // Trunca para 120 caracteres
  return withoutStack.length > 120 ? `${withoutStack.slice(0, 117)}…` : withoutStack;
}

export function useTenantFailingJobs(limit?: number): MockResourceState<TenantJobError[]> {
  // Nota: MOCK_JOBS atualmente não tem tenant_id — quando vier o backend,
  // adicionar filter por tenantId. Por ora retorna os jobs globais (mock),
  // assumindo que o backend já entrega apenas os do tenant.
  const jobs = useMemo<TenantJobError[]>(() => {
    const failed = MOCK_JOBS
      .filter((j) => j.status === 'failed')
      .map<TenantJobError>((j) => ({
        id: j.id,
        job_type: j.type,
        failed_at: j.updated_at,
        error_message: sanitizeErrorMessage(j.last_error),
      }))
      .sort((a, b) => b.failed_at.localeCompare(a.failed_at));
    return limit ? failed.slice(0, limit) : failed;
  }, [limit]);

  return useMockResource(jobs);
}
