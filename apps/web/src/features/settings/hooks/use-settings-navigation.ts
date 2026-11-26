// URL state + navegação do SettingsView.
// Concentra leitura/escrita de `?tab=`, tenantId (path `/settings/tenant/:id`,
// com redirect legacy de `?tenantId=`/`?clienteId=`), `?mjvTeam=` (drill-in de equipe MJV — `mjv` = interno),
// e do sub-estado de "Envios de e-mail" — section/scenario/role — que vive
// como path (`/settings/email-templates/<section>/<scenario>/<role>`, via
// useParams). Computa `activeTab` resolvendo legacy + visibilidade por role,
// e expõe setters tipados. O formato legacy de query desses três
// (`?section=&scenario=&role=`) é redirecionado pro path.
//
// Vive separado do SettingsView pra deixar o componente focado em
// composição visual. Storage de scenarios/messages é em outros hooks
// (useEmailScenarios, useEmailTemplates) — esse aqui é só URL.

import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { CircleUserRound, BarChart3, LayoutDashboard, Mail, Package, Building2 } from 'lucide-react';
import { useAuth, useIsMjvAdmin, useIsMjvMember } from '@/providers/AuthProvider';
import { trimTrailingSlashes } from '@/lib/slugify';
import {
  getSectionOfScenario,
  isEmailSectionId,
  type EmailSectionId,
} from '../lib/email-scenarios';
import {
  isEmailLocale,
  isEmailProfile,
  type EmailLocale,
  type EmailProfile,
} from '../types/email-template';

export type SettingsTab =
  | 'profile' | 'members' | 'overview' | 'billing'
  | 'dashboard' | 'usage' | 'plans-services' | 'invite-template';

export interface TabDef {
  id: SettingsTab;
  label: string;
  icon: typeof CircleUserRound;
  adminOnly?: boolean;
  dividerBefore?: boolean;
}

// MVP customer-admin: Usuários virou subsection da Visão geral; Cobrança ainda
// não é parte do escopo. Reintroduzir como tabs separadas quando voltarem.
// Ícone de 'Visão geral' espelha o ClientesCard do mjv-admin (Building2 —
// "este é o seu cliente").
const TABS_TENANT: TabDef[] = [
  { id: 'profile',  label: 'Perfil',      icon: CircleUserRound },
  { id: 'overview', label: 'Visão geral', icon: Building2, adminOnly: true },
];

// MJV: Gerenciamento agrupa Dashboard + Uso global. Sem Perfil.
// Clientes vira um grupo separado (gerenciado por tenantId na URL).
//
// 'overview' entrou em 21/09/2026: a lista de usuários do cliente SELECIONADO
// (o combo, não o `tenantId` da URL), com as permissões recortadas pelo plano
// dele. Antes disso `?tab=overview` não constava aqui, e como `activeTab` só
// aceita tab presente em `visibleTabs`, o mjv-admin caía no default ('dashboard')
// e era redirecionado — a tela era inalcançável para ele.
const TABS_MJV: TabDef[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'overview', label: 'Visão geral', icon: Building2, adminOnly: true },
  { id: 'usage', label: 'Monitoramento', icon: BarChart3 },
  { id: 'plans-services', label: 'Planos & serviços', icon: Package },
  { id: 'invite-template', label: 'Envios de e-mail', icon: Mail },
];

// mjv-member: Perfil + Visão geral (spec `settings-somente-mjv-admin`, D6 e
// SET-06a). A Visão geral dele é a do cliente SELECIONADO no combo (o
// SettingsView troca o `TenantOverviewView` self-scoped pelo
// `MjvTenantOverviewView`), não a organização MJV do token. Até 30/09/2026 ele
// só tinha Perfil e chegava aos clientes pelo drill-in `/settings/tenant/:id`,
// que agora é exclusivo do mjv-admin — o `RequireSettingsAccess` desloga.
const MJV_MEMBER_TABS = new Set<SettingsTab>(['profile', 'overview']);

const VALID_TABS: SettingsTab[] = ['profile', 'members', 'overview', 'billing', 'usage', 'dashboard', 'invite-template', 'plans-services'];

// Legacy fallback: URLs antigos com tab em PT mapeiam pros novos.
// Mantém deeplinks antigos (bookmarks, links em docs) funcionando até
// o effect "Normalize URL" reescrever pra EN. Remover após 2 sprints.
const LEGACY_TAB_MAP: Record<string, SettingsTab> = {
  perfil: 'profile',
  membros: 'members',
  uso: 'overview',
};

// `usage` é ambíguo: canônico no MJV admin (mantém), legacy no contexto tenant (→ overview).
// O resolver precisa olhar o viewer pra decidir.
function resolveTab(value: string | null, isMjvAdmin: boolean): SettingsTab | null {
  if (value === null) return null;
  const isCanonical = (VALID_TABS as string[]).includes(value);
  if (isCanonical) {
    if (!isMjvAdmin && value === 'usage') return 'overview';
    return value as SettingsTab;
  }
  return LEGACY_TAB_MAP[value] ?? null;
}

const LOCALE_STORAGE_KEY = 'aira:email-locale';

// Rotas de path do Settings. Internos virou rota dedicada (antes ?mjvTeam=mjv);
// drill-in de clientes virou path segment (antes ?tenantId=).
const SETTINGS_PATH = '/settings';
const SETTINGS_INTERNALS_PATH = '/settings/internals';
const SETTINGS_TENANT_PATH = '/settings/tenant';

// Tabs promovidas a rota de path própria (saíram do `?tab=`). Migração
// incremental — adicionar aqui conforme novas tabs migram. As demais tabs
// continuam na base '/settings' via `?tab=`.
const TAB_ROUTES: Partial<Record<SettingsTab, string>> = {
  dashboard: '/settings/dashboard',
  usage: '/settings/usage',
  // Slug encurtado: tab id 'plans-services' → '/settings/plans'.
  'plans-services': '/settings/plans',
  // Slug renomeado: tab id 'invite-template' → '/settings/email-templates'.
  // Esta tab tem sub-estado em path (section/scenario/role) — ver
  // buildEmailTemplatesPath e as rotas aninhadas em App.tsx.
  'invite-template': '/settings/email-templates',
};

const EMAIL_TEMPLATES_PATH = '/settings/email-templates';

// Seções de e-mail de sistema (têm cenários no path). 'template' é a seção
// base (path puro '/settings/email-templates', inviteProfile in-memory).
const SYSTEM_SECTION_IDS: readonly EmailSectionId[] = ['notifications', 'security', 'billing'];
/** Tab inicial por papel — mjv-admin tem precedência sobre mjv-member, e este
    sobre customer-admin (mesma ordem da cadeia que existia aqui). */
function resolveDefaultTab(
  isMjvAdmin: boolean,
  isMjvMember: boolean,
  isAdmin: boolean,
): SettingsTab {
  if (isMjvAdmin) return 'dashboard';
  if (isMjvMember) return 'profile';
  if (isAdmin) return 'overview';
  return 'profile';
}

function isSystemSection(value: string | null | undefined): value is EmailSectionId {
  return value != null && (SYSTEM_SECTION_IDS as readonly string[]).includes(value);
}

// Monta o path do sub-estado de Envios de e-mail. A seção é derivada do
// cenário quando há um (o clique pode abrir cenário de outra categoria);
// sem seção de sistema → path base (template). `role` só entra com cenário.
function buildEmailTemplatesPath(
  section: EmailSectionId | null,
  scenario: string | null,
  role: EmailProfile | null,
): string {
  const sec = scenario ? getSectionOfScenario(scenario) ?? section : section;
  if (!isSystemSection(sec)) return EMAIL_TEMPLATES_PATH;
  let path = `${EMAIL_TEMPLATES_PATH}/${sec}`;
  if (scenario) {
    path += `/${scenario}`;
    if (role) path += `/${role}`;
  }
  return path;
}

export interface UseSettingsNavigation {
  // Auth/role context
  // isMjvAdmin = "está no contexto cross-tenant do mjv-admin" (vê Clientes/Internos,
  // tabs Dashboard/Monitoramento/Planos/Envios). mjv-member não cai nesse contexto:
  // age como admin do tenant ativo, igual customer-admin.
  isMjvAdmin: boolean;
  isAdmin: boolean;
  visibleTabs: TabDef[];

  // URL state (computed)
  activeTab: SettingsTab;
  activeSection: EmailSectionId;
  emailRole: EmailProfile;
  selectedScenarioId: string | null;
  tenantIdParam: string | null;
  mjvTeamParam: string | null;
  emailLocale: EmailLocale;

  // Setters
  setActiveTab: (tab: SettingsTab) => void;
  setActiveSection: (section: EmailSectionId) => void;
  setEmailRole: (role: EmailProfile) => void;
  setSelectedScenarioId: (id: string | null) => void;
  setActiveTenant: (id: string) => void;
  setActiveMjvTeam: (id: string) => void;
  setEmailLocale: (locale: EmailLocale) => void;
}

export function useSettingsNavigation(): UseSettingsNavigation {
  const { user } = useAuth();
  const isMjvAdmin = useIsMjvAdmin();
  const isMjvMember = useIsMjvMember();
  // Backend retorna 'admin' (legacy) ou 'customer-admin'/'mjv-admin' (§3.4 planejado).
  // Cobrimos os dois com endsWith pra UI funcionar nos dois cenários. mjv-member
  // entra como admin neste hook pois age como admin do tenant ativo (Settings
  // parecido com customer-admin: profile/overview/members).
  const isAdmin =
    user?.appRole === 'admin' ||
    user?.appRole.endsWith('-admin') === true ||
    user?.appRole === 'mjv-member';

  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const params = useParams();
  const currentPath = trimTrailingSlashes(location.pathname);

  // Tab efetivo: derivado do pathname quando numa rota de path-tab
  // (ex.: '/settings/dashboard' → 'dashboard'); senão, do query `?tab=`. O
  // match é por prefixo pra cobrir os sub-paths de email-templates
  // (`/settings/email-templates/<section>/...`). O legacy `?tab=<tab>` e o
  // landing default do mjv-admin são redirecionados pro path no effect de
  // normalização abaixo.
  const pathTab = (Object.keys(TAB_ROUTES) as SettingsTab[]).find((t) => {
    const route = TAB_ROUTES[t]!;
    return currentPath === route || currentPath.startsWith(`${route}/`);
  });
  const tabParam = pathTab ?? searchParams.get('tab');
  // section/scenario/role vêm do path (rotas aninhadas em App.tsx). O formato
  // legacy de query é redirecionado pelo effect mais abaixo.
  const sectionParam = params.section ?? null;
  const roleParam = params.role ?? null;
  const scenarioParam = params.scenario ?? null;
  // tenantId vem do path (/settings/tenant/:tenantId). Query ?tenantId= e
  // ?clienteId= são legacy — redirecionados pro path pelo effect abaixo.
  const tenantIdParam = (params as Record<string, string | undefined>).tenantId ?? null;
  // Internos agora é a rota '/settings/internals'. mjvTeamParam é derivado do
  // pathname (não mais do query) — `'mjv'` mantém o contrato dos consumidores
  // (SettingsView/SettingsAside). O query legacy `?mjvTeam=mjv` é redirecionado
  // pra cá pelo effect abaixo.
  const onInternalsRoute = currentPath === SETTINGS_INTERNALS_PATH;
  const mjvTeamParam = onInternalsRoute ? 'mjv' : null;

  // Redirect do query legacy: `/settings?mjvTeam=mjv` → `/settings/internals`.
  // Roda antes da normalização de tab pra não competir pelo URL.
  const legacyMjvTeam = searchParams.get('mjvTeam');
  useEffect(() => {
    if (legacyMjvTeam === 'mjv' && !onInternalsRoute) {
      navigate(SETTINGS_INTERNALS_PATH, { replace: true });
    }
  }, [legacyMjvTeam, onInternalsRoute, navigate]);

  // Redirect do query legacy: `?tenantId=<id>` ou `?clienteId=<id>` →
  // `/settings/tenant/<id>`. Garante que links antigos continuem funcionando.
  const legacyTenantId = searchParams.get('tenantId') ?? searchParams.get('clienteId');
  useEffect(() => {
    if (legacyTenantId && !tenantIdParam) {
      navigate(`${SETTINGS_TENANT_PATH}/${legacyTenantId}`, { replace: true });
    }
  }, [legacyTenantId, tenantIdParam, navigate]);

  // Redirect do formato legacy de query (D6): `/settings/email-templates`
  // com `?section=&scenario=&role=` → path novo, preservando role. Só dispara
  // no path base — os sub-paths já estão no formato novo. navigate pro path
  // limpa a query (search vazia), então o effect não reentra.
  const legacyEmailSection = searchParams.get('section');
  const legacyEmailScenario = searchParams.get('scenario');
  const legacyEmailRole = searchParams.get('role');
  useEffect(() => {
    if (currentPath !== EMAIL_TEMPLATES_PATH) return;
    if (!legacyEmailSection && !legacyEmailScenario && !legacyEmailRole) return;
    const target = buildEmailTemplatesPath(
      isEmailSectionId(legacyEmailSection) ? legacyEmailSection : null,
      legacyEmailScenario,
      isEmailProfile(legacyEmailRole) ? legacyEmailRole : null,
    );
    navigate(target, { replace: true });
  }, [currentPath, legacyEmailSection, legacyEmailScenario, legacyEmailRole, navigate]);

  const TABS = isMjvAdmin ? TABS_MJV : TABS_TENANT;
  const visibleTabs = TABS.filter((t) => {
    if (t.adminOnly && !isAdmin) return false;
    if (isMjvMember && !MJV_MEMBER_TABS.has(t.id)) return false;
    return true;
  });

  // mjv-admin → dashboard; mjv-member → profile (única tab no menu superior);
  // customer-admin → overview; customer-member → profile (única tab visível).
  const defaultTab: SettingsTab = resolveDefaultTab(isMjvAdmin, isMjvMember, isAdmin);
  const normalizedTab = resolveTab(tabParam, isMjvAdmin);
  const activeTab: SettingsTab =
    normalizedTab !== null && visibleTabs.some((t) => t.id === normalizedTab)
      ? normalizedTab
      : defaultTab;

  const activeSection: EmailSectionId = isEmailSectionId(sectionParam) ? sectionParam : 'template';
  const emailRole: EmailProfile = isEmailProfile(roleParam) ? roleParam : 'customer-admin';
  const selectedScenarioId: string | null = scenarioParam;

  // Locale transversal — afeta TODOS os cenários da página (1.4+);
  // persiste em localStorage pra atravessar sessões.
  const [emailLocale, setEmailLocaleState] = useState<EmailLocale>(() => {
    if (typeof window === 'undefined') return 'pt-BR';
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    return isEmailLocale(stored) ? stored : 'pt-BR';
  });

  const setEmailLocale = (next: EmailLocale) => {
    setEmailLocaleState(next);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    }
  };

  // Normaliza URL: reescreve tab inválido pro default, e migra legacy
  // params (tab=perfil/membros/uso, clienteId) pros canônicos. Mantém
  // qualquer drill-in (tenantId ou mjvTeam) intacto.
  // mjv-admin: drill-in em tenants reais e no pseudo-tenant 'mjv' (Internos).
  // mjv-member: só drill-in em tenants reais do scope.
  const showDrillIn =
    (isMjvAdmin && (tenantIdParam !== null || mjvTeamParam !== null)) ||
    (isMjvMember && tenantIdParam !== null);
  useEffect(() => {
    if (showDrillIn) return;
    // Internos tem rota de path própria e não entra no fluxo de normalização
    // de tabs — `showDrillIn` depende de `isMjvAdmin`, que pode resolver após
    // o primeiro render; guardar aqui evita redirect prematuro.
    if (onInternalsRoute) return;
    // activeTab com rota de path própria: garante que estamos nela. Cobre tanto
    // o legacy `?tab=<tab>` quanto o landing default do mjv-admin (dashboard).
    // Match por prefixo: não redireciona pra base quando já estamos num
    // sub-path da tab (ex.: '/settings/email-templates/notifications/...').
    const targetRoute = TAB_ROUTES[activeTab];
    if (targetRoute) {
      const onRoute = currentPath === targetRoute || currentPath.startsWith(`${targetRoute}/`);
      if (!onRoute) navigate(targetRoute, { replace: true });
      return;
    }
    // activeTab é tab de query (vive em '/settings?tab='). Se caímos numa rota
    // de path-tab que não corresponde (ex.: não-admin em '/settings/usage' →
    // resolve em 'overview'), volta pra base com o tab resolvido.
    if (currentPath !== SETTINGS_PATH) {
      navigate(
        { pathname: SETTINGS_PATH, search: `?${new URLSearchParams({ tab: activeTab }).toString()}` },
        { replace: true },
      );
      return;
    }
    if (tabParam !== activeTab) {
      setSearchParams((prev) => {
        const p = new URLSearchParams(prev);
        p.set('tab', activeTab);
        // Limpa qualquer outro param ao redirecionar pro default
        // (caso URL inválida); só quando estava genuinamente inválida.
        if (tabParam === null) {
          for (const key of Array.from(p.keys())) {
            if (key !== 'tab') p.delete(key);
          }
        }
        return p;
      }, { replace: true });
    }
  }, [tabParam, activeTab, currentPath, setSearchParams, navigate, showDrillIn, searchParams, onInternalsRoute]);

  // Tabs e clientes vivem na base '/settings'. Navegamos com pathname explícito
  // (em vez de setSearchParams, que herdaria '/settings/internals') pra que sair
  // de Internos volte corretamente pra base.
  const setActiveTab = (tab: SettingsTab) => {
    // Tabs com rota de path própria navegam pro path; as demais vivem na base
    // com `?tab=`.
    const route = TAB_ROUTES[tab];
    if (route) {
      navigate(route);
      return;
    }
    navigate({ pathname: SETTINGS_PATH, search: `?${new URLSearchParams({ tab }).toString()}` });
  };

  // Único caller: o toggle Template↔Sistema (EmailSendsSubnav). Template →
  // path base; sistema → nível de seção (sem cenário). O auto-pick do
  // EmailSectionList preenche o 1º cenário e reescreve a URL pro nível de
  // cenário. scenario/role resetam na troca (role do sistema ≠ inviteProfile
  // do template, que segue in-memory).
  const setActiveSection = (section: EmailSectionId) => {
    navigate(buildEmailTemplatesPath(section, null, null));
  };

  // Troca só o segmento de role, mantendo section+scenario. Quando o cenário
  // atual não se aplica à nova role, o effect role-driven do EmailSectionList
  // chama onSelectScenario(fallback) e reescreve o segmento de cenário.
  const setEmailRole = (role: EmailProfile) => {
    navigate(buildEmailTemplatesPath(activeSection, selectedScenarioId, role));
  };

  // section é derivada do cenário (o clique pode abrir cenário de outra
  // categoria). Sem id (delete sem seleção) → volta pro nível de seção. O
  // auto-pick (entrar sem cenário) reescreve via replace pra não deixar
  // entrada morta no histórico; troca explícita de cenário empurra.
  const setSelectedScenarioId = (id: string | null) => {
    const target = buildEmailTemplatesPath(activeSection, id, id ? emailRole : null);
    navigate(target, { replace: selectedScenarioId === null });
  };

  const setActiveTenant = (tenantId: string) => {
    navigate(`${SETTINGS_TENANT_PATH}/${tenantId}`);
  };

  // Internos só tem um destino (pseudo-tenant 'mjv') → rota fixa de path.
  const setActiveMjvTeam = (_mjvTeam: string) => {
    navigate(SETTINGS_INTERNALS_PATH);
  };

  return {
    isMjvAdmin,
    isAdmin,
    visibleTabs,
    activeTab,
    activeSection,
    emailRole,
    selectedScenarioId,
    tenantIdParam,
    mjvTeamParam,
    emailLocale,
    setActiveTab,
    setActiveSection,
    setEmailRole,
    setSelectedScenarioId,
    setActiveTenant,
    setActiveMjvTeam,
    setEmailLocale,
  };
}
