import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { PlansProvider, usePlansContext } from './PlansProvider';

// O provider usa accessToken do useAuth e useIsMJV pra gatekeeping de role;
// mockamos um token fixo e um usuário MJV (staff) que pode buscar o catálogo.
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
  useIsMJV: () => true,
}));

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <PlansProvider>{children}</PlansProvider>
);

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('PlansProvider — URL da lista de planos', () => {
  // Regression: a base já carrega o prefixo de roteamento (/api do CloudFront).
  // O path no código deve ser /app/... e NUNCA /api/app/..., senão o browser
  // emite /api/api/app/admin/plans e a requisição não casa com o gateway.
  it('faz GET em /app/admin/plans sem duplicar o prefixo /api', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse([]));
    globalThis.fetch = fetchMock;

    // O provider não busca no login (carregamento sob demanda): a tela que
    // precisa do catálogo chama ensureLoaded().
    const { result } = renderHook(() => usePlansContext(), { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
    act(() => { result.current.ensureLoaded(); });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('/app/admin/plans');
    expect(url).not.toContain('/api/app/admin/plans');
  });
});
