import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams, Outlet } from "react-router";
import { Toaster } from "@aira/ui/components/sonner";
import { SidebarProvider } from "@aira/ui/components/sidebar";
import { TooltipProvider } from "@aira/ui/components/tooltip";

import { ThemeProvider } from "./providers/ThemeProvider";
import { LanguageProvider } from "./providers/LanguageProvider";
import { AuthProvider } from "./providers/AuthProvider";
import { TenantProvider } from "./providers/TenantProvider";
import { RequireFeature, RequireTenantTool } from "./providers/FeatureGuard";
import { COPY } from "./lib/ui/copy";
import { TenantsProvider } from "./providers/TenantsProvider";
import { PlansProvider } from "./providers/PlansProvider";
import { ReviewProvider } from "./providers/ReviewContext";
import { RequirePhase } from "./providers/ReviewGuard";
import { PersonaGruposRouteProvider } from "./providers/PersonaGruposProvider";
import { ConfirmProvider } from "./hooks/use-confirm";
import { RunModeProvider } from "./providers/RunModeProvider";
import { AppLayout } from "./layouts/AppLayout";
import { HomeView } from "./features/home/HomeView";
import { HomePersonasView } from "./features/synthetic-users/components/HomePersonasView";
import { HomeQualiView } from "./features/synthetic-users/components/HomeQualiView";
import { ReviewView } from "./features/review/ReviewView";
import { WorkspacesView, WorkspaceView } from "./features/workspaces";
import { WorkspaceChat } from "./features/workspaces/components/WorkspaceChat";
import { QualiFormsView } from "./features/forms/QualiFormsView";
import { QualiResearchView } from "./features/quali-research/QualiResearchView";
import { ChatView } from "./features/chat/ChatView";
import { LoginView } from "./features/auth/LoginView";
import { ForgotPasswordView } from "./features/auth/ForgotPasswordView";
import { AcceptInviteView } from "./features/auth/AcceptInviteView";
import { AuthGuard } from "./providers/AuthGuard";
import { RequireSettingsAccess } from "./providers/RequireSettingsAccess";
import { CanvasView } from "./features/aira-squad/CanvasView";
import { LegacySessionRedirect } from "./features/aira-squad/LegacySessionRedirect";
import { LibraryView } from "./features/aira-squad/LibraryView";
import { TriageView } from "./features/aira-squad/TriageView";
import { SquadCatalogProvider } from "./features/aira-squad/lib/use-squad-catalog";
import { studioPath } from "./features/aira-squad/studio/studio-routes";
import { AuthoringBoundary } from "./features/aira-squad/studio/AuthoringBoundary";
import { AiSquadAreaGuard } from "./features/aira-squad/studio/AiSquadAreaGuard";

const UsersView = lazy(() => import("./features/users/UsersView").then((m) => ({ default: m.UsersView })));
const ResearchView = lazy(() => import("./features/research/ResearchView").then((m) => ({ default: m.ResearchView })));
const SettingsView = lazy(() => import("./features/settings/SettingsView").then((m) => ({ default: m.SettingsView })));
/* Squad Studio — a autoria de squads. Gated pelo StudioGuard
   (`useCanManageSquad`, providers/app-role.ts): quem cola a URL sem a
   capability e redirecionado por la, nao pelo catch-all. Lazy porque a
   fixture do corpus que o compor carrega nao pertence ao bundle de quem so
   consome a biblioteca. */
const StudioGuard = lazy(() => import("./features/aira-squad/studio/StudioGuard").then((m) => ({ default: m.StudioGuard })));
const NewSquadRoute = lazy(() => import("./features/aira-squad/studio/create/NewSquadRoute").then((m) => ({ default: m.NewSquadRoute })));
const SquadComposeView = lazy(() => import("./features/aira-squad/studio/compose/ComposeView").then((m) => ({ default: m.ComposeView })));
const AgentEditorView = lazy(() => import("./features/aira-squad/studio/agent/AgentEditorView").then((m) => ({ default: m.AgentEditorView })));

const RouteFallback = () => (
  <div className="h-full flex items-center justify-center">
    <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" aria-label="Carregando" />
  </div>
);

function WorkspaceChatRoute() {
  const { id } = useParams<{ id: string }>();
  if (!id) return null;
  return <WorkspaceChat workspaceId={id} />;
}

export default function App() {
  return (
    <ThemeProvider>
      <LanguageProvider>
        <AuthProvider>
          <TenantsProvider>
          <PlansProvider>
          <TenantProvider>
          <TooltipProvider>
            <BrowserRouter>
                <ReviewProvider>
                  <ConfirmProvider>
                  <RunModeProvider initialAuto>
                  <SidebarProvider>
                  <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="login" element={<LoginView />} />
                    <Route path="forgot-password" element={<ForgotPasswordView />} />
                    {/* Aceite de convite — FORA do AuthGuard, ao lado de login e
                        forgot-password: quem abre este link ainda não tem conta,
                        e exigir sessão seria o mesmo deadlock do login. O token
                        é a credencial, validada por hash no api-app; o gateway
                        isenta os dois paths de JWT (`isPublicPath`). */}
                    <Route path="convite/:token" element={<AcceptInviteView />} />
                    <Route element={<AuthGuard />}>
                    <Route element={<AppLayout />}>
                      <Route index element={<HomeView />} />
                      <Route path="chat" element={<ChatView />} />

                      {/* PersonaGruposRouteProvider: SSE de grupos de personas mantido
                          aberto enquanto o usuário navega entre personas/quali (fecha
                          ao sair para outras áreas — ver .specs/features/personas-grupos-sse-v2/design.md,
                          "Decisão final: escopo do Provider"). */}
                      <Route element={<PersonaGruposRouteProvider />}>
                        {/* Cada área abre pela sua tool do TENANT (`RequireTenantTool`):
                            Personas por `personas_sinteticas`, a Quali por `pesquisa_quali`,
                            o mesmo recorte de cada item do menu — uma anda sem a outra (spec
                            `sidebar-pesquisa-independente-de-personas`, D-1). A tool de cada
                            área desligada no USUÁRIO a deixa em modo leitura: as
                            listas e o resultado pronto abrem, as telas escondem as ações, e
                            todo fluxo de criação volta para a lista (spec
                            `personas-somente-leitura-tool-do-usuario`). Os RequirePhase seguem
                            aninhados: a ordem é "tem a tool?" antes de "chegou na fase?". */}
                        <Route element={<RequireTenantTool tool="personas_sinteticas" message={COPY.revoked.personas} />}>
                          <Route path="personas" element={<HomePersonasView />} />
                          <Route element={<RequireFeature feature="personas_sinteticas" redirectTo="/personas" message={COPY.revoked.personasReadOnly} />}>
                            <Route path="personas/briefing" element={<ReviewView />} />
                            <Route element={<RequirePhase phase="personas" redirectTo="/personas/briefing" message="Gere personas primeiro para acessar a seleção." />}>
                              <Route path="personas/selection" element={<UsersView />} />
                            </Route>
                          </Route>
                        </Route>
                        <Route element={<RequireTenantTool tool="pesquisa_quali" message={COPY.revoked.quali} />}>
                          <Route path="quali" element={<HomeQualiView />} />
                          {/* O fluxo de criar e editar exige a tool de PESQUISA do usuário,
                              para a URL direta não passar por cima. A de Personas (do usuário
                              ou do TENANT) não entra: a pesquisa cria com os grupos que já
                              existem (D-2; spec `quali-edicao-pela-tool-de-pesquisa`, QED-02).
                              A exceção é o questionário (/quali/forms): sem a tool de pesquisa
                              do usuário ele abre só para ver — a tela esconde o que edita e o
                              "Iniciar pesquisa" (PRO-19/20/21). Só o tenant (acima) e a fase o
                              fecham. */}
                          <Route element={<RequirePhase phase="audience" redirectTo="/quali/setup" message="Configure a pesquisa antes de definir a audiência." />}>
                            <Route path="quali/forms" element={<QualiFormsView />} />
                          </Route>
                          <Route element={<RequireFeature feature="pesquisa_quali" redirectTo="/quali" message={COPY.revoked.quali} />}>
                            <Route path="quali/setup" element={<QualiResearchView />} />
                            <Route element={<RequirePhase phase="interviews" redirectTo="/quali/forms" message="Defina a audiência antes de visualizar a pesquisa." />}>
                              <Route path="quali/research" element={<ResearchView />} />
                            </Route>
                          </Route>
                          <Route path="quali/:entrevistaId/research" element={<ResearchView />} />
                        </Route>
                      </Route>
                      {/* Espaços segue a tool `workspaces` do TENANT, o mesmo critério do
                          card do sidebar (spec `ferramentas-so-no-tenant`, D-4 e emenda da
                          D-6). A flag do usuário não entra aqui. */}
                      <Route element={<RequireTenantTool tool="workspaces" message={COPY.revoked.workspaces} />}>
                        <Route path="workspaces" element={<WorkspacesView />} />
                        <Route path="workspaces/:id" element={<WorkspaceView />} />
                        <Route path="workspaces/:id/chat" element={<WorkspaceChatRoute />} />
                      </Route>

                      {/* Aira Squad — orquestração de especialistas (crew). A triagem
                          pré-canvas interpreta o desafio e cai no canvas; a biblioteca
                          é a página de catálogo/atividades. O SquadCatalogProvider
                          (layout route) carrega o catálogo REAL uma vez e o compartilha
                          entre Canvas/Triage/Library (persiste na navegação entre eles). */}
                      {/* A área AI Squads abre pela tool do TENANT (D-4), como o menu. */}
                      {/* Exceto o Squad Studio: é autoria da MJV, não tool do cliente, e o
                          mjv-admin entra com qualquer cliente escolhido (15/10). Ver
                          `AiSquadAreaGuard`. */}
                      <Route element={<AiSquadAreaGuard />}>
                      <Route
                        element={
                          <SquadCatalogProvider>
                            <Outlet />
                          </SquadCatalogProvider>
                        }
                      >
                        {/* Sessão do squad endereçável por URL: /canvas/<id>/<aba>
                            (entregavel | arquivos). O CanvasView lê os params — a URL é
                            a ÚNICA fonte do id (não há mais storage nem router state),
                            então link colado, aba nova e F5 funcionam.

                            UMA rota com params opcionais, não três: rotas distintas
                            para /canvas e /canvas/:id/:aba fariam o react-router
                            DESMONTAR e remontar o CanvasView no instante em que uma
                            sessão nova ganha a URL — matando o stream SSE vivo, o
                            buffer de tokens e a timeline do chat. Ver D7 da spec
                            .specs/features/canvas-sessao-na-url/spec.md. */}
                        <Route path="canvas/:sessionId?/:tab?" element={<CanvasView />} />
                        {/* Estáticas vencem a dinâmica acima no ranking do react-router.
                            `squads` NÃO tem rota (links mortos de library-nav.ts, dívida
                            pré-existente) — quem impede virar id de sessão é a lista de
                            segmentos reservados em lib/session-route.ts. */}
                        <Route path="canvas/triage" element={<TriageView />} />
                        {/* A AuthoringBoundary monta o StudioProvider por cima da
                            biblioteca INTEIRA, não só das rotas do estúdio — e o
                            motivo é continuidade de estado: duplicar acontece na
                            prateleira (`/canvas/library/squads`) e o compor é outra
                            rota (`/canvas/studio/squads/:slug`). Com o provider só
                            sobre o estúdio, o store remontaria na navegação entre as
                            duas e a cópia recém-criada não existiria ao chegar lá.

                            Para quem NÃO autora ela é transparente: devolve o Outlet
                            puro, sem provider e sem baixar o chunk da fixture do
                            corpus. Ela NÃO é gate — quem barra a entrada no estúdio
                            segue sendo o StudioGuard, aninhado aqui dentro. */}
                        <Route element={<AuthoringBoundary />}>
                        {/* Abas da biblioteca por path (antes ?tab=squads|profiles|activity).
                            Mesmo LibraryView — a aba sai do pathname; o redirect do
                            query legacy (e o rename activity→sessions) vive no componente. */}
                        <Route path="canvas/library" element={<LibraryView />} />
                        <Route path="canvas/library/squads" element={<LibraryView />} />
                        <Route path="canvas/library/profiles" element={<LibraryView />} />
                        <Route path="canvas/library/knowledge" element={<LibraryView />} />
                        <Route path="canvas/library/sessions" element={<LibraryView />} />
                        {/* Formato antigo da URL da sessão → novo, com replace. */}
                        <Route
                          path="canvas/library/sessions/:sessionId"
                          element={<LegacySessionRedirect />}
                        />
                        <Route
                          path="canvas/library/sessions/:sessionId/:tab"
                          element={<LegacySessionRedirect />}
                        />
                        {/* Squad Studio (`/canvas/studio/*`) — paginas inteiras, sem
                            o aside da biblioteca. NAO sao secoes dela: a prateleira
                            mora em /canvas/library/squads e o compor e um destino,
                            como a sessao.

                            O squad e OPCIONAL na URL: sem slug, Workflows e a lista
                            dos squads autorados, e as abas de biblioteca (agents,
                            dossiers, methods, deliverable) existem com e sem squad.
                            Fonte das URLs: `studio/studio-routes.ts` — nunca
                            literais. As estaticas vencem `canvas/:sessionId?/:tab?`
                            no ranking do react-router, entao `studio` nao precisa
                            entrar em RESERVED_CANVAS_SEGMENTS. */}
                        <Route element={<StudioGuard />}>
                          <Route
                            path="canvas/studio"
                            element={<Navigate to={studioPath(null)} replace />}
                          />
                          {/* Porta sem pergunta: cria um squad em branco e troca a
                              URL pelo Workflows dele. Estatica, entao vence `:slug`. */}
                          <Route
                            path="canvas/studio/squads/new"
                            element={<NewSquadRoute />}
                          />
                          <Route
                            path="canvas/studio/squads/:slug/:tab?"
                            element={<SquadComposeView />}
                          />
                          <Route
                            path="canvas/studio/:tab"
                            element={<SquadComposeView />}
                          />
                          {/* O editor de agente segue sob a biblioteca: e o destino
                              que o proprio AgentEditorView reescreve na URL depois
                              de salvar (`/canvas/library/agents/<slug>/edit`), e o
                              que `onStudio` testa na sidebar. */}
                          <Route
                            path="canvas/library/agents/:slug/edit"
                            element={<AgentEditorView />}
                          />
                        </Route>
                        </Route>
                      </Route>
                      </Route>

                      {/* /settings/* é do mjv-admin; customer-admin e mjv-member só
                          entram em ?tab=profile e ?tab=overview, e o customer-member
                          em nada. URL negada desloga (spec settings-somente-mjv-admin).
                          Fica DENTRO do AuthGuard — ver RequireSettingsAccess. */}
                      <Route element={<RequireSettingsAccess />}>
                        <Route path="settings" element={<SettingsView />} />
                        {/* Dashboard do mjv-admin por path (antes ?tab=dashboard).
                            Mesmo SettingsView — o useSettingsNavigation deriva o tab
                            do pathname. Redirect do query legacy vive no hook. */}
                        <Route path="settings/dashboard" element={<SettingsView />} />
                        {/* Monitoramento (usage) do mjv-admin por path (antes ?tab=usage). */}
                        <Route path="settings/usage" element={<SettingsView />} />
                        {/* Planos & serviços por path (antes ?tab=plans-services). */}
                        <Route path="settings/plans" element={<SettingsView />} />
                        {/* Envios de e-mail por path (antes ?tab=invite-template).
                            section/scenario/role são segmentos do path; o
                            useSettingsNavigation os lê via useParams e redireciona
                            o formato legacy de query. Base = seção 'template'. */}
                        <Route path="settings/email-templates" element={<SettingsView />} />
                        <Route path="settings/email-templates/:section" element={<SettingsView />} />
                        <Route path="settings/email-templates/:section/:scenario" element={<SettingsView />} />
                        <Route path="settings/email-templates/:section/:scenario/:role" element={<SettingsView />} />
                        {/* Internos: drill-in da equipe MJV por path (antes ?mjvTeam=mjv).
                            Mesmo SettingsView — o useSettingsNavigation deriva mjvTeamParam
                            do pathname. Redirect do query legacy vive no hook. */}
                        <Route path="settings/internals" element={<SettingsView />} />
                        {/* Drill-in de cliente por path (antes ?tenantId=).
                            Mesmo SettingsView — o useSettingsNavigation deriva tenantIdParam
                            de useParams. Redirect do query legacy vive no hook. */}
                        <Route path="settings/tenant/:tenantId" element={<SettingsView />} />
                      </Route>
                      {/* Legacy path redirects — keep bookmarks alive */}
                      <Route path="home-personas" element={<Navigate to="/personas" replace />} />
                      <Route path="home-quali" element={<Navigate to="/quali" replace />} />
                      <Route path="briefing" element={<Navigate to="/personas/briefing" replace />} />
                      <Route path="audience" element={<Navigate to="/quali/forms" replace />} />
                      <Route path="quali/audience" element={<Navigate to="/quali/forms" replace />} />
                      <Route path="research" element={<Navigate to="/quali/research" replace />} />
                      {/* PT → EN rename (2026-05-07) — drop após 2 sprints */}
                      <Route path="personas/selecao" element={<Navigate to="/personas/selection" replace />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Route>
                    </Route>
                  </Routes>
                  </Suspense>
                  </SidebarProvider>
                  </RunModeProvider>
                  </ConfirmProvider>
                </ReviewProvider>
                {/* offset.top 64px = 48px (h-12 do AppLayout header) + 16px buffer.
                    Evita que toasts top-center cubram o header sticky. */}
                <Toaster offset={{ top: "64px" }} mobileOffset={{ top: "64px" }} />
            </BrowserRouter>
          </TooltipProvider>
          </TenantProvider>
          </PlansProvider>
          </TenantsProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}
