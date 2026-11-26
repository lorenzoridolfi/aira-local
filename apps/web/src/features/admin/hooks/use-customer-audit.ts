import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuditEvent } from '@/mocks/tenant-detail-mock-data';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/providers/AuthProvider';
import type { PaginatedInternalAudit } from './use-internal-audit';

const PAGE_SIZE_DEFAULT = 10;

interface CustomerAuditEventApi {
  id: string;
  timestamp: string;
  event: string;
  actor: string;
  actorRole?: string;
  detail?: string;
  severity: 'info' | 'warning' | 'critical';
}

interface CustomerAuditResponse {
  items: CustomerAuditEventApi[];
  total: number;
  page: number;
  limit: number;
}

function mapCustomerAuditEvent(e: CustomerAuditEventApi): AuditEvent {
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

export function useCustomerAuditEventsPaginated(
  customerId: string,
  open: boolean,
  pageSize: number = PAGE_SIZE_DEFAULT,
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
      apiFetch<CustomerAuditResponse>(
        `/app/admin/customers/${customerId}/audit-events?page=${page}&limit=${pageSize}`,
        { token: accessToken },
      )
        .then((res) => {
          if (reqId !== reqIdRef.current) return;
          const mapped = res.items.map(mapCustomerAuditEvent);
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
    [accessToken, customerId, pageSize],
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
