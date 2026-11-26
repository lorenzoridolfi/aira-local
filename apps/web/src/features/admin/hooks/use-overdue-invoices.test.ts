import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { mapOverdueInvoice, useOverdueInvoices } from './use-overdue-invoices';
import { apiFetch } from '@/lib/api';

// Mocka a API e o AuthProvider — mesmo padrão de use-fetch.test.ts (o preview
// agora delega a useFetch, que lê o token do AuthProvider e chama apiFetch).
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

const apiFetchMock = vi.mocked(apiFetch);

describe('mapOverdueInvoice', () => {
  it('mapeia camelCase (API) para snake_case (OverdueInvoiceGlobal)', () => {
    const mapped = mapOverdueInvoice({
      id: 'INV-2026-04-ML',
      tenantId: 'tenant-mundo-livre',
      tenantName: 'Mundo Livre',
      amountBrl: 1200,
      dueDate: '2026-04-15',
      daysOverdue: 14,
    });

    expect(mapped).toEqual({
      id: 'INV-2026-04-ML',
      tenant_id: 'tenant-mundo-livre',
      tenant_name: 'Mundo Livre',
      amount_brl: 1200,
      due_date: '2026-04-15',
      days_overdue: 14,
    });
  });
});

describe('useOverdueInvoices (preview)', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('mapeia os itens e expõe o total do envelope da API', async () => {
    apiFetchMock.mockResolvedValueOnce({
      data: [
        {
          id: 'INV-2026-04-ML',
          tenantId: 'tenant-mundo-livre',
          tenantName: 'Mundo Livre',
          amountBrl: 1200,
          dueDate: '2026-04-15',
          daysOverdue: 14,
        },
      ],
      total: 14,
      page: 1,
      limit: 3,
    });

    const { result } = renderHook(() => useOverdueInvoices(3).useData());

    await waitFor(() => expect(result.current.loading).toBe(false));

    // `total` reflete o total real do backend, não o tamanho da página.
    expect(result.current.total).toBe(14);
    expect(result.current.data).toEqual([
      {
        id: 'INV-2026-04-ML',
        tenant_id: 'tenant-mundo-livre',
        tenant_name: 'Mundo Livre',
        amount_brl: 1200,
        due_date: '2026-04-15',
        days_overdue: 14,
      },
    ]);
    expect(result.current.error).toBeNull();
    // limit propagado para a URL paginada.
    expect(String(apiFetchMock.mock.calls[0][0])).toBe(
      '/app/admin/overdue-invoices?page=1&limit=3',
    );
  });
});
