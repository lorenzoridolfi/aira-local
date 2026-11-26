// Histórico de faturas via ItemList do DS. Download de PDF é placeholder
// até backend gerar — quando vier, trocar o handler.

import { useState } from 'react';
import { Download } from 'lucide-react';
import { Badge } from '@aira/ui/components/badge';
import { Button } from '@aira/ui/components/button';
import { ItemList, ItemRow, ItemRowDetail } from '@aira/ui/components/item-list';
import { Empty, EmptyTitle, EmptyDescription } from '@aira/ui/components/empty';
import { COPY } from '@/lib/ui/copy';
import type { InvoiceRow } from '@/mocks/tenant-detail-mock-data';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const DATE_FMT = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });

function statusBadge(status: InvoiceRow['status']): { label: string; variant: 'success' | 'warning' | 'error' } {
  if (status === 'paga') return { label: 'Paga', variant: 'success' };
  if (status === 'atrasada') return { label: 'Atrasada', variant: 'error' };
  return { label: 'Pendente', variant: 'warning' };
}

interface Props {
  invoices: InvoiceRow[];
}

export function InvoicesList({ invoices }: Props) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  if (invoices.length === 0) {
    return (
      <Empty variant="compact" className="rounded-lg border border-dashed border-border">
        <EmptyTitle>{COPY.empty.noInvoices.title}</EmptyTitle>
        <EmptyDescription>{COPY.empty.noInvoices.body}</EmptyDescription>
      </Empty>
    );
  }

  const handleDownload = (inv: InvoiceRow) => {
    // @mock — placeholder até backend gerar PDF.
    setDownloadingId(inv.id);
    setTimeout(() => setDownloadingId(null), 800);
  };

  return (
    <ItemList type="multiple">
      {invoices.map((inv) => {
        const badge = statusBadge(inv.status);
        return (
          <ItemRow
            key={inv.id}
            value={inv.id}
            title={inv.period}
            meta={
              <span className="flex items-center gap-2">
                <span className="tabular-nums">{BRL.format(inv.amount_brl)}</span>
                <Badge variant={badge.variant}>{badge.label}</Badge>
              </span>
            }
            subtitle={`Vencimento: ${DATE_FMT.format(new Date(inv.due_date))} · ${inv.id}`}
          >
            <ItemRowDetail>
              <div className="flex items-center justify-between gap-3 py-2">
                <div className="text-xs text-muted-foreground">
                  Vencimento: {DATE_FMT.format(new Date(inv.due_date))} · Status: {badge.label}
                </div>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => handleDownload(inv)}
                  isLoading={downloadingId === inv.id}
                  className="gap-1.5"
                >
                  <Download className="size-3.5" />
                  Baixar PDF
                </Button>
              </div>
            </ItemRowDetail>
          </ItemRow>
        );
      })}
    </ItemList>
  );
}
