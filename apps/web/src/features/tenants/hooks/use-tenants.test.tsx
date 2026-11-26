import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { TenantsProvider } from '@/providers/TenantsProvider';
import { useTenants } from './use-tenants';

// useTenants delega ao TenantsProvider, que busca via apiFetch usando o token
// do useAuth. Mockamos o auth (token fixo) e o fetch pra exercitar o provider.
//
// `useIsMJV` precisa vir junto: a lista global de clientes só é buscada em conta
// MJV (o endpoint é restrito a mjv-* no backend), e é esse caminho que este
// arquivo exercita.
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
  <TenantsProvider>{children}</TenantsProvider>
);

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('useTenants', () => {
  it('carrega clientes da API na inicialização', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      jsonResponse([
        {
          id: 't1',
          name: 'Cliente A',
          slug: 'cliente-a',
          status: 'active',
          planId: 'm',
          disabledAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          memberCount: 3,
          seatsLimit: 20,
        },
      ]),
    );

    const { result } = renderHook(() => useTenants(), { wrapper });

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.tenants.length).toBeGreaterThan(0);
    expect(result.current.tenants[0]).toMatchObject({ id: 't1', name: 'Cliente A' });
  });

  it('cria novo cliente via create()', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([])) // GET inicial
      .mockResolvedValueOnce(jsonResponse({ id: 'new-id', slug: 'novo-cliente' })); // POST

    const { result } = renderHook(() => useTenants(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const initialCount = result.current.tenants.length;

    await act(async () => {
      await result.current.create({
        name: 'Novo Cliente',
        slug: 'novo-cliente',
        seats_limit: 10,
        plan_id: 'p',
        is_trial: false,
        first_admin_name: 'Novo Admin',
        first_admin_email: 'admin@novocliente.com',
        send_welcome_email: true,
      });
    });

    expect(result.current.tenants.length).toBe(initialCount + 1);
    expect(result.current.tenants.some((t) => t.name === 'Novo Cliente')).toBe(true);
  });

  // O plano tem endpoint próprio (`POST /admin/customers/:id/plan`). Até
  // 24/09/2026 o front nunca o chamava: trocar o plano no modal só mudava o
  // estado local, e o banco — e as tools do cliente — seguiam no plano antigo.
  describe('persistência do plano', () => {
    const cliente = (extra: Record<string, unknown> = {}) => ({
      id: 't1',
      name: 'Cliente A',
      slug: 'cliente-a',
      status: 'active',
      planId: 'plano-padrao',
      disabledAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      memberCount: 7,
      seatsLimit: 20,
      toolsEnabled: { personas_sinteticas: false, workspaces: true, ai_squad: true },
      ...extra,
    });

    const chamadas = () =>
      (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.map(
        ([url, init]) => `${(init as RequestInit | undefined)?.method ?? 'GET'} ${String(url)}`,
      );

    // Trocar o plano não mexe nas tools do cliente (spec
    // `ferramentas-so-no-tenant`, FT-08): o `tools_enabled` segue o mesmo.
    it('trocar o plano na edição chama o /plan e não mexe nas tools do cliente', async () => {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([cliente()]))
        // A resposta do /plan não traz contadores: eles não podem virar default.
        .mockResolvedValueOnce(
          jsonResponse({
            ...cliente({ planId: 'plano-diogo' }),
            memberCount: undefined,
            seatsLimit: undefined,
          }),
        )
        .mockResolvedValueOnce(jsonResponse(cliente({ planId: 'plano-diogo' })));

      const { result } = renderHook(() => useTenants(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.update('t1', { name: 'Cliente A', plan_id: 'plano-diogo' as never });
      });

      const plano = chamadas().find((c) => c.includes('/plan'));
      expect(plano).toMatch(/^POST .*\/app\/admin\/customers\/t1\/plan$/);
      const body = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.find(([url]) =>
        String(url).endsWith('/plan'),
      )?.[1] as RequestInit;
      expect(JSON.parse(String(body.body))).toEqual({ planId: 'plano-diogo' });

      expect(result.current.tenants[0]).toMatchObject({
        plan_id: 'plano-diogo',
        tools_enabled: { personas_sinteticas: false, workspaces: true, ai_squad: true },
        member_count: 7,
        seats_limit: 20,
      });
    });

    it('editar sem trocar o plano não chama o /plan', async () => {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([cliente()]))
        .mockResolvedValueOnce(jsonResponse(cliente({ name: 'Cliente A2' })));

      const { result } = renderHook(() => useTenants(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.update('t1', { name: 'Cliente A2', plan_id: 'plano-padrao' as never });
      });

      expect(chamadas().some((c) => c.includes('/plan'))).toBe(false);
    });

    it('criar cliente (não trial) atribui o plano escolhido', async () => {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([]))
        .mockResolvedValueOnce(jsonResponse({ id: 'novo', slug: 'novo' }))
        .mockResolvedValueOnce(jsonResponse(cliente({ id: 'novo', planId: 'plano-diogo' })));

      const { result } = renderHook(() => useTenants(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.create({
          name: 'Novo',
          slug: 'novo',
          seats_limit: 10,
          plan_id: 'plano-diogo' as never,
          is_trial: false,
          first_admin_name: 'Admin',
          first_admin_email: 'admin@novo.com',
          send_welcome_email: false,
        });
      });

      expect(chamadas()).toContainEqual(expect.stringMatching(/^POST .*\/customers\/novo\/plan$/));
      const novo = result.current.tenants.find((t) => t.id === 'novo');
      expect(novo?.plan_id).toBe('plano-diogo');
      expect(Object.keys(novo!).filter((k) => k.startsWith('plan'))).toEqual(['plan_id']);
    });

    // O `assignPlan` do domínio põe o cliente em `active`: atribuir na criação
    // encerraria o trial que acabou de começar.
    it('criar cliente em trial NÃO atribui o plano', async () => {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([]))
        .mockResolvedValueOnce(jsonResponse({ id: 'novo', slug: 'novo' }));

      const { result } = renderHook(() => useTenants(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.create({
          name: 'Novo',
          slug: 'novo',
          seats_limit: 10,
          plan_id: 'plano-diogo' as never,
          is_trial: true,
          first_admin_name: 'Admin',
          first_admin_email: 'admin@novo.com',
          send_welcome_email: false,
        });
      });

      expect(chamadas().some((c) => c.includes('/plan'))).toBe(false);
    });
  });

  describe('persistência da capacidade', () => {
    const cliente = (extra: Record<string, unknown> = {}) => ({
      id: 't1',
      name: 'Cliente A',
      slug: 'cliente-a',
      status: 'active',
      planId: 'm',
      disabledAt: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      memberCount: 7,
      seatsLimit: 20,
      ...extra,
    });
    const limites = { personas_grupos_max: 5, personas_por_grupo_max: null, pesquisas_quali_max: 2 };

    it('mapeia capacityLimits da lista para capacity_limits', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse([cliente({ capacityLimits: limites })]));

      const { result } = renderHook(() => useTenants(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      expect(result.current.tenants[0]!.capacity_limits).toEqual(limites);
    });

    it('update com capacity_limits chama o PATCH /capacity e preserva os contadores', async () => {
      globalThis.fetch = vi
        .fn()
        .mockResolvedValueOnce(jsonResponse([cliente()]))
        // A resposta do /capacity vem do findById, sem memberCount.
        .mockResolvedValueOnce(jsonResponse({ ...cliente({ capacityLimits: limites }), memberCount: undefined }));

      const { result } = renderHook(() => useTenants(), { wrapper });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(async () => {
        await result.current.update('t1', { capacity_limits: limites });
      });

      const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[1]!;
      expect(String(url)).toMatch(/\/app\/admin\/customers\/t1\/capacity$/);
      expect((init as RequestInit).method).toBe('PATCH');
      expect(JSON.parse(String((init as RequestInit).body))).toEqual({ capacityLimits: limites });
      expect(result.current.tenants[0]).toMatchObject({ capacity_limits: limites, member_count: 7 });
    });
  });
});
