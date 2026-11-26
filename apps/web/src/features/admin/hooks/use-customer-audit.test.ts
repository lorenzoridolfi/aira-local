import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useCustomerAuditEventsPaginated } from './use-customer-audit';
import { apiFetch } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

const apiFetchMock = vi.mocked(apiFetch);

function envelope(items: object[], total: number) {
  return { items, total, page: 1, limit: 10 };
}

const item1 = {
  id: 'e1',
  timestamp: '2026-06-01T10:00:00.000Z',
  event: 'member_invited',
  actor: 'Admin',
  severity: 'info' as const,
};

const item2 = {
  id: 'e2',
  timestamp: '2026-06-01T11:00:00.000Z',
  event: 'member_removed',
  actor: 'Admin',
  severity: 'warning' as const,
};

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('useCustomerAuditEventsPaginated', () => {
  it('não chama apiFetch quando open = false', async () => {
    const { result } = renderHook(() =>
      useCustomerAuditEventsPaginated('cust-123', false),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.items).toEqual([]);
    expect(result.current.total).toBe(0);
  });

  it('chama apiFetch com URL correta quando open muda para true', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([item1], 1));

    let open = false;
    const { rerender, result } = renderHook(() =>
      useCustomerAuditEventsPaginated('cust-456', open),
    );

    expect(apiFetchMock).not.toHaveBeenCalled();

    open = true;
    rerender();

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(String(apiFetchMock.mock.calls[0][0])).toBe(
      '/app/admin/customers/cust-456/audit-events?page=1&limit=10',
    );
    expect(result.current.items).toHaveLength(1);
    expect(result.current.items[0].id).toBe('e1');
    expect(result.current.error).toBeNull();
    expect(result.current.hasMore).toBe(false);
  });

  it('loadMore incrementa página e acumula itens', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([item1], 2));

    const { result } = renderHook(() =>
      useCustomerAuditEventsPaginated('cust-789', true),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.items).toHaveLength(1);
    expect(result.current.hasMore).toBe(true);

    apiFetchMock.mockResolvedValueOnce(envelope([item2], 2));

    act(() => {
      result.current.loadMore();
    });

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    expect(String(apiFetchMock.mock.calls[1][0])).toBe(
      '/app/admin/customers/cust-789/audit-events?page=2&limit=10',
    );
    expect(result.current.items).toHaveLength(2);
    expect(result.current.items[0].id).toBe('e1');
    expect(result.current.items[1].id).toBe('e2');
    expect(result.current.hasMore).toBe(false);
  });
});
