// Strip horizontal: nome do plano + status + próxima renovação.
// Versão tenant-side do TenantSnapshotHeader (sem MRR/custo/margem/health).

import { Badge } from '@aira/ui/components/badge';
import { SummaryStrip } from '@aira/ui/components/summary-strip';
import type { TenantOverview } from '@/features/admin/types/tenant-overview';
import { loadPlansServicesFromStorage } from '@/features/settings/lib/plans-services-storage';

const DATE_FMT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

function statusVariant(status: TenantOverview['status']): 'success' | 'warning' | 'error' {
  if (status === 'pausado') return 'error';
  if (status === 'trial') return 'warning';
  return 'success';
}

function statusLabel(status: TenantOverview['status']): string {
  if (status === 'ativo') return 'Ativo';
  if (status === 'trial') return 'Trial';
  return 'Pausado';
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const diffMs = new Date(iso).getTime() - Date.now();
  return Math.ceil(diffMs / 86_400_000);
}

function renewalLabel(nextRenewalAt: string | null, days: number | null): string | null {
  if (!nextRenewalAt || days === null) return null;
  if (days <= 0) return `Renovação venceu em ${DATE_FMT.format(new Date(nextRenewalAt))}`;
  if (days === 1) return 'Renova amanhã';
  return `Renova em ${days} dias`;
}

interface Props {
  overview: TenantOverview;
}

export function TenantSummaryHeader({ overview }: Props) {
  const { plans } = loadPlansServicesFromStorage();
  const plan = plans.find((p) => p.id === overview.plan_id);
  const planName = plan?.title ?? overview.plan_id.toUpperCase();
  const days = daysUntil(overview.next_renewal_at);
  const renewalText = renewalLabel(overview.next_renewal_at, days);

  return (
    <SummaryStrip
      title={`Plano ${planName}`}
      description={renewalText}
      trailing={<Badge variant={statusVariant(overview.status)}>{statusLabel(overview.status)}</Badge>}
    />
  );
}
