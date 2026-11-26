import { fireEvent, render as rtlRender, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SidebarProvider } from "@aira/ui/components/sidebar";
import { TooltipProvider } from "@aira/ui/components/tooltip";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { LIBRARY_TABS } from "@/features/aira-squad/library/library-nav";
import { AppSidebarDemoFebraban } from "./AppSidebarDemoFebraban";

// Estado controlável pelos testes (vi.hoisted: existe antes dos factories de vi.mock).
const ctrl = vi.hoisted(() => ({
  navigate: vi.fn(),
  pathname: "/",
  sidebarState: "expanded" as "expanded" | "collapsed",
  isMobile: false,
  toggleSidebar: vi.fn(),
  canPersonas: true,
  canAiSquad: true,
}));

vi.mock("react-router", () => ({
  useNavigate: () => ctrl.navigate,
  useLocation: () => ({ pathname: ctrl.pathname }),
}));

// `useCanUseFeature` real cai em `useAuth`/`useTenant`, que LANÇAM fora dos
// seus providers — e este teste não os monta (são boot + fetch). Mesmo motivo
// documentado em features/home/HomeView.test.tsx.
vi.mock("@/providers/AuthProvider", () => ({
  useCanUseFeature: (key: string) => {
    if (key === "personas_sinteticas") return ctrl.canPersonas;
    if (key === "ai_squad") return ctrl.canAiSquad;
    return true;
  },
}));

// O UserMenu real puxa AuthProvider/LanguageProvider/avatar — fora do escopo
// desta sidebar. O que importa aqui é que ele esteja montado no rodapé.
vi.mock("@/components/shared/UserMenu", () => ({
  UserMenu: () => <div data-testid="user-menu" />,
}));

vi.mock("@aira/ui/components/sidebar", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@aira/ui/components/sidebar")>();
  return {
    ...actual,
    useSidebar: () => ({
      state: ctrl.sidebarState,
      isMobile: ctrl.isMobile,
      toggleSidebar: ctrl.toggleSidebar,
    }),
  };
});

const SQUADS_PATH = LIBRARY_TABS.find((t) => t.id === "squads")!.path;
const SESSIONS_PATH = LIBRARY_TABS.find((t) => t.id === "activity")!.path;

/**
 * Monta com os providers REAIS do design system: só o `useSidebar` que o
 * componente consome é controlado (mock parcial acima). Os internos do
 * `Sidebar` continuam lendo o contexto real — daí o SidebarProvider — e o
 * `data-active` assertado abaixo é o do SidebarMenuButton de verdade, não o de
 * um mock que eu mesmo escrevi.
 */
function render(ui: React.ReactElement) {
  return rtlRender(
    <ThemeProvider>
      <TooltipProvider>
        <SidebarProvider open={ctrl.sidebarState === "expanded"} onOpenChange={() => {}}>
          {ui}
        </SidebarProvider>
      </TooltipProvider>
    </ThemeProvider>,
  );
}

beforeEach(() => {
  ctrl.navigate = vi.fn();
  ctrl.toggleSidebar = vi.fn();
  ctrl.pathname = "/";
  ctrl.sidebarState = "expanded";
  ctrl.isMobile = false;
  ctrl.canPersonas = true;
  ctrl.canAiSquad = true;
});

describe("AppSidebarDemoFebraban", () => {
  it("expandida renderiza Novo chat, AI Squads, Sessões, Minhas Personas e Pesquisas Quali", () => {
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /Novo chat/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /AI Squads/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sessões/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Minhas Personas/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pesquisas Quali/ })).toBeInTheDocument();
  });

  it("não renderiza Espaços nem Clientes", () => {
    render(<AppSidebarDemoFebraban />);

    expect(screen.queryByText(/Espaços/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Clientes/)).not.toBeInTheDocument();
  });

  it("o item de Squads navega para o path de LIBRARY_TABS['squads']", () => {
    render(<AppSidebarDemoFebraban />);

    screen.getByRole("button", { name: /AI Squads/ }).click();

    expect(ctrl.navigate).toHaveBeenCalledExactlyOnceWith(SQUADS_PATH);
  });

  it("o item de Sessões navega para o path de LIBRARY_TABS['activity']", () => {
    render(<AppSidebarDemoFebraban />);

    screen.getByRole("button", { name: /Sessões/ }).click();

    expect(ctrl.navigate).toHaveBeenCalledExactlyOnceWith(SESSIONS_PATH);
  });

  // Revogada a tool, as duas entradas da área (biblioteca e Sessões) somem — e o
  // SidebarGroup delas junto, senão sobra o espaçamento de um grupo vazio.
  it("com ai_squad revogado, Squads e Sessões somem da navegação", () => {
    ctrl.canAiSquad = false;
    render(<AppSidebarDemoFebraban />);

    expect(screen.queryByRole("button", { name: /AI Squads/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sessões/ })).not.toBeInTheDocument();
  });

  it("com ai_squad revogado, o grupo das duas não fica na árvore", () => {
    ctrl.canAiSquad = false;
    const { container } = render(<AppSidebarDemoFebraban />);

    // O grupo da área do squad é o único com `-mt-1`; sem ele, nenhum sobra.
    expect(container.querySelector('[data-slot="sidebar-group"].-mt-1')).toBeNull();
    // As demais entradas seguem intactas.
    expect(screen.getByRole("button", { name: /Minhas Personas/ })).toBeInTheDocument();
  });

  it("em /canvas/library/squads só o item de Squads fica ativo", () => {
    ctrl.pathname = SQUADS_PATH;
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /AI Squads/ })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("button", { name: /Sessões/ })).not.toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("em /canvas/library/sessions só o item de Sessões fica ativo", () => {
    ctrl.pathname = SESSIONS_PATH;
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /Sessões/ })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("button", { name: /AI Squads/ })).not.toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("o item de Personas navega para /personas", () => {
    render(<AppSidebarDemoFebraban />);

    screen.getByRole("button", { name: /Minhas Personas/ }).click();

    expect(ctrl.navigate).toHaveBeenCalledExactlyOnceWith("/personas");
  });

  it("o item de Quali navega para /quali", () => {
    render(<AppSidebarDemoFebraban />);

    screen.getByRole("button", { name: /Pesquisas Quali/ }).click();

    expect(ctrl.navigate).toHaveBeenCalledExactlyOnceWith("/quali");
  });

  it("em /personas só o item de Personas fica ativo", () => {
    ctrl.pathname = "/personas";
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /Minhas Personas/ })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("button", { name: /Pesquisas Quali/ })).not.toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("em /quali só o item de Quali fica ativo", () => {
    ctrl.pathname = "/quali";
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /Pesquisas Quali/ })).toHaveAttribute(
      "data-active",
      "true",
    );
    expect(screen.getByRole("button", { name: /Minhas Personas/ })).not.toHaveAttribute(
      "data-active",
      "true",
    );
  });

  // /personas/briefing é a jornada de criação, não a listagem — o match do item
  // é exato, então ele não pode acender lá.
  it("em /personas/briefing o item de Personas não fica ativo", () => {
    ctrl.pathname = "/personas/briefing";
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /Minhas Personas/ })).not.toHaveAttribute(
      "data-active",
      "true",
    );
  });

  it("com a tool ligada, os dois itens do grupo aparecem", () => {
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByRole("button", { name: /Minhas Personas/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Pesquisas Quali/ })).toBeInTheDocument();
    expect(screen.getByText("Personas Sintéticas")).toBeInTheDocument();
  });

  // Personas e Quali são UMA tool: não existe mais o estado "só um some".
  it("tool revogada → o grupo sai inteiro, rótulo incluído", () => {
    ctrl.canPersonas = false;
    render(<AppSidebarDemoFebraban />);

    expect(screen.queryByRole("button", { name: /Minhas Personas/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Pesquisas Quali/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Personas Sintéticas")).not.toBeInTheDocument();
  });

  it("colapsada esconde os grupos de navegação e mostra só o rail", () => {
    ctrl.sidebarState = "collapsed";
    render(<AppSidebarDemoFebraban />);

    expect(screen.queryByRole("button", { name: /Novo chat/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Minhas Personas/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Abrir painel/ })).toBeInTheDocument();
  });

  it("colapsada, o clique na área vazia do rail não abre o painel", () => {
    ctrl.sidebarState = "collapsed";
    const { container } = render(<AppSidebarDemoFebraban />);

    fireEvent.click(container.querySelector('[data-slot="sidebar-inner"]')!);

    expect(ctrl.toggleSidebar).not.toHaveBeenCalled();
  });

  it("navegar com a sidebar expandida a fecha", () => {
    render(<AppSidebarDemoFebraban />);

    screen.getByRole("button", { name: /Novo chat/ }).click();

    expect(ctrl.navigate).toHaveBeenCalledExactlyOnceWith("/");
    expect(ctrl.toggleSidebar).toHaveBeenCalledOnce();
  });

  it("o rodapé traz o UserMenu (o Plataform exige login)", () => {
    render(<AppSidebarDemoFebraban />);

    expect(screen.getByTestId("user-menu")).toBeInTheDocument();
  });
});
