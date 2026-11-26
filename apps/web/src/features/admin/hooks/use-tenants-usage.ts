import { useMemo } from 'react';
import { toast } from 'sonner';
import type { TenantUsageListRow } from '@/features/admin/types/tenant-usage';
import { useIsMjvAdmin } from '@/providers/AuthProvider';
import useFilteredFetch from '@/hooks/use-filtered-fetch';

// Hook de monitoramento global (mjv-admin) sobre `GET /app/admin/customers/usage`.
// Delega o fetch ao primitivo `useFilteredFetch` em modo page-replace (default) —
// o mesmo primitivo que os drawers `*Paginated` usam em modo `accumulate`.

// Filtros/ordenação/paginação são server-side: o endpoint
// `GET /app/admin/customers/usage` já devolve a página filtrada e ordenada.
export type UsageStatusFilter = 'ativo' | 'trial' | 'pausado';
export type UsageSortKey = 'health_score' | 'ai_cost_brl' | 'margin_brl';
export type UsageSortDir = 'asc' | 'desc';

export interface UseTenantsUsageParams {
  page?: number;
  limit?: number;
  /** 'all' / undefined → omitido na querystring. */
  status?: UsageStatusFilter | 'all';
  /** Vazio → omitido. */
  search?: string;
  sort?: UsageSortKey;
  /** Default no backend é 'desc'. */
  dir?: UsageSortDir;
  /** false → omitido. */
  onlyIssues?: boolean;
}

export interface TenantsUsageState {
  data: TenantUsageListRow[];
  total: number;
  loading: boolean;
  error: string | null;
}

function buildUsageQuery(params: UseTenantsUsageParams): string {
  const { page = 1, limit = 10, status, search, sort, dir, onlyIssues } = params;
  const qs = new URLSearchParams();
  qs.set('page', String(page));
  qs.set('limit', String(limit));
  if (status && status !== 'all') qs.set('status', status);
  if (search && search.trim() !== '') qs.set('search', search.trim());
  if (sort) {
    qs.set('sort', sort);
    qs.set('dir', dir ?? 'desc');
  }
  if (onlyIssues) qs.set('onlyIssues', 'true');
  return qs.toString();
}

export function useTenantsUsage(
  params: UseTenantsUsageParams = {},
): { useData(): TenantsUsageState } {
  const useData = () => {
    // O endpoint é exclusivo de mjv-admin. Só dispara o fetch quando a tela de
    // monitoramento está aberta (este hook só é montado pela UsoGlobalView, que
    // o SettingsView renderiza apenas na tab `usage`) E o usuário é mjv-admin —
    // evita requisição inútil/403 e flash de loading para outros perfis.
    const isMjvAdmin = useIsMjvAdmin();

    const query = useMemo(() => buildUsageQuery(params), [
      params.page,
      params.limit,
      params.status,
      params.search,
      params.sort,
      params.dir,
      params.onlyIssues,
    ]);

    // Resposta já vem no shape canônico da UI (TenantUsageListRow) → mapItem identidade.
    return useFilteredFetch<TenantUsageListRow, TenantUsageListRow>(
      `/app/admin/customers/usage?${query}`,
      (row) => row,
      {
        enabled: isMjvAdmin,
        onError: () =>
          toast.error('Não foi possível carregar o uso global', {
            description: 'Tente recarregar a página.',
          }),
      },
    );
  };

  return { useData };
}
