import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchGrupoStreamTicket } from './persona-grupos-ticket';
import { apiFetch } from '@/lib/api';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

const apiFetchMock = vi.mocked(apiFetch);

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('fetchGrupoStreamTicket', () => {
  it('chama apiFetch com path, method, token e body corretos', async () => {
    apiFetchMock.mockResolvedValueOnce({ ticket: 'abc', expires_in: 45 });

    await fetchGrupoStreamTicket('tab-123', 'token-abc');

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = apiFetchMock.mock.calls[0];
    expect(String(path)).toBe('/personas/grupos/stream/ticket');
    expect(init).toMatchObject({ method: 'POST', token: 'token-abc' });
    expect(JSON.parse(init?.body as string)).toEqual({ tab_id: 'tab-123' });
  });

  it('retorna o valor resolvido por apiFetch', async () => {
    apiFetchMock.mockResolvedValueOnce({ ticket: 'abc', expires_in: 45 });

    const result = await fetchGrupoStreamTicket('tab-123', 'token-abc');

    expect(result).toEqual({ ticket: 'abc', expires_in: 45 });
  });

  // MTFG-06: com cliente selecionado, o ticket precisa nascer no cliente certo —
  // senão o EventSource aberto com ele pertence ao customer default do usuário.
  it('envia x-customer-id quando há headers de cliente', async () => {
    apiFetchMock.mockResolvedValueOnce({ ticket: 'abc', expires_in: 45 });

    await fetchGrupoStreamTicket('tab-123', 'token-abc', { 'x-customer-id': 'cliente-1' });

    const [, init] = apiFetchMock.mock.calls[0];
    expect(init?.headers).toEqual({ 'x-customer-id': 'cliente-1' });
  });

  // ⚠ `x-customer-id: ""` faria o backend resolver o customer DEFAULT — sem
  // cliente o header tem de estar AUSENTE, não vazio.
  it('não envia x-customer-id quando não há headers de cliente', async () => {
    apiFetchMock.mockResolvedValueOnce({ ticket: 'abc', expires_in: 45 });

    await fetchGrupoStreamTicket('tab-123', 'token-abc');

    const [, init] = apiFetchMock.mock.calls[0];
    expect((init?.headers as Record<string, string>)?.['x-customer-id']).toBeUndefined();
  });

  it('propaga erro quando apiFetch rejeita', async () => {
    const error = new Error('network error');
    apiFetchMock.mockRejectedValueOnce(error);

    await expect(fetchGrupoStreamTicket('tab-123', 'token-abc')).rejects.toThrow('network error');
  });
});
