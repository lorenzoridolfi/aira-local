import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type { ProjectPhase, ReviewState } from "@/providers/ReviewContext";
import { AppLayout, fluxoDaRota } from "./AppLayout";

/**
 * Estado controlável pelos testes. `vi.hoisted` garante que exista antes dos
 * factories de `vi.mock` rodarem.
 */
const ctrl = vi.hoisted(() => ({
  pathname: "/",
  navigate: vi.fn(),
  isMJV: false,
  currentTenantId: null as string | null,
  isMobile: false,
  sidebarState: "collapsed" as "collapsed" | "expanded",
  toggleSidebar: vi.fn(),
  setOpen: vi.fn(),
  setReview: vi.fn(),
  review: null as unknown,
  isDemoFebraban: false,
  isProcessing: false,
  processingProgress: 0,
  processingKind: null as unknown,
  processingMeta: {} as Record<string, unknown>,
}));

vi.mock("react-router", () => ({
  useNavigate: () => ctrl.navigate,
  useLocation: () => ({ pathname: ctrl.pathname }),
  Outlet: () => <div data-testid="outlet" />,
}));

// ReviewContext parcial: `getReachablePhases` continua o real (é justamente a
// regra de liberação progressiva que os testes exercitam); só `useReview` é
// controlado, evitando montar o provider e seus timers.
vi.mock("@/providers/ReviewContext", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/providers/ReviewContext")>();
  return {
    ...actual,
    useReview: () => ({
      review: ctrl.review,
      setReview: ctrl.setReview,
      isProcessing: ctrl.isProcessing,
      processingProgress: ctrl.processingProgress,
      processingKind: ctrl.processingKind,
      processingMeta: ctrl.processingMeta,
    }),
  };
});

vi.mock("@/providers/AuthProvider", () => ({
  useIsMJV: () => ctrl.isMJV,
}));

vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: ctrl.currentTenantId }),
}));

vi.mock("@aira/ui/components/sidebar", () => ({
  SidebarInset: ({ children }: { children?: ReactNode }) => <>{children}</>,
  useSidebar: () => ({
    isMobile: ctrl.isMobile,
    state: ctrl.sidebarState,
    toggleSidebar: ctrl.toggleSidebar,
    setOpen: ctrl.setOpen,
  }),
}));

// Perfil demo-febraban DESLIGADO por padrão: os asserts pré-existentes falam
// do AppSidebar e precisam continuar valendo para o perfil comum.
vi.mock("@/providers/demo-profile", () => ({
  useIsDemoFebraban: () => ctrl.isDemoFebraban,
}));

vi.mock("@/components/shared/AppSidebar", () => ({
  AppSidebar: ({ collapsible }: { collapsible?: string }) => (
    <div data-testid="app-sidebar" data-collapsible={collapsible} />
  ),
}));

vi.mock("@/components/shared/AppSidebarDemoFebraban", () => ({
  AppSidebarDemoFebraban: ({ collapsible }: { collapsible?: string }) => (
    <div data-testid="app-sidebar-demo-febraban" data-collapsible={collapsible} />
  ),
}));

vi.mock("@/components/shared/TenantSwitcher", () => ({
  TenantSwitcher: () => <div data-testid="tenant-switcher" />,
}));

function makeReview(overrides: Partial<ReviewState> = {}): ReviewState {
  return {
    descricao: "",
    objetivos: "",
    participantes: 0,
    groups: [],
    phase: "attributes",
    ...overrides,
  };
}

function setup(options: {
  pathname: string;
  phase?: ProjectPhase;
  review?: ReviewState | null;
}) {
  ctrl.pathname = options.pathname;
  ctrl.review =
    options.review === undefined
      ? makeReview({ phase: options.phase ?? "attributes" })
      : options.review;
  return render(<AppLayout />);
}

beforeEach(() => {
  ctrl.pathname = "/";
  ctrl.navigate = vi.fn();
  ctrl.setOpen = vi.fn();
  ctrl.setReview = vi.fn();
  ctrl.toggleSidebar = vi.fn();
  ctrl.isMJV = false;
  ctrl.currentTenantId = null;
  ctrl.isMobile = false;
  ctrl.sidebarState = "collapsed";
  ctrl.isDemoFebraban = false;
  ctrl.review = null;
  ctrl.isProcessing = false;
  ctrl.processingProgress = 0;
  ctrl.processingKind = null;
  ctrl.processingMeta = {};
});

describe("AppLayout — header e tabgroups", () => {
  it("não renderiza tabs fora dos fluxos de personas/quali", () => {
    setup({ pathname: "/" });
    expect(screen.queryByRole("tab")).toBeNull();
    expect(screen.getByTestId("outlet")).toBeInTheDocument();
  });

  it("renderiza as tabs de criação em /personas/briefing", () => {
    setup({ pathname: "/personas/briefing", phase: "personas" });
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Briefing", "Personas"]);
    expect(screen.getByRole("tab", { name: "Briefing" })).toHaveAttribute(
      "data-state",
      "active",
    );
  });

  it("renderiza as 3 tabs de pesquisa em /quali/forms", () => {
    setup({ pathname: "/quali/forms", phase: "interviews" });
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent);
    expect(tabs).toEqual(["Setup", "Questionário", "Resultado"]);
    expect(screen.getByRole("tab", { name: "Questionário" })).toHaveAttribute(
      "data-state",
      "active",
    );
  });

  it("reconhece a rota de resultado com id de entrevista (/quali/:id/research)", () => {
    setup({
      pathname: "/quali/e-42/research",
      review: makeReview({ phase: "interviews", entrevistaId: "e-42" }),
    });
    expect(screen.getByRole("tab", { name: "Resultado" })).toHaveAttribute(
      "data-state",
      "active",
    );
  });
});

describe("AppLayout — liberação progressiva das tabs (phase)", () => {
  it("phase 'attributes' libera só Briefing", () => {
    setup({ pathname: "/personas/briefing", phase: "attributes" });
    expect(screen.getByRole("tab", { name: "Briefing" })).toBeEnabled();
    expect(screen.getByRole("tab", { name: "Personas" })).toBeDisabled();
  });

  it("phase 'processing' não libera nada além de Briefing", () => {
    setup({ pathname: "/personas/briefing", phase: "processing" });
    expect(screen.getByRole("tab", { name: "Briefing" })).toBeEnabled();
    expect(screen.getByRole("tab", { name: "Personas" })).toBeDisabled();
  });

  it("phase 'audience' libera Setup e Questionário, mas não Resultado", () => {
    setup({ pathname: "/quali/forms", phase: "audience" });
    expect(screen.getByRole("tab", { name: "Setup" })).toBeEnabled();
    expect(screen.getByRole("tab", { name: "Questionário" })).toBeEnabled();
    expect(screen.getByRole("tab", { name: "Resultado" })).toBeDisabled();
  });

  it("phase 'interviews' libera todas as tabs de pesquisa", () => {
    setup({ pathname: "/quali/forms", phase: "interviews" });
    for (const name of ["Setup", "Questionário", "Resultado"]) {
      expect(screen.getByRole("tab", { name })).toBeEnabled();
    }
  });

  it("sem review nenhum, só Briefing fica alcançável", () => {
    setup({ pathname: "/personas/briefing", review: null });
    expect(screen.getByRole("tab", { name: "Briefing" })).toBeEnabled();
    expect(screen.getByRole("tab", { name: "Personas" })).toBeDisabled();
  });
});

// O Radix Tabs seleciona no `mousedown`, não no `click` — `fireEvent.click`
// sozinho não dispara `onValueChange`. Daí o userEvent nesta suíte.
describe("AppLayout — navegação por tab", () => {
  it("navega ao clicar numa tab alcançável", async () => {
    setup({ pathname: "/quali/forms", phase: "interviews" });
    await userEvent.click(screen.getByRole("tab", { name: "Setup" }));
    expect(ctrl.navigate).toHaveBeenCalledWith("/quali/setup");
  });

  it("Resultado sem entrevistaId aponta para /quali/research", async () => {
    setup({ pathname: "/quali/forms", phase: "interviews" });
    await userEvent.click(screen.getByRole("tab", { name: "Resultado" }));
    expect(ctrl.navigate).toHaveBeenCalledWith("/quali/research");
  });

  it("Resultado com entrevistaId aponta para /quali/:id/research", async () => {
    setup({
      pathname: "/quali/forms",
      review: makeReview({ phase: "interviews", entrevistaId: "e-42" }),
    });
    await userEvent.click(screen.getByRole("tab", { name: "Resultado" }));
    expect(ctrl.navigate).toHaveBeenCalledWith("/quali/e-42/research");
  });

  it("tab não alcançável não navega", async () => {
    setup({ pathname: "/personas/briefing", phase: "attributes" });
    await userEvent.click(screen.getByRole("tab", { name: "Personas" }), {
      // O trigger desabilitado tem pointer-events: none via CSS class; o
      // userEvent só enxerga estilo computado, então o check é dispensado
      // para provar que nem o handler do Radix nem o guard `reachable`
      // deixam a navegação passar.
      pointerEventsCheck: 0,
    });
    expect(ctrl.navigate).not.toHaveBeenCalled();
  });
});

describe("AppLayout — nome do projeto", () => {
  it("mostra 'Sem título' quando o nome está vazio", () => {
    setup({
      pathname: "/personas/briefing",
      review: makeReview({ name: "   " }),
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Sem título",
    );
  });

  it("salva o novo nome ao pressionar Enter", () => {
    setup({
      pathname: "/personas/briefing",
      review: makeReview({ name: "Antigo" }),
    });
    fireEvent.click(screen.getByRole("heading", { level: 1 }));
    const input = screen.getByDisplayValue("Antigo");
    fireEvent.change(input, { target: { value: "  Novo nome  " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ctrl.setReview).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Novo nome" }),
    );
  });

  it("não salva nome em branco (descarta o rascunho)", () => {
    setup({
      pathname: "/personas/briefing",
      review: makeReview({ name: "Antigo" }),
    });
    fireEvent.click(screen.getByRole("heading", { level: 1 }));
    const input = screen.getByDisplayValue("Antigo");
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(ctrl.setReview).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Antigo",
    );
  });

  it("Escape cancela a edição sem salvar", () => {
    setup({
      pathname: "/personas/briefing",
      review: makeReview({ name: "Antigo" }),
    });
    fireEvent.click(screen.getByRole("heading", { level: 1 }));
    const input = screen.getByDisplayValue("Antigo");
    fireEvent.change(input, { target: { value: "Descartado" } });
    fireEvent.keyDown(input, { key: "Escape" });
    expect(ctrl.setReview).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Antigo",
    );
  });
});

describe("AppLayout — badge MJV (TenantSwitcher)", () => {
  const visible = (pathname: string) => {
    ctrl.isMJV = true;
    ctrl.currentTenantId = "t-1";
    setup({ pathname, review: null });
    return screen.queryByTestId("tenant-switcher") !== null;
  };

  it("aparece numa rota neutra quando MJV está atuando num cliente", () => {
    expect(visible("/workspaces")).toBe(true);
  });

  it.each([
    ["/settings"],
    ["/settings/users"],
    ["/workspaces/w-1"],
    ["/personas"],
    ["/personas/selection"],
    ["/quali"],
    ["/quali/setup"],
  ])("some em %s", (pathname) => {
    expect(visible(pathname)).toBe(false);
  });

  it("some quando não há tenant selecionado", () => {
    ctrl.isMJV = true;
    ctrl.currentTenantId = null;
    setup({ pathname: "/workspaces", review: null });
    expect(screen.queryByTestId("tenant-switcher")).toBeNull();
  });

  // 22/10: com a sidebar aberta o card de cliente dela já diz o nome.
  it("some com a sidebar aberta no desktop", () => {
    ctrl.sidebarState = "expanded";
    expect(visible("/workspaces")).toBe(false);
  });

  it("no mobile aparece mesmo com o estado da sidebar aberto", () => {
    ctrl.isMobile = true;
    ctrl.sidebarState = "expanded";
    expect(visible("/workspaces")).toBe(true);
  });

  it("some para usuário não-MJV", () => {
    ctrl.isMJV = false;
    ctrl.currentTenantId = "t-1";
    setup({ pathname: "/workspaces", review: null });
    expect(screen.queryByTestId("tenant-switcher")).toBeNull();
  });
});

describe("AppLayout — sidebar e mini-header mobile", () => {
  it("colapsa o sidebar em offcanvas no hub de squads (/canvas)", () => {
    setup({ pathname: "/canvas", review: null });
    expect(screen.getByTestId("app-sidebar")).toHaveAttribute(
      "data-collapsible",
      "offcanvas",
    );
  });

  it("usa collapsible 'icon' fora do hub", () => {
    setup({ pathname: "/canvas/library", review: null });
    expect(screen.getByTestId("app-sidebar")).toHaveAttribute(
      "data-collapsible",
      "icon",
    );
  });

  it("mostra o mini-header mobile quando não há tabs", () => {
    ctrl.isMobile = true;
    setup({ pathname: "/", review: null });
    const btn = screen.getByRole("button", {
      name: "Abrir menu de navegação",
    });
    fireEvent.click(btn);
    expect(ctrl.toggleSidebar).toHaveBeenCalled();
  });

  it("oculta o mini-header mobile na triagem do canvas", () => {
    ctrl.isMobile = true;
    setup({ pathname: "/canvas/triage", review: null });
    expect(
      screen.queryByRole("button", { name: "Abrir menu de navegação" }),
    ).toBeNull();
  });

  it("no desktop não há botão de menu", () => {
    ctrl.isMobile = false;
    setup({ pathname: "/", review: null });
    expect(
      screen.queryByRole("button", { name: "Abrir menu de navegação" }),
    ).toBeNull();
  });
});

describe("AppLayout — banner de processamento", () => {
  it("mostra progresso e o step do fluxo de personas", () => {
    ctrl.isProcessing = true;
    ctrl.processingProgress = 42;
    ctrl.processingKind = "personas";
    ctrl.processingMeta = { totalPersonas: 3, totalEtapas: 10, etapaGlobalAtual: 4 };
    setup({ pathname: "/personas/briefing", phase: "attributes" });
    expect(screen.getByText("42%")).toBeInTheDocument();
    expect(screen.getByText("Mapeando personalidades…")).toBeInTheDocument();
    expect(
      screen.getByText(/Gerando 3 personas — 4\/10 etapas/),
    ).toBeInTheDocument();
  });

  it("prefere o label da sub-etapa quando o backend envia um", () => {
    ctrl.isProcessing = true;
    ctrl.processingProgress = 10;
    ctrl.processingKind = "research";
    ctrl.processingMeta = { subEtapaLabel: "Lendo o briefing…" };
    setup({ pathname: "/quali/setup", phase: "audience" });
    expect(screen.getByText("Lendo o briefing…")).toBeInTheDocument();
  });

  it("cai no texto genérico quando não há fluxo declarado", () => {
    ctrl.isProcessing = true;
    ctrl.processingProgress = 0;
    ctrl.processingKind = null;
    setup({ pathname: "/quali/setup", phase: "audience" });
    expect(screen.getByText("Processando…")).toBeInTheDocument();
  });
});

describe("AppLayout — escolha da sidebar por perfil", () => {
  it("perfil desligado monta o AppSidebar", () => {
    setup({ pathname: "/" });
    expect(screen.getByTestId("app-sidebar")).toBeInTheDocument();
    expect(screen.queryByTestId("app-sidebar-demo-febraban")).not.toBeInTheDocument();
  });

  it("perfil ligado monta o AppSidebarDemoFebraban no lugar do padrão", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toBeInTheDocument();
    expect(screen.queryByTestId("app-sidebar")).not.toBeInTheDocument();
  });

  it("em /canvas o perfil ligado recebe collapsible='offcanvas'", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/canvas" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toHaveAttribute(
      "data-collapsible",
      "offcanvas",
    );
  });

  it("na sessão do canvas (/canvas/<id>/<aba>) também é 'offcanvas' — some por inteiro", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/canvas/abc123/entregavel" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toHaveAttribute(
      "data-collapsible",
      "offcanvas",
    );
  });

  it("a biblioteca (/canvas/library) segue com o rail de ícones", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/canvas/library" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toHaveAttribute(
      "data-collapsible",
      "icon",
    );
  });

  it("a edição do Estúdio mora sob /canvas/library mas é 'offcanvas' (um logo só)", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/canvas/library/squads/comite-de-crise/edit" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toHaveAttribute(
      "data-collapsible",
      "offcanvas",
    );
  });

  /* "offcanvas" diz COMO o painel some quando fechado; não o fecha. O estado de
     aberto é global e vinha da prateleira, que fica aberta — então a edição
     abria com o painel por cima. */
  it("a edição do Estúdio entra com o AppSidebar FECHADO", () => {
    setup({ pathname: "/canvas/library/squads/comite-de-crise/edit" });
    expect(ctrl.setOpen).toHaveBeenCalledWith(false);
  });
});

/* Todo fluxo entra com o painel fechado, e só a entrada fecha: o painel que a
   pessoa abriu dentro do fluxo fica aberto enquanto ela anda nele. */
describe("AppLayout — o painel fecha ao entrar num fluxo", () => {
  function navegaPara(rerender: (ui: ReactNode) => void, pathname: string) {
    ctrl.pathname = pathname;
    rerender(<AppLayout />);
  }

  it.each([
    "/",
    "/personas",
    "/quali/setup",
    "/workspaces",
    "/settings",
    "/canvas/library/squads",
    "/canvas/studio/squads",
    "/canvas/triage",
  ])("entra em %s com o painel fechado", (pathname) => {
    setup({ pathname, review: null });
    expect(ctrl.setOpen).toHaveBeenCalledWith(false);
  });

  it("trocar de fluxo fecha de novo", () => {
    const { rerender } = setup({ pathname: "/personas", review: null });
    ctrl.setOpen.mockClear();
    navegaPara(rerender, "/canvas/library/squads");
    expect(ctrl.setOpen).toHaveBeenCalledWith(false);
    ctrl.setOpen.mockClear();
    navegaPara(rerender, "/canvas/studio/squads");
    expect(ctrl.setOpen).toHaveBeenCalledWith(false);
  });

  it.each([
    ["/quali/setup", "/quali/forms"],
    ["/canvas/library/squads", "/canvas/library/agents"],
    ["/canvas/triage", "/canvas/abc123/entregavel"],
    ["/canvas/abc123/arquivos", "/canvas/abc123/entregavel"],
    ["/workspaces", "/workspaces/esp-1"],
  ])("de %s para %s é o mesmo fluxo, e o painel fica como está", (de, para) => {
    const { rerender } = setup({ pathname: de, review: null });
    ctrl.setOpen.mockClear();
    navegaPara(rerender, para);
    expect(ctrl.setOpen).not.toHaveBeenCalled();
  });
});

describe("fluxoDaRota", () => {
  it.each([
    ["/", "/"],
    ["/personas/briefing", "/personas"],
    ["/quali/abc/research", "/quali"],
    ["/canvas", "/canvas"],
    ["/canvas/triage", "/canvas"],
    ["/canvas/library", "/canvas/library"],
    ["/canvas/library/sessions", "/canvas/library"],
    ["/canvas/studio/squads/x/agents", "/canvas/studio"],
    ["/canvas/library/agents/x/edit", "/canvas/library/agents/x/edit"],
  ])("%s → %s", (pathname, fluxo) => {
    expect(fluxoDaRota(pathname)).toBe(fluxo);
  });
});

describe("AppLayout — perfil demo e a prateleira", () => {

  it("a prateleira de squads, essa sim, segue com o rail", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/canvas/library/squads" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toHaveAttribute(
      "data-collapsible",
      "icon",
    );
  });

  it("fora do hub o perfil ligado recebe collapsible='icon' — mesma regra do padrão", () => {
    ctrl.isDemoFebraban = true;
    setup({ pathname: "/quali/setup", phase: "audience" });
    expect(screen.getByTestId("app-sidebar-demo-febraban")).toHaveAttribute(
      "data-collapsible",
      "icon",
    );
  });
});
