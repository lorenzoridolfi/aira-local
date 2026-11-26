import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth } from './AuthProvider';
import { TenantProvider, useTenant } from './TenantProvider';
import { useIsDemoFebraban } from './demo-profile';

/**
 * O harness monta os providers REAIS (AuthProvider + TenantProvider) e exercita
 * o `useCanUseFeature` de verdade — espelha `useCanUseFeature.test.tsx`.
 *
 * Isso é deliberado: mockar `useCanUseFeature` provaria só que o hook repassa
 * um booleano. O risco real desta feature é a chave entrar no `DEFAULT_ON` do
 * AuthProvider e ligar o perfil para TODOS os usuários — e só o caminho real
 * detecta isso ("chave ausente → false" fica vermelho na hora).
 */

// JWT fake — só o payload é decodificado. `roles` controla o appRole derivado.
function fakeJwt(roles: string[]): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = {
    sub: 'u1',
    email: 'a@b.com',
    name: 'Ada Lovelace',
    realm_access: { roles },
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
  <AuthProvider>
    <TenantProvider>{children}</TenantProvider>
  </AuthProvider>
);

function setCookie(value: string) {
  Object.defineProperty(document, 'cookie', { value, configurable: true, writable: true });
}

beforeEach(() => {
  vi.restoreAllMocks();
  setCookie('aira_csrf=csrf-123');
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

async function setup(opts: {
  roles: string[];
  app_role: string;
  featureFlags?: Record<string, boolean>;
  tenantId?: string | null;
}) {
  const at = fakeJwt(opts.roles);
  const userBody = {
    id: 'u1',
    email: 'a@b.com',
    name: 'Ada',
    app_role: opts.app_role,
    featureFlags: opts.featureFlags,
  };
  const fetchMock = vi
    .fn()
    // refresh-on-init falha → deslogado
    .mockResolvedValueOnce(jsonResponse({}, false, 401))
    // login + qualquer refresh-por-tenant subsequente devolvem as flags planas
    .mockResolvedValue(
      jsonResponse({ access_token: at, expires_in: 900, token_type: 'Bearer', user: userBody }),
    );
  globalThis.fetch = fetchMock;

  const { result } = renderHook(
    () => ({
      auth: useAuth(),
      tenant: useTenant(),
      isDemo: useIsDemoFebraban(),
    }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.auth.isLoading).toBe(false));

  await act(async () => {
    await result.current.auth.login({ email: 'a@b.com', password: 'x' });
  });
  await waitFor(() => expect(result.current.auth.isAuthenticated).toBe(true));

  if (opts.tenantId !== undefined) {
    await act(async () => {
      result.current.tenant.setCurrentTenant(opts.tenantId ?? null);
    });
    await waitFor(() =>
      expect(result.current.tenant.currentTenantId).toBe(opts.tenantId ?? null),
    );
  }

  return result;
}

describe('useIsDemoFebraban — gate do perfil demo-febraban', () => {
  it('retorna false sem usuário autenticado', () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse({}, false, 401));
    const { result } = renderHook(() => useIsDemoFebraban(), { wrapper });
    expect(result.current).toBe(false);
  });

  it('retorna false quando a chave está ausente do mapa', async () => {
    // Guarda do default-off: se `demo_febraban` entrar em DEFAULT_ON no
    // AuthProvider, este teste fica vermelho.
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: {},
    });
    await waitFor(() => expect(r.current.isDemo).toBe(false));
  });

  it('retorna true quando featureFlags.demo_febraban = true', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { demo_febraban: true },
    });
    await waitFor(() => expect(r.current.isDemo).toBe(true));
  });

  it('retorna false quando featureFlags.demo_febraban = false', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { demo_febraban: false },
    });
    await waitFor(() => expect(r.current.isDemo).toBe(false));
  });

  it('mjv SEM cliente selecionado respeita a flag (a regra de workspaces não se aplica)', async () => {
    const r = await setup({
      roles: ['mjv-member'],
      app_role: 'mjv-member',
      featureFlags: { demo_febraban: true },
      tenantId: null,
    });
    await waitFor(() => expect(r.current.isDemo).toBe(true));
  });
});
