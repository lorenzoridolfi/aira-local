import { useState } from "react";
import { useNavigate, useLocation } from "react-router";
import {
  Box, Users, PanelLeftClose, PanelLeftOpen, ClipboardPen, ChevronRight, Plus, DiamondPlus, House, LayoutDashboard, Building2,
} from "lucide-react";
import { LIBRARY_TABS } from "@/features/aira-squad/library/library-nav";
import { STUDIO_ROOT, studioHome } from "@/features/aira-squad/studio/studio-routes";
import { GLOSSARY, GLOSSARY_PHRASES } from "@/lib/ui/glossary";
import { useWorkspaces } from "@/features/workspaces/hooks/use-workspaces";
import { CreateWorkspaceModal } from "@/features/workspaces/components/CreateWorkspaceModal";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { CreateTenantModal } from "@/features/tenants/components/CreateTenantModal";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@aira/ui/components/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { FlintLogo } from "@aira/ui/components/flint-logo";
import { PencilSparkles } from "@/components/icons/pencil-sparkles";
import { UserMenu } from "@/components/shared/UserMenu";
import { ClientesCard } from "@/components/shared/ClientesCard";
import { useIsMjvAdmin, useIsMjvMember, useIsCustomerAdmin, useCanUseFeature, useTenantTool } from "@/providers/AuthProvider";
import { useCanEditClientContext, useCanManageSquad } from "@/providers/app-role";
import { useTenant } from "@/providers/TenantProvider";

// Fonte única de rota/ícone/label das duas seções da biblioteca que viram item
// de topo aqui — as MESMAS constantes que o AppSidebarDemoFebraban usa, para
// que as duas navegações não possam divergir por descuido. `activity` é o id
// histórico da seção "Sessões" (o segmento da URL é `sessions`) — ver
// library-nav.ts.
const SQUADS_TAB = LIBRARY_TABS.find((t) => t.id === "squads")!;
const SESSIONS_TAB = LIBRARY_TABS.find((t) => t.id === "activity")!;

interface AppSidebarProps {
  /** "icon" (default): colapsa para o rail de ícones. "offcanvas": colapsado
      some por completo — usado no hub do Squads (/canvas, /canvas/triage),
      onde a área lateral pertence aos painéis do hub. */
  collapsible?: "icon" | "offcanvas";
}

export function AppSidebar({ collapsible = "icon" }: AppSidebarProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, toggleSidebar, isMobile } = useSidebar();
  const { tenants, create: createTenant } = useTenants();
  const isMjvAdmin = useIsMjvAdmin();
  const isMjvMember = useIsMjvMember();
  const isCustomerAdmin = useIsCustomerAdmin();
  const { currentTenantId } = useTenant();
  const currentTenant = currentTenantId
    ? tenants.find((t) => t.id === currentTenantId)
    : undefined;
  /* Feature gates (§3.9 do design doc) — tool revogada NÃO é renderizada.

     Esconder é o que o `66ea6602` tinha desfeito, por dois motivos que caíram:
     (1) "escondia do MJV o caminho até a tela" — a causa era `useCanUseFeature`
     devolver false para `mjv-*` sem cliente, porque todo @mjv.com.br nasce com
     `workspaces: false` na baseline do api-app. O escape em CLIENT_TOOLS corrige
     isso: sem cliente escolhido, nenhuma tool do cliente barra o MJV. Se alguém
     remover aquele escape, o defeito volta — e pior, porque agora a rota também
     fecha.
     (2) "nunca foi controle de acesso, só de visibilidade" — deixou de ser: o
     `RequireFeature` (providers/FeatureGuard.tsx) fecha a rota junto.

     Segue valendo que quem impede LEITURA fora de contexto é o `useTenantScope`,
     no hook de dados. Aqui é navegação. */
  /* mjv-admin que ainda não escolheu cliente não vê as tools do cliente no
     menu: sem cliente elas não operam em nome de ninguém, e o primeiro passo
     dele é escolher em "Clientes" — o card logo acima, que NÃO some.

     ⚠️ O recorte vive aqui, na sidebar, e NÃO no `useCanUseFeature`. Mexer no
     hook fecharia as rotas junto (`RequireFeature` em App.tsx) e levaria embora
     as telas "Escolha um cliente" (`SelectCustomerState`), que moram DENTRO
     delas e são justamente a saída — é o defeito que os comentários do
     `AuthProvider` e deste arquivo documentam, e que o `66ea6602` já pagou uma
     vez. Decisão do usuário, 21/09/2026: esconder do menu, manter as rotas.

     Só `mjv-admin`: o `mjv-member` tem escopo de clientes atribuído e continua
     como estava. */
  const semClienteEscolhido = isMjvAdmin && currentTenantId === null;
  /* Os menus das tools seguem SÓ a tool do TENANT em contexto (`useTenantTool`,
     `tools_enabled`), nunca a flag do usuário — spec `ferramentas-so-no-tenant`,
     30/09/2026 (D-3). Um membro com a tool pessoal desligada VÊ o menu e entra
     na área; as ações dentro dela seguem no `useCanUseFeature`.

     Sem cliente em contexto não há tenant, e o `tenantTools` não vem na sessão:
     `mjv-*` sem cliente não vê nenhum destes menus. O `semClienteEscolhido`
     fica como cinto: não depende do backend mandar o campo ausente. */
  /* Os dois itens do grupo "Personas Sintéticas" andam separados: "Minhas
     Personas" segue `personas_sinteticas` e "Pesquisas Quali" segue
     `pesquisa_quali`, ambas do tenant (spec
     `sidebar-pesquisa-independente-de-personas`). */
  const canUsePersonas = useTenantTool('personas_sinteticas') && !semClienteEscolhido;
  const canUseQuali = useTenantTool('pesquisa_quali') && !semClienteEscolhido;
  const canCreateWorkspace = useCanUseFeature('create_workspace');
  const canUseAiSquad = useTenantTool('ai_squad') && !semClienteEscolhido;
  /* Espaços segue a PRÓPRIA tool do tenant, `workspaces` (emenda da D-6 de
     `ferramentas-so-no-tenant`, 30/09/2026). Até então seguia `ai_squad`, e um
     cliente com Espaços ligada e AI Squads desligada ficava sem o menu. */
  const canUseWorkspaces = useTenantTool('workspaces') && !semClienteEscolhido;
  /* "Novo chat" acompanha a tool AI Squads do tenant **e** o recorte de "sem
     cliente": mesma condição, por decisão do usuário em 21/09/2026.

     ⚠️ Com isso o `mjv-admin` sem cliente perde o último link para a home na
     sidebar. Sobra o logo do cabeçalho, que só navega com o painel EXPANDIDO
     (`renderHeader`): colapsado, o item "Flint" apenas reabre o painel. */
  const canUseChat = canUseAiSquad;
  /* Só busca a lista de espaços onde o sidebar REALMENTE a usa: no detalhe de um
     espaço (`/workspaces/:id`), onde ela vira o nome do card e o dropdown de
     troca. Na própria lista (`/workspaces`) o card é o mudo "Nenhum
     selecionado" — nada aqui lê `workspaces`, e quem lista é a `WorkspacesView`.

     O gate anterior era `startsWith('/workspaces')`, que incluía a lista: com
     as duas instâncias do hook montadas na mesma rota, o MESMO
     `GET /app/workspaces?page=1&limit=20&_v=0` saía duas vezes — a segunda só
     para alimentar um card que não mostra lista nenhuma. */
  const selectedWorkspaceId = location.pathname.match(/^\/workspaces\/([^/]+)/)?.[1];
  const { workspaces, create } = useWorkspaces({ enabled: !!selectedWorkspaceId });
  const isCollapsed = !isMobile && state === "collapsed";
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [createTenantOpen, setCreateTenantOpen] = useState(false);
  // Quem fecha o painel ao entrar num fluxo é o AppLayout (`fluxoDaRota`), para
  // as duas sidebars; aqui ele só fecha depois de navegar por um item.

  // `selectedWorkspaceId` é derivado junto do gate do `useWorkspaces`, lá em cima:
  // é a MESMA pergunta ("estou no detalhe de um espaço?"), e duas regexes
  // separadas sairiam de sincronia na primeira mudança de rota.
  const selectedWorkspace = selectedWorkspaceId
    ? workspaces.find((w) => w.id === selectedWorkspaceId)
    : undefined;

  const handleNav = (path: string) => {
    navigate(path);
    if (!isCollapsed) toggleSidebar();
  };

  const isActive = (path: string | null) => {
    if (!path) return false;
    if (path === "/personas") return location.pathname === "/personas";
    return location.pathname === path || location.pathname.startsWith(path + "/");
  };

  // ⚠ Sessões é avaliada ANTES da biblioteca, e a ordem é o ponto: a rota de
  // Sessões (`/canvas/library/sessions`) casa o prefixo da biblioteca, então
  // sem o `!onSessions` os dois itens acenderiam juntos. Mesma regra do
  // AppSidebarDemoFebraban.
  const onSessions = location.pathname === SESSIONS_TAB.path;
  // Squad Studio: só o mjv-admin (develop, 23/09: a concessão do mjv-member
  // nunca teve tela nem claim). Ele acende no estúdio (`/canvas/studio/*`, desde 11/09) e no editor
  // de agente, que ainda mora sob a biblioteca e por isso é testado antes de
  // `onLibrary`, para os dois itens não acenderem juntos.
  const canManageSquad = useCanManageSquad();
  /* O mjv-member entra no estúdio pela aba do cliente (spec 2026-10-19 §5.7): o item
     aparece para ele e leva lá, não à lista de squads. */
  const canEditClientContext = useCanEditClientContext();
  const entraNoStudio = canManageSquad || canEditClientContext;
  const onStudio =
    entraNoStudio &&
    (isActive(STUDIO_ROOT) || /^\/canvas\/library\/agents\/[^/]+\/edit$/.test(location.pathname));
  const onLibrary = !onSessions && !onStudio && isActive("/canvas/library");

  /* A Visão geral é a única entrada do menu cujo destino mora num query param
     (`/settings?tab=overview`), e o `isActive` acima só compara pathname — com
     ele, o item ficaria marcado também no Perfil. `tab` ausente conta como
     ativo porque o customer-admin cai na Visão geral ao abrir `/settings` sem
     parâmetro (`use-settings-navigation.ts` resolve o default por perfil). */
  const tabAtual = new URLSearchParams(location.search).get("tab");
  const isOverviewAtivo =
    location.pathname === "/settings" && (tabAtual === "overview" || tabAtual === null);

  // Rail colapsado em repouso mostra SÓ o ícone da Flint (o cabeçalho): os ícones
  // de navegação entram por fade quando o ponteiro encosta no rail — o grupo é o
  // `group/rail` do container da Sidebar, logo abaixo. `focus-within` entra junto
  // porque senão o Tab pousaria em botões invisíveis; `pointer-events-none` em
  // repouso evita clique cego em ícone transparente. A área vazia do rail não
  // reabre o painel (até 22/10 reabria, e um clique perto da borda o abria sem a
  // pessoa pedir): só o "Abrir painel" do cabeçalho. Aberta, a classe é vazia:
  // nada disso vale no estado expandido.
  const collapsedRevealClass = isCollapsed
    ? "opacity-0 pointer-events-none transition-opacity duration-200 ease-out " +
      "group-hover/rail:opacity-100 group-hover/rail:pointer-events-auto " +
      "group-focus-within/rail:opacity-100 group-focus-within/rail:pointer-events-auto"
    : "";

  /* ── Blocos de render ─────────────────────────────────────────────────────
     Funções que devolvem JSX e são chamadas inline (`{renderX()}`), NÃO
     subcomponentes: a árvore que o React enxerga é idêntica à de antes, então
     nada remonta nem perde estado. Existem para cada variante do sidebar ser
     lida isolada, em vez de encadeada em ternários dentro do JSX. */

  /** Cabeçalho: colapsado vira um item de menu que reabre o painel; expandido
      traz o logo (clicável, volta pra home) e o botão de fechar. */
  const renderHeader = () => {
    if (isCollapsed) {
      return (
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              tooltip="Abrir painel"
              onClick={toggleSidebar}
            >
              <span className="relative grid size-4 shrink-0 place-items-center">
                <FlintLogo
                  variant="icon"
                  className="col-start-1 row-start-1 size-4 transition-opacity duration-150 group-hover/menu-item:opacity-0"
                />
                <PanelLeftOpen
                  className="col-start-1 row-start-1 size-4 opacity-0 transition-opacity duration-150 group-hover/menu-item:opacity-100"
                />
              </span>
              <span>Flint</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      );
    }
    return (
      <div className="flex items-center justify-between px-1">
        <FlintLogo
          variant="full"
          className="h-6 cursor-pointer"
          onClick={() => handleNav("/")}
        />
        <button
          onClick={toggleSidebar}
          className="flex size-9 sm:size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"
          aria-label="Fechar painel"
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>
    );
  };

  /** Linha "Cliente: X" do card de Espaços. Só o MJV opera em nome de um
      cliente selecionado — para o próprio cliente a linha não existe. */
  const renderTenantLine = () => {
    if (!isMjvMember || !currentTenant) return null;
    return (
      <span className="text-[10px] text-muted-foreground truncate mt-0.5 leading-tight">
        Cliente: {currentTenant.name}
      </span>
    );
  };

  /** Card "Espaços" em três formatos: item de menu (colapsado), card com menu de
      troca (espaço selecionado na rota) e card mudo (nenhum selecionado). */
  const renderWorkspacesCard = () => {
    /* O card só ganha aparência de selecionado na rota de Espaços. Os dois
       formatos expandidos são `button` cru (não `SidebarMenuButton`), então o
       estado ativo não vem de graça do design system: o preenchimento era fixo e
       o card parecia selecionado em qualquer página. Ativo aqui inclui
       `/workspaces/:id` — o detalhe é a mesma área. */
    const ativo = isActive("/workspaces");
    /* O card NÃO tem preenchimento em estado nenhum: a marcação de ativo é a
       mesma dos demais itens do menu — só cor e peso do texto. As classes abaixo
       espelham o `SidebarMenuButton` (`sidebar.tsx`): base
       `text-secondary-foreground/70` com `hover:bg-accent/10`, ativo
       `text-accent-foreground` + `font-semibold` e `hover:bg-transparent` (item
       já selecionado não reage ao hover). A cor fica no BOTÃO e o título a
       herda, como o design system faz. */
    const cardClasses = [
      "group/card flex w-full items-center gap-3 rounded-md p-3 text-left transition-colors",
      ativo
        ? "text-accent-foreground hover:bg-transparent"
        : "text-secondary-foreground/70 hover:bg-accent/10 hover:text-secondary-foreground",
    ].join(" ");
    const tituloClasses = `text-sm leading-tight ${ativo ? "font-semibold" : "font-medium"}`;

    /* Revogado, o card não existe — nos três formatos abaixo (colapsado, sem
       espaço selecionado e dropdown) de uma vez só. */
    if (!canUseWorkspaces) return null;

    if (isCollapsed) {
      const tooltip = selectedWorkspace ? `Espaços — ${selectedWorkspace.name}` : "Espaços";
      return (
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="default"
              tooltip={tooltip}
              isActive={isActive("/workspaces")}
              onClick={() => handleNav("/workspaces")}
            >
              <Box className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
              <span>Espaços</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      );
    }

    if (!selectedWorkspace) {
      return (
        <button
          type="button"
          onClick={() => handleNav("/workspaces")}
          aria-current={ativo ? "page" : undefined}
          className={cardClasses}
        >
          <Box className="size-4 shrink-0 text-inherit group-hover/card:text-primary transition-colors" />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className={tituloClasses}>
              Espaços
            </span>
            <span className="text-[10px] text-muted-foreground truncate mt-0.5 leading-tight">
              Nenhum selecionado
            </span>
            {renderTenantLine()}
          </div>
        </button>
      );
    }

    return (
      <DropdownMenu open={workspaceMenuOpen} onOpenChange={setWorkspaceMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-current={ativo ? "page" : undefined}
            className={cardClasses}
          >
            <Box className="size-4 shrink-0 text-inherit group-hover/card:text-primary transition-colors" />
            <div className="flex min-w-0 flex-1 flex-col">
              <span className={tituloClasses}>
                Espaços
              </span>
              <span className="text-[10px] text-muted-foreground truncate mt-0.5 leading-tight">
                {selectedWorkspace.name}
              </span>
              {renderTenantLine()}
            </div>
            <ChevronRight
              className={`size-4 shrink-0 text-muted-foreground transition-opacity ${
                workspaceMenuOpen ? "opacity-100" : "opacity-0 group-hover/card:opacity-100"
              }`}
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          size="xs"
          align="start"
          side="right"
          sideOffset={8}
          className="min-w-[220px]"
        >
          {canCreateWorkspace && (
          <DropdownMenuItem
            onClick={() => setCreateWorkspaceOpen(true)}
            className="gap-2 text-primary focus:text-primary"
          >
            <Plus className="size-4 shrink-0" />
            <span>Criar novo espaço</span>
          </DropdownMenuItem>
          )}
          {/* Separador só entre DUAS coisas: sem o item de criar, ele abriria o
              menu com uma linha solta. */}
          {canCreateWorkspace && workspaces.length > 1 && <DropdownMenuSeparator />}
          {workspaces
            .filter((w) => w.id !== selectedWorkspace.id)
            .map((w) => (
              <DropdownMenuItem
                key={w.id}
                onClick={() => handleNav(`/workspaces/${w.id}`)}
                className="gap-2"
              >
                <Box className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{w.name}</span>
              </DropdownMenuItem>
            ))}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  };

  /** Atalhos do MJV: card de clientes para todo o time e, só para o admin, o
      dashboard e a criação de cliente. */
  const renderMjvGroup = () => {
    if (!isMjvAdmin && !isMjvMember) return null;
    return (
      <>
        <ClientesCard collapsed={isCollapsed} />
        {isMjvAdmin && (
          <SidebarMenu className={isCollapsed ? "" : "mt-1"}>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="default"
                tooltip="Dashboard"
                isActive={location.pathname === "/settings/dashboard"}
                onClick={() => handleNav("/settings/dashboard")}
              >
                <LayoutDashboard className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                <span>Dashboard</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                size="default"
                tooltip="Novo cliente"
                onClick={() => setCreateTenantOpen(true)}
              >
                <DiamondPlus className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                <span>Novo cliente</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
      </>
    );
  };

  /** Home explícito só em mobile — em desktop o logo do header expandido faz esse papel. */
  const renderMobileHome = () => {
    if (!isMobile) return null;
    return (
      <SidebarGroup className="pb-0">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="default"
              tooltip="Home"
              isActive={location.pathname === "/"}
              onClick={() => handleNav("/")}
            >
              <House className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
              <span>Home</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    );
  };

  /** Personas Sintéticas — cada item segue a sua tool do tenant, e o grupo só
      sai com as duas desligadas: um rótulo sozinho anunciaria uma seção vazia. */
  const renderPersonasGroup = () => {
    if (!canUsePersonas && !canUseQuali) return null;
    return (
      <SidebarGroup>
        <SidebarGroupLabel>Personas Sintéticas</SidebarGroupLabel>
        <SidebarMenu>
          {canUsePersonas && (
            <SidebarMenuItem>
              <SidebarMenuButton
                size="default"
                tooltip="Minhas Personas"
                isActive={isActive('/personas')}
                onClick={() => handleNav('/personas')}
              >
                <Users className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                <span>Minhas Personas</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
          {canUseQuali && (
            <SidebarMenuItem>
              <SidebarMenuButton
                size="default"
                tooltip="Pesquisas Quali"
                isActive={isActive('/quali')}
                onClick={() => handleNav('/quali')}
              >
                <ClipboardPen className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                <span>Pesquisas Quali</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
      </SidebarGroup>
    );
  };

  /** Gestão — atalho do customer-admin para a Visão geral da própria
      organização (`/settings?tab=overview`), a tela onde ele administra quem
      acessa a plataforma.

      Só o customer-admin: para os demais perfis de cliente a aba nem existe no
      menu de Configurações (`adminOnly` em `use-settings-navigation.ts`), e os
      perfis MJV chegam à mesma informação pelo drill-in do card "Clientes",
      escopado no cliente que eles selecionaram — mandá-los para a rota
      self-scoped abriria a organização MJV, que não é o que o item promete.

      Esconder o item NÃO é controle de acesso: a rota segue alcançável por URL
      direta, e quem barra é o `@Roles` do backend. Aqui é só não oferecer
      caminho para uma tela que o perfil não administra. */
  const renderGestaoGroup = () => {
    if (!isCustomerAdmin) return null;
    return (
      <SidebarGroup>
        <SidebarGroupLabel>Gestão</SidebarGroupLabel>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="sm"
              tooltip="Visão geral"
              isActive={isOverviewAtivo}
              onClick={() => handleNav("/settings?tab=overview")}
            >
              <Building2 className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
              <span>Visão geral</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroup>
    );
  };

  return (
    <>
      {/* Colapsada, a sidebar perde a borda (`border-transparent`): no rail ela
          virava um segundo filete ao lado da borda do aside da biblioteca, duas
          linhas verticais coladas. Mesmo tratamento do AppSidebarDemoFebraban. */}
      <Sidebar
        collapsible={collapsible}
        className={isCollapsed ? "group/rail border-transparent" : ""}
      >
        <SidebarHeader className={isCollapsed ? "p-2" : "p-3"}>
          {renderHeader()}
        </SidebarHeader>

        <SidebarContent className={collapsedRevealClass}>
          {renderMobileHome()}

          {/* Espaços (cliente) ou Clientes (MJV) — card de contexto operacional */}
          <SidebarGroup>
            {renderMjvGroup()}
            {renderWorkspacesCard()}
          </SidebarGroup>

          {/* Novo chat — equivalente a voltar pra home (inicia novo chat).
              Revogada a tool AI Squads, o item some junto com o grupo dela: o
              SidebarGroup sai inteiro, porque um grupo vazio ainda ocupa o
              espaçamento da coluna. */}
          {canUseChat && (
          <SidebarGroup className="py-0">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip="Novo chat"
                  onClick={() => handleNav("/")}
                >
                  <Plus className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>Novo chat</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          )}

          {/* Nav híbrida, igual à do demo-febraban: a biblioteca (Squads +
              Agentes + Conhecimento, no aside secundário do LibraryView) entra
              como uma entrada só, e Sessões fica ao lado como destino próprio.
              O aside interno continua existindo dentro da página.

              O grupo leva o nome da tool ("AI Squads"), como "Personas
              Sintéticas" leva o da dela, e a entrada da biblioteca é "Minhas
              Squads" (18/09). Revogada a tool, a biblioteca e Sessões saem; o
              grupo só fica se sobrar o Squad Studio, porque um grupo vazio
              ainda ocupa o espaçamento na coluna. O Studio é autoria da MJV,
              não tool do cliente: não segue a tool do tenant nem o recorte de
              "sem cliente" (spec `sidebar-nav-sync-mock`, D2, 24/09 — emenda a
              UI1 de `sidebar-menus-pelo-plano`). */}
          {(canUseAiSquad || entraNoStudio) && (
          <SidebarGroup>
            {/* O rótulo do grupo é a tool: só aparece com ela ligada. Sem ela
                só o Squad Studio fica, e um cabeçalho "AI Squads" sobre ele
                sozinho rotularia errado o que sobrou. */}
            {canUseAiSquad && <SidebarGroupLabel>{GLOSSARY.AI_SQUADS}</SidebarGroupLabel>}
            <SidebarMenu>
              {canUseAiSquad && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip="Minhas Squads"
                  isActive={onLibrary}
                  // Destino é a seção Squads, igual ao demo-febraban: a home
                  // da biblioteca (os cards de apresentação) saiu, e a rota-base
                  // /canvas/library só redireciona para cá.
                  onClick={() => handleNav(SQUADS_TAB.path)}
                >
                  <SQUADS_TAB.icon className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>Minhas Squads</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              )}
              {/* Squad Studio: a entrada de quem autora, entre a biblioteca e
                  Sessões. Vai ao estúdio SEM squad (a lista dos autorados,
                  desde 11/09): entrar pela sidebar não cria nada, e é lá que
                  se escolhe o squad ou se abre uma das bibliotecas. Sem a
                  capability o item nem renderiza; quem cola a URL cai no
                  StudioGuard. O clique RECARREGA a página (carga completa,
                  não `navigate`): o estúdio sempre abre do zero, sem estado
                  de uma visita anterior. */}
              {entraNoStudio && (
                <SidebarMenuItem>
                  <SidebarMenuButton
                    size="default"
                    tooltip={GLOSSARY.SQUAD_STUDIO}
                    isActive={onStudio}
                    onClick={() => window.location.assign(studioHome({ canManage: canManageSquad }))}
                  >
                    <PencilSparkles className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                    <span>{GLOSSARY.SQUAD_STUDIO}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              )}
              {canUseAiSquad && (
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip={SESSIONS_TAB.label}
                  isActive={onSessions}
                  onClick={() => handleNav(SESSIONS_TAB.path)}
                >
                  <SESSIONS_TAB.icon className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>{SESSIONS_TAB.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              )}
            </SidebarMenu>
          </SidebarGroup>
          )}

          {renderPersonasGroup()}

          {renderGestaoGroup()}
        </SidebarContent>

        {/* UserMenu só no estado expandido — colapsado fica vazio (avatar volta junto com o resto) */}
        <SidebarFooter>
          {!isCollapsed && (
            <div className="p-2">
              <UserMenu collapsed={false} />
            </div>
          )}
        </SidebarFooter>
      </Sidebar>

      <CreateWorkspaceModal
        open={createWorkspaceOpen}
        onOpenChange={setCreateWorkspaceOpen}
        onCreate={create}
      />

      {isMjvAdmin && (
        <CreateTenantModal
          open={createTenantOpen}
          onOpenChange={setCreateTenantOpen}
          onCreate={createTenant}
        />
      )}
    </>
  );
}
