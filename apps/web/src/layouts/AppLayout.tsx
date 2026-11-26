import { useEffect, useRef, useState } from "react";
import { Outlet, useNavigate, useLocation } from "react-router";
import { Pencil, Menu } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { SidebarInset, useSidebar } from "@aira/ui/components/sidebar";
import { Heading } from "@aira/ui/components/heading";
import { AppSidebar } from "@/components/shared/AppSidebar";
import { AppSidebarDemoFebraban } from "@/components/shared/AppSidebarDemoFebraban";
import { TenantSwitcher } from "@/components/shared/TenantSwitcher";
import { Progress } from "@aira/ui/components/progress";
import {
  useReview,
  getReachablePhases,
  type ProcessingKind,
  type ProjectPhase,
} from "@/providers/ReviewContext";
import { useIsMJV } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { useIsDemoFebraban } from "@/providers/demo-profile";
import { cn } from "@/lib/utils";
import { TopbarActionsProvider, useTopbarActions } from "./topbar-actions";

/* ── Tab definitions ─────────────────────────────────── */

const CREATION_TABS = [
  { value: "briefing", label: "Briefing", path: "/personas/briefing" },
  { value: "personas", label: "Personas", path: "/personas/selection" },
] as const;

const RESEARCH_TABS_BASE = [
  { value: "personas", label: "Setup", path: "/quali/setup" },
  { value: "forms", label: "Questionário", path: "/quali/forms" },
] as const;

/* ── Helpers ──────────────────────────────────────────── */

const QUALI_RESEARCH_RE = /^\/quali\/[^/]+\/research$/;

type TabGroup = "creation" | "research" | null;

function getTabGroup(pathname: string): TabGroup {
  if (pathname === "/personas/briefing" || pathname === "/personas/selection") return "creation";
  if (pathname === "/quali/setup" || pathname === "/quali/forms" || pathname === "/quali/research" || QUALI_RESEARCH_RE.test(pathname)) return "research";
  return null;
}

/**
 * Mapeia rota → valor da tab ativa.
 * Note que "personas" mapeia para 2 rotas distintas:
 *   - /personas/selection (CREATION_TABS — segunda tab "Personas")
 *   - /quali/setup       (RESEARCH_TABS — primeira tab "Setup")
 * Os tabgroups são distintos (creation vs research), então não há colisão.
 */
function getActiveValue(pathname: string): string {
  if (pathname === "/personas/briefing") return "briefing";
  if (pathname === "/personas/selection") return "personas";
  if (pathname === "/quali/setup") return "personas";
  if (pathname === "/quali/forms") return "forms";
  if (pathname === "/quali/research" || QUALI_RESEARCH_RE.test(pathname)) return "pesquisa";
  return "";
}

/**
 * Phase liberada (ver `getReachablePhases`) → tab do header que ela destrava.
 * A ordem espelha o fluxo guiado: briefing → personas → forms → pesquisa.
 */
const PHASE_TO_TAB: ReadonlyArray<readonly [string, string]> = [
  ["attributes", "briefing"],
  ["personas", "personas"],
  ["audience", "forms"],
  ["interviews", "pesquisa"],
];

/**
 * Tabs habilitadas no header a partir da phase persistida em `review`.
 * As tabs são liberadas progressivamente conforme o usuário avança, e a phase
 * é transicionada por cada step ao confirmar (Briefing → attributes,
 * /quali/setup → audience, /quali/forms → interviews).
 */
function getReachableTabs(phase: ProjectPhase | undefined): Set<string> {
  const phaseSet = getReachablePhases(phase);
  return new Set(
    PHASE_TO_TAB.filter(([p]) => phaseSet.has(p)).map(([, tab]) => tab),
  );
}

/**
 * O fluxo em que a rota está, que é o que decide se o painel lateral fecha.
 * É a área da ferramenta, não a página: `/quali/setup` e `/quali/forms` são o
 * mesmo fluxo, como a sessão e a triagem do hub. Sob `/canvas` há três
 * (biblioteca, Squad Studio e o hub), e cada edição do Estúdio é um destino de
 * tela cheia, o seu próprio fluxo.
 */
export function fluxoDaRota(pathname: string): string {
  if (pathname.startsWith("/canvas/library/") && pathname.endsWith("/edit")) return pathname;
  if (pathname === "/canvas/library" || pathname.startsWith("/canvas/library/")) return "/canvas/library";
  if (pathname === "/canvas/studio" || pathname.startsWith("/canvas/studio/")) return "/canvas/studio";
  const [primeiro] = pathname.split("/").filter(Boolean);
  return primeiro ? `/${primeiro}` : "/";
}

/* ── Processing copy ─────────────────────────────────── */

/**
 * Steps animados do banner global durante `startProcessing`. Para o fluxo
 * "personas" os labels espelham a sequência do pipeline em `.tasks/personas`
 * (2 demografia → 4 narrativa → 5 personalidade → 7 axiomas → 11 resumo);
 * compactados em 5 marcos visíveis no ciclo de ~3s do mock.
 */
const PROCESSING_STEPS: Record<ProcessingKind, string[]> = {
  personas: [
    "Gerando perfis demográficos…",
    "Compondo narrativas…",
    "Mapeando personalidades…",
    "Definindo axiomas e valores…",
    "Finalizando personas…",
  ],
  interviews: [
    "Preparando protocolo de entrevista…",
    "Conduzindo entrevistas…",
    "Coletando respostas…",
    "Organizando insights…",
    "Finalizando pesquisa…",
  ],
  research: [
    "Validando briefing…",
    "Cruzando objetivos com personas…",
    "Preparando questionário…",
  ],
};

function getProcessingStep(kind: ProcessingKind | null, progress: number): string {
  if (!kind) return "Processando…";
  const steps = PROCESSING_STEPS[kind];
  const idx = Math.min(steps.length - 1, Math.floor((progress / 100) * steps.length));
  return steps[idx];
}

/* ── Sub-components ──────────────────────────────────── */

/**
 * Hambúrguer mobile que abre o AppSidebar via toggleSidebar do contexto DS.
 * Reutilizado em 2 contextos: dentro do header com tabs (sm:hidden pra
 * caber junto) e no mini-header sem tabs.
 */
function TopbarMobileSlot() {
  const actions = useTopbarActions();
  if (!actions) return null;
  return <div className="sm:hidden flex items-center shrink-0 -mr-2">{actions}</div>;
}

function MobileNavButton({ onClick, className }: { onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center justify-center size-9 -ml-2 shrink-0 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground transition-colors",
        className,
      )}
      aria-label="Abrir menu de navegação"
    >
      <Menu className="size-4" />
    </button>
  );
}

/* ── Main layout ─────────────────────────────────────── */

export function AppLayout() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { review, setReview, isProcessing, processingProgress, processingKind, processingMeta } = useReview();
  const { isMobile, toggleSidebar, setOpen, state: sidebarState } = useSidebar();

  const projectName = review?.name?.trim() || "Sem título";
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(review?.name ?? "");

  const tabGroup = getTabGroup(pathname);
  const showTabs = tabGroup !== null;
  const researchResultadoPath = review?.entrevistaId
    ? `/quali/${review.entrevistaId}/research`
    : "/quali/research";
  const RESEARCH_TABS = [
    ...RESEARCH_TABS_BASE,
    { value: "pesquisa", label: "Resultado", path: researchResultadoPath },
  ] as const;
  const tabs = tabGroup === "creation" ? CREATION_TABS : RESEARCH_TABS;
  const activeTab = getActiveValue(pathname);

  const isMJV = useIsMJV();
  const { currentTenantId } = useTenant();
  // Em /settings o MJV usa o próprio sidebar de Gerenciamento; o badge
  // do header viraria ruído junto da navegação interna do settings.
  const isSettings = pathname === "/settings" || pathname.startsWith("/settings/");
  // Em /workspaces/:id o badge é renderizado pelo próprio WorkspaceHeader
  // (mesma row do nome do espaço + ações), evitando dois headers empilhados.
  const isWorkspaceDetail = /^\/workspaces\/[^/]+/.test(pathname);
  // Dentro das jornadas de personas e quali o badge some — não polui o fluxo
  // guiado por tabs (briefing → personas → forms → pesquisa).
  const isPersonasJourney = pathname === "/personas" || pathname.startsWith("/personas/");
  const isQualiJourney = pathname === "/quali" || pathname.startsWith("/quali/");
  // O Squad Studio tem o seletor no próprio header, ao lado do de squad (23/09).
  const isStudio = pathname.startsWith("/canvas/studio");
  // Com a sidebar aberta no desktop, o card de cliente dela já diz o nome do
  // escolhido (22/10/2026): a pílula repetia a mesma coisa um palmo ao lado. Ela
  // volta com a sidebar recolhida (o rail só mostra o ícone) e no mobile.
  const sidebarMostraOCliente = !isMobile && sidebarState === "expanded";
  const showMjvBadge =
    isMJV &&
    currentTenantId !== null &&
    !sidebarMostraOCliente &&
    !isStudio &&
    !isSettings &&
    !isWorkspaceDetail &&
    !isPersonasJourney &&
    !isQualiJourney;
  // Header sticky top só pra tabs. O TenantSwitcher saiu daqui — vai pra row
  // própria abaixo do header, alinhado verticalmente com o botão "Clientes"
  // do sidebar (mesma altura visual do primeiro item do SidebarContent).
  const showHeader = showTabs;
  // Home: header sem fundo nem linha, pra fundir com o conteúdo da landing.
  const isHome = pathname === "/";
  // Sessão de squads (hub de execução) e triagem pré-canvas: o AppSidebar some
  // por completo (collapsible="offcanvas") — a área lateral é dos painéis do hub
  // (explorer de Experts) e na triagem o foco é total no chat. Vale para a
  // sessão inteira (/canvas/<id>/<aba>), não só o hub vazio: com o painel
  // fechado, quem o reabre é o logo da Flint no header da sessão (OpenSidebarButton).
  // A biblioteca (/canvas/library) é página normal, com o AppSidebar padrão —
  // MENOS as rotas de edição do Estúdio (.../<slug>/edit): elas moram sob
  // /canvas/library, mas são destino de tela cheia na casca do canvas, com o
  // mesmo header e o mesmo OpenSidebarButton da sessão. Com o rail de ícones a
  // página exibia DOIS logos da Flint — o do rail e o do header, que é o mesmo
  // botão. Aqui, como no hub, o painel some por completo.
  const isAuthoringEditor =
    pathname.startsWith("/canvas/library/") && pathname.endsWith("/edit");
  const isAgentHub =
    pathname === "/canvas" ||
    (pathname.startsWith("/canvas/") && !pathname.startsWith("/canvas/library")) ||
    isAuthoringEditor;

  /* Todo fluxo ABRE com o painel fechado. Até 22/10 só a home, o hub e a edição
     do Estúdio fechavam, e nas outras ele parecia abrir sozinho: o estado de
     aberto é global, mora no `SidebarProvider` do App.tsx, e vinha de onde a
     pessoa estava. Quem abriu o painel numa tela o levava aberto para a
     próxima, inclusive para as offcanvas, cujo
     `collapsible` só diz COMO ele some quando fechado, não o fecha.

     Fecha na ENTRADA do fluxo, não a cada rota: trocar de aba dentro da sessão
     (`/arquivos` → `/entregavel`, que o gate e o entregável fazem sozinhos) ou
     de seção na biblioteca não mexe no painel que a pessoa abriu. Reabrir é só
     pelo "Abrir painel" (o logo, no rail ou no header). */
  const fluxo = fluxoDaRota(pathname);
  const fluxoAnteriorRef = useRef<string | null>(null);
  useEffect(() => {
    if (fluxoAnteriorRef.current === fluxo) return;
    fluxoAnteriorRef.current = fluxo;
    setOpen(false);
  }, [fluxo, setOpen]);
  // Regra de colapso é a mesma para as duas sidebars — const única para que o
  // perfil não possa divergir por descuido.
  const sidebarCollapsible = isAgentHub ? "offcanvas" : "icon";
  // Perfil demo-febraban troca a navegação primária (ver providers/demo-profile).
  // Só a sidebar muda: header, TenantSwitcher, banner e Outlet são os mesmos.
  const isDemoFebraban = useIsDemoFebraban();

  const reachable = getReachableTabs(review?.phase);

  const handleSaveName = () => {
    if (nameDraft.trim() && review) {
      setReview({ ...review, name: nameDraft.trim() });
    } else {
      setNameDraft(review?.name ?? "");
    }
    setEditingName(false);
  };

  return (
    <TopbarActionsProvider>
      {isDemoFebraban ? (
        <AppSidebarDemoFebraban collapsible={sidebarCollapsible} />
      ) : (
        <AppSidebar collapsible={sidebarCollapsible} />
      )}
      <SidebarInset>
        <div className={cn("flex w-full flex-col h-dvh", isHome ? "bg-transparent" : "bg-background")}>
          {showHeader && (
            <header
              className={cn(
                "sticky top-0 z-40 shrink-0",
                isHome
                  ? "bg-transparent"
                  : "border-b border-border bg-background/80 backdrop-blur-sm",
              )}
            >
              <div className="relative flex h-12 items-center gap-2 sm:gap-4 px-4">
                {isMobile && <MobileNavButton onClick={toggleSidebar} className="sm:hidden" />}
                {showTabs && (
                  <>
                    <div className="hidden sm:flex items-center gap-2 min-w-0 flex-1">
                      {editingName ? (
                        <input
                          autoFocus
                          value={nameDraft}
                          onChange={(e) => setNameDraft(e.target.value)}
                          onBlur={handleSaveName}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") handleSaveName();
                            if (e.key === "Escape") { setNameDraft(review?.name ?? ""); setEditingName(false); }
                          }}
                          className="text-sm font-semibold text-foreground bg-transparent border-none outline-none min-w-0 flex-1"
                        />
                      ) : (
                        <button
                          type="button"
                          className="group/name flex items-center gap-1.5 cursor-pointer min-w-0 appearance-none bg-transparent border-0 p-0 text-left"
                          onClick={() => { setNameDraft(review?.name ?? ""); setEditingName(true); }}
                        >
                          <Heading variant="h6" as="h1" className="truncate">
                            {projectName}
                          </Heading>
                          <Pencil className="h-3 w-3 shrink-0 text-muted-foreground opacity-0 group-hover/name:opacity-100 transition-opacity" />
                        </button>
                      )}
                    </div>
                    {/* Mobile: flex+justify-center centraliza Tabs no espaço
                        restante (após hambúrguer). md+: block normal, alinhado
                        à esquerda do nome editável + flex-initial pra ocupar
                        só o necessário. */}
                    <div className="min-w-0 flex-1 flex justify-center sm:block sm:flex-initial sm:shrink-0">
                      <Tabs
                        value={activeTab}
                        onValueChange={(val) => {
                          const tab = tabs.find((t) => t.value === val);
                          if (tab && reachable.has(tab.value)) navigate(tab.path);
                        }}
                      >
                        <TabsList variant="text" size="xs" overflow="scroll">
                          {tabs.map((tab) => (
                            <TabsTrigger
                              key={tab.value}
                              value={tab.value}
                              disabled={!reachable.has(tab.value)}
                            >
                              {tab.label}
                            </TabsTrigger>
                          ))}
                        </TabsList>
                      </Tabs>
                    </div>
                    {/* Mobile-only right slot: páginas registram ações via
                        useSetTopbarActions (ex.: download em /personas/selection). */}
                    <TopbarMobileSlot />
                    {/* Spacer right — empurra Tabs pra direita do nome editável
                        em sm+. Sem ele, justify-between ficaria entre nome+tabs
                        e nada à direita, deixando tabs encostadas no fim. */}
                    <div className="hidden sm:block flex-1 min-w-0" aria-hidden="true" />
                  </>
                )}
              </div>
              {isProcessing && (
                <div className="absolute bottom-0 left-0 right-0">
                  <Progress value={processingProgress} className="h-0.5 rounded-none bg-primary/10" />
                </div>
              )}
            </header>
          )}
          {/* Mini header mobile — só hambúrguer, quando não há tabgroup nem badge MJV.
              Oculto no Squads/triagem (o hub tem header próprio com o logo). */}
          {!showHeader && isMobile && !isAgentHub && (
            <header
              className={cn(
                "sm:hidden sticky top-0 z-40 shrink-0",
                isHome ? "bg-transparent" : "bg-background/80 backdrop-blur-sm",
              )}
            >
              <div className="flex h-12 items-center px-4">
                <MobileNavButton onClick={toggleSidebar} />
              </div>
            </header>
          )}
          {isProcessing && (
            <div className="flex flex-col items-center justify-center gap-1 px-4 sm:px-8 py-3">
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                  {Math.round(processingProgress)}%
                </span>
                <span className={cn(
                  "text-xs font-medium text-foreground leading-tight",
                  processingMeta.isSimulated && "animate-pulse",
                )}>
                  {processingMeta.subEtapaLabel || getProcessingStep(processingKind, processingProgress)}
                </span>
              </div>
              {processingKind === "personas" && processingMeta.totalPersonas != null && processingMeta.totalPersonas > 0 && (
                <span className="text-[11px] text-muted-foreground">
                  {/* Geração paralela: as personas são construídas simultaneamente,
                      então mostramos o total agregado (não uma persona específica,
                      que oscilaria entre os workers em andamento). */}
                  Gerando {processingMeta.totalPersonas} persona{processingMeta.totalPersonas > 1 ? "s" : ""}
                  {processingMeta.totalEtapas != null && processingMeta.totalEtapas > 0
                    ? ` — ${processingMeta.etapaGlobalAtual ?? 0}/${processingMeta.totalEtapas} etapas`
                    : "…"}
                </span>
              )}
            </div>
          )}
          {/* TenantSwitcher (MJV atuando num cliente): absoluto no topo da
              página, sem ocupar altura própria. Desde 23/09 fica à ESQUERDA,
              perto do logo, e não centralizado: é o contexto da tela inteira,
              e no centro ele parecia título da página. */}
          {showMjvBadge && (
            <div
              className={`absolute top-3 z-30 ${
                // Nas telas offcanvas com o painel fechado, o OpenSidebarButton
                // (size-8 em px-4) ocupa o canto: a pílula começa depois dele.
                isAgentHub && (isMobile || sidebarState === "collapsed") ? "left-14" : "left-4"
              }`}
            >
              <TenantSwitcher />
            </div>
          )}
          <Outlet />
        </div>
      </SidebarInset>
    </TopbarActionsProvider>
  );
}
