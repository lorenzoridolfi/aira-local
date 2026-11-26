import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import useFilteredFetch from './use-filtered-fetch';
import { apiFetch } from '@/lib/api';

// Mocka a API: inspeciona a URL e controla a resposta paginada.
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

// Token mutável: começa null e é preenchido para simular o AuthProvider chegando tarde.
let token: string | null = null;
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: token }),
}));

const apiFetchMock = vi.mocked(apiFetch);

function envelope(data: Array<{ id: string }>, total: number) {
  return { data, total, page: 1, limit: 10 };
}

const identity = <T,>(row: T) => row;

beforeEach(() => {
  token = 'fake-token';
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue(envelope([{ id: 'a' }], 1));
});

describe('useFilteredFetch', () => {
  it('mapeia data + expõe total do envelope', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'a' }, { id: 'b' }], 27));

    const { result } = renderHook(() => useFilteredFetch('/x?page=1', identity));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(result.current.total).toBe(27);
    expect(result.current.error).toBeNull();
    expect(String(apiFetchMock.mock.calls[0][0])).toBe('/x?page=1');
  });

  it('não chama apiFetch quando enabled=false; estado fica vazio sem loading', async () => {
    const { result } = renderHook(() =>
      useFilteredFetch('/x', identity, { enabled: false }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(result.current.data).toEqual([]);
    expect(result.current.total).toBe(0);
  });

  it('não chama apiFetch enquanto accessToken é null', async () => {
    token = null;
    const { result } = renderHook(() => useFilteredFetch('/x', identity));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it('faz refetch quando a url muda (page-replace)', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'p1' }], 2));
    let url = '/list?page=1';
    const { rerender, result } = renderHook(() => useFilteredFetch(url, identity));

    await waitFor(() => expect(result.current.data).toEqual([{ id: 'p1' }]));

    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'p2' }], 2));
    url = '/list?page=2';
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    // Substitui (não acumula): só os itens da página nova.
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'p2' }]));
    expect(String(apiFetchMock.mock.calls[1][0])).toBe('/list?page=2');
  });

  it('seta error e chama onError quando apiFetch rejeita', async () => {
    apiFetchMock.mockRejectedValueOnce(new Error('boom'));
    const onError = vi.fn();

    const { result } = renderHook(() => useFilteredFetch('/x', identity, { onError }));

    await waitFor(() => expect(result.current.error).toBe('boom'));
    expect(result.current.loading).toBe(false);
    expect(onError).toHaveBeenCalledWith('boom');
  });

  it('accumulate: anexa cada nova página e hasMore reflete o total', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'a' }], 3));
    let url = '/list?page=1';
    const { rerender, result } = renderHook(() =>
      useFilteredFetch(url, identity, { accumulate: true }),
    );

    await waitFor(() => expect(result.current.data).toEqual([{ id: 'a' }]));
    expect(result.current.hasMore).toBe(true); // 1 < 3

    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'b' }], 3));
    url = '/list?page=2';
    rerender();

    // Anexa (não substitui).
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'a' }, { id: 'b' }]));
  });

  it('repassa headers ao apiFetch', async () => {
    const { result } = renderHook(() =>
      useFilteredFetch('/x', identity, { headers: { 'x-customer-id': 'c1' } }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock.mock.calls[0][1]).toMatchObject({
      headers: { 'x-customer-id': 'c1' },
    });
  });

  it('refaz a busca quando o valor do header muda, com a mesma url', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'a' }], 1));
    let customerId = 'c1';
    const { rerender, result } = renderHook(() =>
      // Objeto literal: referência nova a cada render, valor mudando só aqui.
      useFilteredFetch('/list', identity, { headers: { 'x-customer-id': customerId } }),
    );

    await waitFor(() => expect(result.current.data).toEqual([{ id: 'a' }]));

    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'b' }], 1));
    customerId = 'c2';
    rerender();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(apiFetchMock.mock.calls[1][1]).toMatchObject({
      headers: { 'x-customer-id': 'c2' },
    });
    // A resposta do cliente anterior não sobrevive à troca.
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'b' }]));
  });

  it('objeto de header novo mas equivalente NÃO refaz a busca (chave estável)', async () => {
    let headers: Record<string, string> = { 'x-customer-id': 'c1', 'x-origem': 'web' };
    const { result, rerender } = renderHook(() =>
      useFilteredFetch('/list', identity, { headers }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(apiFetchMock).toHaveBeenCalledTimes(1);

    // Mesmo conteúdo, ordem de chaves diferente e referência nova: a chave
    // ordenada torna as duas requisições idênticas — nenhum fetch a mais.
    headers = { 'x-origem': 'web', 'x-customer-id': 'c1' };
    rerender();
    rerender();

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });

  it('resetKey muda → zera o acumulado e a próxima resposta substitui', async () => {
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'a' }], 3));
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'b' }], 3));
    let url = '/list?page=1';
    let key = 'open-1';
    const { rerender, result } = renderHook(() =>
      useFilteredFetch(url, identity, { accumulate: true, resetKey: key }),
    );

    // Acumula 2 páginas → [a, b].
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'a' }]));
    url = '/list?page=2';
    rerender();
    await waitFor(() => expect(result.current.data).toEqual([{ id: 'a' }, { id: 'b' }]));

    // Novo resetKey + volta pra página 1 → substitui (não anexa ao acumulado).
    apiFetchMock.mockResolvedValueOnce(envelope([{ id: 'x' }], 1));
    key = 'open-2';
    url = '/list?page=1';
    rerender();

    await waitFor(() => expect(result.current.data).toEqual([{ id: 'x' }]));
  });
});
