// Evento de auditoria da tela Internos (MJV). Espelha o `AuditEvent` do frontend
// (apps/web/src/mocks/tenant-detail-mock-data.ts), em camelCase.
export interface InternalAuditEvent {
  id: string;
  timestamp: string;
  event: string;
  actor: string;
  actorRole: string;
  detail?: string;
  severity: 'info' | 'warning' | 'critical';
}
