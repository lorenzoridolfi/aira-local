import { Info } from 'lucide-react';
import { FeedCard } from "@aira/ui/components/feed-card";
import { useGlobalAuditEvents } from '@/features/admin/hooks/use-global-audit';
import { actionLabel } from '@/mocks/global-audit-mock-data';
import { FEED_LABELS } from './feed-labels';

function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.floor(ms / 60_000);
  if (min < 60) return `há ${min}min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return `há ${d}d`;
}

interface AuditFeedProps {
  onSeeAll: () => void;
}

export function AuditFeed({ onSeeAll }: AuditFeedProps) {
  const { data } = useGlobalAuditEvents(3).useData();
  const items = (data ?? []).map((e) => (
    <div key={e.id} className="flex items-start gap-2 min-w-0">
      <Info className="size-4 shrink-0 mt-0.5 text-muted-foreground" />
      <div className="flex flex-col gap-0.5 min-w-0 flex-1">
        <span className="text-xs text-foreground truncate">{e.actor}</span>
        <span className="text-[10px] font-mono text-muted-foreground truncate">
          {actionLabel(e.action)}
          {e.tenant_name && <> · {e.tenant_name}</>}
          {' · '}{timeAgo(e.created_at)}
        </span>
      </div>
    </div>
  ));
  return (
    <FeedCard
      title={FEED_LABELS.auditoria.title}
      items={items}
      onSeeAll={onSeeAll}
    />
  );
}
