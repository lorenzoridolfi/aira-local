import { useMemo } from 'react';
import { useMockResource, type MockResourceState } from '@/hooks/use-mock-resource';
import { useTenant } from '@/providers/TenantProvider';
import { loadPlansServicesFromStorage } from '@/features/settings/lib/plans-services-storage';
import { MOCK_TENANTS_USAGE } from '@/mocks/tenants-usage-mock-data';
import { MOCK_INVOICES } from '@/mocks/tenant-detail-mock-data';
import type { TenantBillingSnapshot } from '../types/tenant-billing';

export function useTenantBilling(): MockResourceState<TenantBillingSnapshot | null> {
  const { currentTenantId: tenantId } = useTenant();

  const snapshot = useMemo<TenantBillingSnapshot | null>(() => {
    if (!tenantId) return null;
    const row = MOCK_TENANTS_USAGE.find((r) => r.tenant_id === tenantId);
    if (!row) return null;

    const { plans, billing } = loadPlansServicesFromStorage();
    // Durante trial, o plano vigente é o trialPlanId.
    const effectivePlanId = row.status === 'trial' ? billing.trialPlanId : row.plan_id;
    const plan = plans.find((p) => p.id === effectivePlanId) ?? plans[0];

    const invoices = [...MOCK_INVOICES].sort((a, b) =>
      b.due_date.localeCompare(a.due_date),
    );
    const overdueInvoices = invoices.filter((i) => i.status === 'atrasada');

    return {
      plan,
      nextRenewalAt: row.next_renewal_at,
      status: row.status,
      pausedReason: row.paused_reason,
      invoices,
      overdueInvoices,
    };
  }, [tenantId]);

  return useMockResource(snapshot);
}
