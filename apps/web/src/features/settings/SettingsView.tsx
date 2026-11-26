// src/features/settings/SettingsView.tsx
//
// Composition root da página /settings. Resolve o que renderizar a
// partir do URL state (via `useSettingsNavigation`) e compõe sub-
// componentes:
//   - SettingsAside       — sidebar com tabs + lista de clientes (MJV)
//   - EmailSendsSubnav    — line tabs + role tabs + variáveis/locale
//   - AdminDashboard, UsoGlobalView, InviteTemplateEditor, EmailSectionList,
//     ProfileForm, MembersList, UsageOverview, ClienteMembersDrillIn — telas
//     de cada combinação tab × scope
//   - CreateTenantModal, ChangeTenantAvatarModal, EditTenantInfoModal
//
// Sem URL state aqui (vai pro hook). Sem rendering de aside/subnav
// inline (vai pros componentes). Esse arquivo só orquestra.

import { useEffect, useState, type ReactNode } from 'react';
import { Pencil } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@aira/ui/components/avatar';
import { Badge } from '@aira/ui/components/badge';
import { Button } from '@aira/ui/components/button';
import { ScrollArea } from '@aira/ui/components/scroll-area';
import { Tabs, TabsList, TabsTrigger } from '@aira/ui/components/tabs';
import { useIsMobile } from '@aira/ui/components/use-mobile';
import type { TenantStatus } from '@/features/tenants/types';
import { useTenant } from '@/providers/TenantProvider';

import { PageSidebarLayout } from '@/layouts/PageSidebarLayout';
import { PageHeader } from '@aira/ui/patterns/page-header';
import { MjvLogo } from '@aira/ui/components/mjv-logo';
import type { InviteProfile } from '@/types/invite-template';

import { useIsMjvMember } from '@/providers/AuthProvider';
import { useTenants } from '@/features/tenants/hooks/use-tenants';
import type { Tenant } from '@/features/tenants/types';
import { CreateTenantModal } from '@/features/tenants/components/CreateTenantModal';
import { TenantSearchDialog } from '@/features/tenants/components/TenantSearchDialog';
import { ChangeTenantAvatarModal } from '@/features/tenants/components/ChangeTenantAvatarModal';
import { EditTenantInfoModal } from '@/features/tenants/components/EditTenantInfoModal';
import { TenantStatusActions } from '@/features/tenants/components/TenantStatusActions';
import { OperationalCostChip } from '@/features/tenants/components/TenantSnapshotHeader';

import { ProfileForm } from './components/ProfileForm';
import { TenantDrillInContent } from './components/TenantDrillInContent';
import { TenantOverviewView } from './components/overview/TenantOverviewView';
import { MjvTenantOverviewView } from './components/overview/MjvTenantOverviewView';
import { TenantContextBanner } from './components/TenantContextBanner';
import { AdminDashboard } from './components/dashboard/AdminDashboard';
import { UsoGlobalView } from './components/uso-global/UsoGlobalView';
import { InviteTemplateEditor } from './components/invite-template/InviteTemplateEditor';
import { EmailSectionList } from './components/email-sends/EmailSectionList';
import {
  CreatePlanModal,
  DeletePlanConfirm,
  PlansHomeActions,
  PlansServicesPanel,
} from './components/PlansServicesPanel';
import { toast } from 'sonner';
import type { Plan } from './lib/plans-services-storage';
import { usePlans } from './hooks/use-plans';
import { SettingsAside, tenantInitials } from './components/SettingsAside';
import { EmailSendsSubnav } from './components/EmailSendsSubnav';
import {
  useSettingsNavigation,
  type SettingsTab,
} from './hooks/use-settings-navigation';

function statusVariant(status: TenantStatus): 'success' | 'warning' | 'error' {
  if (status === 'pausado') return 'error';
  if (status === 'trial') return 'warning';
  return 'success';
}

function statusLabel(status: TenantStatus): string {
  if (status === 'ativo') return 'Ativo';
  if (status === 'trial') return 'Trial';
  return 'Pausado';
}

// Sidebar "Clientes": só o mjv-admin vê a lista; os demais recebem vazio (o
// grupo não renderiza). Cada item navega para o drill-in `/settings/tenant/:id`,
// que desde a spec `settings-somente-mjv-admin` é exclusivo do mjv-admin — para
// o mjv-member o clique desligaria a sessão (o `RequireSettingsAccess` desloga
// em URL negada). Ele acompanha o cliente pela Visão geral, que segue o combo.
function selectScopedTenants(tenants: Tenant[], isMjvAdmin: boolean): Tenant[] {
  return isMjvAdmin ? tenants : [];
}

export function SettingsView() {
  const nav = useSettingsNavigation();
  const isMobile = useIsMobile();
  const { tenants, internalTenant, create: createTenant, update: updateTenant } = useTenants();
  const isMjvMember = useIsMjvMember();
  const { currentTenantId } = useTenant();
  const ownTenant = tenants.find((t) => t.id === currentTenantId);

  const scopedTenants = selectScopedTenants(tenants, nav.isMjvAdmin);

  const [createTenantOpen, setCreateTenantOpen] = useState(false);
  const [createPlanOpen, setCreatePlanOpen] = useState(false);
  // Plano selecionado no painel split (50% direito do plans-services).
  // Substitui o antigo `viewingPlan` que controlava o PlanDetailModal.
  const [selectedPlan, setSelectedPlan] = useState<Plan | null>(null);
  const [editingPlan, setEditingPlan] = useState<Plan | null>(null);
  const [deletingPlan, setDeletingPlan] = useState<Plan | null>(null);
  const [searchTenantsOpen, setSearchTenantsOpen] = useState(false);
  const [avatarModalOpen, setAvatarModalOpen] = useState(false);
  const [infoModalOpen, setInfoModalOpen] = useState(false);

  // State dos planos vive aqui pra alimentar os CTAs no PageHeader.actions.
  const plansServices = usePlans();

  // Carrega o catálogo de planos sob demanda: só quando o mjv-admin está na
  // aba Planos & serviços. A aba Monitoramento (usage) NÃO dispara fetch —
  // o UsageTable usa o catálogo se já estiver em cache (visita anterior) e,
  // caso contrário, faz fallback pro plan_id. Sem auto-load no login — ver
  // PlansProvider.ensureLoaded.
  const { ensureLoaded: ensurePlansLoaded } = plansServices;
  useEffect(() => {
    if (nav.isMjvAdmin && nav.activeTab === 'plans-services') {
      ensurePlansLoaded();
    }
  }, [nav.isMjvAdmin, nav.activeTab, ensurePlansLoaded]);

  // Deriva o plano selecionado do array fresco para que PlanDetailPanel
  // sempre mostre os dados atualizados após um updatePlan.
  const liveSelectedPlan = selectedPlan
    ? (plansServices.plans.find((p) => p.id === selectedPlan.id) ?? selectedPlan)
    : null;

  // Em desktop, a tab "Envios de e-mail" auto-colapsa o sidebar pra dar
  // espaço ao layout 2-col (editor + preview). Outras tabs MJV mantêm
  // sidebar aberto por default.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  useEffect(() => {
    if (isMobile) return;
    setSidebarCollapsed(nav.activeTab === 'invite-template');
  }, [nav.activeTab, isMobile]);

  // Profile do Template de convite — vive aqui pra que as role tabs (na
  // EmailSendsSubnav) controlem ambas as sub-tabs por uma única UI.
  // Quando topLevelTab === 'system', o controle escreve em `emailRole`
  // (URL); quando 'template', escreve aqui (in-memory).
  const [inviteProfile, setInviteProfile] = useState<InviteProfile>('admin');

  // mjv-member só pode abrir tenants do scope; tenta abrir um fora dá null
  // (PageHeader cai pra label da tab visível, sem drill-in).
  const realTenant = nav.tenantIdParam
    ? scopedTenants.find((t) => t.id === nav.tenantIdParam) ?? null
    : null;
  const isMjvInternal = nav.mjvTeamParam === 'mjv';
  const currentTenant: Tenant | null = isMjvInternal ? internalTenant : realTenant;
  const showTenantDrillIn = (nav.isMjvAdmin || isMjvMember) && currentTenant !== null;

  const showEmailSends = !showTenantDrillIn && nav.activeTab === 'invite-template';
  const showPlansActions = nav.isMjvAdmin && !showTenantDrillIn && nav.activeTab === 'plans-services';

  const activeLabel = showTenantDrillIn
    ? currentTenant!.name
    : nav.visibleTabs.find((t) => t.id === nav.activeTab)?.label ?? 'Configurações';

  // Os três `render*` abaixo são FUNÇÕES, não componentes: são chamadas em
  // `{...()}` dentro do JSX, então a árvore de elementos produzida é idêntica
  // à do código inline — sem novo boundary de componente e, portanto, sem
  // remontagem/perda de estado dos filhos. Existem só para tirar as cadeias
  // de decisão do corpo do SettingsView (S3776).

  // Slot `leading` do header: logo MJV (equipe interna), avatar read-only
  // (mjv-member) ou avatar clicável que abre o modal de thumbnail (mjv-admin).
  const renderHeaderLeading = (): ReactNode => {
    if (!showTenantDrillIn || !currentTenant) return undefined;
    if (isMjvInternal) {
      return (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full bg-muted px-2 text-foreground" aria-label="MJV">
          <MjvLogo className="h-3 w-auto" />
        </span>
      );
    }
    if (isMjvMember) {
      /* mjv-member: avatar é só display (não pode trocar thumbnail do cliente). */
      return (
        <Avatar className="size-12">
          {currentTenant.avatar_url && (
            <AvatarImage src={currentTenant.avatar_url} alt={currentTenant.name} />
          )}
          <AvatarFallback className="text-sm font-medium bg-muted-foreground/10 text-foreground">
            {tenantInitials(currentTenant.name)}
          </AvatarFallback>
        </Avatar>
      );
    }
    return (
      <button
        type="button"
        onClick={() => setAvatarModalOpen(true)}
        className="group relative rounded-full outline-none ring-offset-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        aria-label={`Trocar thumbnail de ${currentTenant.name}`}
      >
        <Avatar className="size-12 transition-opacity group-hover:opacity-80">
          {currentTenant.avatar_url && (
            <AvatarImage src={currentTenant.avatar_url} alt={currentTenant.name} />
          )}
          <AvatarFallback className="text-sm font-medium bg-muted-foreground/10 text-foreground">
            {tenantInitials(currentTenant.name)}
          </AvatarFallback>
        </Avatar>
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-foreground/40 text-[10px] font-medium text-background opacity-0 transition-opacity group-hover:opacity-100">
          Trocar
        </span>
      </button>
    );
  };

  // Slot `actions`: drill-in vence tudo; depois os CTAs de Planos; por último
  // o badge de status do próprio tenant (visão do customer-admin).
  const renderHeaderActions = (): ReactNode => {
    if (showTenantDrillIn && currentTenant) {
      if (isMjvInternal) return <OperationalCostChip tenant={currentTenant} />;
      /* mjv-member: sem ações no header (não edita info nem altera status). */
      if (isMjvMember) return undefined;
      return (
        <>
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setInfoModalOpen(true)}
            className="gap-1.5"
          >
            <Pencil />
            Editar
          </Button>
          <TenantStatusActions
            tenant={currentTenant}
            onUpdate={(patch) => updateTenant(currentTenant.id, patch)}
          />
        </>
      );
    }
    if (showPlansActions) return <PlansHomeActions onCreatePlan={() => setCreatePlanOpen(true)} />;
    if (!nav.isMjvAdmin && !isMjvMember && nav.activeTab === 'overview' && ownTenant) {
      return <Badge variant={statusVariant(ownTenant.status)}>{statusLabel(ownTenant.status)}</Badge>;
    }
    return undefined;
  };

  // Corpo da página: drill-in de cliente, telas do mjv-admin ou telas do
  // contexto de tenant.
  const renderContent = (): ReactNode => {
    if (showTenantDrillIn && currentTenant) {
      return (
        <TenantDrillInContent
          currentTenant={currentTenant}
          isMjvMember={isMjvMember}
          isMjvInternal={isMjvInternal}
          onUpdate={updateTenant}
        />
      );
    }
    if (!nav.isMjvAdmin) {
      return (
        <>
          {nav.activeTab === 'profile' && <ProfileForm />}
          {/* mjv-member: o cliente selecionado no combo, com as ações do drill-in
              que ele tinha (somente leitura). O `TenantOverviewView` é
              self-scoped — para ele abriria a organização MJV (SET-06a). */}
          {nav.activeTab === 'overview' && (
            isMjvMember ? <MjvTenantOverviewView variant="mjv-member" /> : <TenantOverviewView />
          )}
        </>
      );
    }
    return (
      <>
        {nav.activeTab === 'dashboard' && <AdminDashboard />}
        {/* Visão geral do mjv-admin: usuários do cliente selecionado no combo.
            Componente próprio, e não o `TenantOverviewView`, porque aquele é
            self-scoped (lê `GET /admin/organization/overview`, o tenant do
            token) — para o mjv-admin ele devolveria a organização MJV. */}
        {nav.activeTab === 'overview' && <MjvTenantOverviewView />}
        {nav.activeTab === 'usage' && <UsoGlobalView plans={plansServices.plans} />}
        {nav.activeTab === 'plans-services' && (
          <PlansServicesPanel
            plans={plansServices.plans}
            billing={plansServices.billing}
            selectedPlan={liveSelectedPlan}
            onCreatePlan={() => setCreatePlanOpen(true)}
            onSelectPlan={setSelectedPlan}
            onEditPlan={(plan) => setEditingPlan(plan)}
            onDeletePlan={(plan) => setDeletingPlan(plan)}
          />
        )}
        {nav.activeTab === 'invite-template' && (
          nav.activeSection === 'template' ? (
            <InviteTemplateEditor profile={inviteProfile} />
          ) : (
            <EmailSectionList
              initialSection={nav.activeSection}
              locale={nav.emailLocale}
              role={nav.emailRole}
              selectedScenarioId={nav.selectedScenarioId}
              onSelectScenario={nav.setSelectedScenarioId}
            />
          )
        )}
      </>
    );
  };

  return (
    <PageSidebarLayout
      mobileSidebar="hidden"
      collapsible
      collapsed={sidebarCollapsed}
      onCollapsedChange={setSidebarCollapsed}
      collapsesToRail
      sidebar={
        <SettingsAside
          isMjvAdmin={nav.isMjvAdmin}
          visibleTabs={nav.visibleTabs}
          activeTab={nav.activeTab}
          showTenantDrillIn={showTenantDrillIn}
          tenants={scopedTenants}
          currentTenantId={realTenant?.id ?? null}
          currentMjvTeamId={nav.mjvTeamParam}
          onSelectTab={nav.setActiveTab}
          onSelectTenant={nav.setActiveTenant}
          onSelectMjvTeam={nav.setActiveMjvTeam}
          onCreateTenant={() => setCreateTenantOpen(true)}
          onSearchTenants={nav.isMjvAdmin ? () => setSearchTenantsOpen(true) : undefined}
        />
      }
    >
      <ScrollArea className="flex-1 h-0 min-h-0">
        {/* Contexto persistente: MJV operando dentro de um cliente (F18/R2).
            "Voltar" dropa o ?tenantId= (mesmo efeito de selecionar uma tab). */}
        {showTenantDrillIn && currentTenant && (
          <TenantContextBanner
            tenantName={currentTenant.name}
            onExit={() => nav.setActiveTab(nav.activeTab)}
          />
        )}
        <div className="px-4 sm:px-8 pt-2 md:pt-8 pb-20">
          {/* Mobile-only tabs (mirror sidebar). Em md+ a sidebar cobre. */}
          <div className="md:hidden mb-4 -mx-4 px-4 border-b border-border flex justify-center">
            <Tabs value={nav.activeTab} onValueChange={(v) => nav.setActiveTab(v as SettingsTab)}>
              <TabsList variant="underline" size="sm" overflow="scroll" className="border-b-0">
                {nav.visibleTabs.map((tab) => (
                  <TabsTrigger key={tab.id} value={tab.id} className="gap-1.5">
                    <tab.icon className="size-3.5 shrink-0" />
                    {tab.label}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>

          <div className="hidden md:block">
            <PageHeader
              title={activeLabel}
              subtitle={
                showTenantDrillIn && currentTenant
                  ? `Desde ${new Intl.DateTimeFormat('pt-BR', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    }).format(new Date(currentTenant.created_at))}`
                  : undefined
              }
              leading={renderHeaderLeading()}
              actions={renderHeaderActions()}
            />
          </div>

          {showEmailSends && (
            <EmailSendsSubnav
              activeSection={nav.activeSection}
              inviteProfile={inviteProfile}
              emailRole={nav.emailRole}
              emailLocale={nav.emailLocale}
              onSectionChange={nav.setActiveSection}
              onInviteProfileChange={setInviteProfile}
              onEmailRoleChange={nav.setEmailRole}
              onLocaleChange={nav.setEmailLocale}
            />
          )}

          {renderContent()}
        </div>
      </ScrollArea>

      <CreatePlanModal open={createPlanOpen} onOpenChange={setCreatePlanOpen} onSubmit={plansServices.createPlan} />

      {/* Modal de edição: chave força remount quando troca de plano, pra
         resetar o form state do hook interno do CreatePlanModal. */}
      <CreatePlanModal
        key={editingPlan?.id ?? 'edit-none'}
        open={!!editingPlan}
        onOpenChange={(open) => {
          if (!open) setEditingPlan(null);
        }}
        initialPlan={editingPlan}
        onSubmitEdit={(id, data) => plansServices.updatePlan(id, data)}
      />

      <DeletePlanConfirm
        open={!!deletingPlan}
        onOpenChange={(open) => {
          if (!open) setDeletingPlan(null);
        }}
        planTitle={deletingPlan?.title ?? ''}
        onConfirm={() => {
          if (!deletingPlan) return;
          // Stub: persistência ainda não suportada pelo storage.
          toast.info(`Plano "${deletingPlan.title}" será excluído em breve.`);
          setDeletingPlan(null);
        }}
      />

      <CreateTenantModal
        open={createTenantOpen}
        onOpenChange={setCreateTenantOpen}
        onCreate={createTenant}
      />

      <TenantSearchDialog
        open={searchTenantsOpen}
        onOpenChange={setSearchTenantsOpen}
        tenants={scopedTenants}
        onSelect={nav.setActiveTenant}
      />

      {currentTenant && !isMjvInternal && (
        <ChangeTenantAvatarModal
          open={avatarModalOpen}
          onOpenChange={setAvatarModalOpen}
          currentAvatar={currentTenant.avatar_url}
          onSave={async (avatar_url) => {
            await updateTenant(currentTenant.id, { avatar_url });
          }}
        />
      )}

      {currentTenant && !isMjvInternal && (
        <EditTenantInfoModal
          open={infoModalOpen}
          onOpenChange={setInfoModalOpen}
          tenant={currentTenant}
          onSave={(patch) => updateTenant(currentTenant.id, patch)}
        />
      )}
    </PageSidebarLayout>
  );
}
