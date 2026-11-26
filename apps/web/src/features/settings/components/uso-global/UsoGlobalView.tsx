import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate } from 'react-router';
import { Button } from '@aira/ui/components/button';
import type { Plan } from '@/features/settings/lib/plans-services-storage';
import type { TenantStatus } from '@/features/tenants/types';
import { UsageFilters, type UsageFiltersValue } from './UsageFilters';
import { UsageTable } from './UsageTable';
import { BillingFeed } from './feeds/BillingFeed';
import { AuditFeed } from './feeds/AuditFeed';
import { SystemErrorsFeed } from './feeds/SystemErrorsFeed';
import { FullListDrawer, type DrawerKind } from './FullListDrawer';
import { useTenantsUsage, type UsageSortKey } from '@/features/admin/hooks/use-tenants-usage';

const PAGE_SIZE = 10;

const DEFAULT_FILTERS: UsageFiltersValue = {
  period: 'this_month',
  status: 'all',
  onlyIssues: false,
  search: '',
};

const VALID_STATUSES: TenantStatus[] = ['ativo', 'trial', 'pausado'];

function isValidDrawer(v: string | null): v is Exclude<DrawerKind, null> {
  return v === 'cobranca' || v === 'auditoria' || v === 'erros';
}

function isValidStatus(v: string | null): v is TenantStatus {
  return v !== null && (VALID_STATUSES as string[]).includes(v);
}

interface UsoGlobalViewProps {
  /** Planos atuais — alimenta a coluna "Plano" da UsageTable com títulos customizáveis. */
  plans: Plan[];
}

export function UsoGlobalView({ plans }: UsoGlobalViewProps) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get('status');
  const initialStatus = isValidStatus(statusParam) ? statusParam : 'all';
  const [filters, setFiltersState] = useState<UsageFiltersValue>({
    ...DEFAULT_FILTERS,
    status: initialStatus,
  });
  const [page, setPage] = useState(1);
  // Ordenação server-side. Default: maior custo de IA primeiro.
  const [sort, setSort] = useState<UsageSortKey>('ai_cost_brl');
  const [dir, setDir] = useState<'asc' | 'desc'>('desc');

  // Qualquer mudança de filtro reseta a paginação para a página 1.
  const setFilters = (next: UsageFiltersValue) => {
    setFiltersState(next);
    setPage(1);
  };

  const onSortChange = (key: UsageSortKey) => {
    if (key === sort) {
      setDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(key);
      setDir('desc');
    }
    setPage(1);
  };

  const { data: rows, total, loading } = useTenantsUsage({
    page,
    limit: PAGE_SIZE,
    status: filters.status,
    search: filters.search,
    onlyIssues: filters.onlyIssues,
    sort,
    dir,
  }).useData();

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // Sincroniza o filtro com mudanças do query param (deep-link Dashboard → Uso global).
  useEffect(() => {
    if (isValidStatus(statusParam)) {
      setFiltersState((prev) => (prev.status === statusParam ? prev : { ...prev, status: statusParam }));
      setPage(1);
    }
  }, [statusParam]);

  const drawerParam = searchParams.get('drawer');
  const drawer: DrawerKind = isValidDrawer(drawerParam) ? drawerParam : null;

  const openDrawer = (kind: Exclude<DrawerKind, null>) => {
    const next = new URLSearchParams(searchParams);
    next.set('drawer', kind);
    setSearchParams(next, { replace: false });
  };

  const closeDrawer = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('drawer');
    setSearchParams(next, { replace: false });
  };

  const onRowClick = (tenantId: string) => {
    navigate(`/settings/tenant/${tenantId}`);
  };

  // Tabela de uso: carregando, vazio ou a lista.
  const renderTabela = () => {
    if (loading) {
      return (
        <div className="text-sm text-muted-foreground">Carregando…</div>
      );
    }
    if (rows.length === 0) {
      return (
        <div className="border border-border rounded-lg px-4 py-8 text-center text-sm text-muted-foreground">
          Nenhum cliente encontrado.
        </div>
      );
    }
    return (
      <UsageTable
        rows={rows}
        plans={plans}
        onRowClick={onRowClick}
        sort={sort}
        dir={dir}
        onSortChange={onSortChange}
      />
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <UsageFilters value={filters} onChange={setFilters} />

      {renderTabela()}

      {!loading && rows.length > 0 && (
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground">
            Página {page} de {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            >
              Próxima
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <BillingFeed onSeeAll={() => openDrawer('cobranca')} />
        <AuditFeed onSeeAll={() => openDrawer('auditoria')} />
        <SystemErrorsFeed onSeeAll={() => openDrawer('erros')} />
      </div>

      <FullListDrawer kind={drawer} onClose={closeDrawer} />
    </div>
  );
}
