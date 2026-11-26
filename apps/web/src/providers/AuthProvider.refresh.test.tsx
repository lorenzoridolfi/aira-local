import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from './AuthProvider';
import { requestSingleFlightRefresh } from '../lib/auth-session';

// JWT fake (header.payload.signature). Só o payload é decodificado; assinatura
// é ignorada. Inclui sub/email/name + role nativa pra buildUser não estourar.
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

function jsonResponse(body: unknown, ok = true, status = 200) {
  return {
    ok,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(body),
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

describe('AuthProvider — login page: sem refresh no boot', () => {
  it('não chama /auth/refresh quando pathname é /login', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    Object.defineProperty(window, 'location', {
      value: { pathname: '/login' },
      configurable: true,
      writable: true,
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('não chama /auth/refresh quando pathname é /forgot-password', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;
    Object.defineProperty(window, 'location', {
      value: { pathname: '/forgot-password' },
      configurable: true,
      writable: true,
    });

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      value: { pathname: '/' },
      configurable: true,
      writable: true,
    });
  });
});

describe('AuthProvider — refresh via cookie HttpOnly + CSRF', () => {
  it('refresh-on-init: chama POST /auth/refresh com credentials:include e X-CSRF-Token', async () => {
    const at = fakeJwt();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ access_token: at, expires_in: 900 }));
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/auth/refresh');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['X-CSRF-Token']).toBe('csrf-123');
    // Sem body no refresh — o token vem do cookie HttpOnly.
    expect(init.body).toBeUndefined();

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.accessToken).toBe(at);
  });

  it('refresh: lê featureFlags (camelCase, mapa único) do corpo (user)', async () => {
    const at = fakeJwt({ realm_access: { roles: ['customer-member'] } });
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        access_token: at,
        expires_in: 900,
        user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'customer-member', featureFlags: { run_quali: false } },
      }),
    );
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.user?.featureFlags).toEqual({ run_quali: false });
  });

  it('refreshForTenant: envia x-customer-id e recarrega as flags do cliente', async () => {
    const at = fakeJwt({ realm_access: { roles: ['mjv-member'] } });
    const fetchMock = vi
      .fn()
      // refresh-on-init (sessionStorage vazio → sem header)
      .mockResolvedValueOnce(
        jsonResponse({ access_token: at, expires_in: 900, user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member' } }),
      )
      // refreshForTenant('cust-1') → flags do cliente
      .mockResolvedValueOnce(
        jsonResponse({ access_token: at, expires_in: 900, user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member', featureFlags: { workspaces: true } } }),
      );
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));

    await act(async () => {
      await result.current.refreshForTenant('cust-1');
    });

    expect(result.current.user?.featureFlags).toEqual({ workspaces: true });
    const tenantCall = fetchMock.mock.calls.find(
      (c) => c[1]?.headers?.['x-customer-id'] === 'cust-1',
    );
    expect(tenantCall).toBeDefined();
    expect(String(tenantCall?.[0])).toContain('/auth/refresh');
  });

  it('refresh sem user (edge/compat): preserva flags do user atual', async () => {
    const at = fakeJwt({ realm_access: { roles: ['customer-member'] } });
    // 1ª chamada: refresh-on-init traz flags no corpo.
    // 2ª chamada (setTokens manual): refresh sem user — flags devem persistir.
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        access_token: at,
        expires_in: 900,
        user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'customer-member', featureFlags: { run_quali: false } },
      }),
    );
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.user?.featureFlags).toEqual({ run_quali: false });

    // setTokens (refresh proativo) NÃO traz user — não pode zerar as flags.
    await act(async () => {
      result.current.setTokens(at);
    });
    expect(result.current.user?.featureFlags).toEqual({ run_quali: false });
  });

  it('refresh sem user preserva tenantTools', async () => {
    const at = fakeJwt({ realm_access: { roles: ['customer-member'] } });
    const tenantTools = { personas_sinteticas: true, workspaces: false, ai_squad: true };
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        access_token: at,
        expires_in: 900,
        user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'customer-member', tenantTools },
      }),
    );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.user?.tenantTools).toEqual(tenantTools);

    await act(async () => {
      result.current.setTokens(at);
    });
    expect(result.current.user?.tenantTools).toEqual(tenantTools);
  });

  it('refreshForTenant troca o tenantTools pelo do cliente novo', async () => {
    const at = fakeJwt({ realm_access: { roles: ['mjv-member'] } });
    const toolsCliente = { personas_sinteticas: false, workspaces: true, ai_squad: true };
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ access_token: at, expires_in: 900, user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member' } }),
      )
      .mockResolvedValueOnce(
        jsonResponse({ access_token: at, expires_in: 900, user: { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'mjv-member', tenantTools: toolsCliente } }),
      );

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isAuthenticated).toBe(true));
    expect(result.current.user?.tenantTools).toBeUndefined();

    await act(async () => {
      await result.current.refreshForTenant('cust-1');
    });

    expect(result.current.user?.tenantTools).toEqual(toolsCliente);
  });

  it('refresh 401 → não autenticado, sem erro ruidoso', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, false, 401));
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isAuthenticated).toBe(false);
    expect(result.current.accessToken).toBeNull();
    expect(result.current.user).toBeNull();
  });

  it('login não grava refresh em localStorage (aira_refresh_token continua null)', async () => {
    const at = fakeJwt();
    // 1ª chamada (refresh-on-init) falha; 2ª chamada (login) sucede.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false, 401))
      .mockResolvedValueOnce(
        jsonResponse({ access_token: at, expires_in: 900, token_type: 'Bearer', user: {} }),
      );
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      await result.current.login({ email: 'a@b.com', password: 'x' });
    });

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.accessToken).toBe(at);
    // Invariante central: NADA é persistido em localStorage.
    expect(localStorage.getItem('aira_refresh_token')).toBeNull();

    // login também usa credentials:'include'.
    const loginCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('/auth/login'));
    expect(loginCall?.[1].credentials).toBe('include');
  });
});

describe('AuthProvider — refreshAccessToken via ponte auth-session (T2)', () => {
  it('requestSingleFlightRefresh: sucesso atualiza accessToken/user e resolve o novo token', async () => {
    const newAt = fakeJwt({ sub: 'u2', realm_access: { roles: ['customer-member'] } });
    const fetchMock = vi
      .fn()
      // boot: sem sessão, simplifica e não interfere no teste.
      .mockResolvedValueOnce(jsonResponse({}, false, 401))
      // chamada disparada por requestSingleFlightRefresh()
      .mockResolvedValueOnce(
        jsonResponse({
          access_token: newAt,
          expires_in: 900,
          user: { id: 'u2', email: 'a@b.com', name: 'Ada', app_role: 'customer-member', featureFlags: { run_quali: true } },
        }),
      );
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.isAuthenticated).toBe(false);

    let refreshed: string | null = null;
    await act(async () => {
      refreshed = await requestSingleFlightRefresh();
    });

    expect(refreshed).toBe(newAt);
    expect(result.current.accessToken).toBe(newAt);
    expect(result.current.user?.featureFlags).toEqual({ run_quali: true });

    // Usa o cliente persistido atual (nenhum no caso), não um parâmetro.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1];
    expect(String(url)).toContain('/auth/refresh');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(init.headers['X-CSRF-Token']).toBe('csrf-123');
  });

  it('requestSingleFlightRefresh: falha zera accessToken/user e resolve null', async () => {
    const fetchMock = vi
      .fn()
      // boot: sem sessão.
      .mockResolvedValueOnce(jsonResponse({}, false, 401))
      // chamada disparada por requestSingleFlightRefresh() também falha.
      .mockResolvedValueOnce(jsonResponse({}, false, 401));
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    let refreshed: string | null = 'sentinel' as unknown as string | null;
    await act(async () => {
      refreshed = await requestSingleFlightRefresh();
    });

    expect(refreshed).toBeNull();
    expect(result.current.accessToken).toBeNull();
    expect(result.current.user).toBeNull();
  });

  it('desregistra o handler no unmount: requestSingleFlightRefresh resolve null sem chamar fetch de novo', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({}, false, 401));
    globalThis.fetch = fetchMock;

    const { result, unmount } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    const callsAfterBoot = fetchMock.mock.calls.length;
    unmount();

    let refreshed: string | null = 'sentinel' as unknown as string | null;
    await act(async () => {
      refreshed = await requestSingleFlightRefresh();
    });

    expect(refreshed).toBeNull();
    expect(fetchMock.mock.calls.length).toBe(callsAfterBoot);
  });
});
