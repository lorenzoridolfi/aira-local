import { Info } from 'lucide-react';
import { Avatar, AvatarFallback } from '@aira/ui/components/avatar';
import { ItemList, ItemRow, ItemRowDetail } from '@aira/ui/components/item-list';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from '@/components/shared/responsive-modal';
import { Button } from '@aira/ui/components/button';
import { useOverdueInvoicesPaginated } from '@/features/admin/hooks/use-overdue-invoices';
import { useSystemErrorsPaginated } from '@/features/admin/hooks/use-system-errors';
import { useGlobalAuditEventsPaginated } from '@/features/admin/hooks/use-global-audit';
import { actionLabel } from '@/mocks/global-audit-mock-data';
import { FEED_LABELS } from './feeds/feed-labels';

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const DATETIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

function initials(name: string): string {
  return name.split(/\s+/).map((p) => p[0] ?? '').slice(0, 2).join('').toUpperCase();
}

/** Sufixo ` (id)` do cliente no detalhe — some quando o evento veio sem tenant_id. */
function tenantIdSuffix(tenantId: string | null | undefined): string {
  return tenantId ? ` (${tenantId})` : '';
}

/** Linha extra `metadata: …` do detalhe — some quando o evento não trouxe metadados. */
function metadataLine(metadata: unknown): string {
  return metadata ? `\nmetadata:   ${JSON.stringify(metadata)}` : '';
}

export type DrawerKind = 'cobranca' | 'auditoria' | 'erros' | null;

interface FullListDrawerProps {
  kind: DrawerKind;
  onClose: () => void;
}

export function FullListDrawer({ kind, onClose }: FullListDrawerProps) {
  const open = kind !== null;

  return (
    <ResponsiveDialog open={open} onOpenChange={(v) => !v && onClose()}>
      <ResponsiveDialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
        {kind && (
          <>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>{FEED_LABELS[kind].title}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{FEED_LABELS[kind].description}</ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className="mt-2 px-4 sm:px-0">
              {kind === 'cobranca' && <BillingList />}
              {kind === 'auditoria' && <AuditList />}
              {kind === 'erros' && <SystemErrorsList />}
            </div>
          </>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

/** Rodapé "X de Y" + botão "Carregar mais" — padrão de paginação incremental
 *  compartilhado pelos três drawers (Pagamento, Atividades recentes, Erros). */
function LoadMoreFooter({
  shown,
  total,
  hasMore,
  loading,
  onLoadMore,
}: {
  shown: number;
  total: number;
  hasMore: boolean;
  loading: boolean;
  onLoadMore: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 pt-1">
      <span className="text-[10px] text-muted-foreground tabular-nums">
        {shown} de {total}
      </span>
      {hasMore && (
        <Button size="sm" variant="outline" onClick={onLoadMore} isLoading={loading}>
          Carregar mais
        </Button>
      )}
    </div>
  );
}

function ItemAvatar({ name }: { name: string }) {
  return (
    <Avatar className="size-7 shrink-0">
      <AvatarFallback className="text-[10px] bg-muted-foreground/30 text-foreground">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

function BillingList() {
  // `open` fixo em true: o BillingList só é montado quando o drawer 'cobranca'
  // abre (Radix desmonta o conteúdo ao fechar), então montar = abrir => o hook
  // busca a 1ª página (10) a cada abertura.
  const { items, total, loading, error, hasMore, loadMore } = useOverdueInvoicesPaginated(true);

  if (error) {
    return <div className="text-sm text-destructive">Não foi possível carregar as faturas.</div>;
  }
  if (loading && items.length === 0) {
    return <div className="text-sm text-muted-foreground">Carregando…</div>;
  }
  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col divide-y divide-border">
        {items.map((inv) => (
          <li key={inv.id} className="py-3 flex items-center gap-3">
            <ItemAvatar name={inv.tenant_name} />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-foreground truncate">{inv.tenant_name}</p>
              <p className="text-[10px] text-muted-foreground font-mono">{inv.id}</p>
            </div>
            <div className="text-right shrink-0">
              <p className="text-xs tabular-nums text-foreground">{BRL.format(inv.amount_brl)}</p>
              <p className="text-[10px] text-destructive">{inv.days_overdue}d em atraso</p>
            </div>
          </li>
        ))}
      </ul>
      <LoadMoreFooter
        shown={items.length}
        total={total}
        hasMore={hasMore}
        loading={loading}
        onLoadMore={loadMore}
      />
    </div>
  );
}

function AuditList() {
  // `open` fixo em true: mesma lógica do BillingList — o componente só monta
  // quando o drawer 'auditoria' abre, então montar = abrir => busca a 1ª página.
  const { items, total, loading, error, hasMore, loadMore } = useGlobalAuditEventsPaginated(true);

  if (error) {
    return <div className="text-sm text-destructive">Não foi possível carregar as atividades.</div>;
  }
  if (loading && items.length === 0) {
    return <div className="text-sm text-muted-foreground">Carregando…</div>;
  }
  return (
    <div className="flex flex-col gap-3">
      <ItemList type="multiple">
        {items.map((e) => (
          <ItemRow
            key={e.id}
            value={e.id}
            icon={<Info />}
            title={e.actor}
            meta={DATETIME.format(new Date(e.created_at))}
            subtitle={
              <>
                {actionLabel(e.action)}
                {e.tenant_name && <> · {e.tenant_name}</>}
              </>
            }
          >
            <ItemRowDetail>
{`actor:      ${e.actor}
action:     ${e.action} (${actionLabel(e.action)})
tenant:     ${e.tenant_name ?? '—'}${tenantIdSuffix(e.tenant_id)}
created_at: ${DATETIME.format(new Date(e.created_at))}
event_id:   ${e.id}${metadataLine(e.metadata)}`}
            </ItemRowDetail>
          </ItemRow>
        ))}
      </ItemList>
      <LoadMoreFooter
        shown={items.length}
        total={total}
        hasMore={hasMore}
        loading={loading}
        onLoadMore={loadMore}
      />
    </div>
  );
}

function SystemErrorsList() {
  // `open` fixo em true: mesma lógica do BillingList — o componente só monta
  // quando o drawer 'erros' abre, então montar = abrir => busca a 1ª página.
  const { items, total, loading, error, hasMore, loadMore } = useSystemErrorsPaginated(true);

  if (error) {
    return <div className="text-sm text-destructive">Não foi possível carregar os erros.</div>;
  }
  if (loading && items.length === 0) {
    return <div className="text-sm text-muted-foreground">Carregando…</div>;
  }
  return (
    <div className="flex flex-col gap-3">
      <ItemList type="multiple">
        {items.map((j) => (
          <ItemRow
            key={j.id}
            value={j.id}
            title={`${j.tenant_name} · ${j.job_type}`}
            meta={DATETIME.format(new Date(j.failed_at))}
            subtitle={j.error_message}
          >
            <ItemRowDetail>
{`job_id:    ${j.id}
tenant_id: ${j.tenant_id}
job_type:  ${j.job_type}
failed_at: ${DATETIME.format(new Date(j.failed_at))}
error:     ${j.error_message}`}
            </ItemRowDetail>
          </ItemRow>
        ))}
      </ItemList>
      <LoadMoreFooter
        shown={items.length}
        total={total}
        hasMore={hasMore}
        loading={loading}
        onLoadMore={loadMore}
      />
    </div>
  );
}
