import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { UsageRow } from '@/mocks/tenant-detail-mock-data';
import useFetch from '@/hooks/use-fetch';
import { mapInternalUsage } from './use-internal-usage';

// Seção "Consumo" do drill-in de um CLIENTE (`/settings/tenant/:id`): os 6 meses
// mais recentes de consumo real dele — tokens e custo do ledger de uso de LLM,
// personas e entrevistas criadas. Mesmo shape da rota interna, por isso o mesmo
// mapeamento camelCase → snake_case.
const usageHistoryPath = (tenantId: string) =>
  `/app/admin/customers/${encodeURIComponent(tenantId)}/usage-history`;

interface CustomerUsageHistoryResponse {
  items: Parameters<typeof mapInternalUsage>[0][];
}

export function useCustomerUsageHistory(tenantId: string): { useData(): MockResourceState<UsageRow[]> } {
  const useData = () =>
    useFetch<UsageRow[], CustomerUsageHistoryResponse>(usageHistoryPath(tenantId), (res) =>
      res.items.map(mapInternalUsage),
    );

  return { useData };
}
