import { useCallback, useEffect, useRef, useState } from 'react';
import type { MockResourceState } from '@/hooks/use-mock-resource';
import type { AuditEvent } from '@/mocks/tenant-detail-mock-data';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import useFetch from '@/hooks/use-fetch';

const INTERNAL_AUDIT_PATH = '/app/admin/internals/audit-events';

interface InternalAuditEventApi {
  id: string;
  timestamp: string;
  event: string;
  actor: string;
  actorRole?: string;
  detail?: string;
  severity: 'info' | 'warning' | 'critical';
}

interface InternalAuditResponse {
  items: InternalAuditEventApi[];
  total: number;
  page: number;
  limit: number;
}

function mapInternalAuditEvent(e: InternalAuditEventApi): AuditEvent {
  return {
    id: e.id,
    timestamp: e.timestamp,
    event: e.event,
    actor: e.actor,
    actorRole: e.actorRole,
    detail: e.detail,
    severity: e.severity,
  };
}

// Hook simples (página única) — mantido para compatibilidade com outros consumidores.
export function useInternalAudit(): { useData(): MockResourceState<AuditEvent[]> } {
  const useData = () =>
    useFetch<AuditEvent[], InternalAuditResponse>(
      `${INTERNAL_AUDIT_PATH}?page=1&limit=10`,
      (res) => res.items.map(mapInternalAuditEvent),
    );

  return { useData };
}

export const INTERNAL_AUDIT_PAGE_SIZE = 10;

export interface PaginatedInternalAudit {
  items: AuditEvent[];
  total: number;
  loading: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
}

// Hook paginado para o infinite scroll da seção Auditoria na tela Internos.
// Busca a 1ª página quando `open` muda de false→true (ou no mount com open=true).
// `loadMore` acumula as páginas seguintes.
export function useInternalAuditPaginated(
  open: boolean,
  pageSize: number = INTERNAL_AUDIT_PAGE_SIZE,
): PaginatedInternalAudit {
  const { accessToken } = useAuth();
  const [items, setItems] = useState<AuditEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pageRef = useRef(0);
  const reqIdRef = useRef(0);

  const fetchPage = useCallback(
    (page: number) => {
      if (!accessToken) return;
      const reqId = ++reqIdRef.current;
      setLoading(true);
      setError(null);
      apiFetch<InternalAuditResponse>(
        `${INTERNAL_AUDIT_PATH}?page=${page}&limit=${pageSize}`,
        { token: accessToken },
      )
        .then((res) => {
          if (reqId !== reqIdRef.current) return;
          const mapped = res.items.map(mapInternalAuditEvent);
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
