import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppSidebar } from './AppSidebar';
import { LIBRARY_TABS } from '@/features/aira-squad/library/library-nav';
import { studioPath } from '@/features/aira-squad/studio/studio-routes';

// Estado controlável pelos testes (vi.hoisted: existe antes dos factories de vi.mock).
const ctrl = vi.hoisted(() => ({
  isMjvAdmin: false,
  isMjvMember: false,
  canSeeWorkspaces: true,
  canGeneratePersonas: true,
  canUseQuali: true,
  canUseAiSquad: true,
  canCreateWorkspace: true,
  // A flag PESSOAL do usuário para as 3 tools. O menu não pode depender dela
  // (spec `ferramentas-so-no-tenant`): os campos acima são a tool do TENANT.
  userToolFlags: true,
  currentTenantId: null as string | null,
  pathname: '/',
  search: '',
  isCustomerAdmin: false,
  canManageSquad: false,
  canEditClientContext: false,
  sidebarState: 'expanded' as 'expanded' | 'collapsed',
  isMobile: false,
  workspaces: [] as { id: string; name: string }[],
  tenants: [] as { id: string; name: string }[],
}));

const navigateMock = vi.hoisted(() => vi.fn());
vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
  useLocation: () => ({ pathname: ctrl.pathname, search: ctrl.search }),
}));

// As tools do TENANT (`useTenantTool`) têm cada uma o seu campo em `ctrl`. A
// flag do usuário (`useCanUseFeature`) das mesmas tools lê `userToolFlags` — um
// campo só, para os testes provarem que o menu a ignora. `create_workspace`
// não é tool do tenant e segue pela flag do usuário.
const flags = vi.hoisted(() => ({
  tenant: (key: string, c: Record<string, unknown>): boolean => {
    const byKey: Record<string, string> = {
      workspaces: 'canSeeWorkspaces',
      personas_sinteticas: 'canGeneratePersonas',
      pesquisa_quali: 'canUseQuali',
      ai_squad: 'canUseAiSquad',
    };
    // Chave desconhecida LANÇA: um `undefined` silencioso esconderia o item
    // e o teste passaria pelo motivo errado.
    if (!(key in byKey)) throw new Error(`useTenantTool: chave sem dublê: ${key}`);
    return c[byKey[key]] as boolean;
  },
  read: (key: string, c: Record<string, unknown>): boolean => {
    if (key === 'create_workspace') return c.canCreateWorkspace as boolean;
    if (['workspaces', 'personas_sinteticas', 'ai_squad'].includes(key)) {
      return c.userToolFlags as boolean;
    }
    return true;
  },
}));

vi.mock('@/providers/AuthProvider', () => ({
  useIsMjvAdmin: () => ctrl.isMjvAdmin,
  useIsMjvMember: () => ctrl.isMjvMember,
  useIsCustomerAdmin: () => ctrl.isCustomerAdmin,
  useCanUseFeature: (key: string) => flags.read(key, ctrl),
  useTenantTool: (key: string) => flags.tenant(key, ctrl),
}));

vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: ctrl.currentTenantId }),
}));

// Capability do Estúdio — dublê na MESMA fronteira que o StudioGuard usa.
// Sem ele, o `app-role` real rodaria com o AuthProvider mockado acima (que
// NÃO exporta `useAuth`, porque `vi.mock` substitui o módulo inteiro) e todo
// render explodiria. A matriz papel×concessão tem teste próprio em
// `app-role.test.ts`; aqui só interessa o gating visual do item.
vi.mock('@/providers/app-role', () => ({
  useCanManageSquad: () => ctrl.canManageSquad,
  useCanEditClientContext: () => ctrl.canEditClientContext,
}));

// O dublê REGISTRA as options recebidas: o gate `enabled` é comportamento
// observável do sidebar (é ele que decide se a lista de espaços é buscada), e
// um dublê que ignorasse o argumento deixaria esse gate sem cobertura nenhuma.
const useWorkspacesSpy = vi.hoisted(() => vi.fn());
vi.mock('@/features/workspaces/hooks/use-workspaces', () => ({
  useWorkspaces: (options?: { enabled?: boolean }) => {
    useWorkspacesSpy(options);
    return { workspaces: ctrl.workspaces, create: vi.fn() };
  },
}));

vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({ tenants: ctrl.tenants, create: vi.fn() }),
}));

// ClientesCard real é o card do MJV — mock identificável por testid.
vi.mock('@/components/shared/ClientesCard', () => ({
  ClientesCard: () => <div data-testid="clientes-card">Clientes</div>,
}));

vi.mock('@/components/shared/UserMenu', () => ({ UserMenu: () => null }));
vi.mock('@/features/workspaces/components/CreateWorkspaceModal', () => ({
  CreateWorkspaceModal: () => null,
}));
vi.mock('@/features/tenants/components/CreateTenantModal', () => ({
  CreateTenantModal: () => null,
}));

vi.mock('@aira/ui/components/flint-logo', () => ({
  FlintLogo: () => <div>logo</div>,
}));

// Design system: componentes como passthrough + useSidebar controlado (expandido).
vi.mock('@aira/ui/components/sidebar', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  // Container e conteúdo REPASSAM o `className`: o rail colapsado (fade dos
  // ícones, borda transparente) é só classe, e um passthrough que a engolisse
  // deixaria esse comportamento sem cobertura.
  const ComClasse = (testId: string) =>
    function DubleComClasse({ children, className }: { children?: React.ReactNode; className?: string }) {
      return <div data-testid={testId} className={className}>{children}</div>;
    };
  // `tooltip` vira `title` — é o único jeito de assertar o texto do tooltip sem
  // montar o Radix (que, além disso, duplica o texto no DOM). `size` vira
  // `data-size`, como no primitivo real.
  const Btn = ({
    children,
    onClick,
    tooltip,
    disabled,
    isActive,
    size,
  }: {
    children?: React.ReactNode;
    onClick?: () => void;
    tooltip?: string;
    disabled?: boolean;
    isActive?: boolean;
    size?: string;
  }) => (
    <button
      onClick={onClick}
      title={tooltip}
      disabled={disabled}
      data-size={size}
      aria-current={isActive ? 'page' : undefined}
    >
      {children}
    </button>
  );
  return {
    Sidebar: ComClasse('sidebar'),
    SidebarContent: ComClasse('sidebar-content'),
    SidebarFooter: Pass,
    SidebarGroup: Pass,
    SidebarGroupLabel: Pass,
    SidebarHeader: Pass,
    SidebarMenu: Pass,
    SidebarMenuItem: Pass,
    SidebarMenuButton: Btn,
    useSidebar: () => ({
      state: ctrl.sidebarState,
      setOpen: vi.fn(),
      toggleSidebar: vi.fn(),
      isMobile: ctrl.isMobile,
    }),
  };
});

vi.mock('@aira/ui/components/dropdown-menu', () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuItem: Pass,
    DropdownMenuSeparator: Pass,
    DropdownMenuTrigger: Pass,
  };
});

function setDefaults() {
  ctrl.isMjvAdmin = false;
  ctrl.isMjvMember = false;
  ctrl.canSeeWorkspaces = true;
  ctrl.canGeneratePersonas = true;
  ctrl.canUseQuali = true;
  ctrl.canUseAiSquad = true;
  ctrl.canCreateWorkspace = true;
  ctrl.userToolFlags = true;
  ctrl.currentTenantId = null;
  ctrl.pathname = '/';
  ctrl.search = '';
  ctrl.isCustomerAdmin = false;
  ctrl.canManageSquad = false;
  ctrl.canEditClientContext = false;
  ctrl.sidebarState = 'expanded';
  ctrl.isMobile = false;
  ctrl.workspaces = [];
  ctrl.tenants = [];
}

describe('AppSidebar — visibilidade do card "Espaços"', () => {
  beforeEach(setDefaults);
  afterEach(() => vi.clearAllMocks());

  /* O card não é mais escondido por flag nem por ausência de cliente. A chave
     `workspaces` era o único consumidor da flag no app e escondia só o item do
     menu — a rota `/workspaces` sempre esteve aberta por URL direta. Escondê-lo
     deixava o usuário sem caminho até uma tela que ele já podia abrir; no caso do
     MJV, sem caminho até a tela que PEDE a escolha do cliente. */

  it('customer → mostra "Espaços" e não mostra "Clientes"', () => {
    render(<AppSidebar />);
    expect(screen.getAllByText('Espaços').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('clientes-card')).not.toBeInTheDocument();
  });

  // Espaços segue a tool `workspaces` DO TENANT (emenda da D-6, 30/09/2026).
  it('tenant sem `workspaces` → "Espaços" não aparece', () => {
    ctrl.canSeeWorkspaces = false;
    render(<AppSidebar />);
    expect(screen.queryByText('Espaços')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Espaços/ })).not.toBeInTheDocument();
  });

  // O caso do UAT Cliente Teste: Espaços ligada e AI Squads desligada.
  it('Espaços segue workspaces, não ai_squad: tenant sem `ai_squad` mantém o card', () => {
    ctrl.canUseAiSquad = false;
    render(<AppSidebar />);
    expect(screen.getAllByText('Espaços').length).toBeGreaterThan(0);
    expect(screen.queryByText('Minhas Squads')).not.toBeInTheDocument();
  });

  it('flag `workspaces` ligada → Espaços navegável', async () => {
    const user = userEvent.setup();
    render(<AppSidebar />);
    await user.click(screen.getByRole('button', { name: /Espaços/ }));
    expect(navigateMock).toHaveBeenCalledWith('/workspaces');
  });

  it('flag `ai_squad` desligada → Minhas Squads não aparece', () => {
    ctrl.canUseAiSquad = false;
    render(<AppSidebar />);
    expect(screen.queryByRole('button', { name: /Minhas Squads/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Minhas Squads')).not.toBeInTheDocument();
  });

  it('flag `ai_squad` ligada → Minhas Squads navega para a biblioteca', async () => {
    const user = userEvent.setup();
    render(<AppSidebar />);
    await user.click(screen.getByRole('button', { name: /Minhas Squads/ }));
    expect(navigateMock).toHaveBeenCalledWith('/canvas/library/squads');
  });

  it('mjv-admin com cliente → mostra "Clientes" + "Espaços"', () => {
    ctrl.isMjvAdmin = true;
    ctrl.currentTenantId = 'cust-1';
    render(<AppSidebar />);
    expect(screen.getByTestId('clientes-card')).toBeInTheDocument();
    expect(screen.getAllByText('Espaços').length).toBeGreaterThan(0);
  });

  // 21/09/2026 — este teste pedia os dois juntos. Passou a ser só "Clientes":
  // escolher o cliente é o primeiro passo do mjv-admin, e Espaços sem cliente
  // não opera em nome de ninguém. O detalhe está no bloco "mjv-admin sem
  // cliente não vê as tools do cliente", no fim do arquivo.
  it('mjv-admin autenticado e SEM cliente → só "Clientes"', () => {
    ctrl.isMjvAdmin = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.getByTestId('clientes-card')).toBeInTheDocument();
    expect(screen.queryByText('Espaços')).not.toBeInTheDocument();
  });

  // Sem cliente não há tenant: a sessão não traz `tenantTools`, e o hook devolve
  // false para as três tools — é o que o dublê modela aqui.
  it('mjv-member autenticado e SEM cliente → só "Clientes" (sem tenant, sem Espaços)', () => {
    ctrl.isMjvMember = true;
    ctrl.currentTenantId = null;
    ctrl.canSeeWorkspaces = false;
    ctrl.canGeneratePersonas = false;
    ctrl.canUseAiSquad = false;
    render(<AppSidebar />);
    expect(screen.getByTestId('clientes-card')).toBeInTheDocument();
    expect(screen.queryByText('Espaços')).not.toBeInTheDocument();
  });
});

describe('AppSidebar — "Espaços" ativo só na rota de espaços', () => {
  beforeEach(setDefaults);
  afterEach(() => vi.clearAllMocks());

  /* Os dois formatos expandidos do card são `button` cru, não `SidebarMenuButton`:
     o estado ativo NÃO vem do design system e o preenchimento era fixo, então o
     card parecia selecionado em qualquer página. `aria-current="page"` é o sinal
     que os testes leem — e é o que um leitor de tela anuncia. */

  const cardEspacos = () => screen.getByRole('button', { name: /Espaços/ });

  it('rota / → o card não está ativo', () => {
    ctrl.pathname = '/';
    render(<AppSidebar />);
    expect(cardEspacos()).not.toHaveAttribute('aria-current');
  });

  it('rota /personas → o card não está ativo', () => {
    ctrl.pathname = '/personas';
    render(<AppSidebar />);
    expect(cardEspacos()).not.toHaveAttribute('aria-current');
  });

  it('rota /workspaces → o card fica ativo', () => {
    ctrl.pathname = '/workspaces';
    render(<AppSidebar />);
    expect(cardEspacos()).toHaveAttribute('aria-current', 'page');
  });

  it('rota /workspaces/:id → o detalhe é a mesma área, segue ativo', () => {
    ctrl.pathname = '/workspaces/w-1';
    ctrl.workspaces = [{ id: 'w-1', name: 'Espaço A' }];
    render(<AppSidebar />);
    expect(cardEspacos()).toHaveAttribute('aria-current', 'page');
  });

  it('rota /workspacesXYZ → prefixo parecido não ativa', () => {
    ctrl.pathname = '/workspacesXYZ';
    render(<AppSidebar />);
    expect(cardEspacos()).not.toHaveAttribute('aria-current');
  });

  /* A marcação de ativo é a MESMA dos outros itens do menu: só cor e peso do
     texto, sem preenchimento. Este teste lê classe de propósito — a decisão de
     produto é justamente "sem fundo", então uma volta do preenchimento tem de
     falhar aqui. Os demais casos leem `aria-current`, que não depende de tema. */
  it('ativo NÃO ganha preenchimento — a diferença é tipográfica', () => {
    ctrl.pathname = '/workspaces';
    render(<AppSidebar />);
    const card = cardEspacos();
    expect(card.className).not.toMatch(/bg-sidebar-accent\/40/);
    expect(card.className).toContain('text-accent-foreground');
  });

  it('inativo usa a cor base dos itens de menu', () => {
    ctrl.pathname = '/';
    render(<AppSidebar />);
    expect(cardEspacos().className).toContain('text-secondary-foreground/70');
  });
});

describe('AppSidebar — card "Espaços" por estado', () => {
  beforeEach(setDefaults);
  afterEach(() => vi.clearAllMocks());

  const WS = [
    { id: 'w1', name: 'Espaço um' },
    { id: 'w2', name: 'Espaço dois' },
  ];

  it('expandido sem espaço na rota → "Nenhum selecionado"', () => {
    render(<AppSidebar />);
    expect(screen.getByText('Nenhum selecionado')).toBeInTheDocument();
  });

  it('expandido com espaço na rota → nome do espaço e o menu de troca', () => {
    ctrl.pathname = '/workspaces/w1';
    ctrl.workspaces = WS;
    render(<AppSidebar />);
    expect(screen.getByText('Espaço um')).toBeInTheDocument();
    expect(screen.getByText('Criar novo espaço')).toBeInTheDocument();
    // o menu lista os OUTROS espaços, nunca o já selecionado
    expect(screen.getByText('Espaço dois')).toBeInTheDocument();
    expect(screen.getAllByText('Espaço um')).toHaveLength(1);
    expect(screen.queryByText('Nenhum selecionado')).not.toBeInTheDocument();
  });

  // O item de criar é ação, não destino, mas a regra é a mesma: flag false = não
  // existe na tela. Sem ele, o separador também sai — senão o menu abre com uma
  // linha solta no topo.
  it('create_workspace revogado → "Criar novo espaço" some do dropdown', () => {
    ctrl.canCreateWorkspace = false;
    ctrl.pathname = '/workspaces/w1';
    ctrl.workspaces = WS;
    render(<AppSidebar />);
    expect(screen.queryByText('Criar novo espaço')).not.toBeInTheDocument();
    // o resto do menu continua servindo para trocar de espaço
    expect(screen.getByText('Espaço dois')).toBeInTheDocument();
  });

  it('colapsado → vira item de menu com o espaço no tooltip', () => {
    ctrl.sidebarState = 'collapsed';
    ctrl.pathname = '/workspaces/w1';
    ctrl.workspaces = WS;
    render(<AppSidebar />);
    expect(screen.getByTitle('Espaços — Espaço um')).toBeInTheDocument();
    // colapsado não monta o card nem o dropdown
    expect(screen.queryByText('Criar novo espaço')).not.toBeInTheDocument();
  });

  it('colapsado sem espaço na rota → tooltip simples', () => {
    ctrl.sidebarState = 'collapsed';
    render(<AppSidebar />);
    expect(screen.getByTitle('Espaços')).toBeInTheDocument();
  });

  it('mjv-member com cliente → a linha do cliente aparece nos dois formatos do card', () => {
    ctrl.isMjvMember = true;
    ctrl.currentTenantId = 'c1';
    ctrl.tenants = [{ id: 'c1', name: 'Cliente Alfa' }];

    // sem espaço selecionado
    const { unmount } = render(<AppSidebar />);
    expect(screen.getByText('Cliente: Cliente Alfa')).toBeInTheDocument();
    unmount();

    // com espaço selecionado
    ctrl.pathname = '/workspaces/w1';
    ctrl.workspaces = WS;
    render(<AppSidebar />);
    expect(screen.getByText('Cliente: Cliente Alfa')).toBeInTheDocument();
  });
});

describe('AppSidebar — cabeçalho, mobile e gates de feature', () => {
  beforeEach(setDefaults);
  afterEach(() => vi.clearAllMocks());

  it('colapsado → o cabeçalho vira o item "Flint"', () => {
    ctrl.sidebarState = 'collapsed';
    render(<AppSidebar />);
    expect(screen.getByTitle('Abrir painel')).toBeInTheDocument();
    expect(screen.getByText('Flint')).toBeInTheDocument();
    expect(screen.queryByLabelText('Fechar painel')).not.toBeInTheDocument();
  });

  it('expandido → o cabeçalho traz o logo e o botão de fechar', () => {
    render(<AppSidebar />);
    expect(screen.getByLabelText('Fechar painel')).toBeInTheDocument();
    expect(screen.queryByTitle('Abrir painel')).not.toBeInTheDocument();
  });

  it('mobile → o item "Home" é explícito (em desktop o logo faz esse papel)', () => {
    ctrl.isMobile = true;
    render(<AppSidebar />);
    expect(screen.getByText('Home')).toBeInTheDocument();
  });

  it('desktop → não há item "Home"', () => {
    render(<AppSidebar />);
    expect(screen.queryByText('Home')).not.toBeInTheDocument();
  });

  it('mjv-admin ganha Dashboard e Novo cliente', () => {
    ctrl.isMjvAdmin = true;
    render(<AppSidebar />);
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Novo cliente')).toBeInTheDocument();
  });

  it('mjv-member (não admin) vê o card de clientes sem Dashboard', () => {
    ctrl.isMjvMember = true;
    render(<AppSidebar />);
    expect(screen.getByTestId('clientes-card')).toBeInTheDocument();
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  });

  it('flags de personas/quali ligadas → tooltip normal e botão habilitado', () => {
    render(<AppSidebar />);
    expect(screen.getByTitle('Minhas Personas')).toBeEnabled();
    expect(screen.getByTitle('Pesquisas Quali')).toBeEnabled();
  });

  it('com a tool ligada, os dois itens do grupo aparecem', () => {
    render(<AppSidebar />);
    expect(screen.getByText('Minhas Personas')).toBeInTheDocument();
    expect(screen.getByText('Pesquisas Quali')).toBeInTheDocument();
    expect(screen.getByText('Personas Sintéticas')).toBeInTheDocument();
  });

  /* Cada item segue a sua tool do tenant (spec
     `sidebar-pesquisa-independente-de-personas`, SPQ-02/03). */
  it('Persona desligada e Pesquisa ligada → só "Pesquisas Quali", com o rótulo do grupo', () => {
    ctrl.canGeneratePersonas = false;
    render(<AppSidebar />);
    expect(screen.queryByText('Minhas Personas')).not.toBeInTheDocument();
    expect(screen.getByText('Pesquisas Quali')).toBeInTheDocument();
    expect(screen.getByText('Personas Sintéticas')).toBeInTheDocument();
  });

  it('Pesquisa desligada e Persona ligada → só "Minhas Personas", com o rótulo do grupo', () => {
    ctrl.canUseQuali = false;
    render(<AppSidebar />);
    expect(screen.getByText('Minhas Personas')).toBeInTheDocument();
    expect(screen.queryByText('Pesquisas Quali')).not.toBeInTheDocument();
    expect(screen.getByText('Personas Sintéticas')).toBeInTheDocument();
  });

  /* Um rótulo de grupo sozinho anunciaria uma seção que não existe, então o
     SidebarGroup sai junto. */
  it('as duas desligadas → o grupo inteiro some, rótulo incluído', () => {
    ctrl.canGeneratePersonas = false;
    ctrl.canUseQuali = false;
    render(<AppSidebar />);
    expect(screen.queryByText('Minhas Personas')).not.toBeInTheDocument();
    expect(screen.queryByText('Pesquisas Quali')).not.toBeInTheDocument();
    expect(screen.queryByText('Personas Sintéticas')).not.toBeInTheDocument();
  });

  it('a flag pessoal desligada não esconde nenhum dos dois itens', () => {
    ctrl.userToolFlags = false;
    render(<AppSidebar />);
    expect(screen.getByText('Minhas Personas')).toBeInTheDocument();
    expect(screen.getByText('Pesquisas Quali')).toBeInTheDocument();
  });
});

// 21/09/2026 — este bloco dizia o contrário ("a sidebar não barra mjv-* por
// conta própria"). Passou a barrar, e SÓ ela: o `mjv-admin` sem cliente não vê
// as tools do cliente no menu.
//
// ⚠️ O recorte é de MENU, não de acesso. As rotas seguem abertas de propósito —
// é dentro delas que vive o `SelectCustomerState` ("Escolha um cliente"), a
// saída que o `66ea6602` perdeu quando a flag escondia e a rota fechava junto.
// O escape do `useCanUseFeature` (CLIENT_TOOLS) continua intacto e é o que
// mantém as rotas abertas; ele tem teste próprio em
// `providers/useCanUseFeature.test.tsx`. Aqui o hook está mockado em `true`,
// que é o que o escape produz — então este bloco prova a condição da sidebar.
describe('AppSidebar — mjv-admin sem cliente não vê as tools do cliente', () => {
  beforeEach(() => {
    setDefaults();
    navigateMock.mockClear();
  });

  it('sem cliente escolhido, Espaços, Squads e Personas somem do menu', () => {
    ctrl.isMjvAdmin = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.queryByText('Espaços')).not.toBeInTheDocument();
    expect(screen.queryByText('Minhas Squads')).not.toBeInTheDocument();
    expect(screen.queryByText('Minhas Personas')).not.toBeInTheDocument();
    expect(screen.queryByText('Pesquisas Quali')).not.toBeInTheDocument();
    expect(screen.queryByText('Personas Sintéticas')).not.toBeInTheDocument();
  });

  // Sem isto o mjv-admin fica sem saída: escolher o cliente é o primeiro passo,
  // e o card é onde ele escolhe. "Novo chat" NÃO fica — ele entrou no mesmo
  // recorte em 21/09 (ver o bloco de "Novo chat").
  it('o card de Clientes FICA — é o caminho para escolher', () => {
    ctrl.isMjvAdmin = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.getByTestId('clientes-card')).toBeInTheDocument();
    expect(screen.queryByText('Novo chat')).not.toBeInTheDocument();
  });

  // O Squad Studio é autoria da MJV, não tool do cliente: não entra no recorte
  // (spec `sidebar-nav-sync-mock`, D2). Sozinho, sem o rótulo "AI Squads".
  it('sem cliente escolhido, o Squad Studio fica — sem o rótulo nem Sessões', () => {
    ctrl.isMjvAdmin = true;
    ctrl.canManageSquad = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.getByText('Squad Studio')).toBeInTheDocument();
    expect(screen.queryByText('AI Squads')).not.toBeInTheDocument();
    expect(
      screen.queryByText(LIBRARY_TABS.find((t) => t.id === 'activity')!.label),
    ).not.toBeInTheDocument();
  });

  it('escolhido o cliente, as três voltam conforme as flags dele', () => {
    ctrl.isMjvAdmin = true;
    ctrl.currentTenantId = 'ten-1';
    render(<AppSidebar />);
    expect(screen.getAllByText('Espaços').length).toBeGreaterThan(0);
    expect(screen.getByText('Minhas Squads')).toBeInTheDocument();
    expect(screen.getByText('Minhas Personas')).toBeInTheDocument();
    expect(screen.getByText('Pesquisas Quali')).toBeInTheDocument();
  });

  // O mjv-member sem cliente também fica sem as tools: sem cliente não há
  // tenant em contexto, e a sessão não traz `tenantTools`. O dublê modela isso
  // com as três tools do tenant em false.
  it('mjv-member sem cliente (sem tenant na sessão) não vê as tools', () => {
    ctrl.isMjvMember = true;
    ctrl.currentTenantId = null;
    ctrl.canSeeWorkspaces = false;
    ctrl.canGeneratePersonas = false;
    ctrl.canUseAiSquad = false;
    render(<AppSidebar />);
    expect(screen.queryByText('Espaços')).not.toBeInTheDocument();
    expect(screen.queryByText('Minhas Squads')).not.toBeInTheDocument();
    expect(screen.queryByText('Minhas Personas')).not.toBeInTheDocument();
  });

  it('customer-admin sem cliente selecionado não é afetado', () => {
    ctrl.isCustomerAdmin = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.getAllByText('Espaços').length).toBeGreaterThan(0);
    expect(screen.getByText('Minhas Personas')).toBeInTheDocument();
  });
});

describe('AppSidebar — grupo "Gestão"', () => {
  beforeEach(() => {
    setDefaults();
    navigateMock.mockClear();
  });
  afterEach(() => vi.clearAllMocks());

  const itemVisaoGeral = () => screen.queryByRole('button', { name: 'Visão geral' });

  it('customer-admin vê a seção Gestão com o item Visão geral', () => {
    ctrl.isCustomerAdmin = true;
    render(<AppSidebar />);

    expect(screen.getByText('Gestão')).toBeInTheDocument();
    expect(itemVisaoGeral()).toBeInTheDocument();
  });

  it('o clique leva à Visão geral das configurações', () => {
    ctrl.isCustomerAdmin = true;
    render(<AppSidebar />);

    itemVisaoGeral()!.click();

    expect(navigateMock).toHaveBeenCalledWith('/settings?tab=overview');
  });

  // Esconder o item não é controle de acesso — quem barra é o @Roles do backend.
  // Mas oferecer caminho para uma tela que o perfil não administra é ruído.
  it('customer-member não vê a seção', () => {
    render(<AppSidebar />);

    expect(screen.queryByText('Gestão')).not.toBeInTheDocument();
    expect(itemVisaoGeral()).not.toBeInTheDocument();
  });

  it.each([
    ['mjv-admin', 'isMjvAdmin'],
    ['mjv-member', 'isMjvMember'],
  ] as const)('%s não vê a seção — chega pelo drill-in de Clientes', (_perfil, campo) => {
    ctrl[campo] = true;
    render(<AppSidebar />);

    expect(screen.queryByText('Gestão')).not.toBeInTheDocument();
  });
});

describe('AppSidebar — "Visão geral" ativa só na própria aba', () => {
  beforeEach(() => {
    setDefaults();
    ctrl.isCustomerAdmin = true;
  });
  afterEach(() => vi.clearAllMocks());

  const itemVisaoGeral = () => screen.getByRole('button', { name: 'Visão geral' });

  it('em /settings?tab=overview o item está ativo', () => {
    ctrl.pathname = '/settings';
    ctrl.search = '?tab=overview';
    render(<AppSidebar />);

    expect(itemVisaoGeral()).toHaveAttribute('aria-current', 'page');
  });

  // O customer-admin cai na Visão geral ao abrir /settings sem parâmetro.
  it('em /settings sem tab o item está ativo', () => {
    ctrl.pathname = '/settings';
    ctrl.search = '';
    render(<AppSidebar />);

    expect(itemVisaoGeral()).toHaveAttribute('aria-current', 'page');
  });

  it('na aba Perfil o item NÃO está ativo', () => {
    ctrl.pathname = '/settings';
    ctrl.search = '?tab=profile';
    render(<AppSidebar />);

    expect(itemVisaoGeral()).not.toHaveAttribute('aria-current');
  });

  it('fora de /settings o item NÃO está ativo', () => {
    ctrl.pathname = '/personas';
    render(<AppSidebar />);

    expect(itemVisaoGeral()).not.toHaveAttribute('aria-current');
  });
});

// "Novo chat" acompanha a tool AI Squads (21/09/2026) **e** o recorte de
// "mjv-admin sem cliente" — mesma condição, sem exceção. A primeira versão
// deste bloco usava a flag crua e mantinha o item no estado "sem cliente";
// foi corrigido no mesmo dia.
describe('AppSidebar — "Novo chat" segue a tool AI Squads', () => {
  beforeEach(() => {
    setDefaults();
    navigateMock.mockClear();
  });

  it('com a tool ligada, o item aparece', () => {
    render(<AppSidebar />);
    expect(screen.getByText('Novo chat')).toBeInTheDocument();
  });

  it('revogada a tool, o item some', () => {
    ctrl.canUseAiSquad = false;
    render(<AppSidebar />);
    expect(screen.queryByText('Novo chat')).not.toBeInTheDocument();
  });

  // O grupo sai junto com o item: um SidebarGroup vazio ainda ocupa o
  // espaçamento da coluna e deixaria um buraco entre Clientes e Personas.
  it('revogada a tool, nenhum botão de Novo chat sobra na árvore', () => {
    ctrl.canUseAiSquad = false;
    render(<AppSidebar />);
    expect(screen.queryByRole('button', { name: /Novo chat/ })).not.toBeInTheDocument();
  });

  // Com a tool LIGADA: prova que quem esconde aqui é o recorte de cliente, e
  // não a flag. Com a flag já em false o caso não distinguiria as duas causas.
  it('mjv-admin sem cliente esconde o item, mesmo com a tool ligada', () => {
    ctrl.isMjvAdmin = true;
    ctrl.canUseAiSquad = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.queryByText('Novo chat')).not.toBeInTheDocument();
  });

  it('mjv-admin COM cliente e tool ligada volta a ver o item', () => {
    ctrl.isMjvAdmin = true;
    ctrl.canUseAiSquad = true;
    ctrl.currentTenantId = 'ten-1';
    render(<AppSidebar />);
    expect(screen.getByText('Novo chat')).toBeInTheDocument();
  });

  // O recorte de cliente é só do mjv-admin (regra 9). O mjv-member sem cliente
  // continua com o item, desde que a tool esteja ligada.
  it('mjv-member sem cliente mantém o item', () => {
    ctrl.isMjvMember = true;
    ctrl.currentTenantId = null;
    render(<AppSidebar />);
    expect(screen.getByText('Novo chat')).toBeInTheDocument();
  });
});

describe('AppSidebar — a lista de espaços só é buscada onde é usada', () => {
  beforeEach(setDefaults);
  afterEach(() => vi.clearAllMocks());

  /** `enabled` da ÚLTIMA chamada ao `useWorkspaces` neste render. */
  const buscou = () => {
    // Índice em vez de `.at(-1)`: o `lib` do tsconfig deste app é anterior ao ES2022.
    const chamadas = useWorkspacesSpy.mock.calls;
    const ultima = chamadas[chamadas.length - 1]?.[0];
    return ultima?.enabled === true;
  };

  it('na lista (/workspaces) NÃO busca: o card mostra "Nenhum selecionado"', () => {
    ctrl.pathname = '/workspaces';
    render(<AppSidebar />);

    /* O sidebar só LÊ `workspaces` quando há espaço selecionado — no dropdown
       de troca e no nome do card. Em `/workspaces` quem lista é a WorkspacesView,
       e o gate largo (`startsWith('/workspaces')`) fazia o mesmo GET sair duas
       vezes: uma por instância do hook. */
    expect(screen.getByText('Nenhum selecionado')).toBeInTheDocument();
    expect(buscou()).toBe(false);
  });

  it('no detalhe (/workspaces/:id) busca — o dropdown de troca precisa da lista', () => {
    ctrl.pathname = '/workspaces/ws-1';
    ctrl.workspaces = [{ id: 'ws-1', name: 'Espaço 1' }, { id: 'ws-2', name: 'Espaço 2' }];
    render(<AppSidebar />);

    expect(buscou()).toBe(true);
    // Prova de que a lista serve para algo aqui: o outro espaço aparece no menu.
    expect(screen.getByText('Espaço 2')).toBeInTheDocument();
  });

  it('no chat do espaço (/workspaces/:id/chat) também busca', () => {
    ctrl.pathname = '/workspaces/ws-1/chat';
    ctrl.workspaces = [{ id: 'ws-1', name: 'Espaço 1' }];
    render(<AppSidebar />);

    expect(buscou()).toBe(true);
  });

  it('fora da área de espaços não busca', () => {
    ctrl.pathname = '/personas';
    render(<AppSidebar />);

    expect(buscou()).toBe(false);
  });
});

/* As três entradas do grupo "AI Squads" e a regra de qual delas acende.

   Rota e rótulo NÃO são literais aqui de propósito: saem das mesmas constantes
   que o componente lê (`LIBRARY_TABS`, `studio-routes`). Um teste que cravasse
   "/canvas/library/squads" continuaria verde se a fonte mudasse e a sidebar
   passasse a apontar para outro lugar — que é justamente o defeito que ter uma
   fonte única evita. */
describe('AppSidebar — grupo "AI Squads"', () => {
  beforeEach(setDefaults);
  afterEach(() => {
    vi.clearAllMocks();
  });

  const SQUADS = LIBRARY_TABS.find((t) => t.id === 'squads')!;
  const SESSOES = LIBRARY_TABS.find((t) => t.id === 'activity')!;

  const botao = (nome: RegExp) => screen.getByRole('button', { name: nome });

  /* O mjv-member edita o contexto do cliente (spec 2026-10-19 §5.7): o item
     aparece e leva à aba do cliente, não à lista de squads. */
  it('quem só edita o contexto do cliente vê o Squad Studio e cai na aba do cliente', () => {
    ctrl.canManageSquad = false;
    ctrl.canEditClientContext = true;
    /* Como a entrada de quem autora: recarrega a página no estúdio, sem `navigate`. */
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign },
    });
    try {
      render(<AppSidebar />);
      fireEvent.click(screen.getByText('Squad Studio'));
      expect(assign).toHaveBeenCalledWith('/canvas/studio/client');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });

  it('sem a capability de autoria, o Squad Studio não renderiza', () => {
    ctrl.canManageSquad = false;
    render(<AppSidebar />);
    expect(screen.getByText('Minhas Squads')).toBeInTheDocument();
    expect(screen.getByText(SESSOES.label)).toBeInTheDocument();
    expect(screen.queryByText('Squad Studio')).not.toBeInTheDocument();
  });

  it('com a capability, o Squad Studio entra entre a biblioteca e Sessões', () => {
    ctrl.canManageSquad = true;
    render(<AppSidebar />);
    const rotulos = screen
      .getAllByRole('button')
      .map((b) => b.textContent)
      .filter((t) => t === 'Minhas Squads' || t === 'Squad Studio' || t === SESSOES.label);
    expect(rotulos).toEqual(['Minhas Squads', 'Squad Studio', SESSOES.label]);
  });

  it('o Squad Studio recarrega a página no estúdio SEM squad — entrar pela sidebar não cria nada', async () => {
    ctrl.canManageSquad = true;
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...original, assign },
    });
    try {
      const user = userEvent.setup();
      render(<AppSidebar />);
      await user.click(botao(/Squad Studio/));
      expect(assign).toHaveBeenCalledWith(studioPath(null));
      expect(navigateMock).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: original });
    }
  });

  it('Sessões é destino próprio, ao lado da biblioteca', async () => {
    const user = userEvent.setup();
    render(<AppSidebar />);
    await user.click(botao(new RegExp(SESSOES.label)));
    expect(navigateMock).toHaveBeenCalledWith(SESSOES.path);
  });

  /* Até 24/09 a revogação levava o Studio junto. Passou a não levar (spec
     `sidebar-nav-sync-mock`, D2, igual ao aira-squad-mock): o Studio é autoria
     da MJV. Sai o que é da tool — rótulo, biblioteca e Sessões. */
  it('revogada a tool, sai o rótulo, Minhas Squads e Sessões — o Squad Studio fica', () => {
    ctrl.canUseAiSquad = false;
    ctrl.canManageSquad = true;
    render(<AppSidebar />);
    expect(screen.queryByText('AI Squads')).not.toBeInTheDocument();
    expect(screen.queryByText('Minhas Squads')).not.toBeInTheDocument();
    expect(screen.getByText('Squad Studio')).toBeInTheDocument();
    expect(screen.queryByText(SESSOES.label)).not.toBeInTheDocument();
  });

  it('sem a tool e sem a capability, o grupo inteiro some', () => {
    ctrl.canUseAiSquad = false;
    ctrl.canManageSquad = false;
    render(<AppSidebar />);
    for (const texto of ['AI Squads', 'Minhas Squads', 'Squad Studio', SESSOES.label]) {
      expect(screen.queryByText(texto)).not.toBeInTheDocument();
    }
  });

  /* ⚠ A rota de Sessões casa o prefixo da biblioteca, e a do editor de agente
     também. Sem a ordem de avaliação do componente, dois itens acenderiam
     juntos — é o que estes três casos prendem. */
  it.each([
    ['a seção Squads', () => SQUADS.path, 'Minhas Squads'],
    ['Sessões', () => SESSOES.path, 'Sessões'],
    ['o estúdio', () => studioPath(null), 'Squad Studio'],
  ])('na rota de %s, só esse item acende', (_nome, path, aceso) => {
    ctrl.canManageSquad = true;
    ctrl.pathname = path();
    render(<AppSidebar />);
    const ativos = screen
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-current') === 'page')
      .map((b) => b.textContent);
    expect(ativos).toEqual([aceso]);
  });

  it('no editor de agente quem acende é o Squad Studio, não a biblioteca', () => {
    ctrl.canManageSquad = true;
    ctrl.pathname = '/canvas/library/agents/gestora-de-risco/edit';
    render(<AppSidebar />);
    expect(botao(/Squad Studio/)).toHaveAttribute('aria-current', 'page');
    expect(botao(/Minhas Squads/)).not.toHaveAttribute('aria-current');
  });
});

/* Sidebar pelo tenant (spec `ferramentas-so-no-tenant`). Um tenant com as TRÊS
   tools desligadas em `tools_enabled` — os testes acima revogam uma por vez.
   Aqui é o payload inteiro: nenhum menu de tool, e o que não é tool (Gestão,
   Clientes, Dashboard) fica. */
describe('AppSidebar — tenant com as três tools desligadas juntas', () => {
  beforeEach(() => {
    setDefaults();
    ctrl.canSeeWorkspaces = false;
    ctrl.canGeneratePersonas = false;
    // A Pesquisa tem o próprio interruptor no tenant e anda sem Personas.
    ctrl.canUseQuali = false;
    ctrl.canUseAiSquad = false;
    // `create_workspace` não é tool do tenant: o backend não a zera. Fica ligada
    // para provar que "Criar novo espaço" some junto com o card, e não por ela.
    ctrl.canCreateWorkspace = true;
    ctrl.canManageSquad = true;
  });
  afterEach(() => vi.clearAllMocks());

  const ITENS_DE_TOOL = [
    'Espaços',
    'Criar novo espaço',
    'Minhas Personas',
    'Pesquisas Quali',
    'Novo chat',
    'Minhas Squads',
    LIBRARY_TABS.find((t) => t.id === 'activity')!.label,
  ];
  // O Squad Studio NÃO é item de tool: é autoria da MJV e não segue o tenant
  // (spec `sidebar-nav-sync-mock`, D2 — emenda a UI1 de `sidebar-menus-pelo-plano`).

  it('customer-admin: nenhum item de tool, e a Gestão continua', () => {
    ctrl.isCustomerAdmin = true;
    // O gate real do Studio é só do mjv-admin: o customer-admin nunca o tem.
    ctrl.canManageSquad = false;
    render(<AppSidebar />);

    for (const item of ITENS_DE_TOOL) expect(screen.queryByText(item)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Visão geral' })).toBeInTheDocument();
  });

  it('mjv-admin com cliente sem tools: nenhum item de tool; Clientes, Dashboard e Squad Studio continuam', () => {
    ctrl.isMjvAdmin = true;
    ctrl.currentTenantId = 'cust-sem-tools';
    render(<AppSidebar />);

    for (const item of ITENS_DE_TOOL) expect(screen.queryByText(item)).not.toBeInTheDocument();
    expect(screen.getByTestId('clientes-card')).toBeInTheDocument();
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.getByText('Squad Studio')).toBeInTheDocument();
    expect(screen.queryByText('AI Squads')).not.toBeInTheDocument();
  });
});

/* Rail colapsado e tamanho dos itens (spec `sidebar-nav-sync-mock`, P1/P2 —
   portado do AppSidebar do aira-squad-mock). O fade é só classe do Tailwind,
   sem estado: o que se prova aqui é QUAL classe entra em cada estado. */
describe('AppSidebar — rail colapsado e tamanho dos itens', () => {
  beforeEach(setDefaults);
  afterEach(() => vi.clearAllMocks());

  it('colapsada: o container vira o `group/rail`, sem borda, e o conteúdo some em repouso', () => {
    ctrl.sidebarState = 'collapsed';
    render(<AppSidebar />);
    const container = screen.getByTestId('sidebar');
    expect(container).toHaveClass('group/rail', 'border-transparent');
    // A área vazia do rail não reabre o painel: sem o cursor de clique.
    expect(container).not.toHaveClass('cursor-pointer');
    const conteudo = screen.getByTestId('sidebar-content');
    expect(conteudo).toHaveClass(
      'opacity-0',
      'pointer-events-none',
      'group-hover/rail:opacity-100',
      'group-hover/rail:pointer-events-auto',
      // Sem o focus-within, o Tab pousaria em botão invisível.
      'group-focus-within/rail:opacity-100',
      'group-focus-within/rail:pointer-events-auto',
    );
  });

  it('expandida: nenhuma classe do rail, e a borda volta', () => {
    render(<AppSidebar />);
    expect(screen.getByTestId('sidebar')).not.toHaveClass('group/rail', 'border-transparent');
    expect(screen.getByTestId('sidebar-content').className).toBe('');
  });

  // Mobile nunca colapsa para rail (`isCollapsed` exige desktop): o conteúdo
  // não pode ficar transparente dentro da sheet.
  it('mobile com estado "collapsed": o conteúdo continua visível', () => {
    ctrl.sidebarState = 'collapsed';
    ctrl.isMobile = true;
    render(<AppSidebar />);
    expect(screen.getByTestId('sidebar-content')).not.toHaveClass('opacity-0');
  });

  it('os itens de navegação usam o tamanho padrão', () => {
    ctrl.isMjvAdmin = true;
    ctrl.isMobile = true;
    ctrl.currentTenantId = 'ten-1';
    render(<AppSidebar />);
    for (const titulo of ['Home', 'Dashboard', 'Novo cliente', 'Minhas Personas', 'Pesquisas Quali', 'Novo chat']) {
      expect(screen.getByTitle(titulo)).toHaveAttribute('data-size', 'default');
    }
  });
});

// Spec `ferramentas-so-no-tenant` (30/09/2026, D-3): os menus das tools seguem
// SÓ a tool do TENANT em contexto (`useTenantTool`). A flag pessoal
// (`userToolFlags`, lida pelo `useCanUseFeature`) vai no sentido OPOSTO em cada
// caso — se o menu a lesse, o teste quebraria.
describe('AppSidebar — menus só pelo tenant', () => {
  beforeEach(() => {
    setDefaults();
    navigateMock.mockClear();
  });
  afterEach(() => vi.clearAllMocks());

  const personas = () => screen.queryByText('Minhas Personas');
  const quali = () => screen.queryByText('Pesquisas Quali');
  const espacos = () => screen.queryByText('Espaços');
  const novoChat = () => screen.queryByText('Novo chat');
  const squads = () => screen.queryByText('Minhas Squads');
  const sessoes = () =>
    screen.queryByText(LIBRARY_TABS.find((t) => t.id === 'activity')!.label);

  it('Personas: oculto com a tool do tenant false e a do usuário true', () => {
    ctrl.canGeneratePersonas = false;
    ctrl.userToolFlags = true;
    render(<AppSidebar />);
    expect(personas()).not.toBeInTheDocument();
  });

  it('Quali: oculta com a Pesquisa do tenant false e a do usuário true', () => {
    ctrl.canUseQuali = false;
    ctrl.userToolFlags = true;
    render(<AppSidebar />);
    expect(quali()).not.toBeInTheDocument();
  });

  it('Personas e Quali: visível com a tool do tenant true e a do usuário false', () => {
    ctrl.userToolFlags = false;
    render(<AppSidebar />);
    expect(personas()).toBeInTheDocument();
    expect(quali()).toBeInTheDocument();
  });

  it('Espaços: oculto com a tool do tenant false e a do usuário true', () => {
    ctrl.canSeeWorkspaces = false;
    ctrl.userToolFlags = true;
    render(<AppSidebar />);
    expect(espacos()).not.toBeInTheDocument();
  });

  // AI Squads = "Minhas Squads" + "Sessões" (o grupo inteiro da tool).
  it.each([
    ['Novo chat', novoChat],
    ['AI Squads (Minhas Squads)', squads],
    ['AI Squads (Sessões)', sessoes],
  ])('%s: oculto com a tool do tenant false e a do usuário true', (_nome, item) => {
    ctrl.canUseAiSquad = false;
    ctrl.userToolFlags = true;
    render(<AppSidebar />);
    expect(item()).not.toBeInTheDocument();
  });

  it.each([
    ['Espaços', espacos],
    ['Novo chat', novoChat],
    ['AI Squads (Minhas Squads)', squads],
    ['AI Squads (Sessões)', sessoes],
  ])('%s: visível com a tool do tenant true e a do usuário false', (_nome, item) => {
    ctrl.userToolFlags = false;
    render(<AppSidebar />);
    expect(item()).toBeInTheDocument();
  });

  // `create_workspace` não é tool do tenant: é ação do usuário, e segue a flag
  // pessoal mesmo com o tenant ligado.
  it('create_workspace segue a flag do usuário', () => {
    ctrl.pathname = '/workspaces/w1';
    ctrl.workspaces = [
      { id: 'w1', name: 'Espaço um' },
      { id: 'w2', name: 'Espaço dois' },
    ];
    ctrl.canCreateWorkspace = true;
    const { unmount } = render(<AppSidebar />);
    expect(screen.getByText('Criar novo espaço')).toBeInTheDocument();
    unmount();

    ctrl.canCreateWorkspace = false;
    render(<AppSidebar />);
    expect(screen.getAllByText('Espaços').length).toBeGreaterThan(0);
    expect(screen.queryByText('Criar novo espaço')).not.toBeInTheDocument();
  });

  it('Personas desligada no tenant não leva AI Squads junto (e vice-versa)', () => {
    ctrl.canGeneratePersonas = false;
    render(<AppSidebar />);
    expect(squads()).toBeInTheDocument();
    expect(personas()).not.toBeInTheDocument();
  });

  it('Squad Studio independe da tool do tenant', () => {
    ctrl.canManageSquad = true;
    ctrl.canUseAiSquad = false;
    ctrl.canGeneratePersonas = false;
    render(<AppSidebar />);
    expect(screen.getByText('Squad Studio')).toBeInTheDocument();
  });
});
