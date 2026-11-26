import { Avatar, AvatarFallback } from '@aira/ui/components/avatar';
import { FeedCard } from "@aira/ui/components/feed-card";
import { useOverdueInvoices } from '@/features/admin/hooks/use-overdue-invoices';
import { toneText } from '@/lib/tone-class';
import { FEED_LABELS } from './feed-labels';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

function initials(name: string): string {
  return name.split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();
}

interface BillingFeedProps {
  onSeeAll: () => void;
}

export function BillingFeed({ onSeeAll }: BillingFeedProps) {
  const { data, total } = useOverdueInvoices(3).useData();
  const items = (data ?? []).map((inv) => (
    <div key={inv.id} className="flex items-start gap-2">
      <Avatar className="size-5 shrink-0">
        <AvatarFallback className="text-[8px] bg-muted-foreground/30 text-foreground">
          {initials(inv.tenant_name)}
        </AvatarFallback>
      </Avatar>
      <div className="flex flex-col gap-0.5 min-w-0 flex-1 pt-0.5">
        <span className="text-xs text-foreground truncate">{inv.tenant_name}</span>
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {BRL.format(inv.amount_brl)} · {inv.days_overdue}d em atraso
        </span>
      </div>
    </div>
  ));
  // Badge reflete o total do backend (todas as faturas vencidas), não os 3 itens
  // do preview.
  const overdueCount = total;
  return (
    <FeedCard
      title={FEED_LABELS.cobranca.title}
      subtitle={
        data ? (
          <span className={toneText[overdueCount > 0 ? 'destructive' : 'success']}>
            {overdueCount}
          </span>
        ) : undefined
      }
      items={items}
      emptyLabel="Sem atrasos"
      onSeeAll={onSeeAll}
    />
  );
}
