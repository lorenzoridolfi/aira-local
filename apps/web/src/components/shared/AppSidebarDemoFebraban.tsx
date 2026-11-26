import { useNavigate, useLocation } from "react-router";
import { Users, PanelLeftClose, PanelLeftOpen, ClipboardPen, Plus } from "lucide-react";
import { LIBRARY_TABS } from "@/features/aira-squad/library/library-nav";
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
import { FlintLogo } from "@aira/ui/components/flint-logo";
import { UserMenu } from "@/components/shared/UserMenu";
import { GLOSSARY, GLOSSARY_PHRASES } from "@/lib/ui/glossary";
import { useCanUseFeature } from "@/providers/AuthProvider";

/**
 * AppSidebarDemoFebraban — navegação primária do perfil demo-febraban.
 *
 * Portada do aira-demo-febraban. O AppSidebar (navegação padrão da
 * plataforma) segue intocado: quem escolhe entre os dois é o AppLayout, pelo
 * `useIsDemoFebraban`.
 *
 * O que esta sidebar tem de diferente da padrão:
 *  - Sem Espaços/Clientes — só Novo chat, as seções da biblioteca e Personas
 *    Sintéticas.
 *  - Nav plana: a biblioteca entra como uma entrada só ("AI Squads"),
 *    com Sessões ao lado como destino próprio. O aside interno da biblioteca
 *    continua existindo dentro da página.
 *  - Botões maiores (h-10 via TOUCH_BUTTON_CLASS): o demo roda em hardware de
 *    totem, onde o alvo de toque padrão (h-8) é pequeno.
 *  - Minhas Personas e Pesquisas Quali navegam in-app para /personas e /quali
 *    — as mesmas telas da sidebar padrão (não existe versão Febraban delas) —
 *    e carregam os mesmos feature gates da AppSidebar (disabled + motivo no tooltip
 *    quando o admin revoga). Antes eram stubs de link externo sem URL, que só
 *    avisavam "Em breve".
 *
 * ⚠️ Divergência deliberada em relação à origem: o rodapé mantém o UserMenu.
 * O demo é um totem público sem login; aqui existe o AuthGuard, e sem o menu
 * o usuário não teria como sair da conta.
 *
 * ⚠️ As rotas vêm de LIBRARY_TABS, não de literais. A origem aponta para
 * `/canvas/squads/*`, que neste repo não é rota registrada — cairia no
 * catch-all do App.tsx e devolveria o usuário para "/" sem erro nenhum.
 */

// Alvo de toque: h-10 (40px, entre o h-8 default e o h-12 do size="lg", que
// ficou grande demais no totem) + ícones size-5 (o [&>svg] e o h-10 vencem a
// classe-base do SidebarMenuButton via tailwind-merge).
const TOUCH_BUTTON_CLASS = "h-10 px-3 [&>svg]:size-5";

// Fonte única de rota/ícone das duas seções da biblioteca que viram item de
// topo aqui. `activity` é o id histórico da seção "Sessões" (o segmento da URL
// é `sessions`) — ver library-nav.ts.
const SQUADS_TAB = LIBRARY_TABS.find((t) => t.id === "squads")!;
const SESSIONS_TAB = LIBRARY_TABS.find((t) => t.id === "activity")!;

interface AppSidebarDemoFebrabanProps {
  /** "icon" (default): colapsa para rail de ícones. "offcanvas": some por completo. */
  collapsible?: "icon" | "offcanvas";
}

export function AppSidebarDemoFebraban({
  collapsible = "icon",
}: AppSidebarDemoFebrabanProps = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { state, toggleSidebar, isMobile } = useSidebar();
  const isCollapsed = !isMobile && state === "collapsed";
  // Feature gates: mesmos do AppSidebar — revogada pelo admin, a entrada NÃO
  // é renderizada, e o `RequireFeature` fecha a rota junto (ver o comentário
  // longo no AppSidebar sobre o que mudou desde o `66ea6602`).
  // Uma tool só para a área inteira: os dois itens do grupo vivem ou somem juntos.
  const canUsePersonas = useCanUseFeature("personas_sinteticas");
  const canUseAiSquad = useCanUseFeature("ai_squad");

  const handleNav = (path: string) => {
    navigate(path);
    if (!isCollapsed) toggleSidebar();
  };

  // Nav híbrida: "AI Squads" cobre a biblioteca (Squads + Agentes +
  // criação), Sessões é seu próprio destino. Sessões é avaliada antes para não
  // deixar a biblioteca acender junto caso a rota vire subpath no futuro.
  const onSessions = location.pathname === SESSIONS_TAB.path;
  const onLibrary = !onSessions && location.pathname.startsWith("/canvas/library");
  // Match exato: /personas/briefing e /personas/selection são a jornada de
  // criação, não a listagem — acender "Minhas Personas" lá mentiria sobre onde
  // o usuário está. Mesma regra do isActive do AppSidebar.
  const onPersonas = location.pathname === "/personas";
  const onQuali = location.pathname === "/quali";

  // A área vazia do rail não reabre o painel, como no AppSidebar: só o "Abrir
  // painel" do cabeçalho (22/10).
  return (
    <Sidebar
      collapsible={collapsible}
      className={
        isCollapsed
          ? "border-transparent [&_[data-slot=sidebar-inner]]:bg-transparent"
          : ""
      }
    >
      <SidebarHeader className={isCollapsed ? "p-2" : "p-3"}>
        {isCollapsed ? (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton size="sm" tooltip="Abrir painel" onClick={toggleSidebar}>
                <span className="relative grid size-4 shrink-0 place-items-center">
                  <FlintLogo
                    variant="icon"
                    className="col-start-1 row-start-1 size-4 transition-opacity duration-150 group-hover/menu-item:opacity-0"
                  />
                  <PanelLeftOpen className="col-start-1 row-start-1 size-4 opacity-0 transition-opacity duration-150 group-hover/menu-item:opacity-100" />
                </span>
                <span>Abrir painel</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : (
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
        )}
      </SidebarHeader>

      {/* Colapsado mostra só o logo (rail); os botões voltam ao expandir. */}
      {!isCollapsed && (
        <SidebarContent>
          {/* Novo chat — volta pra home (inicia novo chat) */}
          <SidebarGroup className="py-0">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip="Novo chat"
                  className={TOUCH_BUTTON_CLASS}
                  onClick={() => handleNav("/")}
                >
                  <Plus className="transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>Novo chat</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>

          {/* Nav híbrida: a biblioteca (Squads + Agentes, no aside secundário do
              LibraryView) entra como uma entrada só; Sessões fica ao lado. As
              duas são a mesma tool, então o grupo inteiro sai quando revogada —
              um grupo vazio ainda ocupa o espaçamento na coluna. */}
          {canUseAiSquad && (
          <SidebarGroup className="py-0 -mt-1">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip={GLOSSARY.AI_SQUADS}
                  className={TOUCH_BUTTON_CLASS}
                  isActive={onLibrary}
                  onClick={() => handleNav(SQUADS_TAB.path)}
                >
                  <SQUADS_TAB.icon className="transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>{GLOSSARY.AI_SQUADS}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip={SESSIONS_TAB.label}
                  className={TOUCH_BUTTON_CLASS}
                  isActive={onSessions}
                  onClick={() => handleNav(SESSIONS_TAB.path)}
                >
                  <SESSIONS_TAB.icon className="transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>{SESSIONS_TAB.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          )}

          {/* Personas Sintéticas — navegação in-app para as telas da plataforma,
              gated pela mesma tool do AppSidebar. Revogada, o grupo sai
              inteiro: o rótulo sozinho anunciaria seção vazia. */}
          {canUsePersonas && (
          <SidebarGroup>
            <SidebarGroupLabel className="text-[10px]">Personas Sintéticas</SidebarGroupLabel>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip={GLOSSARY_PHRASES.MINHAS_PERSONAS}
                  className={TOUCH_BUTTON_CLASS}
                  isActive={onPersonas}
                  onClick={() => handleNav("/personas")}
                >
                  <Users className="transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>{GLOSSARY_PHRASES.MINHAS_PERSONAS}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuButton
                  size="default"
                  tooltip={GLOSSARY_PHRASES.PESQUISAS_QUALI}
                  className={TOUCH_BUTTON_CLASS}
                  isActive={onQuali}
                  onClick={() => handleNav("/quali")}
                >
                  <ClipboardPen className="transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                  <span>{GLOSSARY_PHRASES.PESQUISAS_QUALI}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroup>
          )}
        </SidebarContent>
      )}

      {/* Rodapé: menu da conta (ver nota no cabeçalho). */}
      <SidebarFooter>
        {!isCollapsed && (
          <div className="flex items-center justify-between gap-2 p-2">
            <UserMenu collapsed={false} />
          </div>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
