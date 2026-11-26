import { useCallback, useEffect, useRef, useState } from 'react';
import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { OverdueInvoiceGlobal } from '@/mocks/dashboard-mock-data';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import useFetch from '@/hooks/use-fetch';

// Feed "Pagamento" (faturas vencidas) (tab=usage, mjv-admin). Consome o endpoint
// real `GET /app/admin/overdue-invoices` paginado e devolve o mesmo shape canônico
// `{ data, loading, error }` que o feed/drawer já esperam.
//
// O backend responde em camelCase (convenção Nest); a UI consome `OverdueInvoiceGlobal`
// em snake_case — o mapeamento acontece na borda (mapOverdueInvoice), mesmo padrão de
// mapSystemError em use-system-errors.ts / mapAuditEvent em use-global-audit.ts.

const OVERDUE_INVOICES_PATH = '/app/admin/overdue-invoices';

/** Página grande o suficiente p/ o drawer exibir tudo sem "carregar mais" (UI
 *  de paginação incremental fica como follow-up). A preview passa limit=3. */
const DEFAULT_LIMIT = 100;

interface OverdueInvoiceApi {
  id: string;
  tenantId: string;
  tenantName: string;
  amountBrl: number;
  dueDate: string;
  daysOverdue: number;
}

interface OverdueInvoicesResponse {
  data: OverdueInvoiceApi[];
  total: number;
  page: number;
  limit: number;
}

/** Mapeia o item da API (camelCase) para o `OverdueInvoiceGlobal` da UI (snake_case). */
export function mapOverdueInvoice(e: OverdueInvoiceApi): OverdueInvoiceGlobal {
  return {
    id: e.id,
    tenant_id: e.tenantId,
    tenant_name: e.tenantName,
    amount_brl: e.amountBrl,
    due_date: e.dueDate,
    days_overdue: e.daysOverdue,
  };
}

// `total` = total de faturas vencidas no backend (não o tamanho da página). O
// preview pede `limit=3`, mas o badge do feed deve refletir o total real (14),
// não `data.length`.
export function useOverdueInvoices(
  limit: number = DEFAULT_LIMIT,
): { useData(): MockResourceState<OverdueInvoiceGlobal[]> & { total: number } } {
  const useData = () => {
    const { data, loading, error } = useFetch<
      { items: OverdueInvoiceGlobal[]; total: number },
      OverdueInvoicesResponse
    >(`${OVERDUE_INVOICES_PATH}?page=1&limit=${limit}`, (res) => ({
      items: res.data.map(mapOverdueInvoice),
      total: res.total,
    }));

    return { data: data?.items ?? null, total: data?.total ?? 0, loading, error };
  };

  return { useData };
}

/** Tamanho de página do modal "ver todos" do feed Pagamento (pedido: 10 em 10). */
export const OVERDUE_INVOICES_PAGE_SIZE = 10;

export interface PaginatedOverdueInvoices {
  items: OverdueInvoiceGlobal[];
  total: number;
  /** true durante o fetch da 1ª página OU de "carregar mais". */
  loading: boolean;
  error: string | null;
  /** Ainda há páginas a carregar (`items.length < total`). */
  hasMore: boolean;
  loadMore: () => void;
}

// Versão paginada para o drawer "ver todos": busca a 1ª página (10) sempre que
// o modal abre (`open` false->true, inclui o mount com open=true) e acumula as
// próximas via `loadMore`. Separada de `useOverdueInvoices` (preview, página
// única) de propósito — o feed e o drawer têm necessidades de paginação distintas.
export function useOverdueInvoicesPaginated(
  open: boolean,
  pageSize: number = OVERDUE_INVOICES_PAGE_SIZE,
): PaginatedOverdueInvoices {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<OverdueInvoiceGlobal[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pageRef = useRef(0);
  // Descarta respostas obsoletas (reabrir o modal ou loadMore concorrente).
  const reqIdRef = useRef(0);

  const fetchPage = useCallback(
    (page: number) => {
      if (!accessToken) return;
      const reqId = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      apiFetch<OverdueInvoicesResponse>(
        `${OVERDUE_INVOICES_PATH}?page=${page}&limit=${pageSize}`,
        { token: accessToken },
      )
        .then((res) => {
          if (reqId !== reqIdRef.current) return;
          const mapped = res.data.map(mapOverdueInvoice);
          setTotal(res.total);
          setItems((prev) => (page === 1 ? mapped : [...prev, ...mapped]));
          pageRef.current = page;
        })
        .catch((err) => {
          if (reqId !== reqIdRef.current) return;
          setError(err instanceof Error ? err.message : 'Erro desconhecido');
        })
        .finally(() => {
          if (reqId === reqIdRef.current) setLoading(false);
        });
    },
    [accessToken, pageSize],
  );

  // Abrir o modal => busca uma lista nova a partir da página 1.
  useEffect(() => {
    if (!open) return;
    setItems([]);
    setTotal(0);
    pageRef.current = 0;
    fetchPage(1);
  }, [open, fetchPage]);

  const loadMore = useCallback(() => {
    if (loading || items.length >= total) return;
    fetchPage(pageRef.current + 1);
  }, [loading, items.length, total, fetchPage]);

  return { items, total, loading, error, hasMore: items.length < total, loadMore };
}
