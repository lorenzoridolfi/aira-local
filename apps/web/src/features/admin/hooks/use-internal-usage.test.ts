import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { mapInternalUsage, useInternalUsage } from './use-internal-usage';
import { apiFetch } from '@/lib/api';

// Mocka a API e o AuthProvider — mesmo padrão de use-overdue-invoices.test.ts (o
// hook delega a useFetch, que lê o token do AuthProvider e chama apiFetch).
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

const apiFetchMock = vi.mocked(apiFetch);

describe('mapInternalUsage', () => {
  it('mapeia camelCase (API) para snake_case (UsageRow)', () => {
    const mapped = mapInternalUsage({
      month: 'abr/2026',
      tokens: 1_240_000,
      costBrl: 248,
      personas: 23,
      interviews: 12,
    });

    expect(mapped).toEqual({
      month: 'abr/2026',
      tokens: 1_240_000,
      cost_brl: 248,
      personas: 23,
      interviews: 12,
    });
  });
});

describe('useInternalUsage', () => {
  beforeEach(() => {
    apiFetchMock.mockReset();
  });

  it('busca o endpoint correto e mapeia os itens do envelope', async () => {
    apiFetchMock.mockResolvedValueOnce({
      items: [
        { month: 'abr/2026', tokens: 1_240_000, costBrl: 248, personas: 23, interviews: 12 },
        { month: 'mar/2026', tokens: 890_500, costBrl: 178.1, personas: 15, interviews: 8 },
      ],
    });

    const { result } = renderHook(() => useInternalUsage().useData());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBeNull();
    expect(result.current.data).toEqual([
      { month: 'abr/2026', tokens: 1_240_000, cost_brl: 248, personas: 23, interviews: 12 },
      { month: 'mar/2026', tokens: 890_500, cost_brl: 178.1, personas: 15, interviews: 8 },
    ]);
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/app/admin/internals/usage');
  });
});
