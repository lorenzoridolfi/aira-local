import { useCallback, useEffect, useState } from 'react';
import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { FailingJobGlobal } from '@/mocks/dashboard-mock-data';
import useFetch from '@/hooks/use-fetch';
import useFilteredFetch, { type PaginatedFetch } from '@/hooks/use-filtered-fetch';

// Feed "Erros de sistema" (tab=usage, mjv-admin). Consome o endpoint real
// `GET /app/admin/system-errors` paginado e devolve o mesmo shape canônico
// `{ data, loading, error }` que o feed/drawer já esperam.
//
// O backend responde em camelCase (convenção Nest); a UI consome `FailingJobGlobal`
// em snake_case — o mapeamento acontece na borda (mapSystemError), mesmo padrão de
// mapAuditEvent em use-global-audit.ts / customerDtoToTenant em use-tenants.ts.

const SYSTEM_ERRORS_PATH = '/app/admin/system-errors';

/** Página grande o suficiente p/ o drawer exibir tudo sem "carregar mais" (UI
 *  de paginação incremental fica como follow-up). A preview passa limit=3. */
const DEFAULT_LIMIT = 100;

interface SystemErrorApi {
  id: string;
  tenantId: string;
  tenantName: string;
  jobType: string;
  errorMessage: string;
  failedAt: string;
}

interface SystemErrorsResponse {
  data: SystemErrorApi[];
  total: number;
  page: number;
  limit: number;
}

/** Mapeia o item da API (camelCase) para o `FailingJobGlobal` da UI (snake_case). */
export function mapSystemError(e: SystemErrorApi): FailingJobGlobal {
  return {
    id: e.id,
    tenant_id: e.tenantId,
    tenant_name: e.tenantName,
    job_type: e.jobType,
    error_message: e.errorMessage,
    failed_at: e.failedAt,
  };
}

// `total` = total de erros no backend (não o tamanho da página). O preview pede
// `limit=3`, mas o badge do feed deve refletir o total real, não `data.length`.
export function useSystemErrors(
  limit: number = DEFAULT_LIMIT,
): { useData(): MockResourceState<FailingJobGlobal[]> & { total: number } } {
  const useData = () => {
    const { data, loading, error } = useFetch<
      { items: FailingJobGlobal[]; total: number },
      SystemErrorsResponse
    >(`${SYSTEM_ERRORS_PATH}?page=1&limit=${limit}`, (res) => ({
      items: res.data.map(mapSystemError),
      total: res.total,
    }));

    return { data: data?.items ?? null, total: data?.total ?? 0, loading, error };
  };

  return { useData };
}

/** Tamanho de página do modal "ver todos" do feed Erros de sistema (10 em 10, igual Pagamento). */
export const SYSTEM_ERRORS_PAGE_SIZE = 10;

/** @deprecated Use `PaginatedFetch<FailingJobGlobal>`. Mantido por compatibilidade. */
export type PaginatedSystemErrors = PaginatedFetch<FailingJobGlobal>;

// Versão paginada para o drawer "ver todos": gerencia a página e delega o fetch ao
// `useFilteredFetch` em modo incremental (`accumulate`). Busca a 1ª página ao abrir
// o modal (`resetKey: open` zera o acumulado) e anexa as próximas via `loadMore`.
// Separada de `useSystemErrors` (preview, página única) de propósito.
export function useSystemErrorsPaginated(
  open: boolean,
  pageSize: number = SYSTEM_ERRORS_PAGE_SIZE,
): PaginatedFetch<FailingJobGlobal> {
  const [page, setPage] = useState(1);
  // Reabrir o drawer (open false→true) recomeça da página 1.
  useEffect(() => {
    if (open) setPage(1);
  }, [open]);

  const { data, total, loading, error, hasMore } = useFilteredFetch(
    `${SYSTEM_ERRORS_PATH}?page=${page}&limit=${pageSize}`,
    mapSystemError,
    { enabled: open, accumulate: true, resetKey: open },
  );

  const loadMore = useCallback(() => {
    if (loading || !hasMore) return;
    setPage((p) => p + 1);
  }, [loading, hasMore]);

  return { items: data, total, loading, error, hasMore, loadMore };
}
