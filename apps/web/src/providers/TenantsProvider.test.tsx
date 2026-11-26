import { renderHook, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import type { ReactNode } from 'react';
import { TenantsProvider, useTenantsContext } from './TenantsProvider';
import type { CreateTenantInput } from '@/features/tenants/types';

const h = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  accessToken: 'tok' as string | null,
  /** Conta MJV? Default `true` — é o único perfil que consome a lista global. */
  isMjv: true,
}));

vi.mock('@/lib/api', () => ({ apiFetch: h.apiFetch }));
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: h.accessToken }),
  useIsMJV: () => h.isMjv,
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const { toast } = await import('sonner');

const wrapper = ({ children }: { children: ReactNode }) => (
  <TenantsProvider>{children}</TenantsProvider>
);

/** DTO no formato que o backend devolve (camelCase, nulos explícitos). */
const dto = (over: Record<string, unknown> = {}) => ({
  id: 'c1', name: 'Acme', slug: 'acme', status: 'active', planId: 'm',
  disabledAt: null, createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z', memberCount: 4, seatsLimit: 20,
  ...over,
});

const criarInput = (over: Partial<CreateTenantInput> = {}): CreateTenantInput =>
  ({
    name: 'Nova', first_admin_name: 'Ana', first_admin_email: 'ana@nova.com',
    send_welcome_email: true, is_trial: false, plan_id: 'm', seats_limit: 20,
    ...over,
  }) as CreateTenantInput;

async function montar() {
  const view = renderHook(() => useTenantsContext(), { wrapper });
  await waitFor(() => expect(view.result.current.loading).toBe(false));
  return view;
}

beforeEach(() => {
  h.accessToken = 'tok';
  h.isMjv = true;
  h.apiFetch.mockReset().mockResolvedValue([]);
  (toast.success as Mock).mockClear();
  (toast.error as Mock).mockClear();
});

describe('TenantsProvider — ordem alfabética', () => {
  /* A ordenação vive no valor derivado, não no `setCustomers` da busca: criar um
     cliente também mexe nesse estado, e ordenar só na chegada deixaria o
     recém-criado no fim. Os casos abaixo cobrem os três motivos de a comparação
     ser `localeCompare` com locale, e não `<`/`>` de string. */

  const nomes = (r: { current: { tenants: Array<{ name: string }> } }) =>
    r.current.tenants.map((t) => t.name);

  it('ordena os clientes vindos do backend por nome', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({ id: 'c3', name: 'Zenit' }),
      dto({ id: 'c1', name: 'Acme' }),
      dto({ id: 'c2', name: 'Mirante' }),
    ]);
    const { result } = await montar();
    expect(nomes(result)).toEqual(['Acme', 'Mirante', 'Zenit']);
  });

  it('acento não joga o cliente para o fim da lista', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({ id: 'c2', name: 'Amaral' }),
      dto({ id: 'c1', name: 'Álvares' }),
      dto({ id: 'c3', name: 'Bravo' }),
    ]);
    const { result } = await montar();
    // Com comparação de string crua, "Álvares" (U+00C1) cairia depois de "Bravo".
    expect(nomes(result)).toEqual(['Álvares', 'Amaral', 'Bravo']);
  });

  it('caixa não separa nomes iguais', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({ id: 'c2', name: 'beta' }),
      dto({ id: 'c1', name: 'Alfa' }),
      dto({ id: 'c3', name: 'Gama' }),
    ]);
    const { result } = await montar();
    expect(nomes(result)).toEqual(['Alfa', 'beta', 'Gama']);
  });

  it('número no nome segue a ordem natural, não a lexicográfica', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({ id: 'c2', name: 'Cliente 10' }),
      dto({ id: 'c1', name: 'Cliente 2' }),
    ]);
    const { result } = await montar();
    expect(nomes(result)).toEqual(['Cliente 2', 'Cliente 10']);
  });
});

describe('TenantsProvider — carga inicial', () => {
  it('busca os clientes ao montar e sai de loading', async () => {
    h.apiFetch.mockResolvedValueOnce([dto()]);
    const { result } = await montar();
    expect(h.apiFetch).toHaveBeenCalledWith('/app/admin/customers', { token: 'tok' });
    expect(result.current.tenants).toHaveLength(1);
    expect(result.current.error).toBeNull();
  });

  it('traduz os três status do backend para os do domínio', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({ id: 'a', status: 'active' }),
      dto({ id: 't', status: 'trial' }),
      dto({ id: 'd', status: 'disabled' }),
    ]);
    const { result } = await montar();
    expect(result.current.tenants.map((t) => t.status)).toEqual(['ativo', 'trial', 'pausado']);
  });

  it('preenche os campos opcionais quando o DTO os traz', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({
        legalName: 'Acme S.A.', tradeName: 'Acme', cnpj: '11.111.111/1111-11',
        contactEmail: 'contato@acme.com', phone: '(11) 90000-0000',
        website: 'https://acme.com', address: { city: 'São Paulo' },
        firstAdminName: 'Ana', firstAdminEmail: 'ana@acme.com',
        toolsEnabled: { personas_sinteticas: true },
      }),
    ]);
    const { result } = await montar();
    const t = result.current.tenants[0]!;
    expect(t).toMatchObject({
      legal_name: 'Acme S.A.', trade_name: 'Acme', email: 'contato@acme.com',
      website: 'https://acme.com', firstAdminName: 'Ana',
    });
    expect(t.address).toEqual({ city: 'São Paulo' });
  });

  it('aplica os defaults quando o DTO vem com nulos e sem contadores', async () => {
    h.apiFetch.mockResolvedValueOnce([
      dto({
        planId: null, memberCount: undefined, seatsLimit: null, legalName: null,
        tradeName: null, cnpj: null, contactEmail: null, phone: null,
        website: null, address: null, firstAdminName: null, firstAdminEmail: null,
        toolsEnabled: null,
      }),
    ]);
    const { result } = await montar();
    const t = result.current.tenants[0]!;
    expect(t.plan_id).toBeUndefined();
    expect(t.member_count).toBe(0);
    expect(t.seats_limit).toBe(10);
    expect(t.workspace_count).toBe(0);
    expect(t.legal_name).toBeUndefined();
  });

  it('erro na carga guarda a mensagem e avisa o usuário', async () => {
    h.apiFetch.mockRejectedValueOnce(new Error('rede caiu'));
    const { result } = await montar();
    expect(result.current.error).toBe('rede caiu');
    expect(toast.error).toHaveBeenCalledWith(
      'Não foi possível carregar os clientes',
      { description: 'Tente recarregar a página.' },
    );
  });

  it('rejeição sem Error vira "Erro desconhecido"', async () => {
    h.apiFetch.mockRejectedValueOnce('string solta');
    const { result } = await montar();
    expect(result.current.error).toBe('Erro desconhecido');
  });

  it('sem accessToken não busca nada e permanece em loading', async () => {
    h.accessToken = null;
    const { result } = renderHook(() => useTenantsContext(), { wrapper });
    await waitFor(() => expect(h.apiFetch).not.toHaveBeenCalled());
    expect(result.current.loading).toBe(true);
  });

  it('expõe o tenant interno da MJV', async () => {
    const { result } = await montar();
    expect(result.current.internalTenant).toBeDefined();
    expect(result.current.internalTenant.id).toBeTruthy();
  });
});

describe('TenantsProvider — create', () => {
  it('cria, acrescenta à lista e avisa que o convite foi enviado', async () => {
    h.apiFetch.mockResolvedValueOnce([]);
    const { result } = await montar();
    h.apiFetch.mockResolvedValueOnce({ id: 'novo', slug: 'nova' });
    // `POST /:id/plan` devolve o cliente com o plano (sem ferramentas: o plano
    // não as tem — spec `ferramentas-so-no-tenant`).
    h.apiFetch.mockResolvedValueOnce({
      id: 'novo', name: 'Nova', slug: 'nova', status: 'active', planId: 'm',
    });

    let criado;
    await act(async () => {
      criado = await result.current.create(criarInput());
    });

    expect(h.apiFetch).toHaveBeenCalledWith('/app/admin/customers', expect.objectContaining({
      method: 'POST', token: 'tok',
    }));
    // Depois da criação vem a atribuição do plano (endpoint próprio).
    expect(h.apiFetch).toHaveBeenLastCalledWith('/app/admin/customers/novo/plan', expect.objectContaining({
      method: 'POST', token: 'tok',
    }));
    expect(criado).toMatchObject({
      id: 'novo', slug: 'nova', status: 'ativo', member_count: 1, plan_id: 'm',
    });
    // Do plano, só o id: ferramenta nenhuma vem junto.
    expect(Object.keys(criado!).filter((k) => k.startsWith('plan'))).toEqual(['plan_id']);
    expect(result.current.tenants).toHaveLength(1);
    expect(result.current.customerMutationCount).toBe(1);
    expect(toast.success).toHaveBeenCalledWith('Cliente criado', {
      description: 'Convite enviado para ana@nova.com.',
    });
  });

  it('com o toggle desligado, o aviso diz que o convite NÃO saiu', async () => {
    const { result } = await montar();
    h.apiFetch.mockResolvedValueOnce({ id: 'novo', slug: 'nova' });
    await act(async () => {
      await result.current.create(criarInput({ send_welcome_email: false }));
    });
    expect(toast.success).toHaveBeenCalledWith('Cliente criado', {
      description: 'Convite não foi enviado (toggle desligado).',
    });
  });

  it('is_trial nasce com status trial', async () => {
    const { result } = await montar();
    h.apiFetch.mockResolvedValueOnce({ id: 'novo', slug: 'nova' });
    let criado;
    await act(async () => {
      criado = await result.current.create(criarInput({ is_trial: true }));
    });
    expect(criado).toMatchObject({ status: 'trial' });
  });

  it('falha ao criar avisa com a mensagem do erro e propaga', async () => {
    const { result } = await montar();
    h.apiFetch.mockRejectedValueOnce(new Error('slug duplicado'));
    await expect(
      act(async () => { await result.current.create(criarInput()); }),
    ).rejects.toThrow('slug duplicado');
    expect(toast.error).toHaveBeenCalledWith('Não foi possível criar o cliente', {
      description: 'slug duplicado',
    });
  });
});

describe('TenantsProvider — update', () => {
  async function comUmCliente(over: Record<string, unknown> = {}) {
    h.apiFetch.mockResolvedValueOnce([dto(over)]);
    return montar();
  }

  it('id inexistente avisa e devolve null, sem chamar a API', async () => {
    const { result } = await comUmCliente();
    h.apiFetch.mockClear();
    let saida;
    await act(async () => {
      saida = await result.current.update('nao-existe', { name: 'X' });
    });
    expect(saida).toBeNull();
    expect(toast.error).toHaveBeenCalledWith('Cliente não encontrado');
    expect(h.apiFetch).not.toHaveBeenCalled();
  });

  it('transição para pausado chama /disable', async () => {
    const { result } = await comUmCliente({ status: 'active' });
    h.apiFetch.mockResolvedValueOnce(dto({ status: 'disabled' }));
    await act(async () => {
      await result.current.update('c1', { status: 'pausado' });
    });
    expect(h.apiFetch).toHaveBeenLastCalledWith(
      '/app/admin/customers/c1/disable',
      { method: 'PATCH', token: 'tok' },
    );
    expect(result.current.tenants[0]!.status).toBe('pausado');
    expect(result.current.customerMutationCount).toBe(1);
  });

  it('a volta do pausado chama /enable e leva só o status da resposta', async () => {
    const { result } = await comUmCliente({ status: 'disabled', memberCount: 4 });
    h.apiFetch.mockResolvedValueOnce(dto({ status: 'trial', memberCount: undefined }));
    await act(async () => {
      await result.current.update('c1', { status: 'ativo', paused_reason: undefined });
    });
    expect(h.apiFetch).toHaveBeenLastCalledWith(
      '/app/admin/customers/c1/enable',
      { method: 'PATCH', token: 'tok' },
    );
    expect(result.current.tenants[0]).toMatchObject({ status: 'trial', member_count: 4 });
    expect(result.current.customerMutationCount).toBe(1);
  });

  it('quem JÁ está pausado não chama /disable de novo', async () => {
    const { result } = await comUmCliente({ status: 'disabled' });
    h.apiFetch.mockClear();
    await act(async () => {
      await result.current.update('c1', { status: 'pausado' });
    });
    // Cai no merge local: nenhum campo persistível no patch.
    expect(h.apiFetch).not.toHaveBeenCalled();
    expect(result.current.customerMutationCount).toBe(0);
  });

  it('tools_enabled vai pelo endpoint dedicado', async () => {
    const { result } = await comUmCliente();
    h.apiFetch.mockResolvedValueOnce(dto());
    await act(async () => {
      await result.current.update('c1', {
        tools_enabled: { personas_sinteticas: false } as never,
      });
    });
    expect(h.apiFetch).toHaveBeenLastCalledWith(
      '/app/admin/customers/c1/tools',
      expect.objectContaining({ method: 'PATCH', token: 'tok' }),
    );
    expect(result.current.customerMutationCount).toBe(1);
  });

  it('campos persistíveis vão pelo PATCH do cliente', async () => {
    const { result } = await comUmCliente();
    h.apiFetch.mockResolvedValueOnce(dto({ name: 'Acme Nova' }));
    let saida;
    await act(async () => {
      saida = await result.current.update('c1', { name: 'Acme Nova', cnpj: '11' });
    });
    expect(h.apiFetch).toHaveBeenLastCalledWith(
      '/app/admin/customers/c1',
      expect.objectContaining({ method: 'PATCH', token: 'tok' }),
    );
    expect(saida).toMatchObject({ name: 'Acme Nova', cnpj: '11' });
    expect(result.current.customerMutationCount).toBe(1);
  });

  it('o id vai codificado na URL', async () => {
    h.apiFetch.mockResolvedValueOnce([dto({ id: 'a/b c' })]);
    const { result } = await montar();
    h.apiFetch.mockResolvedValueOnce(dto({ id: 'a/b c' }));
    await act(async () => {
      await result.current.update('a/b c', { name: 'X' });
    });
    expect(h.apiFetch).toHaveBeenLastCalledWith(
      '/app/admin/customers/a%2Fb%20c',
      expect.anything(),
    );
  });

  it('patch sem campo persistível faz merge local e não incrementa a contagem', async () => {
    const { result } = await comUmCliente();
    h.apiFetch.mockClear();
    let saida;
    await act(async () => {
      saida = await result.current.update('c1', { seats_limit: 50 });
    });
    expect(h.apiFetch).not.toHaveBeenCalled();
    expect(saida).toMatchObject({ seats_limit: 50 });
    expect(result.current.tenants[0]!.seats_limit).toBe(50);
    expect(result.current.customerMutationCount).toBe(0);
  });

  it('falha ao atualizar avisa e propaga', async () => {
    const { result } = await comUmCliente();
    h.apiFetch.mockRejectedValueOnce(new Error('403'));
    await expect(
      act(async () => { await result.current.update('c1', { name: 'X' }); }),
    ).rejects.toThrow('403');
    expect(toast.error).toHaveBeenCalledWith('Não foi possível atualizar o cliente', {
      description: '403',
    });
  });

  it('rejeição sem Error deixa a descrição do aviso indefinida', async () => {
    const { result } = await comUmCliente();
    h.apiFetch.mockRejectedValueOnce('opaco');
    await expect(
      act(async () => { await result.current.update('c1', { name: 'X' }); }),
    ).rejects.toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith('Não foi possível atualizar o cliente', {
      description: undefined,
    });
  });
});

describe('TenantsProvider — refresh manual e contrato do contexto', () => {
  it('refresh rebusca a lista', async () => {
    const { result } = await montar();
    h.apiFetch.mockResolvedValueOnce([dto({ id: 'c9' })]);
    await act(async () => { await result.current.refresh(); });
    expect(result.current.tenants.map((t) => t.id)).toEqual(['c9']);
  });

  it('useTenantsContext fora do provider é erro explícito', () => {
    expect(() => renderHook(() => useTenantsContext())).toThrow(
      'useTenantsContext must be used within TenantsProvider',
    );
  });
});

/* `GET /admin/customers` é a lista GLOBAL de clientes, restrita a mjv-* pelo
   RolesGuard. Como este provider é montado na raiz do App.tsx, sem gate, ele
   disparava a chamada para TODO usuário logado — e todo perfil não-MJV tomava
   403 e via o toast de erro a cada boot. */
describe('TenantsProvider — só conta MJV busca a lista global de clientes', () => {
  it('conta não-MJV não chama o endpoint nem mostra erro', async () => {
    h.isMjv = false;
    const { result } = renderHook(() => useTenantsContext(), { wrapper });

    // Nasce resolvido: não há carga a fazer, então não pode ficar "carregando".
    expect(result.current.loading).toBe(false);
    await waitFor(() => expect(result.current.tenants).toEqual([]));
    expect(h.apiFetch).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
  });

  it('refresh manual em conta não-MJV também não chama o endpoint', async () => {
    h.isMjv = false;
    const { result } = renderHook(() => useTenantsContext(), { wrapper });

    await act(async () => {
      await result.current.refresh();
    });

    expect(h.apiFetch).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('conta MJV segue buscando normalmente', async () => {
    h.isMjv = true;
    h.apiFetch.mockResolvedValueOnce([dto()]);
    const { result } = await montar();

    expect(h.apiFetch).toHaveBeenCalledWith('/app/admin/customers', { token: 'tok' });
    expect(result.current.tenants).toHaveLength(1);
  });
});
