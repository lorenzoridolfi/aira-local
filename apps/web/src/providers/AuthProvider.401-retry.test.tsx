import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from './AuthProvider';
import { apiFetch, ApiError } from '../lib/api';

// Teste de integração ponta-a-ponta (T4): prova que AuthProvider (T2) e
// apiFetch (T3) se encaixam de verdade através da ponte real em
// lib/auth-session.ts. NADA aqui é mockado além de global.fetch — os 3
// módulos (auth-session, api, AuthProvider) rodam com a implementação real.

// JWT fake (header.payload.signature) — mesmo helper de AuthProvider.refresh.test.tsx.
function fakeJwt(payload: Record<string, unknown> = {}): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = {
    sub: 'u1',
    email: 'a@b.com',
    name: 'Ada Lovelace',
    realm_access: { roles: ['mjv-member'] },
    ...payload,
  };
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(body)}.sig`;
}

// Igual ao helper de AuthProvider.refresh.test.tsx, MAS com `.text()` também
// implementado: o caminho de erro final de api.ts (`res.text()` ao montar o
// ApiError) é exercitado aqui — o helper de referência não precisava disso
// porque AuthProvider fala com fetch diretamente (só usa `.json()`).
function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    statusText: ok ? 'OK' : 'Error',
    headers: new Headers(),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <AuthProvider>{children}</AuthProvider>
);

// document.cookie em jsdom é configurável; seta um valor fixo legível.
function setCookie(value: string) {
  Object.defineProperty(document, 'cookie', {
    value,
    configurable: true,
    writable: true,
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
  setCookie('aira_csrf=csrf-123');
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AuthProvider + apiFetch — retry único ponta-a-ponta após 401 (T4)', () => {
  it('retry transparente: 401 -> refresh (via ponte real) -> replay com sucesso', async () => {
    const newAt = fakeJwt({ sub: 'u9' });
    const fetchMock = vi
      .fn()
      // boot: sem sessão ainda — não deve atrapalhar as asserções.
      .mockResolvedValueOnce(jsonResponse({}, false, 401))
      // chamada de negócio original (token expirado) -> 401
      .mockResolvedValueOnce(jsonResponse({}, false, 401))
      // POST /auth/refresh disparado pela ponte auth-session -> sucesso
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: newAt,
          expires_in: 900,
          user: { id: 'u9', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member' },
        }),
      )
      // retry automático da chamada original (attempt=1) -> sucesso
      .mockResolvedValueOnce(jsonResponse({ data: 'ok' }));
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let response: unknown;
    await act(async () => {
      response = await apiFetch('/algum/recurso', { token: 'token-expirado' });
    });

    expect(response).toEqual({ data: 'ok' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('3 chamadas 401 concorrentes disparam só 1 refresh (single-flight) e todas resolvem via retry', async () => {
    const newAt = fakeJwt({ sub: 'u9' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // boot
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // negócio /a
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // negócio /b
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // negócio /c
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: newAt,
          expires_in: 900,
          user: { id: 'u9', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member' },
        }),
      ) // /auth/refresh — deve ser chamado só 1 vez, mesmo com 3 gatilhos
      .mockResolvedValueOnce(jsonResponse({ data: 'ok' })) // retry /a
      .mockResolvedValueOnce(jsonResponse({ data: 'ok' })) // retry /b
      .mockResolvedValueOnce(jsonResponse({ data: 'ok' })); // retry /c
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    // O boot também chama POST /auth/refresh (refreshForTenant) — snapshot do
    // total de chamadas antes de disparar as requisições de negócio, para não
    // confundir esse refresh de boot com o refresh reativo que estamos testando.
    const callsBeforeBusiness = fetchMock.mock.calls.length;

    let results: unknown[] = [];
    await act(async () => {
      // Disparadas quase simultaneamente, sem await individual — para
      // realmente exercitar a coalescência do single-flight.
      results = await Promise.all([
        apiFetch('/a', { token: 'token-expirado' }),
        apiFetch('/b', { token: 'token-expirado' }),
        apiFetch('/c', { token: 'token-expirado' }),
      ]);
    });

    expect(results).toEqual([{ data: 'ok' }, { data: 'ok' }, { data: 'ok' }]);

    const postBootCalls = fetchMock.mock.calls.slice(callsBeforeBusiness);
    const refreshCalls = postBootCalls.filter((c) => String(c[0]).includes('/auth/refresh'));
    expect(refreshCalls.length).toBe(1);
    // 1 boot + 3 negócio + 1 refresh + 3 retry.
    expect(fetchMock).toHaveBeenCalledTimes(8);
  });

  it('falha de refresh limpa a sessão local (accessToken/user -> null)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // boot: sem sessão
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // negócio -> 401
      .mockResolvedValueOnce(jsonResponse({}, false, 401)); // /auth/refresh -> falha
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    // Popula accessToken/user diretamente (mais simples que depender de um
    // refresh de boot bem-sucedido) para partir de isAuthenticated=true.
    await act(async () => {
      result.current.setTokens(fakeJwt({ sub: 'u9' }));
    });
    expect(result.current.isAuthenticated).toBe(true);

    let caughtError: unknown;
    await act(async () => {
      try {
        await apiFetch('/algum/recurso', { token: 'token-expirado' });
      } catch (e) {
        caughtError = e;
      }
    });

    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).status).toBe(401);

    // Equivalente a logout local — é o que faz o AuthGuard redirecionar p/ /login.
    await waitFor(() => {
      expect(result.current.accessToken).toBeNull();
      expect(result.current.user).toBeNull();
    });
  });

  it('não tenta um 2º refresh quando o retry também volta 401 (anti-loop)', async () => {
    const newAt = fakeJwt({ sub: 'u9' });
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // boot
      .mockResolvedValueOnce(jsonResponse({}, false, 401)) // negócio -> 401
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: newAt,
          expires_in: 900,
          user: { id: 'u9', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member' },
        }),
      ) // /auth/refresh -> sucesso
      .mockResolvedValueOnce(jsonResponse({}, false, 401)); // retry (attempt=1) -> 401 de novo
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    // O boot também chama POST /auth/refresh (refreshForTenant) — snapshot do
    // total de chamadas antes de disparar a requisição de negócio, para não
    // confundir esse refresh de boot com o refresh reativo que estamos testando.
    const callsBeforeBusiness = fetchMock.mock.calls.length;

    let caughtError: unknown;
    await act(async () => {
      try {
        await apiFetch('/algum/recurso', { token: 'token-expirado' });
      } catch (e) {
        caughtError = e;
      }
    });

    expect(caughtError).toBeInstanceOf(ApiError);
    expect((caughtError as ApiError).status).toBe(401);

    const postBootCalls = fetchMock.mock.calls.slice(callsBeforeBusiness);
    const refreshCalls = postBootCalls.filter((c) => String(c[0]).includes('/auth/refresh'));
    expect(refreshCalls.length).toBe(1);
    // 1 boot + 1 negócio + 1 refresh + 1 retry (sem 2º refresh).
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
