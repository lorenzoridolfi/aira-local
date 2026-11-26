// Snapshot de cobrança visível pro customer-admin.

import type { Plan } from '@/features/settings/lib/plans-services-storage';
import type { TenantStatus, TenantPausedReason } from '@/features/tenants/types';
import type { InvoiceRow } from '@/mocks/tenant-detail-mock-data';

export interface TenantBillingSnapshot {
  plan: Plan;
  nextRenewalAt: string | null;
  status: TenantStatus;
  pausedReason?: TenantPausedReason;
  invoices: InvoiceRow[];
  overdueInvoices: InvoiceRow[];
}
