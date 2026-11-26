import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { CustomerOverviewData } from '@/features/admin/types/customer-overview';
import useFetch from '@/hooks/use-fetch';

const OVERVIEW_PATH = (tenantId: string) =>
  `/app/admin/customers/${encodeURIComponent(tenantId)}/overview`;

export function useCustomerOverview(tenantId: string | undefined, version?: number): {
  useData(): MockResourceState<CustomerOverviewData>;
} {
  const url = tenantId ? OVERVIEW_PATH(tenantId) : null;

  const useData = () =>
    useFetch<CustomerOverviewData, CustomerOverviewData>(url, (res) => res, version);

  return { useData };
}
