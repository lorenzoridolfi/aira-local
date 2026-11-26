// Card "Plano atual" — read-only. Mudanças de plano escalam via comercial
// (mailto). Sem self-service nessa iteração. O plano não tem ferramentas: elas
// moram no tenant (spec `ferramentas-so-no-tenant`, FT-06).

import { Button } from '@aira/ui/components/button';
import { Card } from '@aira/ui/components/card';
import type { TenantBillingSnapshot } from '@/features/admin/types/tenant-billing';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const DATE_FMT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' });

interface Props {
  snapshot: TenantBillingSnapshot;
}

export function CurrentPlanCard({ snapshot }: Props) {
  const { plan, nextRenewalAt } = snapshot;
  const mailtoSubject = encodeURIComponent(`Plano ${plan.title}`);
  const mailto = `mailto:comercial@mjv.com.br?subject=${mailtoSubject}`;

  return (
    <Card className="flex-col gap-4 rounded-lg p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex size-14 items-center justify-center rounded-md bg-muted text-xl font-semibold">
            {plan.title.charAt(0).toUpperCase()}
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-sm text-muted-foreground">Plano atual</span>
            <span className="text-lg font-semibold text-foreground">Plano {plan.title}</span>
          </div>
        </div>
        <Button asChild size="sm" variant="outline">
          <a href={mailto}>Falar com comercial</a>
        </Button>
      </div>

      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Mensal</span>
          <span className="font-medium tabular-nums">{BRL.format(plan.monthlyPrice)}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">Anual</span>
          <span className="font-medium tabular-nums">{BRL.format(plan.yearlyPrice)}</span>
        </div>
        {nextRenewalAt && (
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Próxima renovação</span>
            <span className="font-medium">{DATE_FMT.format(new Date(nextRenewalAt))}</span>
          </div>
        )}
      </div>
    </Card>
  );
}
