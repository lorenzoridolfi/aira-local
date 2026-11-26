import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MOCK_MEMBERS } from '@/mocks';
import { TenantOverviewView } from './TenantOverviewView';
import type { Member } from '../../types';

vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ user: { email: 'viewer@acme.com', appRole: 'customer-admin' } }),
}));
vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({ tenants: [] }),
}));
vi.mock('@/hooks/use-confirm', () => ({ useConfirm: () => () => Promise.resolve(true) }));
vi.mock('../member-accordion/MemberAuditPanel', () => ({ MemberAuditPanel: () => null }));
vi.mock('../member-accordion/FeatureToggleMatrix', () => ({ FeatureToggleMatrix: () => null }));

// A sonda fica: se alguém remontar o painel nesta tela, o teste de ausência abaixo
// falha aqui em vez de deixar a seção Auditoria voltar em silêncio.
vi.mock('@/features/tenants/components/OperationsPanel', () => ({
  OperationsPanel: () => <div data-testid="operations-panel" />,
}));

const orgAccessMock = vi.hoisted(() => vi.fn());
vi.mock('../../hooks/use-org-access', () => ({ useOrgAccess: orgAccessMock }));

const MEMBROS: Member[] = [
  {
    id: 'm1',
    full_name: 'Joana Ribeiro',
    email: 'joana@acme.com',
    role: 'customer-admin',
    status: 'active',
    last_access_at: '2026-09-01T12:00:00.000Z',
  },
  {
    id: 'm2',
    full_name: 'Pedro Aguiar',
    email: 'pedro@acme.com',
    role: 'customer-member',
    status: 'active',
    last_access_at: null,
  },
];

const CONVITE = {
  id: 'inv-1',
  email: 'convidado@acme.com',
  role: 'customer-member',
  expiresAt: '2026-09-18T12:00:00.000Z',
  createdAt: '2026-09-11T12:00:00.000Z',
  invitedBy: 'Joana Ribeiro',
};

const refresh = vi.fn();
const resendInvitation = vi.fn();
const revokeInvitation = vi.fn();

function estado(over: Record<string, unknown> = {}) {
  return {
    organizationId: 'org-1',
    organizationStatus: 'ativo',
    members: MEMBROS,
    seatsUsed: 2,
    seatsLimit: 10,
    planName: 'Growth',
    loading: false,
    error: null,
    refresh,
    invite: vi.fn(),
    changeRole: vi.fn(),
    remove: vi.fn(),
    invitations: [],
    invitationsLoading: false,
    resendInvitation,
    revokeInvitation,
    ...over,
  };
}

beforeEach(() => {
  refresh.mockClear();
  resendInvitation.mockClear();
  revokeInvitation.mockClear();
  orgAccessMock.mockReturnValue(estado());
});

describe('TenantOverviewView', () => {
  it('em carregamento, mostra o esqueleto da lista', () => {
    orgAccessMock.mockReturnValue(estado({ loading: true, members: [], organizationId: null }));

    render(<TenantOverviewView />);

    expect(screen.getByLabelText('Carregando usuários')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  // AC OAM-US-01.4 — nunca um "Carregando…" permanente.
  it('em erro, mostra a mensagem e a ação de tentar de novo', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(estado({ error: 'falhou', members: [], organizationId: null, loading: false }));

    render(<TenantOverviewView />);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText('Não foi possível carregar os usuários')).toBeInTheDocument();
    expect(screen.queryByText('Carregando…')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('carregado, renderiza os usuários vindos do hook', () => {
    render(<TenantOverviewView />);

    const tabela = screen.getByRole('table');
    expect(within(tabela).getByText('Joana Ribeiro')).toBeInTheDocument();
    expect(within(tabela).getByText('Pedro Aguiar')).toBeInTheDocument();
  });

  // A Auditoria não é do customer-admin: o endpoint por trás dela é restrito a perfis
  // MJV. Era a única seção que o OperationsPanel entregava nesta tela, então o painel
  // inteiro saiu — o que esta asserção fixa.
  it('não renderiza o painel de operações, e com ele nenhuma seção de Auditoria', () => {
    render(<TenantOverviewView />);

    expect(screen.queryByTestId('operations-panel')).not.toBeInTheDocument();
    expect(screen.queryByText(/Auditoria/i)).not.toBeInTheDocument();
  });

  // NFR-OAM-004
  it('nenhum nome de MOCK_MEMBERS alcança a tela', () => {
    render(<TenantOverviewView />);

    for (const mock of MOCK_MEMBERS) {
      expect(screen.queryByText(mock.full_name)).not.toBeInTheDocument();
    }
  });

  // RN-OAM-010 — o contador vem do backend, não de `members.length`.
  it('o contador de assentos usa o valor do hook', () => {
    orgAccessMock.mockReturnValue(estado({ seatsUsed: 5, seatsLimit: 12 }));

    render(<TenantOverviewView />);

    expect(screen.getByText('5/12')).toBeInTheDocument();
  });

  // Sem teto não há denominador: mostrar "5/10" com um 10 que não existe é o
  // mesmo tipo de invenção que o painel MJV faz (`plan?.seats ?? 10`).
  it('sem teto, o contador mostra só os usados', () => {
    orgAccessMock.mockReturnValue(estado({ seatsUsed: 5, seatsLimit: null }));

    render(<TenantOverviewView />);

    expect(screen.getByText('5 assentos usados')).toBeInTheDocument();
    expect(screen.queryByText(/^5\/\d+$/)).not.toBeInTheDocument();
  });

  it('sem teto com um único assento, o texto vai no singular', () => {
    orgAccessMock.mockReturnValue(estado({ seatsUsed: 1, seatsLimit: null }));

    render(<TenantOverviewView />);

    expect(screen.getByText('1 assento usado')).toBeInTheDocument();
  });

  it('organização pausada explica por que o convite está indisponível', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(estado({ organizationStatus: 'pausado' }));

    render(<TenantOverviewView />);

    await user.hover(screen.getByRole('button', { name: 'Convidar' }));
    expect(
      await screen.findAllByText('Reative o cliente para convidar usuários'),
    ).not.toHaveLength(0);
  });

  // RN-OAM-009 / D3 — desativar segue exclusivo do mjv-admin.
  it('não oferece desativar usuário', async () => {
    const user = userEvent.setup();
    render(<TenantOverviewView />);

    const linha = within(screen.getByRole('table')).getByText('Pedro Aguiar').closest('tr')!;
    await user.click(within(linha).getByRole('button', { name: 'Mais ações' }));

    expect(screen.queryByRole('menuitem', { name: /Desativar usuário/ })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Remover/ })).toBeInTheDocument();
  });
});

// Cada mutação reabre o `loading` do useFetch. Trocar a lista por um esqueleto
// nessa hora seria pisca-pisca a cada convite ou remoção.
describe('TenantOverviewView — revalidação após mutação', () => {
  it('com dados já carregados, um novo loading não volta ao esqueleto', () => {
    orgAccessMock.mockReturnValue(estado({ loading: true }));

    render(<TenantOverviewView />);

    expect(screen.queryByLabelText('Carregando usuários')).not.toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Joana Ribeiro')).toBeInTheDocument();
  });

  it('erro de revalidação não apaga a lista já em tela', () => {
    orgAccessMock.mockReturnValue(estado({ error: 'falhou na revalidação' }));

    render(<TenantOverviewView />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(within(screen.getByRole('table')).getByText('Joana Ribeiro')).toBeInTheDocument();
  });
});

// CLA-US-04 / D12 — a seção existe nas duas telas; esta é a do cliente.
describe('TenantOverviewView — convites pendentes', () => {
  it('lista os convites pendentes abaixo dos usuários', () => {
    orgAccessMock.mockReturnValue(estado({ invitations: [CONVITE] }));

    render(<TenantOverviewView />);

    expect(screen.getByText('Convites pendentes')).toBeInTheDocument();
    expect(screen.getByText('convidado@acme.com')).toBeInTheDocument();
  });

  // AC 2 — sem pendente, a seção não polui a tela.
  it('sem convite pendente, a seção não aparece', () => {
    render(<TenantOverviewView />);

    expect(screen.queryByText('Convites pendentes')).not.toBeInTheDocument();
  });

  it('revogar chama o hook com o id do convite', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(estado({ invitations: [CONVITE] }));

    render(<TenantOverviewView />);
    await user.click(screen.getByRole('button', { name: /Revogar convite de convidado@acme.com/i }));

    expect(revokeInvitation).toHaveBeenCalledWith('inv-1');
  });

  it('reenviar chama o hook com o id do convite', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(estado({ invitations: [CONVITE] }));

    render(<TenantOverviewView />);
    await user.click(screen.getByRole('button', { name: /^Reenviar$/i }));

    expect(resendInvitation).toHaveBeenCalledWith('inv-1');
  });

  // ⚠️ A resposta nunca carrega token, e a tela também não pode inventar um.
  it('nenhum token aparece na tela', () => {
    orgAccessMock.mockReturnValue(estado({ invitations: [CONVITE] }));

    const { container } = render(<TenantOverviewView />);

    expect(container.textContent?.toLowerCase()).not.toContain('token');
  });
});

// RN-CLA-025 — a precedência entre os dois bloqueios.
describe('TenantOverviewView — assentos esgotados', () => {
  it('com assentos cheios, avisa e desabilita o convite', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(estado({ seatsUsed: 10, seatsLimit: 10 }));

    render(<TenantOverviewView />);

    expect(screen.getByText(/Todos os 10 assentos estão ocupados/i)).toBeInTheDocument();
    await user.hover(screen.getByRole('button', { name: 'Convidar' }));
    expect(await screen.findAllByText(/Sem assentos disponíveis/i)).not.toHaveLength(0);
  });

  // Pausado é o bloqueio mais forte: mandar contratar assentos seria inútil.
  it('pausado tem precedência sobre assentos esgotados', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(
      estado({ organizationStatus: 'pausado', seatsUsed: 10, seatsLimit: 10 }),
    );

    render(<TenantOverviewView />);

    expect(screen.queryByText(/Todos os 10 assentos estão ocupados/i)).not.toBeInTheDocument();
    await user.hover(screen.getByRole('button', { name: 'Convidar' }));
    expect(await screen.findAllByText('Reative o cliente para convidar usuários')).not.toHaveLength(0);
  });

  // ⚠️ Estes três testes já foram UM, e ele afirmava o contrário: enquanto o DTO
  // achatava "sem teto" em `0`, a tela precisava ignorar o `0` para não proibir
  // de convidar toda organização sem plano. A guarda era certa e o dado é que
  // estava errado — e foi por isso que o bug de 14/09/2026 escapou: o `0` também
  // chegava ao modal de convite, que NÃO tinha essa guarda e bloqueava.
  // Agora `null` carrega "sem teto" e o `0` volta a significar zero assentos.
  it('plano sem teto (null) nunca esgota e libera o convite', () => {
    orgAccessMock.mockReturnValue(estado({ seatsUsed: 4, seatsLimit: null }));

    render(<TenantOverviewView />);

    expect(screen.queryByText(/assentos estão ocupados/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Convidar' })).not.toHaveAttribute('aria-disabled');
  });

  it('limite 0 é zero assentos de verdade, e esgota', async () => {
    const user = userEvent.setup();
    orgAccessMock.mockReturnValue(estado({ seatsUsed: 0, seatsLimit: 0 }));

    render(<TenantOverviewView />);

    // O par do teste acima. Se os dois valores voltarem a colapsar num só, um
    // deles passa a mentir — e o que mentia bloqueava quem podia convidar.
    await user.hover(screen.getByRole('button', { name: 'Convidar' }));
    expect(await screen.findAllByText(/Sem assentos disponíveis/i)).not.toHaveLength(0);
  });
});
