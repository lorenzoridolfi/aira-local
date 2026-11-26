// Drawer de "ver tudo" para os 2 feeds da Visão geral. Clone escopado do
// FullListDrawer do MJV — propositalmente não generalizado (YAGNI).

import { Info } from 'lucide-react';
import { ItemList, ItemRow, ItemRowDetail } from '@aira/ui/components/item-list';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from '@/components/shared/responsive-modal';
import { actionLabel } from '@/mocks/global-audit-mock-data';
import {
  useTenantAuditEvents,
  useTenantFailingJobs,
} from '@/features/admin/hooks/use-tenant-overview';

const DATETIME = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Linha extra `metadata: …` do detalhe — some quando o evento não trouxe metadados. */
function metadataLine(metadata: unknown): string {
  return metadata ? `\nmetadata:   ${JSON.stringify(metadata)}` : '';
}

export type TenantDrawerKind = 'tenant-audit' | 'tenant-jobs' | null;

const LABELS: Record<Exclude<TenantDrawerKind, null>, { title: string; description: string }> = {
  'tenant-audit': {
    title: 'Atividades recentes',
    description: 'Ações sensíveis registradas no seu cliente',
  },
  'tenant-jobs': {
    title: 'Erros recentes',
    description: 'Falhas de processamento que afetaram seu cliente',
  },
};

interface Props {
  kind: TenantDrawerKind;
  onClose: () => void;
}

export function TenantOverviewDrawer({ kind, onClose }: Props) {
  const open = kind !== null;
  return (
    <ResponsiveDialog open={open} onOpenChange={(v) => !v && onClose()}>
      <ResponsiveDialogContent className="sm:max-w-[560px] max-h-[90vh] overflow-y-auto">
        {kind && (
          <>
            <ResponsiveDialogHeader>
              <ResponsiveDialogTitle>{LABELS[kind].title}</ResponsiveDialogTitle>
              <ResponsiveDialogDescription>{LABELS[kind].description}</ResponsiveDialogDescription>
            </ResponsiveDialogHeader>
            <div className="mt-2 px-4 sm:px-0">
              {kind === 'tenant-audit' && <AuditFullList />}
              {kind === 'tenant-jobs' && <JobsFullList />}
            </div>
          </>
        )}
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

function AuditFullList() {
  const { data } = useTenantAuditEvents();
  if (!data) return <div className="text-sm text-muted-foreground">Carregando…</div>;
  if (data.length === 0) {
    return <div className="text-sm text-muted-foreground py-4">Sem atividade recente.</div>;
  }
  return (
    <ItemList type="multiple">
      {data.map((e) => (
        <ItemRow
          key={e.id}
          value={e.id}
          icon={<Info />}
          title={e.actor}
          meta={DATETIME.format(new Date(e.created_at))}
          subtitle={actionLabel(e.action)}
        >
          <ItemRowDetail>
{`actor:      ${e.actor}
action:     ${e.action} (${actionLabel(e.action)})
created_at: ${DATETIME.format(new Date(e.created_at))}
event_id:   ${e.id}${metadataLine(e.metadata)}`}
          </ItemRowDetail>
        </ItemRow>
      ))}
    </ItemList>
  );
}

function JobsFullList() {
  const { data } = useTenantFailingJobs();
  if (!data) return <div className="text-sm text-muted-foreground">Carregando…</div>;
  if (data.length === 0) {
    return <div className="text-sm text-muted-foreground py-4">Sem falhas recentes.</div>;
  }
  return (
    <ItemList type="multiple">
      {data.map((j) => (
        <ItemRow
          key={j.id}
          value={j.id}
          title={j.job_type}
          meta={DATETIME.format(new Date(j.failed_at))}
          subtitle={j.error_message}
        >
          <ItemRowDetail>
{`job_id:    ${j.id}
job_type:  ${j.job_type}
failed_at: ${DATETIME.format(new Date(j.failed_at))}
mensagem:  ${j.error_message}`}
          </ItemRowDetail>
        </ItemRow>
      ))}
    </ItemList>
  );
}
