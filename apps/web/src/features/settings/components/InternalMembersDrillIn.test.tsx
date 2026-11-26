import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { Member } from '../types';
import { InternalMembersDrillIn } from './InternalMembersDrillIn';

const mutateMock = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

// Captura onToggleRole para testar a inversão de role via handlerToggleRole.
let capturedOnToggleRole: ((id: string, role: Member['role']) => void) | undefined;

// Isola o wrapper: MembersList e OperationsPanel são testados em outro lugar
// e arrastam providers (Auth/Tenants). Aqui só nos interessa que o wrapper
// (1) entrega os members do hook pro MembersList e (2) liga busca/role/pager.
vi.mock('./MembersList', () => ({
  MembersList: (props: {
    members?: Member[];
    onToggleRole?: (id: string, role: Member['role']) => void;
  }) => {
    capturedOnToggleRole = props.onToggleRole;
    return (
      <ul data-testid="members-list">
        {(props.members ?? []).map((m) => (
          <li key={m.id}>{m.full_name}</li>
        ))}
      </ul>
    );
  },
}));

vi.mock('@/features/tenants/components/OperationsPanel', () => ({
  OperationsPanel: () => <div data-testid="operations-panel" />,
}));

vi.mock('@/features/admin/hooks/use-update-internal-member-role', () => ({
  useUpdateInternalMemberRole: () => ({ mutate: mutateMock, loading: false }),
}));

vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ user: { name: 'Agent Test', email: 'agent@mjv.com.br' } }),
}));

vi.mock('@/providers/TenantsProvider', () => ({
  useTenantsContext: () => ({ customerMutationCount: 0 }),
}));

// Hook paginado — mockado pra ser determinístico (sem rede).
const setPage = vi.fn();
const setSearch = vi.fn();
const setRole = vi.fn();

const hookState = {
  members: [] as Member[],
  total: 0,
  page: 1,
  setPage,
  search: '',
  setSearch,
  role: undefined as 'admin' | 'member' | undefined,
  setRole,
  loading: false,
  error: null as string | null,
  limit: 10,
};

vi.mock('@/features/admin/hooks/use-internal-members', () => ({
  useInternalMembers: () => ({ useData: () => hookState }),
}));

const member = (over: Partial<Member>): Member => ({
  id: 'x',
  full_name: 'X',
  email: 'x@mjv.com.br',
  role: 'mjv-member',
  status: 'active',
  ...over,
});

beforeEach(() => {
  setPage.mockReset();
  setSearch.mockReset();
  setRole.mockReset();
  hookState.members = [];
  hookState.total = 0;
  hookState.page = 1;
  hookState.search = '';
  hookState.role = undefined;
  hookState.error = null;
});

afterEach(() => {
  // Garante que fake timers (usados no teste de debounce) não vazem entre testes.
  vi.useRealTimers();
});

describe('InternalMembersDrillIn', () => {
  it('sem rota, cai no exemplo de INTERNOS — e diz que é exemplo', () => {
    hookState.error = 'boom';
    render(<InternalMembersDrillIn />);

    expect(screen.getByText(/Dados de exemplo/i)).toBeInTheDocument();
    // O exemplo é `mjv-*`/@mjv.com.br. O MOCK_MEMBERS ao lado dele é de tenant
    // CLIENTE — usá-lo aqui poria gente de cliente na lista de internos.
    expect(screen.getByText('Franklin Silvério')).toBeInTheDocument();
    expect(screen.queryByText(/Nenhum usuário encontrado/i)).not.toBeInTheDocument();
  });

  it('a busca filtra o exemplo, como o endpoint filtraria', async () => {
    const user = userEvent.setup();
    hookState.error = 'boom';
    render(<InternalMembersDrillIn />);

    await user.type(screen.getByLabelText('Buscar usuário'), 'renata');

    expect(screen.getByText('Renata Prado')).toBeInTheDocument();
    expect(screen.queryByText('Franklin Silvério')).not.toBeInTheDocument();
  });

  it('com rota respondendo, o exemplo não aparece', () => {
    hookState.members = [member({ id: 'a', full_name: 'Ana' })];
    hookState.total = 1;
    render(<InternalMembersDrillIn />);

    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.queryByText(/Dados de exemplo/i)).not.toBeInTheDocument();
  });

  it('renderiza as linhas vindas do hook (members)', () => {
    hookState.members = [
      member({ id: 'a', full_name: 'Ana' }),
      member({ id: 'b', full_name: 'Bia' }),
    ];
    hookState.total = 2;
    render(<InternalMembersDrillIn />);
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Bia')).toBeInTheDocument();
  });

  it('próxima página chama setPage(page + 1) com base em total/limit', async () => {
    const user = userEvent.setup();
    hookState.members = [member({ id: 'a', full_name: 'Ana' })];
    hookState.total = 27; // 3 páginas com limit=10
    hookState.page = 1;
    render(<InternalMembersDrillIn />);

    await user.click(screen.getByRole('button', { name: /próxima/i }));
    expect(setPage).toHaveBeenCalledWith(2);
  });

  it('página anterior fica desabilitada na primeira página', () => {
    hookState.total = 27;
    hookState.page = 1;
    render(<InternalMembersDrillIn />);
    expect(screen.getByRole('button', { name: /anterior/i })).toBeDisabled();
  });

  it('próxima página fica desabilitada na última página', () => {
    hookState.total = 27;
    hookState.page = 3; // última (3 páginas)
    render(<InternalMembersDrillIn />);
    expect(screen.getByRole('button', { name: /próxima/i })).toBeDisabled();
  });

  it('digitar na busca dispara setSearch (debounce) e reseta a página', () => {
    vi.useFakeTimers();
    hookState.page = 2;
    render(<InternalMembersDrillIn />);

    // mount agenda um debounce com '' — descarta-o antes de medir a digitação.
    act(() => {
      vi.advanceTimersByTime(300);
    });
    setSearch.mockClear();
    setPage.mockClear();

    fireEvent.change(screen.getByRole('textbox', { name: /buscar/i }), {
      target: { value: 'ana' },
    });
    // antes do debounce, ainda não chamou
    expect(setSearch).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(300);
    });

    expect(setSearch).toHaveBeenCalledWith('ana');
    expect(setPage).toHaveBeenCalledWith(1);
  });

  it('filtro de role chama setRole e reseta a página', async () => {
    const user = userEvent.setup();
    hookState.page = 2;
    render(<InternalMembersDrillIn />);

    await user.click(screen.getByRole('button', { name: /^admins?$/i }));
    expect(setRole).toHaveBeenCalledWith('admin');
    expect(setPage).toHaveBeenCalledWith(1);
  });

  it('filtro "todos" limpa role (setRole undefined)', async () => {
    const user = userEvent.setup();
    hookState.role = 'admin';
    render(<InternalMembersDrillIn />);

    await user.click(screen.getByRole('button', { name: /^todos$/i }));
    expect(setRole).toHaveBeenCalledWith(undefined);
  });

  it('onToggleRole inverte mjv-member → envia mjv-admin ao backend', async () => {
    mutateMock.mockClear();
    render(<InternalMembersDrillIn />);
    await act(async () => {
      capturedOnToggleRole?.('member-1', 'mjv-member');
    });
    expect(mutateMock).toHaveBeenCalledWith('member-1', 'mjv-admin', 'Agent Test');
  });

  it('onToggleRole inverte mjv-admin → envia mjv-member ao backend', async () => {
    mutateMock.mockClear();
    render(<InternalMembersDrillIn />);
    await act(async () => {
      capturedOnToggleRole?.('member-2', 'mjv-admin');
    });
    expect(mutateMock).toHaveBeenCalledWith('member-2', 'mjv-member', 'Agent Test');
  });
});
