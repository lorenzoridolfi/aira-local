import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { isLastActiveAdmin } from '../lib/members';
import { permissionsForVariant } from '../lib/members-permissions';
import { summarizeScope } from './member-accordion/TenantAssignmentsPanel';
import type { Member } from '../types';
import type { Tenant } from '@/features/tenants/types';
import { MembersList } from './MembersList';

vi.mock('react-router', () => ({ useNavigate: () => vi.fn() }));
vi.mock('@/providers/AuthProvider', () => ({
  useAuth: () => ({ user: { email: 'viewer@x.com', appRole: 'customer-admin' } }),
}));
vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({ tenants: [] }),
}));
// MembersList agora chama useConfirm (confirmação antes de remover); estes testes
// não exercitam o diálogo, então mockamos com um confirm que sempre resolve true.
vi.mock('@/hooks/use-confirm', () => ({
  useConfirm: () => () => Promise.resolve(true),
}));
vi.mock('./member-accordion/MemberAuditPanel', () => ({ MemberAuditPanel: () => null }));
// Stub do FeatureToggleMatrix: expõe as flags recebidas como texto e um botão
// que dispara onFeatureFlagChange. Permite caracterizar o update otimista do
// detail row sem depender do DS. Rows não expandidas não renderizam o detail,
// então as demais suítes seguem vendo nada.
vi.mock('./member-accordion/FeatureToggleMatrix', () => ({
  FeatureToggleMatrix: ({
    member,
    featureFlags,
    onFeatureFlagChange,
  }: {
    member: { id: string };
    featureFlags?: Array<{ name: string; enable: boolean }> | null;
    onFeatureFlagChange?: (flags: Array<{ name: string; enable: boolean }>) => void;
  }) => (
    <div>
      <span data-testid={`flags-${member.id}`}>
        {featureFlags ? featureFlags.map((f) => `${f.name}:${f.enable}`).join(',') : 'null'}
      </span>
      <button
        type="button"
        onClick={() => onFeatureFlagChange?.([{ name: 'Personas', enable: false }])}
      >
        {`revogar-${member.id}`}
      </button>
    </div>
  ),
}));
vi.mock('./member-accordion/TenantAssignmentsPanel', async (importOriginal) => {
  const real = await importOriginal<typeof import('./member-accordion/TenantAssignmentsPanel')>();
  return { ...real, TenantAssignmentsPanel: () => null };
});

// Helpers ----------------------------------------------------------

const member = (over: Partial<Member>): Member => ({
  id: 'x',
  full_name: 'X',
  email: 'x@x.com',
  role: 'customer-member',
  status: 'active',
  ...over,
});

const tenant = (over: Partial<Tenant>): Tenant => ({
  id: 't',
  name: 'Acme',
  slug: 'acme',
  status: 'ativo',
  member_count: 1,
  workspace_count: 0,
  seats_limit: 10,
  created_at: '2026-01-01T00:00:00.000Z',
  ...over,
});

// Suites -----------------------------------------------------------

describe('isLastActiveAdmin', () => {
  it('retorna false para não-admin', () => {
    const m = member({ id: 'a', role: 'customer-member', status: 'active' });
    expect(isLastActiveAdmin(m, [m])).toBe(false);
  });

  it('retorna true para mjv-admin (sempre singleton)', () => {
    const m = member({ id: 'a', role: 'mjv-admin', status: 'active' });
    expect(isLastActiveAdmin(m, [m])).toBe(true);
  });

  it('retorna true para customer-admin único ativo', () => {
    const a = member({ id: 'a', role: 'customer-admin', status: 'active' });
    const b = member({ id: 'b', role: 'customer-member', status: 'active' });
    expect(isLastActiveAdmin(a, [a, b])).toBe(true);
  });

  it('retorna false quando há outro customer-admin ativo', () => {
    const a = member({ id: 'a', role: 'customer-admin', status: 'active' });
    const b = member({ id: 'b', role: 'customer-admin', status: 'active' });
    expect(isLastActiveAdmin(a, [a, b])).toBe(false);
  });

  it('retorna true quando o outro customer-admin está inativo', () => {
    const a = member({ id: 'a', role: 'customer-admin', status: 'active' });
    const b = member({ id: 'b', role: 'customer-admin', status: 'inactive' });
    expect(isLastActiveAdmin(a, [a, b])).toBe(true);
  });

  it('retorna false para customer-admin inativo (não pode "ser o último" se já está inativo)', () => {
    const a = member({ id: 'a', role: 'customer-admin', status: 'inactive' });
    expect(isLastActiveAdmin(a, [a])).toBe(false);
  });
});

describe('summarizeScope (coluna Clientes do drill-in MJV)', () => {
  const tenants = [
    tenant({ id: 't1', name: 'Itaú' }),
    tenant({ id: 't2', name: 'Bradesco' }),
    tenant({ id: 't3', name: 'Vibra' }),
  ];

  it('mjv-admin sempre vê "todos" (sem scope)', () => {
    expect(summarizeScope([], tenants, 'mjv-admin')).toBe('todos');
    expect(summarizeScope(['t1'], tenants, 'mjv-admin')).toBe('todos');
  });

  it('mjv-member sem scope mostra "nenhum"', () => {
    expect(summarizeScope([], tenants, 'mjv-member')).toBe('nenhum');
  });

  it('scope completo (todos os tenants) vira "todos"', () => {
    expect(summarizeScope(['t1', 't2', 't3'], tenants, 'mjv-member')).toBe('todos');
  });

  it('1 tenant mostra só o nome', () => {
    expect(summarizeScope(['t1'], tenants, 'mjv-member')).toBe('Itaú');
  });

  it('2 tenants concatena com vírgula', () => {
    expect(summarizeScope(['t1', 't2'], tenants, 'mjv-member')).toBe('Itaú, Bradesco');
  });

  it('3+ tenants com mais ids que tenants disponíveis trunca com reticências', () => {
    const more = ['t1', 't2', 't3', 't4-orphan'];
    expect(summarizeScope(more, tenants, 'mjv-member')).toBe('Itaú, Bradesco (...)');
  });

  it('ignora ids que não existem na lista de tenants', () => {
    expect(summarizeScope(['t1', 'ghost'], tenants, 'mjv-member')).toBe('Itaú');
  });
});

describe('permissionsForVariant — matriz read-only mjv-member', () => {
  it('commercial: source customer + todas ações true', () => {
    const p = permissionsForVariant('commercial');
    expect(p.source).toBe('customer');
    expect(p.actions).toEqual({
      canChangeRole: true,
      canDeactivate: true,
      canRemove: true,
      canInvite: true,
      canOverrideLastAdmin: true,
      canManageMjvConsultants: true,
    });
  });

  it('operational: source mjv-team + canChangeRole=true (regra de singleton aplicada no backend)', () => {
    const p = permissionsForVariant('operational');
    expect(p.source).toBe('mjv-team');
    expect(p.actions.canChangeRole).toBe(true);
    expect(p.actions.canDeactivate).toBe(true);
    expect(p.actions.canRemove).toBe(true);
    expect(p.actions.canInvite).toBe(true);
  });

  it('mjv-member: source customer + read-only completo', () => {
    const p = permissionsForVariant('mjv-member');
    expect(p.source).toBe('customer');
    expect(Object.values(p.actions).every((v) => v === false)).toBe(true);
  });
});

// Helpers para renderização ----------------------------------------

const baseActions = {
  canChangeRole: false,
  canDeactivate: false,
  canRemove: false,
  canInvite: false,
};

const singleMember: Member[] = [
  {
    id: 'm1',
    full_name: 'Ana Silva',
    email: 'ana@x.com',
    role: 'customer-member',
    status: 'active',
    last_access_at: '2026-01-01T10:00:00.000Z',
  },
];

describe('MembersList — role badge (desktop table)', () => {
  const ROLE_BTN_LABELS = ['user', 'admin', 'admin MJV', 'consultor MJV'];

  const findRoleBadgeButton = () =>
    Array.from(document.querySelectorAll<HTMLElement>('button[data-no-row-toggle]')).find((el) =>
      ROLE_BTN_LABELS.some((l) => el.getAttribute('aria-label')?.includes(l)),
    ) ?? null;

  const findRoleBadgeSpan = () =>
    Array.from(document.querySelectorAll<HTMLElement>('span[aria-label]')).find((el) =>
      ROLE_BTN_LABELS.some((l) => el.getAttribute('aria-label')?.includes(l)),
    ) ?? null;

  it('canChangeRole=true + onToggleRole definido: renderiza <button> na coluna role', () => {
    render(
      <MembersList
        source="customer"
        actions={{ ...baseActions, canChangeRole: true }}
        members={singleMember}
        onToggleRole={vi.fn()}
        hideHeader
      />,
    );
    expect(findRoleBadgeButton()).not.toBeNull();
  });

  it('canChangeRole=false: renderiza <span> (não <button>) na coluna role', () => {
    render(
      <MembersList
        source="customer"
        actions={{ ...baseActions, canChangeRole: false }}
        members={singleMember}
        onToggleRole={vi.fn()}
        hideHeader
      />,
    );
    expect(findRoleBadgeButton()).toBeNull();
    expect(findRoleBadgeSpan()).not.toBeNull();
  });

  it('canChangeRole=true mas onToggleRole ausente: renderiza <span> (não <button>)', () => {
    render(
      <MembersList
        source="customer"
        actions={{ ...baseActions, canChangeRole: true }}
        members={singleMember}
        hideHeader
      />,
    );
    expect(findRoleBadgeButton()).toBeNull();
    expect(findRoleBadgeSpan()).not.toBeNull();
  });

  it('onToggleRole sucesso: atualiza aria-label do badge com a nova role', async () => {
    const user = userEvent.setup();
    const onToggleRole = vi.fn().mockResolvedValue(undefined);

    render(
      <MembersList
        source="mjv-team"
        actions={{ ...baseActions, canChangeRole: true }}
        members={[member({ id: 'u1', role: 'mjv-member', full_name: 'Carlos' })]}
        onToggleRole={onToggleRole}
        hideHeader
      />,
    );

    const btn = findRoleBadgeButton();
    expect(btn?.getAttribute('aria-label')).toContain('consultor MJV');

    await user.click(btn!);

    await waitFor(() => {
      expect(findRoleBadgeButton()?.getAttribute('aria-label')).toContain('admin MJV');
    });
  });

  it('onToggleRole falha: badge mantém role original', async () => {
    const user = userEvent.setup();
    const onToggleRole = vi.fn().mockRejectedValue(new Error('Forbidden'));

    render(
      <MembersList
        source="mjv-team"
        actions={{ ...baseActions, canChangeRole: true }}
        members={[member({ id: 'u1', role: 'mjv-member', full_name: 'Carlos' })]}
        onToggleRole={onToggleRole}
        hideHeader
      />,
    );

    const btn = findRoleBadgeButton();
    await user.click(btn!);

    await waitFor(() => {
      expect(findRoleBadgeButton()?.getAttribute('aria-label')).toContain('consultor MJV');
    });
  });
});

// Helpers de linha (a tabela desktop e a lista mobile renderizam ambas em
// jsdom; só a desktop tem <tr>). ------------------------------------------

const rowFor = (name: string): HTMLElement => {
  const row = screen
    .getAllByText(name)
    .map((el) => el.closest('tr'))
    .find((el): el is HTMLTableRowElement => el !== null);
  if (!row) throw new Error(`linha da tabela não encontrada para "${name}"`);
  return row;
};

const roleButtonIn = (row: HTMLElement) => within(row).getByRole('button', { name: /MJV/ });

describe('MembersList — toggle de role só afeta o membro alvo', () => {
  const twoMjvMembers: Member[] = [
    member({ id: 'u1', role: 'mjv-member', full_name: 'Carlos', email: 'carlos@x.com' }),
    member({ id: 'u2', role: 'mjv-member', full_name: 'Diana', email: 'diana@x.com' }),
  ];

  it('sucesso: promove só a linha clicada e preserva a outra', async () => {
    const user = userEvent.setup();
    const onToggleRole = vi.fn().mockResolvedValue(undefined);

    render(
      <MembersList
        source="mjv-team"
        actions={{ ...baseActions, canChangeRole: true }}
        members={twoMjvMembers}
        onToggleRole={onToggleRole}
        hideHeader
      />,
    );

    expect(roleButtonIn(rowFor('Carlos')).getAttribute('aria-label')).toContain('consultor MJV');
    expect(roleButtonIn(rowFor('Diana')).getAttribute('aria-label')).toContain('consultor MJV');

    await user.click(roleButtonIn(rowFor('Carlos')));

    await waitFor(() => {
      expect(roleButtonIn(rowFor('Carlos')).getAttribute('aria-label')).toContain('admin MJV');
    });
    // A outra linha não pode ter sido tocada pelo map de atualização.
    expect(roleButtonIn(rowFor('Diana')).getAttribute('aria-label')).toContain('consultor MJV');
    expect(onToggleRole).toHaveBeenCalledTimes(1);
    expect(onToggleRole).toHaveBeenCalledWith('u1', 'mjv-member');
  });

  it('falha: nenhuma das duas linhas muda', async () => {
    const user = userEvent.setup();
    const onToggleRole = vi.fn().mockRejectedValue(new Error('Forbidden'));

    render(
      <MembersList
        source="mjv-team"
        actions={{ ...baseActions, canChangeRole: true }}
        members={twoMjvMembers}
        onToggleRole={onToggleRole}
        hideHeader
      />,
    );

    await user.click(roleButtonIn(rowFor('Diana')));

    await waitFor(() => {
      expect(onToggleRole).toHaveBeenCalledWith('u2', 'mjv-member');
    });
    expect(roleButtonIn(rowFor('Carlos')).getAttribute('aria-label')).toContain('consultor MJV');
    expect(roleButtonIn(rowFor('Diana')).getAttribute('aria-label')).toContain('consultor MJV');
  });
});

describe('MembersList — feature flags no detail row', () => {
  const twoMembers: Member[] = [
    member({
      id: 'm1',
      full_name: 'Ana Silva',
      email: 'ana@x.com',
      feature_flags: [{ name: 'Personas', enable: true }],
    }),
    member({
      id: 'm2',
      full_name: 'Bruno Costa',
      email: 'bruno@x.com',
      feature_flags: [{ name: 'Personas', enable: true }],
    }),
  ];

  // canInvite=true mantém a tabela expansível (isReadOnly=false) sem ligar
  // o menu ⋮ — o detail row só renderiza quando expandable.
  const expandableActions = { ...baseActions, canInvite: true };

  const expandRow = async (user: ReturnType<typeof userEvent.setup>, name: string) => {
    await user.click(within(rowFor(name)).getByText(name));
  };

  it('atualiza as flags só do membro expandido (modo local, sem callback)', async () => {
    const user = userEvent.setup();

    render(
      <MembersList source="customer" actions={expandableActions} members={twoMembers} hideHeader />,
    );

    await expandRow(user, 'Ana Silva');
    expect(screen.getByTestId('flags-m1')).toHaveTextContent('Personas:true');

    await user.click(screen.getByRole('button', { name: 'revogar-m1' }));

    await waitFor(() => {
      expect(screen.getByTestId('flags-m1')).toHaveTextContent('Personas:false');
    });

    // Colapsa Ana e abre Bruno: as flags dele têm de estar intactas.
    await expandRow(user, 'Ana Silva');
    await expandRow(user, 'Bruno Costa');
    expect(screen.getByTestId('flags-m2')).toHaveTextContent('Personas:true');
  });

  it('persiste via onFeatureFlagChange com id do membro e novas flags', async () => {
    const user = userEvent.setup();
    const onFeatureFlagChange = vi.fn().mockResolvedValue(undefined);

    render(
      <MembersList
        source="customer"
        actions={expandableActions}
        members={twoMembers}
        onFeatureFlagChange={onFeatureFlagChange}
        hideHeader
      />,
    );

    await expandRow(user, 'Ana Silva');
    await user.click(screen.getByRole('button', { name: 'revogar-m1' }));

    await waitFor(() => {
      expect(screen.getByTestId('flags-m1')).toHaveTextContent('Personas:false');
    });
    expect(onFeatureFlagChange).toHaveBeenCalledWith('m1', [{ name: 'Personas', enable: false }]);
  });

  it('reverte o estado quando onFeatureFlagChange rejeita', async () => {
    const user = userEvent.setup();
    const onFeatureFlagChange = vi.fn().mockRejectedValue(new Error('Forbidden'));

    render(
      <MembersList
        source="customer"
        actions={expandableActions}
        members={twoMembers}
        onFeatureFlagChange={onFeatureFlagChange}
        hideHeader
      />,
    );

    await expandRow(user, 'Ana Silva');
    await user.click(screen.getByRole('button', { name: 'revogar-m1' }));

    await waitFor(() => {
      expect(screen.getByTestId('flags-m1')).toHaveTextContent('Personas:true');
    });
  });
});

/* ── Contador de assentos (RN-OAM-010) ────────────────────────────────────── */

describe('MembersList — contador de assentos', () => {
  const TRES_MEMBROS: Member[] = [
    member({ id: 'm1', full_name: 'Ana Silva', role: 'customer-admin' }),
    member({ id: 'm2', full_name: 'Bruno Costa' }),
    member({ id: 'm3', full_name: 'Carla Dias', status: 'inactive' }),
  ];

  // A Visão geral passa o número do backend (`active` + `pending`), que exclui
  // desabilitados — o que `members.length` não sabe fazer.
  it('com seatsUsed, usa o valor recebido em vez de contar a lista', () => {
    render(
      <MembersList source="customer" actions={baseActions} members={TRES_MEMBROS} seatsUsed={2} seatsLimit={10} />,
    );

    expect(screen.getByText('2/10')).toBeInTheDocument();
    expect(screen.queryByText('3/10')).not.toBeInTheDocument();
  });

  // Regressão do drill-in MJV, que não passa a prop.
  it('sem seatsUsed, mantém members.length', () => {
    render(
      <MembersList source="customer" actions={baseActions} members={TRES_MEMBROS} seatsLimit={10} />,
    );

    expect(screen.getByText('3/10')).toBeInTheDocument();
  });

  // `null` = plano sem teto. Os três estados da prop são distintos e os três
  // têm teste, porque foi a confusão entre dois deles que bloqueou o convite.
  it('com seatsLimit null, mostra só os usados — sem denominador', () => {
    render(
      <MembersList source="customer" actions={baseActions} members={TRES_MEMBROS} seatsUsed={2} seatsLimit={null} />,
    );

    expect(screen.getByText('2 assentos usados')).toBeInTheDocument();
    expect(screen.queryByText('2/10')).not.toBeInTheDocument();
  });

  // `undefined` continua caindo no default de 10 — comportamento dos chamadores
  // que nunca passaram a prop. Não foi tocado.
  it('com seatsLimit undefined, segue no default', () => {
    render(
      <MembersList source="customer" actions={baseActions} members={TRES_MEMBROS} seatsUsed={2} />,
    );

    expect(screen.getByText('2/10')).toBeInTheDocument();
  });
});

/* ── Plano sem teto não pode virar cap de convite ─────────────────────────── */

describe('MembersList — convite com plano sem teto', () => {
  const UM_MEMBRO: Member[] = [member({ id: 'm1', full_name: 'Ana Silva', role: 'customer-admin' })];

  // ⚠️ Este teste NÃO falharia contra o código anterior, e o registro importa:
  // lá `seatsLimit` era `number`, e um `null` cairia no default de 10 — passaria
  // por acidente. O valor que de fato chegava era `0` (o "sem teto" achatado pelo
  // DTO), e aí o modal calculava `max(0, 0 - 1) = 0` assentos livres e abria
  // travado em "Limite de assentos atingido", sem aviso na lista porque
  // `seatsExhausted` também era falso.
  //
  // Quem prova a correção do bug são os testes na fronteira onde o `null` morria:
  // `get-organization-overview.usecase.spec.ts` (o DTO devolvia 0),
  // `use-org-access.test.tsx` (o hook coagia para 0) e o "limite 0 esgota" em
  // `TenantOverviewView.test.tsx`. Este aqui fixa o contrato novo do componente.
  it('abre o modal de convite sem limite atingido', async () => {
    const user = userEvent.setup();
    render(
      <MembersList
        source="customer"
        actions={{ ...baseActions, canInvite: true }}
        members={UM_MEMBRO}
        seatsUsed={1}
        seatsLimit={null}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Convidar' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Limite de assentos atingido')).not.toBeInTheDocument();
    // Sem teto, o modal também não exibe contador de assentos disponíveis.
    expect(screen.queryByText(/assentos disponíveis/i)).not.toBeInTheDocument();
  });
});

/**
 * Coluna "Status" — LAS-08 e LAS-09.
 *
 * Os três valores são tudo o que o modelo comporta: `User.status` só carrega
 * 'active' e 'disabled' (o 'pending' morreu na D-CLA-01 e 'removed' é filtrado
 * pelo backend), e `nunca acessou` é derivado da ausência de `last_access_at`.
 */
describe('MembersList — coluna Status', () => {
  // ⚠️ As queries são ESCOPADAS na tabela, e não é preciosismo: o componente
  // renderiza duas superfícies para o mesmo membro — o card mobile e a tabela
  // desktop — e no jsdom AS DUAS existem no DOM (a alternância é só CSS,
  // `md:hidden` / `md:block`). Uma `screen.getByText('nunca acessou')` global
  // encontra duas ocorrências e estoura.
  const comMembro = (over: Partial<Member>) => {
    render(
      <MembersList
        source="customer"
        actions={baseActions}
        members={[{ ...singleMember[0]!, ...over }]}
      />,
    );
    return within(screen.getByRole('table'));
  };

  it('a tabela tem cabeçalho Status', () => {
    const tabela = comMembro({});
    expect(tabela.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument();
  });

  it('ativo com data de acesso → "ativo"', () => {
    const tabela = comMembro({ status: 'active', last_access_at: '2026-01-01T10:00:00.000Z' });
    expect(tabela.getByText('ativo')).toBeInTheDocument();
  });

  it('ativo sem data → "nunca acessou", e a data vira "—"', () => {
    const tabela = comMembro({ status: 'active', last_access_at: null });
    expect(tabela.getByText('nunca acessou')).toBeInTheDocument();
    expect(tabela.getByText('—')).toBeInTheDocument();
  });

  it('desativado → "inativo" tem precedência, mas a data permanece', () => {
    const tabela = comMembro({ status: 'inactive', last_access_at: '2026-01-01T10:00:00.000Z' });
    expect(tabela.getByText('inativo')).toBeInTheDocument();
    expect(tabela.queryByText('nunca acessou')).not.toBeInTheDocument();
    // O badge antigo apagava a data do inativo; agora ela sobrevive na coluna
    // ao lado. "há X" ou data absoluta, conforme a idade — basta não ser "—".
    expect(tabela.queryByText('—')).not.toBeInTheDocument();
  });

  it('NUNCA renderiza "convite pendente" — quem tem convite não é membro', () => {
    comMembro({ status: 'active', last_access_at: null });
    // Global de propósito: o texto não pode existir em superfície NENHUMA.
    expect(screen.queryByText('convite pendente')).not.toBeInTheDocument();
  });

  it('card mobile sinaliza "nunca acessou" ao lado do badge de role (LAS-10)', () => {
    comMembro({ status: 'active', last_access_at: null });
    // Uma na tabela, uma no card — o card é a razão desta asserção existir.
    expect(screen.getAllByText('nunca acessou')).toHaveLength(2);
  });

  it('lista vazia: a linha de aviso cobre a tabela inteira, com a coluna nova', () => {
    render(<MembersList source="customer" actions={baseActions} members={[]} />);
    // Escopado na tabela: o estado vazio também é renderizado no card mobile,
    // num <li> que não tem colspan nenhum.
    const celula = within(screen.getByRole('table')).getByText('Nenhum usuário encontrado.');
    // `baseActions` é tudo `false`, então o componente entra em read-only: sem
    // chevron e sem coluna de ações. Sobram as 5 colunas de conteúdo —
    // Nome, Email, Último acesso, Status, Role — e a do meio é a nova.
    expect(celula).toHaveAttribute('colspan', '5');
  });
});

describe('MembersList — ordem alfabética pelo nome', () => {
  it('exibe os membros ordenados pelo nome, sem diferenciar caixa e acento', () => {
    render(
      <MembersList
        source="customer"
        actions={baseActions}
        members={[
          member({ id: '1', full_name: 'Zélia Souza', email: 'z@x.com' }),
          member({ id: '2', full_name: 'bruno Lima', email: 'b@x.com' }),
          member({ id: '3', full_name: 'Álvaro Dias', email: 'a@x.com' }),
          member({ id: '4', full_name: 'Carla Melo', email: 'c@x.com' }),
        ]}
        hideHeader
      />,
    );
    const nomes = within(screen.getAllByRole('table')[0])
      .getAllByText(/^(Zélia Souza|bruno Lima|Álvaro Dias|Carla Melo)$/)
      .map((el) => el.textContent);
    expect(nomes).toEqual(['Álvaro Dias', 'bruno Lima', 'Carla Melo', 'Zélia Souza']);
  });
});

describe('MembersList — nome e e-mail em colunas separadas', () => {
  it('mostra o e-mail na coluna Email, fora da célula do nome', () => {
    render(
      <MembersList
        source="customer"
        actions={baseActions}
        members={[member({ id: '1', full_name: 'Ana Lima', email: 'ana@cliente.com' })]}
        hideHeader
      />,
    );
    const tabela = within(screen.getAllByRole('table')[0]);
    expect(tabela.getByRole('columnheader', { name: 'Email' })).toBeInTheDocument();
    const celulaDoNome = tabela.getByText('Ana Lima').closest('td')!;
    const celulaDoEmail = tabela.getByText('ana@cliente.com').closest('td')!;
    expect(celulaDoEmail).not.toBe(celulaDoNome);
  });
});
