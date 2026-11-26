import { FeedCard } from "@aira/ui/components/feed-card";
import { useSystemErrors } from '@/features/admin/hooks/use-system-errors';
import { toneText } from '@/lib/tone-class';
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

interface SystemErrorsFeedProps {
  onSeeAll: () => void;
}

export function SystemErrorsFeed({ onSeeAll }: SystemErrorsFeedProps) {
  const { data, total } = useSystemErrors(3).useData();
  const jobs = data ?? [];
  // Badge reflete o total do backend (todos os erros), não os 3 itens do preview.
  const failingCount = total;

  // Preview read-only: clique abre o modal (FullListDrawer) onde a lista
  // completa expande item-a-item via <ItemList>. Sem chevron/avatar aqui —
  // apenas duas linhas escaneáveis (header + erro em mono).
  const items = jobs.map((j) => (
    <div key={j.id} className="flex flex-col gap-0.5 min-w-0">
      <span className="text-xs text-foreground truncate">
        {j.tenant_name} · {j.job_type} · {timeAgo(j.failed_at)}
      </span>
      <span className="text-[10px] font-mono text-muted-foreground truncate">
        {j.error_message}
      </span>
    </div>
  ));

  return (
    <FeedCard
      title={FEED_LABELS.erros.title}
      subtitle={
        data ? (
          <span className={toneText[failingCount > 0 ? 'destructive' : 'success']}>
            {failingCount}
          </span>
        ) : undefined
      }
      items={items}
      emptyLabel="Sem falhas"
      onSeeAll={onSeeAll}
    />
  );
}
