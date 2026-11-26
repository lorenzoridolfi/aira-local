import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import useFetch from './use-fetch';
import { apiFetch } from '@/lib/api';

// Mocka o módulo de API: queremos inspecionar a URL passada e controlar a resposta.
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

// Token mutável no escopo do mock: começa null e é "preenchido" no teste de
// token assíncrono (simulando o refresh do AuthProvider chegando depois do mount).
let token: string | null = null;
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: token }),
}));

const apiFetchMock = vi.mocked(apiFetch);

beforeEach(() => {
  token = 'fake-token';
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue({ a: 1 });
});

describe('useFetch', () => {
  it('não chama apiFetch enquanto accessToken é null; chama uma vez após o token chegar', async () => {
    token = null;
    const mapper = (res: { a: number }) => ({ b: res.a });

    const { result, rerender } = renderHook(() => useFetch('/x', mapper));

    // Token null: nenhum fetch e loading travado em true.
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeNull();

    // Token chega -> rerender dispara o effect (deps [url, accessToken]).
    token = 'fake-token';
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual({ b: 1 });
    expect(result.current.error).toBeNull();
  });

  it('faz refetch quando a url muda', async () => {
    const mapper = (res: { a: number }) => ({ b: res.a });

    let url = '/first';
    const { rerender } = renderHook(() => useFetch(url, mapper));

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/first');

    url = '/second';
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(String(apiFetchMock.mock.calls[1][0])).toBe('/second');
  });

  it('seta error quando apiFetch rejeita', async () => {
    apiFetchMock.mockRejectedValueOnce(new Error('boom'));
    const mapper = (res: { a: number }) => ({ b: res.a });

    const { result } = renderHook(() => useFetch('/x', mapper));

    await waitFor(() => expect(result.current.error).toBe('boom'));
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it('data reflete o resultado de mapperFn', async () => {
    apiFetchMock.mockResolvedValueOnce({ a: 1 });
    const mapper = (res: { a: number }) => ({ b: res.a });

    const { result } = renderHook(() => useFetch('/x', mapper));

    await waitFor(() => expect(result.current.data).toEqual({ b: 1 }));
  });
});
