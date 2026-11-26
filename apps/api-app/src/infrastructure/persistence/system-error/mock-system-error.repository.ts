import { Injectable } from '@nestjs/common';
import type { SystemError } from '../../../domain/system-error/system-error';
import type {
  SystemErrorQuery,
  SystemErrorRepository,
  PaginatedResult,
} from '../../../domain/system-error/system-error.repository';

// @mock — erros de sistema (jobs que falharam) ainda NÃO existem no Prisma (não há model).
// Substituir por um PrismaSystemErrorRepository quando o model existir; o contrato
// (findErrors → { data, total }) é idêntico ao de uma query skip/take + count.
// Porte de MOCK_FAILING_JOBS (apps/web/src/mocks/dashboard-mock-data.ts), camelCase.
const MOCK_SYSTEM_ERRORS: SystemError[] = [
  { id: 'export-personas-2347', tenantId: 'tenant-itau', tenantName: 'Itaú', jobType: 'Export', errorMessage: 'Timeout connecting to LLM provider after 30s', failedAt: '2026-04-29T11:50:00.000Z' },
  { id: 'sync-knowledge-552', tenantId: 'tenant-bradesco', tenantName: 'Bradesco', jobType: 'Sync', errorMessage: 'Source unavailable (HTTP 503)', failedAt: '2026-04-29T08:10:00.000Z' },
  { id: 'persona-batch-9920', tenantId: 'tenant-vibra', tenantName: 'Vibra', jobType: 'Persona generation', errorMessage: 'Rate limit exceeded', failedAt: '2026-04-29T09:32:00.000Z' },
  { id: 'persona-batch-9921', tenantId: 'tenant-magalu', tenantName: 'Magalu', jobType: 'Persona generation', errorMessage: 'OpenAI 429 — too many requests', failedAt: '2026-04-29T10:14:00.000Z' },
  { id: 'interview-synth-441', tenantId: 'tenant-globo', tenantName: 'Globo', jobType: 'Interview synth', errorMessage: 'Schema validation failed (field: respondent_id)', failedAt: '2026-04-29T07:22:00.000Z' },
  { id: 'export-personas-2348', tenantId: 'tenant-natura', tenantName: 'Natura', jobType: 'Export', errorMessage: 'S3 PutObject failed: AccessDenied', failedAt: '2026-04-28T22:45:00.000Z' },
  { id: 'sync-knowledge-553', tenantId: 'tenant-bb', tenantName: 'Banco do Brasil', jobType: 'Sync', errorMessage: 'Connection reset by peer', failedAt: '2026-04-28T18:30:00.000Z' },
  { id: 'audit-export-13', tenantId: 'tenant-itau', tenantName: 'Itaú', jobType: 'Audit', errorMessage: 'Permission denied for table audit_events', failedAt: '2026-04-28T16:05:00.000Z' },
  { id: 'persona-batch-9922', tenantId: 'tenant-localiza', tenantName: 'Localiza', jobType: 'Persona generation', errorMessage: 'Anthropic 529 — overloaded', failedAt: '2026-04-28T14:18:00.000Z' },
  { id: 'sync-knowledge-554', tenantId: 'tenant-renner', tenantName: 'Renner', jobType: 'Sync', errorMessage: 'Source unavailable (HTTP 503)', failedAt: '2026-04-28T12:00:00.000Z' },
  { id: 'export-personas-2349', tenantId: 'tenant-nubank', tenantName: 'Nubank', jobType: 'Export', errorMessage: 'Timeout after 60s', failedAt: '2026-04-27T20:42:00.000Z' },
  { id: 'interview-synth-442', tenantId: 'tenant-ambev', tenantName: 'Ambev', jobType: 'Interview synth', errorMessage: 'OOM: heap allocation failed', failedAt: '2026-04-27T17:11:00.000Z' },
  { id: 'persona-batch-9923', tenantId: 'tenant-ca', tenantName: 'C&A', jobType: 'Persona generation', errorMessage: 'Invalid prompt template version: v3.1', failedAt: '2026-04-27T13:50:00.000Z' },
  { id: 'audit-export-14', tenantId: 'tenant-iguatemi', tenantName: 'Iguatemi', jobType: 'Audit', errorMessage: 'CSV export exceeded row limit (1M)', failedAt: '2026-04-26T22:08:00.000Z' },
];

// Ordenação por failedAt desc (mais recente primeiro). ISO 8601 ordena
// lexicograficamente = cronologicamente, então localeCompare basta (sem Date).
const SORTED_ERRORS = [...MOCK_SYSTEM_ERRORS].sort((a, b) =>
  b.failedAt.localeCompare(a.failedAt),
);

@Injectable()
export class MockSystemErrorRepository implements SystemErrorRepository {
  async findErrors({ page, limit }: SystemErrorQuery): Promise<PaginatedResult<SystemError>> {
    const start = (page - 1) * limit;
    const data = SORTED_ERRORS.slice(start, start + limit);
    return { data, total: SORTED_ERRORS.length };
  }
}
