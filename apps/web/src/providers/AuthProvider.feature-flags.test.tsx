import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { AuthProvider, useCanUseFeature, useTenantTool, type FeatureKey } from './AuthProvider';
import { TenantProvider } from './TenantProvider';

// Fixa o contrato do default-on de feature flags (DEFAULT_ON): sem valor
// explícito do backend, toda chave conhecida cai em `true` — e um valor
// explícito `false` vence o default. Rede pra troca da estrutura (array → Set).

function fakeJwt(payload: Record<string, unknown> = {}): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = {
    sub: 'u1',
    email: 'a@b.com',
    name: 'Ada Lovelace',
    realm_access: { roles: ['customer-member'] },
    ...payload,
  };
  return `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(body)}.sig`;
}

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

const wrapper = ({ children }: { children: ReactNode }) => (
  <AuthProvider>
    <TenantProvider>{children}</TenantProvider>
  </AuthProvider>
);

function bootWith(user: Record<string, unknown>) {
  globalThis.fetch = vi.fn().mockResolvedValue(
    jsonResponse({ access_token: fakeJwt(), expires_in: 900, user }),
  );
}

const KEYS: FeatureKey[] = [
  'workspaces',
  'personas_sinteticas',
  'ai_squad',
  'create_workspace',
];

beforeEach(() => {
  vi.restoreAllMocks();
  Object.defineProperty(document, 'cookie', {
    value: 'aira_csrf=csrf-123',
    configurable: true,
    writable: true,
  });
  Object.defineProperty(window, 'location', {
    value: { pathname: '/' },
    configurable: true,
    writable: true,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useCanUseFeature — default-on', () => {
  it.each(KEYS)('sem featureFlags do backend, "%s" cai no default-on (true)', async (key) => {
    bootWith({ id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'customer-member' });

    const { result } = renderHook(() => useCanUseFeature(key), { wrapper });

    await waitFor(() => expect(result.current).toBe(true));
  });

  it('valor explícito `false` do backend vence o default-on', async () => {
    bootWith({
      id: 'u1',
      email: 'a@b.com',
      name: 'Ada',
      app_role: 'customer-member',
      featureFlags: { personas_sinteticas: false },
    });

    const { result } = renderHook(
      () => ({
        quali: useCanUseFeature('personas_sinteticas'),
        workspaces: useCanUseFeature('workspaces'),
      }),
      { wrapper },
    );

    // Âncora do boot: antes do usuário chegar TUDO é false, então esperar por
    // `quali === false` passaria no primeiro render e não provaria nada.
    // A chave ausente do mapa continua no default-on.
    await waitFor(() => expect(result.current.workspaces).toBe(true));
    expect(result.current.quali).toBe(false);
  });
});

// Menu e área pelo tenant (spec `ferramentas-so-no-tenant`): o hook lê
// `tenantTools` e NUNCA a flag do usuário.
describe('useTenantTool', () => {
  const base = { id: 'u1', email: 'a@b.com', name: 'Ada', app_role: 'customer-member' };

  it('useTenantTool lê só tenantTools', async () => {
    bootWith({
      ...base,
      featureFlags: { personas_sinteticas: false, ai_squad: true },
      tenantTools: { personas_sinteticas: true, workspaces: true, ai_squad: false },
    });

    const { result } = renderHook(
      () => ({
        personas: useTenantTool('personas_sinteticas'),
        squad: useTenantTool('ai_squad'),
      }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.personas).toBe(true));
    expect(result.current.squad).toBe(false);
  });

  it('tenantTools ausente = false (não cai no default-on)', async () => {
    bootWith(base);

    const { result } = renderHook(
      () => ({ flag: useCanUseFeature('ai_squad'), tenant: useTenantTool('ai_squad') }),
      { wrapper },
    );

    // Âncora: a flag do usuário vira true no default-on quando o boot chega.
    await waitFor(() => expect(result.current.flag).toBe(true));
    expect(result.current.tenant).toBe(false);
  });

  // A Quali do tenant (spec `sidebar-pesquisa-independente-de-personas`) vem
  // crua, independente de Personas.
  it('a Pesquisa do tenant vale sozinha: ligada com Personas desligada', async () => {
    bootWith({
      ...base,
      tenantTools: { personas_sinteticas: false, workspaces: true, ai_squad: true, pesquisa_quali: true },
    });

    const { result } = renderHook(
      () => ({ personas: useTenantTool('personas_sinteticas'), quali: useTenantTool('pesquisa_quali') }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.quali).toBe(true));
    expect(result.current.personas).toBe(false);
  });

  it('a Pesquisa desligada no tenant chega false', async () => {
    bootWith({
      ...base,
      tenantTools: { personas_sinteticas: true, workspaces: true, ai_squad: true, pesquisa_quali: false },
    });

    const { result } = renderHook(
      () => ({ personas: useTenantTool('personas_sinteticas'), quali: useTenantTool('pesquisa_quali') }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.personas).toBe(true));
    expect(result.current.quali).toBe(false);
  });

  // Backend anterior à Quali na sessão: a chave falta, e o item não pode sumir.
  it('chave ausente num tenantTools presente vale ligada', async () => {
    bootWith({
      ...base,
      tenantTools: { personas_sinteticas: true, workspaces: true, ai_squad: true },
    });

    const { result } = renderHook(
      () => ({ personas: useTenantTool('personas_sinteticas'), quali: useTenantTool('pesquisa_quali') }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.personas).toBe(true));
    expect(result.current.quali).toBe(true);
  });
});
