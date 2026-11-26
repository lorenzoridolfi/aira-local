// @mock — remove when real API is connected

export interface UsageRow {
  month: string;
  tokens: number;
  cost_brl: number;
  personas: number;
  interviews: number;
}

export interface InvoiceRow {
  id: string;
  period: string;
  amount_brl: number;
  due_date: string;
  status: 'paga' | 'pendente' | 'atrasada';
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  event: string;
  actor: string;
  actorRole?: string;
  detail?: string;
  severity: 'info' | 'warning' | 'critical';
}

export interface JobRow {
  id: string;
  type: string;
  status: 'queued' | 'running' | 'failed' | 'completed';
  attempts: number;
  last_error?: string;
  updated_at: string;
}

export const MOCK_USAGE_ROWS: UsageRow[] = [
  { month: 'abr/2026', tokens: 1_240_000, cost_brl: 248.0, personas: 23, interviews: 12 },
  { month: 'mar/2026', tokens: 890_500, cost_brl: 178.1, personas: 15, interviews: 8 },
  { month: 'fev/2026', tokens: 720_300, cost_brl: 144.06, personas: 11, interviews: 6 },
  { month: 'jan/2026', tokens: 1_010_400, cost_brl: 202.08, personas: 19, interviews: 9 },
  { month: 'dez/2025', tokens: 654_700, cost_brl: 130.94, personas: 8, interviews: 4 },
  { month: 'nov/2025', tokens: 480_200, cost_brl: 96.04, personas: 6, interviews: 3 },
];

export const MOCK_INVOICES: InvoiceRow[] = [
  { id: 'INV-2026-04', period: 'Abril 2026', amount_brl: 4500, due_date: '2026-04-25', status: 'pendente' },
  { id: 'INV-2026-03', period: 'Março 2026', amount_brl: 4500, due_date: '2026-03-25', status: 'paga' },
  { id: 'INV-2026-02', period: 'Fevereiro 2026', amount_brl: 4500, due_date: '2026-02-25', status: 'atrasada' },
  { id: 'INV-2026-01', period: 'Janeiro 2026', amount_brl: 4500, due_date: '2026-01-25', status: 'paga' },
  { id: 'INV-2025-12', period: 'Dezembro 2025', amount_brl: 4500, due_date: '2025-12-25', status: 'paga' },
];

export const MOCK_AUDIT_EVENTS: AuditEvent[] = [
  {
    id: 'au-1',
    timestamp: '2026-04-28T12:30:00.000Z',
    event: 'Impersonate iniciado',
    actor: 'Bruno Lima (MJV)',
    detail: 'Sessão de 18min',
    severity: 'warning',
  },
  {
    id: 'au-2',
    timestamp: '2026-04-25T09:15:00.000Z',
    event: 'Limite de admins alterado',
    actor: 'Bruno Lima (MJV)',
    detail: '3 → 5 vagas',
    severity: 'info',
  },
  {
    id: 'au-3',
    timestamp: '2026-04-20T14:20:00.000Z',
    event: 'Cliente reativado',
    actor: 'Ana Silva (MJV)',
    severity: 'info',
  },
  {
    id: 'au-4',
    timestamp: '2026-04-15T10:00:00.000Z',
    event: 'Login falho (5x em 10min)',
    actor: 'attacker@cliente.com',
    detail: 'Tentativa bloqueada por rate-limit',
    severity: 'critical',
  },
  {
    id: 'au-5',
    timestamp: '2026-03-10T08:45:00.000Z',
    event: 'Cliente criado',
    actor: 'Bruno Lima (MJV)',
    severity: 'info',
  },
];

export const MOCK_JOBS: JobRow[] = [
  {
    id: 'export-personas-2347',
    type: 'Export',
    status: 'failed',
    attempts: 3,
    last_error: 'Timeout connecting to LLM provider after 30s',
    updated_at: '2026-04-28T11:50:00.000Z',
  },
  {
    id: 'ingestion-944',
    type: 'Ingestion',
    status: 'queued',
    attempts: 0,
    updated_at: '2026-04-28T12:35:00.000Z',
  },
  {
    id: 'audit-export-12',
    type: 'Audit',
    status: 'running',
    attempts: 1,
    updated_at: '2026-04-28T12:38:00.000Z',
  },
  {
    id: 'persona-batch-7710',
    type: 'Persona generation',
    status: 'completed',
    attempts: 1,
    updated_at: '2026-04-27T18:22:00.000Z',
  },
  {
    id: 'sync-knowledge-552',
    type: 'Sync',
    status: 'failed',
    attempts: 5,
    last_error: 'Source unavailable (HTTP 503)',
    updated_at: '2026-04-26T20:10:00.000Z',
  },
];
