import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { useOrgAccess } from './use-org-access';
import { jsonResponse } from '@/test/fetch';

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ accessToken: 'fake-token' }),
}));

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const overview = (over: Record<string, unknown> = {}) => ({
  organization: { id: 'org-1', name: 'Acme', status: 'active' },
  seats: { used: 7, limit: 10 },
  // O plano não tem ferramentas (spec `ferramentas-so-no-tenant`): só o nome.
  plan: {
    name: 'Growth',
  },
  members: [
    {
      id: 'm1',
      name: 'Ana Lima',
      email: 'ana@acme.com',
      role: 'customer-admin',
      status: 'active',
      lastAccessAt: '2026-09-01T12:00:00.000Z',
      featureFlags: [{ name: 'ai_squad', enable: false }],
    },
    {
      id: 'm2',
      name: 'Bruno',
      email: 'bruno@acme.com',
      role: 'customer-member',
      status: 'inactive',
      lastAccessAt: null,
    },
  ],
  ...over,
});

const convite = (over: Record<string, unknown> = {}) => ({
  id: 'inv-1',
  email: 'convidado@acme.com',
  role: 'customer-member',
  expiresAt: '2026-09-18T12:00:00.000Z',
  createdAt: '2026-09-11T12:00:00.000Z',
  invitedBy: 'Ana Lima',
  ...over,
});

/**
 * Roteia a resposta pela URL, e NÃO pela ordem da chamada.
 *
 * ⚠️ Os mocks posicionais que este arquivo usava (`mockResolvedValueOnce` em
 * cadeia) quebravam inteiros no dia em que o hook passou a fazer uma requisição
 * a mais — foi exatamente o que aconteceu quando `useOrgAccess` ganhou a busca
 * de convites pendentes: a resposta do overview virou a do POST, e cinco testes
 * falharam por um motivo que não tinha nada a ver com o que eles afirmavam.
 *
 * Cada rota tem a sua FILA: o último item se repete, então um único valor cobre
 * "responde sempre isso" e dois cobrem "antes e depois da mutação".
 */
function fetchRoteado(config: {
  overview?: Response[];
  invitations?: Response[];
  mutacao?: Response[];
}) {
  const filas = {
    overview: [...(config.overview ?? [jsonResponse(overview())])],
    invitations: [...(config.invitations ?? [jsonResponse([])])],
    mutacao: [...(config.mutacao ?? [jsonResponse(undefined)])],
  };

  // A assinatura declara `init` mesmo sem usá-lo: sem ele, o tipo de
  // `mock.calls` vira uma tupla de um elemento só e os `find(([, init]) => …)`
  // dos testes param de compilar.
  return vi.fn((url: string, _init?: RequestInit) => {
    const fila = url.includes('/organization/invitations')
      ? filas.invitations
      : url.includes('/organization/overview')
        ? filas.overview
        : filas.mutacao;
    const proxima = fila.length > 1 ? fila.shift() : fila[0];
    return Promise.resolve(proxima);
  });
}

/** Resposta de erro do api-app: corpo `{ code, message }` com o status real. */
const erroDeNegocio = (status: number, code: string, message: string) =>
  ({
    ok: false,
    status,
    statusText: 'Error',
    text: () => Promise.resolve(JSON.stringify({ code, message })),
  }) as unknown as Response;

beforeEach(() => {
  vi.restoreAllMocks();
  vi.mocked(toast.error).mockClear();
});

describe('useOrgAccess — carga', () => {
  it('lê a rota self-scoped, sem identificador de organização', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(overview()));
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchMock.mock.calls[0]![0]).toContain('/app/admin/organization/overview');
    expect(fetchMock.mock.calls[0]![0]).not.toContain('org-1');
  });

  it('expõe membros, assentos e plano', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(overview()));

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    expect(result.current.seatsUsed).toBe(7);
    expect(result.current.seatsLimit).toBe(10);
    expect(result.current.planName).toBe('Growth');
    expect(result.current.organizationStatus).toBe('ativo');
    expect(result.current.members[0]).toEqual({
      id: 'm1',
      full_name: 'Ana Lima',
      email: 'ana@acme.com',
      role: 'customer-admin',
      status: 'active',
      last_access_at: '2026-09-01T12:00:00.000Z',
      feature_flags: [{ name: 'ai_squad', enable: false }],
    });
    expect(result.current.members[1].status).toBe('inactive');
  });

  // O bug de 14/09/2026 morava exatamente aqui: o `null` do backend ("plano sem
  // teto") era achatado em `0` por um `??`, e a tela lia `0` como zero assentos.
  it('plano sem teto chega como null, não como 0', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse(overview({ seats: { used: 4, limit: null } })));

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.seatsLimit).toBeNull();
    expect(result.current.seatsUsed).toBe(4);
  });

  // Ausência não é informação: só o `null` EXPLÍCITO libera o cap. Sem esta
  // distinção, uma resposta truncada passaria a valer como "assentos infinitos".
  it('seats ausente no payload vira 0, não null', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(jsonResponse(overview({ seats: undefined })));

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.seatsLimit).toBe(0);
  });

  // AC OAM-US-01.4 — nunca um "Carregando…" permanente.
  it('carga que falha preenche error e sai de loading', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Server Error',
      text: () => Promise.resolve('boom'),
    } as unknown as Response);

    const { result } = renderHook(() => useOrgAccess());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(result.current.members).toEqual([]);
  });

  it('organização pausada chega traduzida para a UI', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(overview({ organization: { id: 'org-1', name: 'Acme', status: 'disabled' } })),
      );

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.organizationStatus).toBe('pausado');
  });
});

describe('useOrgAccess — mutações', () => {
  it('changeRole faz PATCH na organização do overview e invalida a lista', async () => {
    const depois = overview({
      seats: { used: 7, limit: 10 },
      members: [
        {
          id: 'm1',
          name: 'Ana Lima',
          email: 'ana@acme.com',
          role: 'customer-admin',
          status: 'active',
          lastAccessAt: null,
        },
        {
          id: 'm2',
          name: 'Bruno',
          email: 'bruno@acme.com',
          role: 'customer-admin',
          status: 'active',
          lastAccessAt: null,
        },
      ],
    });
    const fetchMock = fetchRoteado({
      overview: [jsonResponse(overview()), jsonResponse(depois)],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await act(async () => {
      await result.current.changeRole('m2', 'customer-admin');
    });

    const patch = fetchMock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(patch![0]).toContain('/app/admin/customers/org-1/members/m2/role');
    expect(JSON.parse(patch![1].body as string)).toEqual({ role: 'customer-admin' });
    await waitFor(() => expect(result.current.members[1].role).toBe('customer-admin'));
  });

  it('remove faz DELETE e invalida a lista e o contador de assentos', async () => {
    const depois = overview({
      seats: { used: 6, limit: 10 },
      members: [
        {
          id: 'm1',
          name: 'Ana Lima',
          email: 'ana@acme.com',
          role: 'customer-admin',
          status: 'active',
          lastAccessAt: null,
        },
      ],
    });
    const fetchMock = fetchRoteado({
      overview: [jsonResponse(overview()), jsonResponse(depois)],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await act(async () => {
      await result.current.remove('m2');
    });

    const del = fetchMock.mock.calls.find(([, init]) => init?.method === 'DELETE');
    expect(del![0]).toContain('/app/admin/customers/org-1/members/m2');
    await waitFor(() => expect(result.current.seatsUsed).toBe(6));
    expect(result.current.members).toHaveLength(1);
  });

  it('invite faz POST e invalida a lista', async () => {
    const fetchMock = fetchRoteado({
      overview: [jsonResponse(overview()), jsonResponse(overview({ seats: { used: 8, limit: 10 } }))],
      mutacao: [jsonResponse([{ email: 'novo@acme.com', status: 'invited' }])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await act(async () => {
      await result.current.invite([{ email: 'novo@acme.com', role: 'customer-member' }]);
    });

    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(post![0]).toContain('/app/admin/customers/org-1/members/invite');
    await waitFor(() => expect(result.current.seatsUsed).toBe(8));
  });
});

describe('useOrgAccess — convites pendentes', () => {
  it('lê os convites da rota self-scoped, sem identificador de organização', async () => {
    const fetchMock = fetchRoteado({ invitations: [jsonResponse([convite()])] });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    const get = fetchMock.mock.calls.find(([url]) =>
      (url as string).includes('/organization/invitations'),
    );
    expect(get).toBeTruthy();
    expect(get![0]).not.toContain('org-1');
    expect(result.current.invitations[0]!.email).toBe('convidado@acme.com');
  });

  it('a resposta não traz token nem hash', async () => {
    globalThis.fetch = fetchRoteado({ invitations: [jsonResponse([convite()])] });

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    const serializado = JSON.stringify(result.current.invitations).toLowerCase();
    expect(serializado).not.toContain('token');
    expect(serializado).not.toContain('hash');
  });

  it('reenviar chama a rota de resend e revalida', async () => {
    const fetchMock = fetchRoteado({
      invitations: [jsonResponse([convite()]), jsonResponse([convite({ expiresAt: '2026-09-25T12:00:00.000Z' })])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    await act(async () => {
      await result.current.resendInvitation('inv-1');
    });

    const post = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'POST');
    expect(post![0]).toContain('/app/admin/customers/org-1/invitations/inv-1/resend');
    await waitFor(() =>
      expect(result.current.invitations[0]!.expiresAt).toBe('2026-09-25T12:00:00.000Z'),
    );
  });

  // ⚠️ A propriedade que interessa: revogar muda a lista de convites E o
  // contador de assentos. Se as duas leituras usassem chaves de invalidação
  // diferentes, o número de assentos continuaria mostrando o convite revogado.
  it('revogar invalida a MESMA chave da lista e do contador de assentos', async () => {
    const fetchMock = fetchRoteado({
      overview: [jsonResponse(overview()), jsonResponse(overview({ seats: { used: 6, limit: 10 } }))],
      invitations: [jsonResponse([convite()]), jsonResponse([])],
    });
    globalThis.fetch = fetchMock;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.invitations.length).toBe(1));
    expect(result.current.seatsUsed).toBe(7);

    await act(async () => {
      await result.current.revokeInvitation('inv-1');
    });

    const del = fetchMock.mock.calls.find(([, init]) => (init as RequestInit)?.method === 'DELETE');
    expect(del![0]).toContain('/app/admin/customers/org-1/invitations/inv-1');
    await waitFor(() => expect(result.current.invitations).toHaveLength(0));
    expect(result.current.seatsUsed).toBe(6);
  });

  it('falha ao revogar mostra mensagem e não engole o erro', async () => {
    globalThis.fetch = fetchRoteado({
      invitations: [jsonResponse([convite()])],
      mutacao: [erroDeNegocio(404, 'INVITATION_NOT_FOUND', 'Convite não encontrado')],
    });

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.invitations.length).toBe(1));

    await expect(result.current.revokeInvitation('inv-1')).rejects.toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith('Convite não encontrado');
  });
});

// NFR-OAM-002 — erro de negócio chega com a mensagem do backend, não a genérica.
describe('useOrgAccess — mensagens de erro de negócio', () => {
  it('LAST_ACTIVE_ADMIN mostra a mensagem do backend', async () => {
    const mensagem = 'A organização precisa de pelo menos um admin ativo.';
    globalThis.fetch = fetchRoteado({
      mutacao: [erroDeNegocio(409, 'LAST_ACTIVE_ADMIN', mensagem)],
    });

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await expect(result.current.changeRole('m1', 'customer-member')).rejects.toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith(mensagem);
  });

  it('SEATS_LIMIT_EXCEEDED mostra a mensagem do backend', async () => {
    const mensagem = 'Limite de assentos do plano atingido';
    globalThis.fetch = fetchRoteado({
      mutacao: [erroDeNegocio(422, 'SEATS_LIMIT_EXCEEDED', mensagem)],
    });

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await expect(
      result.current.invite([{ email: 'novo@acme.com', role: 'customer-member' }]),
    ).rejects.toBeTruthy();
    expect(toast.error).toHaveBeenCalledWith(mensagem);
  });

  it('falha sem corpo de negócio cai na mensagem genérica, sem vazar o corpo', async () => {
    globalThis.fetch = fetchRoteado({
      mutacao: [
        {
          ok: false,
          status: 502,
          statusText: 'Bad Gateway',
          text: () => Promise.resolve('Cannot DELETE /app/admin/customers/org-1/members/m2'),
        } as unknown as Response,
      ],
    });

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await expect(result.current.remove('m2')).rejects.toBeTruthy();
    const mensagem = vi.mocked(toast.error).mock.calls[0]![0] as string;
    expect(mensagem).toBe('Não foi possível remover o usuário. Tente novamente.');
    expect(mensagem).not.toContain('/app/admin');
  });
});

// O plano não tem ferramentas (spec `ferramentas-so-no-tenant`): o hook expõe
// só o nome dele, e nenhuma ferramenta.
describe('useOrgAccess — plano sem ferramentas', () => {
  it('expõe o nome do plano e nenhuma ferramenta dele', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(overview()));

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    expect(result.current.planName).toBe('Growth');
    expect(Object.keys(result.current).filter((k) => k.startsWith('plan'))).toEqual(['planName']);
  });

  it('organização sem plano expõe planName null', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(overview({ plan: null })));

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    expect(result.current.planName).toBeNull();
  });
});

describe('useOrgAccess — flags do membro', () => {
  it('grava na rota self-scoped, sem identificador de organização', async () => {
    const fetchMock = fetchRoteado({});
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await act(async () => {
      await result.current.changeFeatureFlags('m1', [{ name: 'ai_squad', enable: true }]);
    });

    const chamada = fetchMock.mock.calls.find(([url]) => String(url).includes('/feature-flags'))!;
    expect(String(chamada[0])).toContain('/app/admin/organization/members/m1/feature-flags');
    // O `:customerId` do CustomerMembersController segue fechado ao
    // customer-admin: o que mudou é a rota, que não tem o segmento.
    expect(String(chamada[0])).not.toContain('/customers/');
    expect(chamada[1]!.method).toBe('PATCH');
    expect(JSON.parse(String(chamada[1]!.body))).toEqual({
      flags: [{ name: 'ai_squad', enable: true }],
    });
  });

  it('revalida a lista depois de gravar', async () => {
    const fetchMock = fetchRoteado({
      overview: [jsonResponse(overview()), jsonResponse(overview())],
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));
    const antes = fetchMock.mock.calls.filter(([url]) =>
      String(url).includes('/organization/overview'),
    ).length;

    await act(async () => {
      await result.current.changeFeatureFlags('m1', [{ name: 'ai_squad', enable: false }]);
    });

    await waitFor(() => {
      const depois = fetchMock.mock.calls.filter(([url]) =>
        String(url).includes('/organization/overview'),
      ).length;
      expect(depois).toBeGreaterThan(antes);
    });
  });

  // A recusa do backend é mensagem de NEGÓCIO: diz o que o admin precisa para
  // agir. Cair no texto genérico esconderia o motivo.
  it('erro de negócio mostra a mensagem do backend e não engole o erro', async () => {
    const fetchMock = fetchRoteado({
      mutacao: [
        erroDeNegocio(422, 'MEMBER_NOT_IN_TENANT', 'Membro não pertence a esta conta'),
      ],
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { result } = renderHook(() => useOrgAccess());
    await waitFor(() => expect(result.current.members.length).toBe(2));

    await act(async () => {
      await expect(
        result.current.changeFeatureFlags('m1', [{ name: 'ai_squad', enable: true }]),
      ).rejects.toThrow();
    });

    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Membro não pertence'));
  });
});
