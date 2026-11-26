// @mock — remove when real API is connected

export interface DashboardKpis {
  active_clients: number;
  trial_clients: number;
  paused_clients: number;
  mrr_brl: number;
  mrr_change_pct: number;
  ai_cost_brl: number;
  ai_cost_pct_of_mrr: number;
  margin_brl: number;
  margin_pct: number;
}

export interface MrrPoint {
  month: string;
  value: number;
}

export interface AiCostPoint {
  date: string;
  value: number;
}

export interface InfraCostPoint {
  month: string;
  /** Valor real do mês fechado. `undefined` em meses ainda não realizados. */
  actual?: number;
  /** Projeção. `undefined` em meses passados (sem necessidade de projetar). */
  forecast?: number;
}

export interface TopConsumer {
  tenant_id: string;
  tenant_name: string;
  ai_cost_brl: number;
}

export interface OverdueInvoiceGlobal {
  id: string;
  tenant_id: string;
  tenant_name: string;
  amount_brl: number;
  due_date: string;
  days_overdue: number;
}

export interface FailingJobGlobal {
  id: string;
  tenant_id: string;
  tenant_name: string;
  job_type: string;
  error_message: string;
  failed_at: string;
}

// KPIs (DashboardKpis), série MRR (MrrPoint), consumo de IA (AiCostPoint) e custo
// de infra (InfraCostPoint) da tela de dashboard migraram para o endpoint agregador
// real `GET /app/admin/dashboard` (ver `useAdminDashboard`). Os mocks correspondentes
// agora vivem no backend (apps/api-app .../mock-dashboard.repository.ts). As interfaces
// acima são preservadas porque os charts (MrrChart/AiCostChart/InfraCostChart) as importam.

export const MOCK_TOP_CONSUMERS: TopConsumer[] = [
  { tenant_id: 'tenant-itau', tenant_name: 'Itaú', ai_cost_brl: 12_400 },
  { tenant_id: 'tenant-bradesco', tenant_name: 'Bradesco', ai_cost_brl: 6_800 },
  { tenant_id: 'tenant-vibra', tenant_name: 'Vibra', ai_cost_brl: 2_100 },
  { tenant_id: 'tenant-mundo-livre', tenant_name: 'Mundo Livre', ai_cost_brl: 380 },
];

export const MOCK_OVERDUE_INVOICES: OverdueInvoiceGlobal[] = [
  { id: 'INV-2026-04-ML',     tenant_id: 'tenant-mundo-livre',  tenant_name: 'Mundo Livre',     amount_brl: 1_200,  due_date: '2026-04-15', days_overdue: 14 },
  { id: 'INV-2026-03-ML',     tenant_id: 'tenant-mundo-livre',  tenant_name: 'Mundo Livre',     amount_brl: 1_200,  due_date: '2026-03-15', days_overdue: 45 },
  { id: 'INV-2026-04-VIBRA',  tenant_id: 'tenant-vibra',        tenant_name: 'Vibra',           amount_brl: 4_500,  due_date: '2026-04-26', days_overdue: 3 },
  { id: 'INV-2026-04-MGLU',   tenant_id: 'tenant-magalu',       tenant_name: 'Magalu',          amount_brl: 18_000, due_date: '2026-04-12', days_overdue: 17 },
  { id: 'INV-2026-04-LOCZ',   tenant_id: 'tenant-localiza',     tenant_name: 'Localiza',        amount_brl: 9_800,  due_date: '2026-04-20', days_overdue: 9 },
  { id: 'INV-2026-04-GLBO',   tenant_id: 'tenant-globo',        tenant_name: 'Globo',           amount_brl: 32_000, due_date: '2026-04-25', days_overdue: 4 },
  { id: 'INV-2026-04-NTRA',   tenant_id: 'tenant-natura',       tenant_name: 'Natura',          amount_brl: 6_400,  due_date: '2026-04-22', days_overdue: 7 },
  { id: 'INV-2026-04-BB',     tenant_id: 'tenant-bb',           tenant_name: 'Banco do Brasil', amount_brl: 24_500, due_date: '2026-04-10', days_overdue: 19 },
  { id: 'INV-2026-04-CA',     tenant_id: 'tenant-ca',           tenant_name: 'C&A',             amount_brl: 5_200,  due_date: '2026-04-27', days_overdue: 2 },
  { id: 'INV-2026-04-NUBK',   tenant_id: 'tenant-nubank',       tenant_name: 'Nubank',          amount_brl: 22_000, due_date: '2026-04-18', days_overdue: 11 },
  { id: 'INV-2026-04-RNNR',   tenant_id: 'tenant-renner',       tenant_name: 'Renner',          amount_brl: 8_700,  due_date: '2026-04-23', days_overdue: 6 },
  { id: 'INV-2026-03-NTRA',   tenant_id: 'tenant-natura',       tenant_name: 'Natura',          amount_brl: 6_400,  due_date: '2026-03-22', days_overdue: 38 },
  { id: 'INV-2026-04-AMBV',   tenant_id: 'tenant-ambev',        tenant_name: 'Ambev',           amount_brl: 41_300, due_date: '2026-04-08', days_overdue: 21 },
  { id: 'INV-2026-04-IGUI',   tenant_id: 'tenant-iguatemi',     tenant_name: 'Iguatemi',        amount_brl: 7_900,  due_date: '2026-04-26', days_overdue: 3 },
];

export const MOCK_FAILING_JOBS: FailingJobGlobal[] = [
  { id: 'export-personas-2347',  tenant_id: 'tenant-itau',         tenant_name: 'Itaú',            job_type: 'Export',             error_message: 'Timeout connecting to LLM provider after 30s', failed_at: '2026-04-29T11:50:00.000Z' },
  { id: 'sync-knowledge-552',    tenant_id: 'tenant-bradesco',     tenant_name: 'Bradesco',        job_type: 'Sync',               error_message: 'Source unavailable (HTTP 503)',                 failed_at: '2026-04-29T08:10:00.000Z' },
  { id: 'persona-batch-9920',    tenant_id: 'tenant-vibra',        tenant_name: 'Vibra',           job_type: 'Persona generation', error_message: 'Rate limit exceeded',                            failed_at: '2026-04-29T09:32:00.000Z' },
  { id: 'persona-batch-9921',    tenant_id: 'tenant-magalu',       tenant_name: 'Magalu',          job_type: 'Persona generation', error_message: 'OpenAI 429 — too many requests',                 failed_at: '2026-04-29T10:14:00.000Z' },
  { id: 'interview-synth-441',   tenant_id: 'tenant-globo',        tenant_name: 'Globo',           job_type: 'Interview synth',    error_message: 'Schema validation failed (field: respondent_id)', failed_at: '2026-04-29T07:22:00.000Z' },
  { id: 'export-personas-2348',  tenant_id: 'tenant-natura',       tenant_name: 'Natura',          job_type: 'Export',             error_message: 'S3 PutObject failed: AccessDenied',              failed_at: '2026-04-28T22:45:00.000Z' },
  { id: 'sync-knowledge-553',    tenant_id: 'tenant-bb',           tenant_name: 'Banco do Brasil', job_type: 'Sync',               error_message: 'Connection reset by peer',                       failed_at: '2026-04-28T18:30:00.000Z' },
  { id: 'audit-export-13',       tenant_id: 'tenant-itau',         tenant_name: 'Itaú',            job_type: 'Audit',              error_message: 'Permission denied for table audit_events',       failed_at: '2026-04-28T16:05:00.000Z' },
  { id: 'persona-batch-9922',    tenant_id: 'tenant-localiza',     tenant_name: 'Localiza',        job_type: 'Persona generation', error_message: 'Anthropic 529 — overloaded',                     failed_at: '2026-04-28T14:18:00.000Z' },
  { id: 'sync-knowledge-554',    tenant_id: 'tenant-renner',       tenant_name: 'Renner',          job_type: 'Sync',               error_message: 'Source unavailable (HTTP 503)',                  failed_at: '2026-04-28T12:00:00.000Z' },
  { id: 'export-personas-2349',  tenant_id: 'tenant-nubank',       tenant_name: 'Nubank',          job_type: 'Export',             error_message: 'Timeout after 60s',                              failed_at: '2026-04-27T20:42:00.000Z' },
  { id: 'interview-synth-442',   tenant_id: 'tenant-ambev',        tenant_name: 'Ambev',           job_type: 'Interview synth',    error_message: 'OOM: heap allocation failed',                    failed_at: '2026-04-27T17:11:00.000Z' },
  { id: 'persona-batch-9923',    tenant_id: 'tenant-ca',           tenant_name: 'C&A',             job_type: 'Persona generation', error_message: 'Invalid prompt template version: v3.1',          failed_at: '2026-04-27T13:50:00.000Z' },
  { id: 'audit-export-14',       tenant_id: 'tenant-iguatemi',     tenant_name: 'Iguatemi',        job_type: 'Audit',              error_message: 'CSV export exceeded row limit (1M)',             failed_at: '2026-04-26T22:08:00.000Z' },
];
