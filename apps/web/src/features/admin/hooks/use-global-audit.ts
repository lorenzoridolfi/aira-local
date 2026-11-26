import { useCallback, useEffect, useRef, useState } from 'react';
import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { GlobalAuditEvent, AuditAction } from '@/mocks/global-audit-mock-data';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import useFetch from '@/hooks/use-fetch';

// Feed "Atividades recentes" (tab=usage, mjv-admin). Consome o endpoint real
// `GET /app/admin/customers/.../audit-events` paginado e devolve o mesmo shape
// canônico `{ data, loading, error }` que o feed/drawer já esperam.
//
// O backend responde em camelCase (convenção Nest); a UI consome `GlobalAuditEvent`
// em snake_case — o mapeamento acontece na borda (mapAuditEvent), mesmo padrão de
// customerDtoToTenant em use-tenants.ts.

const AUDIT_EVENTS_PATH = '/app/admin/audit-events';

/** Página grande o suficiente p/ o drawer exibir tudo sem "carregar mais" (UI
 *  de paginação incremental fica como follow-up). A preview passa limit=3. */
const DEFAULT_LIMIT = 100;

interface AuditEventApi {
  id: string;
  actor: string;
  action: AuditAction;
  tenantId?: string;
  tenantName?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

interface AuditEventsResponse {
  data: AuditEventApi[];
  total: number;
  page: number;
  limit: number;
}

/** Mapeia o item da API (camelCase) para o `GlobalAuditEvent` da UI (snake_case). */
export function mapAuditEvent(e: AuditEventApi): GlobalAuditEvent {
  return {
    id: e.id,
    actor: e.actor,
    action: e.action,
    tenant_id: e.tenantId,
    tenant_name: e.tenantName,
    metadata: e.metadata,
    created_at: e.createdAt,
  };
}

// `total` = total de eventos no backend (não o tamanho da página). Exposto por
// simetria com os feeds irmãos; o preview pede `limit=3` mas o total real fica
// disponível caso o feed passe a exibir um badge de contagem.
export function useGlobalAuditEvents(
  limit: number = DEFAULT_LIMIT,
): { useData(): MockResourceState<GlobalAuditEvent[]> & { total: number } } {
  const useData = () => {
    const { data, loading, error } = useFetch<
      { items: GlobalAuditEvent[]; total: number },
      AuditEventsResponse
    >(`${AUDIT_EVENTS_PATH}?page=1&limit=${limit}`, (res) => ({
      items: res.data.map(mapAuditEvent),
      total: res.total,
    }));

    return { data: data?.items ?? null, total: data?.total ?? 0, loading, error };
  };

  return { useData };
}

/** Tamanho de página do modal "ver todos" do feed Atividades recentes (10 em 10, igual Pagamento). */
export const AUDIT_EVENTS_PAGE_SIZE = 10;

export interface PaginatedAuditEvents {
  items: GlobalAuditEvent[];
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
// próximas via `loadMore`. Separada de `useGlobalAuditEvents` (preview, página
// única) de propósito — espelha `useOverdueInvoicesPaginated` (feed Pagamento).
export function useGlobalAuditEventsPaginated(
  open: boolean,
  pageSize: number = AUDIT_EVENTS_PAGE_SIZE,
): PaginatedAuditEvents {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<GlobalAuditEvent[]>([]);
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
      apiFetch<AuditEventsResponse>(
        `${AUDIT_EVENTS_PATH}?page=${page}&limit=${pageSize}`,
        { token: accessToken },
      )
        .then((res) => {
          if (reqId !== reqIdRef.current) return;
          const mapped = res.data.map(mapAuditEvent);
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
