import { Injectable } from '@nestjs/common';
import type { AuditEvent } from '../../../domain/audit-event/audit-event';
import type {
  AuditEventQuery,
  AuditEventRepository,
  PaginatedResult,
} from '../../../domain/audit-event/audit-event.repository';

// @mock — eventos de auditoria ainda NÃO existem no Prisma (não há model).
// Substituir por um PrismaAuditEventRepository quando o model existir; o contrato
// (findEvents → { data, total }) é idêntico ao de uma query skip/take + count.
// Porte de MOCK_GLOBAL_AUDIT (apps/web/src/mocks/global-audit-mock-data.ts), camelCase.
const MOCK_AUDIT_EVENTS: AuditEvent[] = [
  { id: 'gau-1', actor: 'Bruno Lima', action: 'impersonate_enter', tenantId: 'tenant-itau', tenantName: 'Itaú', createdAt: '2026-04-29T12:30:00.000Z' },
  { id: 'gau-2', actor: 'Bruno Lima', action: 'plan_changed', tenantId: 'tenant-bradesco', tenantName: 'Bradesco', metadata: { from: 'starter', to: 'pro' }, createdAt: '2026-04-29T09:15:00.000Z' },
  { id: 'gau-3', actor: 'Bruno Lima', action: 'impersonate_exit', tenantId: 'tenant-itau', tenantName: 'Itaú', createdAt: '2026-04-29T12:48:00.000Z' },
  { id: 'gau-4', actor: 'Ana Silva', action: 'tenant_suspended', tenantId: 'tenant-mundo-livre', tenantName: 'Mundo Livre', createdAt: '2026-04-28T14:20:00.000Z' },
  { id: 'gau-5', actor: 'Bruno Lima', action: 'tenant_created', tenantId: 'tenant-vibra', tenantName: 'Vibra', createdAt: '2026-04-28T11:15:00.000Z' },
  { id: 'gau-6', actor: 'Carla Mendes', action: 'quota_changed', tenantId: 'tenant-magalu', tenantName: 'Magalu', metadata: { from: 15, to: 25 }, createdAt: '2026-04-28T10:02:00.000Z' },
  { id: 'gau-7', actor: 'Diego Santos', action: 'impersonate_enter', tenantId: 'tenant-natura', tenantName: 'Natura', createdAt: '2026-04-28T08:40:00.000Z' },
  { id: 'gau-8', actor: 'Diego Santos', action: 'impersonate_exit', tenantId: 'tenant-natura', tenantName: 'Natura', createdAt: '2026-04-28T09:14:00.000Z' },
  { id: 'gau-9', actor: 'Ana Silva', action: 'plan_changed', tenantId: 'tenant-globo', tenantName: 'Globo', metadata: { from: 'pro', to: 'enterprise' }, createdAt: '2026-04-27T16:30:00.000Z' },
  { id: 'gau-10', actor: 'Eduardo Costa', action: 'tenant_reactivated', tenantId: 'tenant-localiza', tenantName: 'Localiza', createdAt: '2026-04-27T13:48:00.000Z' },
  { id: 'gau-11', actor: 'desconhecido', action: 'login_failed', tenantId: 'tenant-bb', tenantName: 'Banco do Brasil', metadata: { attempts: 5 }, createdAt: '2026-04-27T11:22:00.000Z' },
  { id: 'gau-12', actor: 'Fernanda Rocha', action: 'tenant_created', tenantId: 'tenant-renner', tenantName: 'Renner', createdAt: '2026-04-26T18:55:00.000Z' },
  { id: 'gau-13', actor: 'Bruno Lima', action: 'impersonate_enter', tenantId: 'tenant-bradesco', tenantName: 'Bradesco', createdAt: '2026-04-26T15:08:00.000Z' },
  { id: 'gau-14', actor: 'Carla Mendes', action: 'quota_changed', tenantId: 'tenant-nubank', tenantName: 'Nubank', metadata: { from: 10, to: 30 }, createdAt: '2026-04-26T10:42:00.000Z' },
  { id: 'gau-15', actor: 'Ana Silva', action: 'tenant_suspended', tenantId: 'tenant-ca', tenantName: 'C&A', createdAt: '2026-04-25T17:30:00.000Z' },
];

// Ordenação por createdAt desc (mais recente primeiro). ISO 8601 ordena
// lexicograficamente = cronologicamente, então localeCompare basta (sem Date).
const SORTED_EVENTS = [...MOCK_AUDIT_EVENTS].sort((a, b) =>
  b.createdAt.localeCompare(a.createdAt),
);

@Injectable()
export class MockAuditEventRepository implements AuditEventRepository {
  async findEvents({ page, limit }: AuditEventQuery): Promise<PaginatedResult<AuditEvent>> {
    const start = (page - 1) * limit;
    const data = SORTED_EVENTS.slice(start, start + limit);
    return { data, total: SORTED_EVENTS.length };
  }
}
