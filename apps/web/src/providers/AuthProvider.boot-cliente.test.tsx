import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from './AuthProvider';
import { TenantProvider, useTenant } from './TenantProvider';

/**
 * Boot com cliente já escolhido — o ÚNICO teste que monta os dois providers
 * juntos, e é onde o defeito vivia: a ordem dos efeitos entre pai e filho.
 *
 * `TenantProvider` é filho de `AuthProvider`, e o React roda efeito de filho
 * ANTES do efeito do pai. O ramo `if (!user)` do filho (escrito para o logout)
 * apagava o `sessionStorage` no boot, quando `user` ainda é `null` porque o
 * `/auth/refresh` está em voo — e o efeito do pai lia esse storage logo depois
 * para montar o `x-customer-id` do refresh. Resultado: refresh sem cliente,
 * backend devolvendo a baseline do @mjv.com.br (as três tools `false`), sessão
 * viva e sem cliente. Na tela: sidebar sem as tools e home na órbita, com a
 * pessoa ainda logada.
 *
 * Mockar só um dos dois providers não alcança isso: o defeito É a interação.
 */

function fakeJwt(payload: Record<string, unknown> = {}): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const body = {
    sub: 'u1',
    email: 'admin@mjv.com.br',
    name: 'Bruno Admin',
    realm_access: { roles: ['mjv-admin'] },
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

/** Sonda: o que a árvore vê depois do boot. */
function Probe() {
  const { currentTenantId } = useTenant();
  const { user, isLoading } = useAuth();
  return (
    <div>
      <span data-testid="tid">{currentTenantId ?? 'NULL'}</span>
      <span data-testid="ai-squad">{String(user?.featureFlags?.['ai_squad'])}</span>
      <span data-testid="loading">{String(isLoading)}</span>
    </div>
  );
}

/**
 * Backend de mentira que se comporta como o real no ponto que importa: as flags
 * efetivas saem do `x-customer-id`. Sem o header, devolve a baseline do
 * @mjv.com.br — as três tools `false` (api-app `user.repository`).
 */
function mockAuthBackend(): { headers: () => Array<Record<string, string>> } {
  const vistos: Array<Record<string, string>> = [];
  globalThis.fetch = vi.fn((_url: string, init: RequestInit) => {
    const headers = { ...(init.headers as Record<string, string>) };
    vistos.push(headers);
    const comCliente = Boolean(headers['x-customer-id']);
    return Promise.resolve(
      jsonResponse({
        access_token: fakeJwt(),
        expires_in: 900,
        user: {
          id: 'u1',
          email: 'admin@mjv.com.br',
          name: 'Bruno Admin',
          app_role: 'mjv-admin',
          featureFlags: comCliente
            ? { ai_squad: true, personas_sinteticas: true, workspaces: true }
            : { ai_squad: false, personas_sinteticas: false, workspaces: false },
        },
      }),
    );
  }) as unknown as typeof fetch;
  return { headers: () => vistos };
}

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
  window.sessionStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
});

describe('boot com cliente selecionado (AuthProvider + TenantProvider)', () => {
  it('o refresh do boot leva o x-customer-id do cliente persistido', async () => {
    window.sessionStorage.setItem('currentTenantId', 'cliente-1');
    const backend = mockAuthBackend();

    render(
      <AuthProvider>
        <TenantProvider>
          <Probe />
        </TenantProvider>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    expect(backend.headers()[0]).toMatchObject({ 'x-customer-id': 'cliente-1' });
  });

  it('o cliente sobrevive ao boot, no estado e no sessionStorage', async () => {
    window.sessionStorage.setItem('currentTenantId', 'cliente-1');
    mockAuthBackend();

    render(
      <AuthProvider>
        <TenantProvider>
          <Probe />
        </TenantProvider>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    expect(screen.getByTestId('tid').textContent).toBe('cliente-1');
    expect(window.sessionStorage.getItem('currentTenantId')).toBe('cliente-1');
  });

  // O desfecho que a pessoa vê: com o cliente preservado, as flags voltam as do
  // CLIENTE (ai_squad ligada) em vez da baseline. É o que decide a sidebar com as
  // tools e a home dos especialistas.
  it('as flags resolvidas são as do cliente, não a baseline do @mjv.com.br', async () => {
    window.sessionStorage.setItem('currentTenantId', 'cliente-1');
    mockAuthBackend();

    render(
      <AuthProvider>
        <TenantProvider>
          <Probe />
        </TenantProvider>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    expect(screen.getByTestId('ai-squad').textContent).toBe('true');
  });

  // Sem cliente persistido nada muda: o boot segue sem header e o estado nasce
  // vazio. Sem este caso, um fix que simplesmente nunca limpasse passaria verde.
  it('sem cliente persistido, o boot não inventa header nem cliente', async () => {
    const backend = mockAuthBackend();

    render(
      <AuthProvider>
        <TenantProvider>
          <Probe />
        </TenantProvider>
      </AuthProvider>,
    );

    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));

    expect(backend.headers()[0]['x-customer-id']).toBeUndefined();
    expect(screen.getByTestId('tid').textContent).toBe('NULL');
    expect(window.sessionStorage.getItem('currentTenantId')).toBeNull();
  });
});
