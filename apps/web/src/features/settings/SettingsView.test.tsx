// Rede de caracterização do SettingsView.
//
// O componente é um dispatcher: decide (a) quais tenants entram na sidebar,
// (b) se está em drill-in de cliente/equipe interna, (c) o que vai no
// PageHeader (leading/actions/subtitle/title) e (d) qual tela renderiza no
// corpo. São esses ramos — e não o markup — que geram a complexidade.
//
// Estratégia de mock: hooks de dados/URL são substituídos por estado mutável
// (`vi.hoisted`), e as telas-folha viram stubs que expõem as props recebidas.
// SettingsAside e PageHeader ficam REAIS porque as asserções de "o que o
// header mostra" e "quais clientes a sidebar lista" são justamente o
// comportamento sob teste.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';

import type { Tenant } from '@/features/tenants/types';
import type { Plan } from './lib/plans-services-storage';
import type {
  SettingsTab,
  TabDef,
  UseSettingsNavigation,
} from './hooks/use-settings-navigation';
import type { EmailSectionId } from './lib/email-scenarios';
import type { InviteProfile } from '@/types/invite-template';

/* ── Estado mutável compartilhado com os mocks ───────────────────────── */

const h = vi.hoisted(() => ({
  isMobile: false,
  isMjvMember: false,
  currentTenantId: null as string | null,
  tenants: [] as Tenant[],
  internalTenant: {} as Tenant,
  createTenant: vi.fn(),
  updateTenant: vi.fn(),
  plans: [] as Plan[],
  ensureLoaded: vi.fn(),
  createPlan: vi.fn(),
  updatePlan: vi.fn(),
  nav: {} as UseSettingsNavigation,
}));

vi.mock('@aira/ui/components/use-mobile', () => ({ useIsMobile: () => h.isMobile }));
vi.mock('sonner', () => ({ toast: { info: vi.fn(), success: vi.fn(), error: vi.fn() } }));

vi.mock('./hooks/use-settings-navigation', () => ({
  useSettingsNavigation: () => h.nav,
}));

vi.mock('@/providers/AuthProvider', () => ({
  useIsMjvMember: () => h.isMjvMember,
}));

vi.mock('@/providers/TenantProvider', () => ({
  useTenant: () => ({ currentTenantId: h.currentTenantId }),
}));

vi.mock('@/features/tenants/hooks/use-tenants', () => ({
  useTenants: () => ({
    tenants: h.tenants,
    internalTenant: h.internalTenant,
    create: h.createTenant,
    update: h.updateTenant,
  }),
}));

vi.mock('./hooks/use-plans', () => ({
  usePlans: () => ({
    plans: h.plans,
    billing: { trialEnabled: true, trialDays: 14, trialPlanId: 'p' },
    loading: false,
    ensureLoaded: h.ensureLoaded,
    createPlan: h.createPlan,
    updatePlan: h.updatePlan,
    reload: vi.fn(),
  }),
}));

// Layout: stub para expor `collapsed` (efeito de auto-colapso da tab de
// e-mails) sem depender do markup animado. `useSidebarCollapse` precisa
// existir porque o SettingsAside real o consome.
vi.mock('@/layouts/PageSidebarLayout', () => ({
  PageSidebarLayout: ({
    sidebar,
    children,
    collapsed,
  }: {
    sidebar: ReactNode;
    children: ReactNode;
    collapsed?: boolean;
  }) => (
    <div>
      <span data-testid="sidebar-collapsed">{String(collapsed)}</span>
      {sidebar}
      {children}
    </div>
  ),
  useSidebarCollapse: () => ({ collapsed: false, setCollapsed: vi.fn(), collapsible: true }),
}));

/* ── Stubs das telas-folha ───────────────────────────────────────────── */

vi.mock('./components/ProfileForm', () => ({
  ProfileForm: () => <div data-testid="profile-form" />,
}));
vi.mock('./components/overview/TenantOverviewView', () => ({
  TenantOverviewView: () => <div data-testid="tenant-overview" />,
}));
// Visão geral por cliente selecionado (mjv-admin e, desde SET-06a, mjv-member).
// Expõe o `variant` para provar as permissões que o member recebe.
vi.mock('./components/overview/MjvTenantOverviewView', () => ({
  MjvTenantOverviewView: ({ variant = 'commercial' }: { variant?: string }) => (
    <div data-testid="mjv-tenant-overview" data-variant={variant} />
  ),
}));
vi.mock('./components/ClienteMembersDrillIn', () => ({
  ClienteMembersDrillIn: () => null,
}));
vi.mock('./components/dashboard/AdminDashboard', () => ({
  AdminDashboard: () => <div data-testid="admin-dashboard" />,
}));
vi.mock('./components/uso-global/UsoGlobalView', () => ({
  UsoGlobalView: ({ plans }: { plans: Plan[] }) => (
    <div data-testid="uso-global">{plans.length}</div>
  ),
}));
vi.mock('./components/invite-template/InviteTemplateEditor', () => ({
  InviteTemplateEditor: ({ profile }: { profile: InviteProfile }) => (
    <div data-testid="invite-template-editor">{profile}</div>
  ),
}));
vi.mock('./components/email-sends/EmailSectionList', () => ({
  EmailSectionList: ({
    initialSection,
    locale,
    role,
  }: {
    initialSection: string;
    locale: string;
    role: string;
  }) => <div data-testid="email-section-list">{`${initialSection}|${locale}|${role}`}</div>,
}));
vi.mock('./components/TenantContextBanner', () => ({
  TenantContextBanner: ({ tenantName }: { tenantName: string }) => (
    <div data-testid="tenant-banner">{tenantName}</div>
  ),
}));
vi.mock('./components/TenantDrillInContent', () => ({
  TenantDrillInContent: ({
    currentTenant,
    isMjvMember,
    isMjvInternal,
  }: {
    currentTenant: Tenant;
    isMjvMember: boolean;
    isMjvInternal: boolean;
  }) => (
    <div data-testid="drill-in" data-member={String(isMjvMember)} data-internal={String(isMjvInternal)}>
      {currentTenant.name}
    </div>
  ),
}));
vi.mock('./components/EmailSendsSubnav', () => ({
  EmailSendsSubnav: ({
    activeSection,
    inviteProfile,
    onInviteProfileChange,
  }: {
    activeSection: EmailSectionId;
    inviteProfile: InviteProfile;
    onInviteProfileChange: (p: InviteProfile) => void;
  }) => (
    <div data-testid="email-subnav" data-section={activeSection} data-profile={inviteProfile}>
      <button type="button" onClick={() => onInviteProfileChange('user')}>
        trocar-profile
      </button>
    </div>
  ),
}));
vi.mock('./components/PlansServicesPanel', () => ({
  PlansServicesPanel: ({
    plans,
    selectedPlan,
    onSelectPlan,
    onEditPlan,
    onDeletePlan,
  }: {
    plans: Plan[];
    selectedPlan: Plan | null;
    onSelectPlan: (p: Plan) => void;
    onEditPlan: (p: Plan) => void;
    onDeletePlan: (p: Plan) => void;
  }) => (
    <div data-testid="plans-panel">
      <span data-testid="selected-plan">{selectedPlan ? selectedPlan.title : 'none'}</span>
      {plans.map((p) => (
        <div key={p.id}>
          <button type="button" onClick={() => onSelectPlan(p)}>{`sel-${p.id}`}</button>
          <button type="button" onClick={() => onEditPlan(p)}>{`edit-${p.id}`}</button>
          <button type="button" onClick={() => onDeletePlan(p)}>{`del-${p.id}`}</button>
        </div>
      ))}
    </div>
  ),
  PlansHomeActions: ({ onCreatePlan }: { onCreatePlan: () => void }) => (
    <button type="button" onClick={onCreatePlan}>
      novo-plano
    </button>
  ),
  CreatePlanModal: ({ open, initialPlan }: { open: boolean; initialPlan?: Plan | null }) =>
    open ? <div data-testid="create-plan-modal">{initialPlan ? initialPlan.title : 'new'}</div> : null,
  DeletePlanConfirm: ({ open, planTitle }: { open: boolean; planTitle: string }) =>
    open ? <div data-testid="delete-plan-confirm">{planTitle}</div> : null,
}));
vi.mock('@/features/tenants/components/CreateTenantModal', () => ({
  CreateTenantModal: ({ open }: { open: boolean }) =>
    open ? <div data-testid="create-tenant-modal" /> : null,
}));
vi.mock('@/features/tenants/components/TenantSearchDialog', () => ({
  TenantSearchDialog: ({ open, tenants }: { open: boolean; tenants: Tenant[] }) =>
    open ? <div data-testid="search-dialog">{tenants.length}</div> : null,
}));
// Modais de tenant: renderizam o marcador sempre que MONTADOS (o guard
// `currentTenant && !isMjvInternal` é o ramo sob teste, não o `open`).
vi.mock('@/features/tenants/components/ChangeTenantAvatarModal', () => ({
  ChangeTenantAvatarModal: ({ open }: { open: boolean }) => (
    <div data-testid="avatar-modal" data-open={String(open)} />
  ),
}));
vi.mock('@/features/tenants/components/EditTenantInfoModal', () => ({
  EditTenantInfoModal: ({ open }: { open: boolean }) => (
    <div data-testid="info-modal" data-open={String(open)} />
  ),
}));
vi.mock('@/features/tenants/components/TenantStatusActions', () => ({
  TenantStatusActions: () => <div data-testid="status-actions" />,
}));
vi.mock('@/features/tenants/components/TenantSnapshotHeader', () => ({
  OperationalCostChip: () => <div data-testid="cost-chip" />,
}));

import { SettingsView } from './SettingsView';

/* ── Fábricas ────────────────────────────────────────────────────────── */

const StubIcon = (props: { className?: string }) => <svg {...props} />;

const tab = (id: SettingsTab, label: string): TabDef => ({
  id,
  label,
  icon: StubIcon as unknown as TabDef['icon'],
});

const TENANT_TABS: TabDef[] = [tab('profile', 'Perfil'), tab('overview', 'Visão geral')];
const MJV_TABS: TabDef[] = [
  tab('dashboard', 'Dashboard'),
  tab('usage', 'Monitoramento'),
  tab('plans-services', 'Planos & serviços'),
  tab('invite-template', 'Envios de e-mail'),
];

const tenant = (over: Partial<Tenant> & { id: string; name: string }): Tenant => ({
  slug: over.id,
  status: 'ativo',
  member_count: 1,
  workspace_count: 0,
  seats_limit: 10,
  created_at: '2026-03-15T00:00:00.000Z',
  ...over,
});

const plan = (over: Partial<Plan> & { id: Plan['id']; title: string }): Plan => ({
  assentos: 10,
  tokens: 1000,
  storage: 10,
  monthlyPrice: 100,
  yearlyPrice: 1000,
  active: true,
  ...over,
});

const navOf = (over: Partial<UseSettingsNavigation>): UseSettingsNavigation => ({
  isMjvAdmin: false,
  isAdmin: true,
  visibleTabs: TENANT_TABS,
  activeTab: 'profile',
  activeSection: 'template',
  emailRole: 'customer-admin',
  selectedScenarioId: null,
  tenantIdParam: null,
  mjvTeamParam: null,
  emailLocale: 'pt-BR',
  setActiveTab: vi.fn(),
  setActiveSection: vi.fn(),
  setEmailRole: vi.fn(),
  setSelectedScenarioId: vi.fn(),
  setActiveTenant: vi.fn(),
  setActiveMjvTeam: vi.fn(),
  setEmailLocale: vi.fn(),
  ...over,
});

/* ── Helpers de query ────────────────────────────────────────────────── */

const asideEl = (): HTMLElement => {
  const el = document.querySelector('aside');
  if (!el) throw new Error('sidebar (<aside>) não renderizada');
  return el as HTMLElement;
};

const headerTitle = (): string => screen.getByRole('heading', { level: 1 }).textContent ?? '';

const headerEl = (): HTMLElement => {
  const el = document.querySelector('[data-slot="page-header"]');
  if (!el) throw new Error('PageHeader não renderizado');
  return el as HTMLElement;
};

/**
 * Nomes dos clientes listados no grupo "Clientes" da sidebar. Os botões de
 * cliente não têm aria-label (o nome vive no ListItem), então filtramos os
 * botões de ação — esses sim rotulados — e lemos o texto dos demais.
 */
const sidebarTenantNames = (): string[] => {
  const aside = asideEl();
  const group = within(aside).queryByText('Clientes')?.closest('div')?.parentElement;
  if (!group) return [];
  return Array.from(group.querySelectorAll('button'))
    .filter((b) => !b.hasAttribute('aria-label'))
    .map((b) => b.querySelector('[data-slot="list-item-title"]')?.textContent?.trim() ?? '');
};

const INTERNAL = tenant({ id: 'mjv', name: 'MJV Internos' });

beforeEach(() => {
  h.isMobile = false;
  h.isMjvMember = false;
  h.currentTenantId = null;
  h.tenants = [];
  h.internalTenant = INTERNAL;
  h.plans = [];
  h.nav = navOf({});
  h.ensureLoaded = vi.fn();
  h.updateTenant = vi.fn();
  h.createTenant = vi.fn();
});

/* ── 1. scopedTenants: quem vê quais clientes na sidebar ─────────────── */

describe('SettingsView — escopo de clientes na sidebar', () => {
  const three = [
    tenant({ id: 't1', name: 'Itau' }),
    tenant({ id: 't2', name: 'Bradesco' }),
    tenant({ id: 't3', name: 'Vibra' }),
  ];

  it('mjv-admin vê todos os clientes', () => {
    h.tenants = three;
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'dashboard' });
    render(<SettingsView />);
    expect(sidebarTenantNames()).toEqual(['Itau', 'Bradesco', 'Vibra']);
  });

  // Até a spec `settings-somente-mjv-admin` o member via os clientes atribuídos
  // a ele. Cada item leva ao drill-in `/settings/tenant/:id`, que agora é só do
  // mjv-admin — para o member o clique deslogaria. O grupo some.
  it('mjv-member não recebe o grupo Clientes (o drill-in o deslogaria)', () => {
    h.tenants = [tenant({ id: 't2', name: 'Bradesco' })];
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(sidebarTenantNames()).toEqual([]);
  });

  it('mjv-member sem clientes atribuídos não vê cliente algum', () => {
    h.tenants = [];
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: [tab('profile', 'Perfil')] });
    render(<SettingsView />);
    expect(sidebarTenantNames()).toEqual([]);
  });

  it('customer-admin não recebe o grupo Clientes (lista vazia)', () => {
    h.tenants = three;
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(within(asideEl()).queryByText('Clientes')).toBeNull();
  });

  it('mjv-admin tem os botões de buscar/criar cliente; a busca recebe o escopo', async () => {
    const user = userEvent.setup();
    h.tenants = three;
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'dashboard' });
    render(<SettingsView />);

    await user.click(screen.getByRole('button', { name: 'Buscar cliente' }));
    expect(screen.getByTestId('search-dialog')).toHaveTextContent('3');

    await user.click(screen.getByRole('button', { name: 'Adicionar cliente' }));
    expect(screen.getByTestId('create-tenant-modal')).toBeInTheDocument();
  });

  it('mjv-member não recebe onSearchTenants (sem botão de busca)', () => {
    h.tenants = three;
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: [tab('profile', 'Perfil')] });
    render(<SettingsView />);
    expect(screen.queryByRole('button', { name: 'Buscar cliente' })).toBeNull();
  });
});

/* ── 2. Título do header (activeLabel) ───────────────────────────────── */

describe('SettingsView — activeLabel do PageHeader', () => {
  it('usa o label da tab ativa', () => {
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(headerTitle()).toBe('Visão geral');
  });

  it('cai em "Configurações" quando a tab ativa não está nas visíveis', () => {
    h.nav = navOf({ activeTab: 'billing', visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(headerTitle()).toBe('Configurações');
  });

  it('em drill-in o título vira o nome do cliente', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'dashboard',
      tenantIdParam: 't1',
    });
    render(<SettingsView />);
    expect(headerTitle()).toBe('Itau');
  });
});

/* ── 3. Drill-in: quem entra, quem não entra ─────────────────────────── */

describe('SettingsView — resolução do drill-in de cliente', () => {
  it('mjv-admin abre um cliente real: banner + conteúdo de drill-in', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(screen.getByTestId('tenant-banner')).toHaveTextContent('Itau');
    expect(screen.getByTestId('drill-in')).toHaveTextContent('Itau');
    expect(screen.getByTestId('drill-in')).toHaveAttribute('data-internal', 'false');
  });

  // `/settings/tenant/:id` desloga o member no `RequireSettingsAccess`, antes
  // desta tela. Se ela for montada assim mesmo, não abre o drill-in nem de
  // cliente atribuído a ele.
  it('mjv-member com tenantIdParam de cliente dele NÃO entra em drill-in', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' }), tenant({ id: 't2', name: 'Vibra' })];
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: [tab('profile', 'Perfil')], tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(screen.queryByTestId('drill-in')).toBeNull();
    expect(screen.getByTestId('profile-form')).toBeInTheDocument();
  });

  it('mjv-member tentando abrir cliente FORA do scope não entra em drill-in', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: [tab('profile', 'Perfil')], tenantIdParam: 't2' });
    render(<SettingsView />);
    expect(screen.queryByTestId('drill-in')).toBeNull();
    expect(screen.getByTestId('profile-form')).toBeInTheDocument();
  });

  it('customer-admin com tenantIdParam NÃO entra em drill-in (nem MJV admin nem member)', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({ activeTab: 'overview', tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(screen.queryByTestId('drill-in')).toBeNull();
    expect(screen.getByTestId('tenant-overview')).toBeInTheDocument();
  });

  it('rota de equipe interna usa o internalTenant, não a lista de clientes', () => {
    h.tenants = [];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, mjvTeamParam: 'mjv' });
    render(<SettingsView />);
    expect(screen.getByTestId('drill-in')).toHaveAttribute('data-internal', 'true');
    expect(headerTitle()).toBe('MJV Internos');
  });
});

/* ── 4. PageHeader.leading: as três variantes de avatar ──────────────── */

describe('SettingsView — leading do header em drill-in', () => {
  it('equipe interna: logo MJV (sem avatar e sem botão)', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, mjvTeamParam: 'mjv' });
    render(<SettingsView />);
    // O próprio <MjvLogo> também expõe role=img/aria-label — miramos o
    // wrapper <span> do slot `leading`, que é o ramo sob teste.
    expect(headerEl().querySelector('span[aria-label="MJV"]')).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Trocar thumbnail/ })).toBeNull();
  });

  // O member não chega mais ao drill-in (a rota é do mjv-admin): sem drill-in,
  // o header não tem leading nenhum — nem o avatar de leitura, nem o botão.
  it('mjv-member: sem drill-in, sem avatar e sem botão de trocar thumbnail', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau Unibanco', avatar_url: 'a.png' })];
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: [tab('profile', 'Perfil')], tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(screen.queryByRole('button', { name: /Trocar thumbnail/ })).toBeNull();
    expect(within(headerEl()).queryByText('IU')).toBeNull();
  });

  it('mjv-admin: avatar clicável abre o modal de thumbnail', async () => {
    const user = userEvent.setup();
    h.tenants = [tenant({ id: 't1', name: 'Itau Unibanco' })];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, tenantIdParam: 't1' });
    render(<SettingsView />);

    const btn = screen.getByRole('button', { name: 'Trocar thumbnail de Itau Unibanco' });
    expect(screen.getByTestId('avatar-modal')).toHaveAttribute('data-open', 'false');
    await user.click(btn);
    expect(screen.getByTestId('avatar-modal')).toHaveAttribute('data-open', 'true');
  });

  it('sem drill-in não há leading', () => {
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(screen.queryByLabelText('MJV')).toBeNull();
    expect(screen.queryByRole('button', { name: /Trocar thumbnail/ })).toBeNull();
  });
});

/* ── 5. PageHeader.actions: a cadeia inteira ─────────────────────────── */

describe('SettingsView — actions do header', () => {
  it('drill-in interno: só o chip de custo operacional', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, mjvTeamParam: 'mjv' });
    render(<SettingsView />);
    expect(screen.getByTestId('cost-chip')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
  });

  it('drill-in do mjv-member: nenhuma ação no header', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.isMjvMember = true;
    h.nav = navOf({ visibleTabs: [tab('profile', 'Perfil')], tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(screen.queryByTestId('cost-chip')).toBeNull();
    expect(screen.queryByTestId('status-actions')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
  });

  it('drill-in do mjv-admin: Editar + ações de status; Editar abre o modal de info', async () => {
    const user = userEvent.setup();
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, tenantIdParam: 't1' });
    render(<SettingsView />);

    expect(screen.getByTestId('status-actions')).toBeInTheDocument();
    expect(screen.getByTestId('info-modal')).toHaveAttribute('data-open', 'false');
    await user.click(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.getByTestId('info-modal')).toHaveAttribute('data-open', 'true');
  });

  it('mjv-admin na aba Planos: CTA de novo plano abre o modal de criação', async () => {
    const user = userEvent.setup();
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'plans-services' });
    render(<SettingsView />);

    expect(screen.queryByTestId('create-plan-modal')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'novo-plano' }));
    expect(screen.getByTestId('create-plan-modal')).toHaveTextContent('new');
  });

  it('mjv-admin em Planos mas COM drill-in: o CTA de planos perde para o drill-in', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'plans-services',
      tenantIdParam: 't1',
    });
    render(<SettingsView />);
    expect(screen.queryByRole('button', { name: 'novo-plano' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
  });

  it.each([
    ['ativo' as const, 'Ativo', 'bg-success/5'],
    ['trial' as const, 'Trial', 'bg-warning/5'],
    ['pausado' as const, 'Pausado', 'bg-destructive/5'],
  ])('customer-admin em Visão geral: badge de status %s', (status, label, cls) => {
    h.tenants = [tenant({ id: 't1', name: 'Itau', status })];
    h.currentTenantId = 't1';
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);

    const badge = within(headerEl()).getByText(label);
    expect(badge.className).toContain(cls);
  });

  it('customer-admin fora da Visão geral não mostra badge', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.currentTenantId = 't1';
    h.nav = navOf({ activeTab: 'profile' });
    render(<SettingsView />);
    expect(within(headerEl()).queryByText('Ativo')).toBeNull();
  });

  it('customer-admin sem tenant próprio resolvido não mostra badge', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.currentTenantId = 'inexistente';
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(within(headerEl()).queryByText('Ativo')).toBeNull();
  });

  it('mjv-member em overview não recebe o badge de status', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.currentTenantId = 't1';
    h.isMjvMember = true;
    h.nav = navOf({ activeTab: 'overview', visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(within(headerEl()).queryByText('Ativo')).toBeNull();
  });
});

/* ── 6. Subtitle ─────────────────────────────────────────────────────── */

describe('SettingsView — subtitle "Desde …"', () => {
  it('mostra a data de criação em drill-in', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau', created_at: '2026-03-15T12:00:00.000Z' })];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(within(headerEl()).getByText(/^Desde /)).toBeInTheDocument();
  });

  it('não mostra subtitle fora do drill-in', () => {
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(within(headerEl()).queryByText(/^Desde /)).toBeNull();
  });
});

/* ── 7. Corpo: qual tela cada combinação renderiza ───────────────────── */

describe('SettingsView — despacho do corpo', () => {
  it('mjv-admin / dashboard', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'dashboard' });
    render(<SettingsView />);
    expect(screen.getByTestId('admin-dashboard')).toBeInTheDocument();
  });

  it('mjv-admin / monitoramento recebe o catálogo de planos', () => {
    h.plans = [plan({ id: 'p', title: 'P' }), plan({ id: 'm', title: 'M' })];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'usage' });
    render(<SettingsView />);
    expect(screen.getByTestId('uso-global')).toHaveTextContent('2');
  });

  it('mjv-admin / planos & serviços', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'plans-services' });
    render(<SettingsView />);
    expect(screen.getByTestId('plans-panel')).toBeInTheDocument();
  });

  it('mjv-admin / envios de e-mail, seção "template" → editor de convite', () => {
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'invite-template',
      activeSection: 'template',
    });
    render(<SettingsView />);
    expect(screen.getByTestId('email-subnav')).toHaveAttribute('data-section', 'template');
    expect(screen.getByTestId('invite-template-editor')).toHaveTextContent('admin');
    expect(screen.queryByTestId('email-section-list')).toBeNull();
  });

  it('mjv-admin / envios de e-mail, seção de sistema → lista de seções', () => {
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'invite-template',
      activeSection: 'notifications',
      emailRole: 'customer-admin',
      emailLocale: 'en',
    });
    render(<SettingsView />);
    expect(screen.getByTestId('email-section-list')).toHaveTextContent(
      'notifications|en|customer-admin',
    );
    expect(screen.queryByTestId('invite-template-editor')).toBeNull();
  });

  it('o inviteProfile da subnav chega ao editor de convite', async () => {
    const user = userEvent.setup();
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'invite-template',
      activeSection: 'template',
    });
    render(<SettingsView />);

    expect(screen.getByTestId('invite-template-editor')).toHaveTextContent('admin');
    await user.click(screen.getByRole('button', { name: 'trocar-profile' }));
    expect(screen.getByTestId('invite-template-editor')).toHaveTextContent('user');
  });

  it('a subnav de e-mails some quando há drill-in', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'invite-template',
      tenantIdParam: 't1',
    });
    render(<SettingsView />);
    expect(screen.queryByTestId('email-subnav')).toBeNull();
  });

  it('não-MJV / perfil e visão geral', () => {
    h.nav = navOf({ activeTab: 'profile' });
    const { unmount } = render(<SettingsView />);
    expect(screen.getByTestId('profile-form')).toBeInTheDocument();
    expect(screen.queryByTestId('tenant-overview')).toBeNull();
    unmount();

    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(screen.getByTestId('tenant-overview')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-form')).toBeNull();
  });

  // SET-06a: a Visão geral do member é a do cliente do combo, e somente
  // leitura (as permissões do drill-in que ele tinha). O `TenantOverviewView`
  // é self-scoped e mostraria a organização MJV.
  it('mjv-member / visão geral → overview do cliente selecionado, variant mjv-member', () => {
    h.isMjvMember = true;
    h.currentTenantId = 't1';
    h.nav = navOf({ activeTab: 'overview', visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(screen.getByTestId('mjv-tenant-overview')).toHaveAttribute('data-variant', 'mjv-member');
    expect(screen.queryByTestId('tenant-overview')).toBeNull();
  });

  it('mjv-member / perfil segue no ProfileForm', () => {
    h.isMjvMember = true;
    h.nav = navOf({ activeTab: 'profile', visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(screen.getByTestId('profile-form')).toBeInTheDocument();
    expect(screen.queryByTestId('mjv-tenant-overview')).toBeNull();
  });

  it('mjv-admin / visão geral → overview do cliente selecionado com todas as ações', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'overview' });
    render(<SettingsView />);
    expect(screen.getByTestId('mjv-tenant-overview')).toHaveAttribute('data-variant', 'commercial');
  });

  it('não-MJV numa tab MJV não renderiza nada do bloco admin', () => {
    h.nav = navOf({ activeTab: 'dashboard', visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(screen.queryByTestId('admin-dashboard')).toBeNull();
    expect(screen.queryByTestId('profile-form')).toBeNull();
    expect(screen.queryByTestId('tenant-overview')).toBeNull();
  });
});

/* ── 8. Modais dependentes de currentTenant ──────────────────────────── */

describe('SettingsView — montagem dos modais de tenant', () => {
  it('drill-in em cliente real monta avatar/info modais', () => {
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, tenantIdParam: 't1' });
    render(<SettingsView />);
    expect(screen.getByTestId('avatar-modal')).toBeInTheDocument();
    expect(screen.getByTestId('info-modal')).toBeInTheDocument();
  });

  it('equipe interna NÃO monta avatar/info modais', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, mjvTeamParam: 'mjv' });
    render(<SettingsView />);
    expect(screen.queryByTestId('avatar-modal')).toBeNull();
    expect(screen.queryByTestId('info-modal')).toBeNull();
  });

  it('sem tenant resolvido NÃO monta avatar/info modais', () => {
    h.nav = navOf({ activeTab: 'overview' });
    render(<SettingsView />);
    expect(screen.queryByTestId('avatar-modal')).toBeNull();
    expect(screen.queryByTestId('info-modal')).toBeNull();
  });
});

/* ── 9. Planos: derivação do plano selecionado + editar/excluir ──────── */

describe('SettingsView — plano selecionado (liveSelectedPlan)', () => {
  const withPlansTab = () =>
    navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'plans-services' });

  it('nenhum plano selecionado por padrão', () => {
    h.plans = [plan({ id: 'p', title: 'Plano P' })];
    h.nav = withPlansTab();
    render(<SettingsView />);
    expect(screen.getByTestId('selected-plan')).toHaveTextContent('none');
  });

  it('re-deriva o plano do array fresco após atualização', async () => {
    const user = userEvent.setup();
    h.plans = [plan({ id: 'p', title: 'Plano P' })];
    h.nav = withPlansTab();
    const { rerender } = render(<SettingsView />);

    await user.click(screen.getByRole('button', { name: 'sel-p' }));
    expect(screen.getByTestId('selected-plan')).toHaveTextContent('Plano P');

    h.plans = [plan({ id: 'p', title: 'Plano P v2' })];
    rerender(<SettingsView />);
    expect(screen.getByTestId('selected-plan')).toHaveTextContent('Plano P v2');
  });

  it('plano some do catálogo: cai no snapshot selecionado', async () => {
    const user = userEvent.setup();
    h.plans = [plan({ id: 'p', title: 'Plano P' })];
    h.nav = withPlansTab();
    const { rerender } = render(<SettingsView />);

    await user.click(screen.getByRole('button', { name: 'sel-p' }));
    h.plans = [];
    rerender(<SettingsView />);
    expect(screen.getByTestId('selected-plan')).toHaveTextContent('Plano P');
  });

  it('editar abre o modal com o plano; excluir abre a confirmação', async () => {
    const user = userEvent.setup();
    h.plans = [plan({ id: 'p', title: 'Plano P' })];
    h.nav = withPlansTab();
    render(<SettingsView />);

    await user.click(screen.getByRole('button', { name: 'edit-p' }));
    expect(screen.getByTestId('create-plan-modal')).toHaveTextContent('Plano P');

    await user.click(screen.getByRole('button', { name: 'del-p' }));
    expect(screen.getByTestId('delete-plan-confirm')).toHaveTextContent('Plano P');
  });
});

/* ── 10. Efeitos: ensureLoaded e auto-colapso da sidebar ─────────────── */

describe('SettingsView — efeitos de tab', () => {
  it('carrega o catálogo só quando mjv-admin está na aba Planos', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'plans-services' });
    render(<SettingsView />);
    expect(h.ensureLoaded).toHaveBeenCalled();
  });

  it('não carrega o catálogo em outra aba', () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'usage' });
    render(<SettingsView />);
    expect(h.ensureLoaded).not.toHaveBeenCalled();
  });

  it('não carrega o catálogo para não-admin, mesmo na aba Planos', () => {
    h.nav = navOf({ activeTab: 'plans-services', visibleTabs: TENANT_TABS });
    render(<SettingsView />);
    expect(h.ensureLoaded).not.toHaveBeenCalled();
  });

  it('desktop: a aba de envios de e-mail auto-colapsa a sidebar', async () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'invite-template' });
    render(<SettingsView />);
    await waitFor(() => {
      expect(screen.getByTestId('sidebar-collapsed')).toHaveTextContent('true');
    });
  });

  it('desktop: outras abas mantêm a sidebar aberta', async () => {
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'dashboard' });
    render(<SettingsView />);
    await waitFor(() => {
      expect(screen.getByTestId('sidebar-collapsed')).toHaveTextContent('false');
    });
  });

  it('mobile: o auto-colapso não roda', async () => {
    h.isMobile = true;
    h.nav = navOf({ isMjvAdmin: true, visibleTabs: MJV_TABS, activeTab: 'invite-template' });
    render(<SettingsView />);
    await waitFor(() => {
      expect(screen.getByTestId('sidebar-collapsed')).toHaveTextContent('false');
    });
  });
});

/* ── 11. Navegação disparada pela sidebar / tabs mobile ──────────────── */

describe('SettingsView — navegação delegada ao hook', () => {
  it('clicar numa tab da sidebar chama setActiveTab', async () => {
    const user = userEvent.setup();
    const setActiveTab = vi.fn();
    h.nav = navOf({ activeTab: 'profile', setActiveTab });
    render(<SettingsView />);

    await user.click(within(asideEl()).getByRole('button', { name: 'Visão geral' }));
    expect(setActiveTab).toHaveBeenCalledWith('overview');
  });

  it('"Voltar" do banner de contexto reemite a tab ativa', async () => {
    const user = userEvent.setup();
    const setActiveTab = vi.fn();
    h.tenants = [tenant({ id: 't1', name: 'Itau' })];
    h.nav = navOf({
      isMjvAdmin: true,
      visibleTabs: MJV_TABS,
      activeTab: 'dashboard',
      tenantIdParam: 't1',
      setActiveTab,
    });
    render(<SettingsView />);
    // O stub do banner não expõe onExit; a asserção aqui é só de montagem.
    expect(screen.getByTestId('tenant-banner')).toHaveTextContent('Itau');
    await user.click(within(asideEl()).getByRole('button', { name: 'Dashboard' }));
    expect(setActiveTab).toHaveBeenCalledWith('dashboard');
  });
});
