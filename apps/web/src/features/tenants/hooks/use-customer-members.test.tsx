import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { useCustomerMembers } from './use-customer-members';
import { jsonResponse } from '@/test/fetch';

// O hook usa accessToken do useAuth; mockamos um token fixo.
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

vi.mock('sonner', () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

const memberDto = {
  id: 'm1',
  tenantId: 'c1',
  email: 'joao@cliente.com',
  name: 'João',
  appRole: 'customer-member',
  status: 'active',
  keycloakId: null,
  disabledAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const conviteDto = {
  id: 'inv-1',
  email: 'convidado@cliente.com',
  role: 'customer-member',
  expiresAt: '2026-09-18T12:00:00.000Z',
  createdAt: '2026-09-11T12:00:00.000Z',
  invitedBy: 'Ana Lima',
};

/**
 * Roteia a resposta pela URL, e NÃO pela ordem da chamada.
 *
 * ⚠️ Os mocks posicionais deste arquivo (`mockResolvedValueOnce` em cadeia)
 * quebravam inteiros quando o hook ganhava uma requisição a mais — foi o que
 * aconteceu ao acrescentar a busca de convites pendentes: a resposta do GET de
 * membros virou a do PATCH, e sete testes falharam por um motivo sem relação
 * nenhuma com o que afirmavam.
 *
 * Cada rota tem a sua FILA: o último item se repete, então um valor cobre
 * "responde sempre isso" e dois cobrem "antes e depois da mutação".
 */
function fetchRoteado(config: {
  members?: Response[];
  invitations?: Response[];
  mutacao?: Response[];
}) {
  const filas = {
    members: [...(config.members ?? [jsonResponse([memberDto])])],
    invitations: [...(config.invitations ?? [jsonResponse([])])],
    // Lista vazia, e não `undefined`: `invite` itera o corpo da resposta, então
    // um default sem corpo quebraria por um motivo que não é o do teste.
    mutacao: [...(config.mutacao ?? [jsonResponse([])])],
  };

  return vi.fn((url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET';
    const ehLeitura = metodo === 'GET';
    const fila = !ehLeitura
      ? filas.mutacao
      : url.includes('/invitations')
        ? filas.invitations
        : filas.members;
    const proxima = fila.length > 1 ? fila.shift() : fila[0];
    return Promise.resolve(proxima);
  });
}

beforeEach(() => {
  vi.restoreAllMocks();
});

describe('useCustomerMembers.updateRole', () => {
  it('faz PATCH na rota de role e dá refresh', async () => {
    const fetchMock = fetchRoteado({
      members: [jsonResponse([memberDto]), jsonResponse([{ ...memberDto, appRole: 'customer-admin' }])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.updateRole('m1', 'customer-admin');
    });

    // Confirma a chamada PATCH na rota correta com o body da role.
    const patchCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(patchCall).toBeDefined();
    expect(patchCall![0]).toContain('/app/admin/customers/c1/members/m1/role');
    expect(JSON.parse(patchCall![1].body as string)).toEqual({ role: 'customer-admin' });

    // Refresh trouxe a role atualizada.
    expect(result.current.members[0].role).toBe('customer-admin');
  });

  it('propaga erro quando o PATCH falha', async () => {
    globalThis.fetch = fetchRoteado({
      mutacao: [
        {
          ok: false,
          status: 403,
          statusText: 'Forbidden',
          text: () => Promise.resolve('MEMBER_ROLE_FORBIDDEN'),
        } as unknown as Response,
      ],
    });

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await expect(result.current.updateRole('m1', 'customer-admin')).rejects.toBeTruthy();
  });
});

describe('useCustomerMembers.remove', () => {
  it('faz DELETE na rota do membro e dá refresh (soft delete)', async () => {
    const fetchMock = fetchRoteado({
      members: [jsonResponse([memberDto]), jsonResponse([])],
      mutacao: [
        {
          ok: true,
          status: 204,
          headers: new Headers(),
          json: () => Promise.resolve(undefined),
        } as unknown as Response,
      ],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.remove('m1');
    });

    const deleteCall = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE');
    expect(deleteCall).toBeDefined();
    expect(deleteCall![0]).toContain('/app/admin/customers/c1/members/m1');
    expect(result.current.members.length).toBe(0);
  });
});

describe('useCustomerMembers.invite — MJV statuses', () => {
  it('resultado assigned → toast.success com email e "vinculado"', async () => {
    const fetchMock = fetchRoteado({
      mutacao: [jsonResponse([{ email: 'ana@mjv.com.br', status: 'assigned' }])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.invite([{ email: 'ana@mjv.com.br' }]);
    });

    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining('ana@mjv.com.br'),
    );
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('vinculado'));
  });

  it('resultado already_assigned → toast.error com email e "não pode ser associado novamente"', async () => {
    const fetchMock = fetchRoteado({
      mutacao: [jsonResponse([{ email: 'carlos@mjv.com.br', status: 'already_assigned' }])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.invite([{ email: 'carlos@mjv.com.br' }]);
    });

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('carlos@mjv.com.br'),
    );
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining('não pode ser associado novamente'),
    );
  });

  // `provisioned_pending` saiu do contrato do backend em 18/08 (o convite MJV sem
  // cadastro agora cria o usuário e vincula na hora, devolvendo `assigned`). O toast
  // antigo anunciava "Conta criada no Keycloak" — sistema que não existe mais.
  it('nenhum toast menciona o Keycloak', async () => {
    const fetchMock = fetchRoteado({
      mutacao: [jsonResponse([{ email: 'novo@mjv.com.br', status: 'assigned' }])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.invite([{ email: 'novo@mjv.com.br' }]);
    });

    const todosOsToasts = [toast.success, toast.error, toast.warning]
      .flatMap((fn) => (fn as ReturnType<typeof vi.fn>).mock.calls)
      .map((args) => String(args[0]))
      .join(' ');
    expect(todosOsToasts).not.toContain('Keycloak');
    expect(toast.warning).not.toHaveBeenCalled();
  });

  // A lista exibida no drill-in vem do `overview`, não deste hook — sem o aviso, o
  // re-fetch acontece e é descartado, e a tela fica com dados velhos após o convite.
  describe('onMutated — aviso para quem exibe a lista', () => {
    const casos: Array<[string, (r: ReturnType<typeof useCustomerMembers>) => Promise<void>]> = [
      ['invite', (r) => r.invite([{ email: 'novo@ex.com' }])],
      ['updateRole', (r) => r.updateRole('m-1', 'customer-admin')],
      ['remove', (r) => r.remove('m-1')],
      ['disable', (r) => r.disable('m-1')],
      ['enable', (r) => r.enable('m-1')],
      ['updateFeatureFlags', (r) => r.updateFeatureFlags('m-1', [{ name: 'x', enable: true }])],
    ];

    it.each(casos)('%s dispara onMutated', async (_nome, acao) => {
      const fetchMock = fetchRoteado({ members: [jsonResponse([memberDto]), jsonResponse([])] });
      globalThis.fetch = fetchMock;
      const onMutated = vi.fn();

      const { result } = renderHook(() => useCustomerMembers('c1', 0, onMutated));
      await waitFor(() => expect(result.current.members.length).toBe(1));

      await act(async () => {
        await acao(result.current);
      });

      expect(onMutated).toHaveBeenCalledTimes(1);
    });

    it('o GET de /members é refeito após a mutação', async () => {
      const fetchMock = fetchRoteado({
        members: [jsonResponse([memberDto]), jsonResponse([memberDto, memberDto])],
        mutacao: [jsonResponse([])],
      });
      globalThis.fetch = fetchMock;

      const { result } = renderHook(() => useCustomerMembers('c1'));
      await waitFor(() => expect(result.current.members.length).toBe(1));

      await act(async () => {
        await result.current.invite([{ email: 'novo@ex.com' }]);
      });

      await waitFor(() => expect(result.current.members.length).toBe(2));
      const urlsGet = fetchMock.mock.calls
        .map((c) => String(c[0]))
        .filter((u) => u.includes('/members') && !u.includes('/invite'));
      expect(urlsGet.length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('useCustomerMembers.disable/enable', () => {
  it('disable faz PATCH na rota .../disable e dá refresh', async () => {
    const fetchMock = fetchRoteado({
      members: [jsonResponse([memberDto]), jsonResponse([{ ...memberDto, status: 'disabled' }])],
      mutacao: [jsonResponse({ ...memberDto, status: 'disabled' })],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.disable('m1');
    });

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => init?.method === 'PATCH' && String(url).endsWith('/disable'),
    );
    expect(patchCall).toBeDefined();
    expect(patchCall![0]).toContain('/app/admin/customers/c1/members/m1/disable');
    expect(result.current.members[0].status).toBe('inactive');
  });

  it('enable faz PATCH na rota .../enable e dá refresh', async () => {
    const fetchMock = fetchRoteado({
      members: [
        jsonResponse([{ ...memberDto, status: 'disabled' }]),
        jsonResponse([{ ...memberDto, status: 'active' }]),
      ],
      mutacao: [jsonResponse({ ...memberDto, status: 'active' })],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.members.length).toBe(1));

    await act(async () => {
      await result.current.enable('m1');
    });

    const patchCall = fetchMock.mock.calls.find(
      ([url, init]) => init?.method === 'PATCH' && String(url).endsWith('/enable'),
    );
    expect(patchCall).toBeDefined();
    expect(patchCall![0]).toContain('/app/admin/customers/c1/members/m1/enable');
    expect(result.current.members[0].status).toBe('active');
  });
});

describe('useCustomerMembers — convites pendentes', () => {
  it('busca os convites do cliente escopado pela URL', async () => {
    const fetchMock = fetchRoteado({ invitations: [jsonResponse([conviteDto])] });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    const get = fetchMock.mock.calls.find(([url]) => String(url).includes('/invitations'));
    expect(get![0]).toContain('/app/admin/customers/c1/invitations');
    expect(result.current.invitations[0]!.email).toBe('convidado@cliente.com');
  });

  it('sem customerId não busca convite nenhum', async () => {
    const fetchMock = fetchRoteado({});
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers(undefined));
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/invitations'))).toBe(false);
    expect(result.current.invitations).toEqual([]);
  });

  it('reenviar chama a rota de resend e avisa que o link anterior morreu', async () => {
    const fetchMock = fetchRoteado({ invitations: [jsonResponse([conviteDto])] });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    await act(async () => {
      await result.current.resendInvitation('inv-1');
    });

    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST');
    expect(post![0]).toContain('/app/admin/customers/c1/invitations/inv-1/resend');
    // O reenvio rotaciona o token: quem administra precisa saber que o link
    // anterior parou de valer, senão supõe que os dois funcionam.
    expect(toast.success).toHaveBeenCalledWith(expect.stringContaining('deixou de valer'));
  });

  // ⚠️ A propriedade que interessa: revogar muda a lista de convites E a de
  // membros/assentos. As duas leituras compartilham a chave de invalidação.
  it('revogar invalida a MESMA chave da lista de membros', async () => {
    const fetchMock = fetchRoteado({
      members: [jsonResponse([memberDto]), jsonResponse([memberDto])],
      invitations: [jsonResponse([conviteDto]), jsonResponse([])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useCustomerMembers('c1'));
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    await act(async () => {
      await result.current.revokeInvitation('inv-1');
    });

    const del = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'DELETE');
    expect(del![0]).toContain('/app/admin/customers/c1/invitations/inv-1');
    await waitFor(() => expect(result.current.invitations).toHaveLength(0));

    const getsDeMembros = fetchMock.mock.calls
      .map((c) => String(c[0]))
      .filter((u) => u.includes('/members') && !u.includes('/invite'));
    expect(getsDeMembros.length).toBeGreaterThanOrEqual(2);
  });

  it('revogar avisa quem exibe a lista (onMutated)', async () => {
    globalThis.fetch = fetchRoteado({ invitations: [jsonResponse([conviteDto])] });
    const onMutated = vi.fn();

    const { result } = renderHook(() => useCustomerMembers('c1', 0, onMutated));
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    await act(async () => {
      await result.current.revokeInvitation('inv-1');
    });

    expect(onMutated).toHaveBeenCalledTimes(1);
  });
});
