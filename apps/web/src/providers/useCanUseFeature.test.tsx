import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, useAuth, useCanUseFeature, type FeatureKey } from './AuthProvider';
import { TenantProvider, useTenant } from './TenantProvider';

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

// Faz login e expõe setCurrentTenant para os cenários mjv. `featureFlags` é o
// mapa plano efetivo que o backend devolve (no login e em cada refresh por
// tenant) — o mesmo mock responde ambos.
async function setup(opts: {
  roles: string[];
  app_role: string;
  featureFlags?: Record<string, boolean>;
  tenantId?: string | null;
  key: FeatureKey;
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
      can: useCanUseFeature(opts.key),
    }),
    { wrapper },
  );

  await waitFor(() => expect(result.current.auth.isLoading).toBe(false));

  await act(async () => {
    await result.current.auth.login({ email: 'a@b.com', password: 'x' });
  });
  await waitFor(() => expect(result.current.auth.isAuthenticated).toBe(true));

  if (opts.tenantId !== undefined) {
    // setCurrentTenant força um /auth/refresh (refreshForTenant); aguardamos o
    // ciclo assíncrono completar dentro de act.
    await act(async () => {
      result.current.tenant.setCurrentTenant(opts.tenantId ?? null);
    });
    await waitFor(() =>
      expect(result.current.tenant.currentTenantId).toBe(opts.tenantId ?? null),
    );
  }

  return result;
}

describe('useCanUseFeature — resolve pelo mapa plano user.features', () => {
  it('sem user → false', () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({}, false, 401));
    globalThis.fetch = fetchMock;
    const { result } = renderHook(() => useCanUseFeature('workspaces'), { wrapper });
    expect(result.current).toBe(false);
  });

  // ── customer-* → user.features ──
  it('customer com flag explícita true → true', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { workspaces: true },
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(true));
  });

  it('customer com flag explícita false → false', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { workspaces: false },
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(false));
  });

  it('customer sem a flag → default-on (workspaces)', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: {},
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(true));
  });

  // ── mjv-* COM cliente selecionado → flags planas recarregadas do refresh ──
  it('mjv com cliente selecionado e flag true → true', async () => {
    const r = await setup({
      roles: ['mjv-member'],
      app_role: 'mjv-member',
      featureFlags: { workspaces: true },
      tenantId: 't1',
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(true));
  });

  it('mjv com cliente selecionado e flag false → false', async () => {
    const r = await setup({
      roles: ['mjv-member'],
      app_role: 'mjv-member',
      featureFlags: { workspaces: false },
      tenantId: 't1',
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(false));
  });

  // ── mjv-* SEM cliente selecionado (flags vazias) ──
  // Aqui existiu a asserção inversa: `workspaces` era negada ao mjv-* sem
  // cliente. A guarda foi removida porque escondia o item "Espaços" do menu e
  // deixava o MJV sem caminho até a tela que PEDE a escolha do cliente. Quem
  // impede a leitura fora de contexto agora é o `useTenantScope`, no hook de
  // dados — não a flag, que só decide o que aparece no menu.
  it('mjv-member SEM cliente → workspaces cai no default-on', async () => {
    const r = await setup({
      roles: ['mjv-member'],
      app_role: 'mjv-member',
      featureFlags: {},
      tenantId: null,
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(true));
  });

  it('mjv-admin SEM cliente → workspaces cai no default-on', async () => {
    const r = await setup({
      roles: ['mjv-admin'],
      app_role: 'mjv-admin',
      featureFlags: {},
      tenantId: null,
      key: 'workspaces',
    });
    await waitFor(() => expect(r.current.can).toBe(true));
  });

  // Sem cliente, o que chega é a baseline do próprio usuário, e todo @mjv.com.br
  // nasce com `workspaces: false` (api-app `user.repository`). Não é contrato de
  // cliente nenhum: tool não barra o MJV antes de ele escolher o cliente.
  it.each(['workspaces', 'personas_sinteticas', 'ai_squad'] as FeatureKey[])(
    'mjv SEM cliente → tool "%s" com false na baseline não barra',
    async (key) => {
      const r = await setup({
        roles: ['mjv-admin'],
        app_role: 'mjv-admin',
        featureFlags: { [key]: false },
        tenantId: null,
        key,
      });
      await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
      expect(r.current.can).toBe(true);
    },
  );

  it('mjv SEM cliente → chave que não é tool: false explícito ainda vence', async () => {
    const r = await setup({
      roles: ['mjv-admin'],
      app_role: 'mjv-admin',
      featureFlags: { create_workspace: false },
      tenantId: null,
      key: 'create_workspace',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(false);
  });

  it('mjv COM cliente e ai_squad revogado no cliente → false', async () => {
    const r = await setup({
      roles: ['mjv-member'],
      app_role: 'mjv-member',
      featureFlags: { ai_squad: false },
      tenantId: 't1',
      key: 'ai_squad',
    });
    await waitFor(() => expect(r.current.tenant.currentTenantId).toBe('t1'));
    expect(r.current.can).toBe(false);
  });

  it('customer com ai_squad revogado → false', async () => {
    const off = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { ai_squad: false },
      key: 'ai_squad',
    });
    await waitFor(() => expect(off.current.auth.isAuthenticated).toBe(true));
    expect(off.current.can).toBe(false);
  });

  // Até o backfill, a revogação no banco está gravada com o RÓTULO da tool.
  // Sem o alias, o gate não a encontra, cai no default-on e LIBERA — devolvendo
  // acesso a quem o admin já tinha revogado.
  it('customer com "Personas" revogada pelo nome legado → false', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { Personas: false },
      key: 'personas_sinteticas',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(false);
  });

  it.each(['Pesquisa Quali'])(
    'customer com a área revogada pelo nome legado "%s" → false',
    async (nome) => {
      const r = await setup({
        roles: ['customer-member'],
        app_role: 'customer-member',
        featureFlags: { [nome]: false },
        key: 'personas_sinteticas',
      });
      await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
      expect(r.current.can).toBe(false);
    },
  );

  /* Desde 24/09 `pesquisa_quali` na sessão é a Quali do cliente, recurso de
     Personas, e não entra mais no OR da área: a Quali ligada não ressuscita
     Personas desligada. O OR dos nomes antigos de Personas segue valendo. */
  it('Personas false + Quali true → Personas segue false', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { personas_sinteticas: false, pesquisa_quali: true },
      key: 'personas_sinteticas',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(false);
  });

  it('Quali desligada pelo cliente → pesquisa_quali false, Personas intacta', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { pesquisa_quali: false },
      key: 'pesquisa_quali',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(false);
  });

  it('Quali ausente da sessão → ligada (default-on)', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: {},
      key: 'pesquisa_quali',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(true);
  });

  it('chave da tool true + Personas legada false → true', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: { Personas: false, personas_sinteticas: true },
      key: 'personas_sinteticas',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(true);
  });

  it('todos os nomes da área desligados → false', async () => {
    const r = await setup({
      roles: ['customer-member'],
      app_role: 'customer-member',
      featureFlags: {
        personas_sinteticas: false,
        Personas: false,
        'Pesquisa Quali': false,
        pesquisa_quali: false,
      },
      key: 'personas_sinteticas',
    });
    await waitFor(() => expect(r.current.auth.isAuthenticated).toBe(true));
    expect(r.current.can).toBe(false);
  });

  it('mjv SEM cliente → demais flags caem no default-on', async () => {
    const r = await setup({
      roles: ['mjv-member'],
      app_role: 'mjv-member',
      featureFlags: {},
      tenantId: null,
      key: 'personas_sinteticas',
    });
    await waitFor(() => expect(r.current.can).toBe(true));
  });
});
