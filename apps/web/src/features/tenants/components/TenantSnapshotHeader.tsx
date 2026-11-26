import type { Tenant } from '@/features/tenants/types';
import { Card } from '@aira/ui/components/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '@aira/ui/components/tooltip';
import { UrgencyBanner } from '@/components/shared/UrgencyBanner';
import { KpiStrip, type Kpi } from '@/components/shared/KpiStrip';
import { MOCK_INVOICES } from '@/mocks/tenant-detail-mock-data';
import { MOCK_TENANTS_USAGE } from '@/mocks/tenants-usage-mock-data';

const BRL = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  maximumFractionDigits: 0,
});

interface SnapshotFigures {
  mrrBrl: number;
  aiCostBrl: number;
  marginBrl: number;
  healthScore: number;
}

const EMPTY_KPIS: Kpi[] = [
  { label: 'MRR', value: '—' },
  { label: 'Custo IA', value: '—' },
  { label: 'Margem', value: '—' },
  { label: 'Health', value: '—' },
];

function healthTone(score: number): Kpi['tone'] {
  if (score >= 80) return 'default';
  if (score >= 50) return 'warning';
  return 'destructive';
}

// Único lugar que monta a strip — override e linha de uso só diferem na origem
// dos números, então ambos passam por aqui já normalizados.
function figuresToKpis({ mrrBrl, aiCostBrl, marginBrl, healthScore }: SnapshotFigures): Kpi[] {
  const marginPct = mrrBrl === 0 ? 0 : (marginBrl / mrrBrl) * 100;
  return [
    { label: 'MRR', value: BRL.format(mrrBrl), hint: 'Receita mensal recorrente' },
    { label: 'Custo IA', value: BRL.format(aiCostBrl), hint: 'Gasto com modelos no mês' },
    {
      label: 'Margem',
      value: BRL.format(marginBrl),
      hint: `${marginPct.toFixed(0)}% do MRR`,
      tone: marginBrl < 0 ? 'destructive' : 'default',
    },
    {
      label: 'Health',
      value: String(healthScore),
      hint: 'Engajamento + uso + regularidade (0-100)',
      tone: healthTone(healthScore),
    },
  ];
}

function buildKpis(tenant: Tenant, overrideKpis?: SnapshotFigures): Kpi[] {
  if (overrideKpis) return figuresToKpis(overrideKpis);

  const usage = MOCK_TENANTS_USAGE.find((u) => u.tenant_id === tenant.id);
  if (!usage) return EMPTY_KPIS;

  return figuresToKpis({
    mrrBrl: usage.mrr_brl,
    aiCostBrl: usage.ai_cost_brl,
    marginBrl: usage.margin_brl,
    healthScore: usage.health_score,
  });
}

function buildUrgencyMessages(tenant: Tenant, overridePayment?: { status: string; nextRenewalAt: string | null }): string[] {
  const messages: string[] = [];
  if (overridePayment) {
    if (overridePayment.status === 'overdue' || overridePayment.status === 'card_declined') {
      messages.push('fatura em atraso');
    }
  } else {
    const overdueInvoices = MOCK_INVOICES.filter((i) => i.status === 'atrasada');
    if (overdueInvoices.length > 0) {
      const label = overdueInvoices.length === 1 ? 'fatura em atraso' : 'faturas em atraso';
      messages.push(`${overdueInvoices.length} ${label}`);
    }
  }
  if (tenant.status === 'pausado' && tenant.paused_reason === 'admin') {
    messages.push('cliente pausado manualmente');
  }
  return messages;
}

// Versão inline do KPI "Custo IA" — usada como `actions` do PageHeader
// pra pseudo-tenants tipo "MJV (interno)" onde só faz sentido um indicador
// operacional e ele cabe na mesma linha do título.
export function OperationalCostChip({ tenant }: { tenant: Tenant }) {
  const usage = MOCK_TENANTS_USAGE.find((u) => u.tenant_id === tenant.id);
  const value = usage ? BRL.format(usage.ai_cost_brl) : '—';
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Card className="flex-row items-center gap-2 rounded-md px-3 py-1.5 text-xs">
          <span className="text-muted-foreground">Custo IA</span>
          <span className="font-semibold tabular-nums text-foreground">{value}</span>
        </Card>
      </TooltipTrigger>
      <TooltipContent side="bottom">Gasto com modelos no mês</TooltipContent>
    </Tooltip>
  );
}

export function TenantSnapshotHeader({
  tenant,
  overrideKpis,
  overridePayment,
}: {
  tenant: Tenant;
  overrideKpis?: { mrrBrl: number; aiCostBrl: number; marginBrl: number; healthScore: number };
  overridePayment?: { status: 'ok' | 'pending' | 'overdue' | 'card_declined' | 'trial'; nextRenewalAt: string | null };
}) {
  return (
    <div className="flex flex-col gap-6">
      <KpiStrip kpis={buildKpis(tenant, overrideKpis)} />
      <UrgencyBanner messages={buildUrgencyMessages(tenant, overridePayment)} />
    </div>
  );
}
