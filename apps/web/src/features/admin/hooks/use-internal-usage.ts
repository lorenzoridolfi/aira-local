import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { UsageRow } from '@/mocks/tenant-detail-mock-data';
import useFetch from '@/hooks/use-fetch';

// Seção "Consumo" da tela Internos (UsageSection em OperationsPanel). Consome o
// endpoint real `GET /app/admin/internals/usage` e devolve o shape canônico
// `{ data, loading, error }` que a seção espera. São os 6 meses mais atuais de
// consumo interno MJV.
//
// O backend responde em camelCase (convenção Nest); a UI consome `UsageRow` em
// snake_case — o mapeamento acontece na borda (mapInternalUsage), mesmo padrão de
// mapOverdueInvoice em use-overdue-invoices.ts.

const INTERNAL_USAGE_PATH = '/app/admin/internals/usage';

interface InternalUsageMonthApi {
  month: string;
  tokens: number;
  costBrl: number;
  personas: number;
  interviews: number;
}

interface InternalUsageResponse {
  items: InternalUsageMonthApi[];
}

/** Mapeia o item da API (camelCase) para o `UsageRow` da UI (snake_case). */
export function mapInternalUsage(e: InternalUsageMonthApi): UsageRow {
  return {
    month: e.month,
    tokens: e.tokens,
    cost_brl: e.costBrl,
    personas: e.personas,
    interviews: e.interviews,
  };
}

export function useInternalUsage(): { useData(): MockResourceState<UsageRow[]> } {
  const useData = () =>
    useFetch<UsageRow[], InternalUsageResponse>(INTERNAL_USAGE_PATH, (res) =>
      res.items.map(mapInternalUsage)
    );

  return { useData };
}
