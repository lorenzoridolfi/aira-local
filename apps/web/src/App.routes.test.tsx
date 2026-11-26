/**
 * Guarda de rota das tools revogáveis — exercitando a ÁRVORE REAL do App.tsx.
 *
 * O `BrowserRouter` é trocado por `MemoryRouter` no mock do react-router para que
 * a rota inicial seja injetável. Um clone da árvore aqui dentro envelheceria em
 * silêncio: só o App.tsx de verdade prova que os guards estão onde se pensa.
 *
 * As views são stubs — o que está sob teste é o roteamento, não as telas.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import type { ReactNode } from "react";

const ctrl = vi.hoisted(() => ({
  entrada: "/",
  flags: {} as Record<string, boolean>,
  // Tools do TENANT em contexto (`useTenantTool`); a chave ausente = true.
  tenant: {} as Record<string, boolean>,
  // Fase do wizard no ReviewContext; null = nenhuma pesquisa em andamento.
  fase: null as string | null,
  // Role do usuário logado: só o RequireSettingsAccess olha para ela aqui.
  role: "customer-member",
  logout: vi.fn(),
}));

vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return {
    ...actual,
    BrowserRouter: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[ctrl.entrada]}>{children}</MemoryRouter>
    ),
  };
});

// Autenticação e tenant fora do caminho: o que está sob teste é o guard de tool.
vi.mock("./providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./providers/AuthProvider")>();
  return {
    ...actual,
    AuthProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    useAuth: () => ({
      user: { appRole: ctrl.role },
      isAuthenticated: true,
      isLoading: false,
      logout: ctrl.logout,
    }),
    useIsMJV: () => false,
    useIsMjvAdmin: () => false,
    useIsMjvMember: () => false,
    useIsCustomerAdmin: () => false,
    useCanUseFeature: (key: string) => ctrl.flags[key] ?? true,
    useTenantTool: (key: string) => ctrl.tenant[key] ?? true,
  };
});
vi.mock("./providers/AuthGuard", async () => {
  const { Outlet } = await vi.importActual<typeof import("react-router")>("react-router");
  return { AuthGuard: () => <Outlet /> };
});
vi.mock("./layouts/AppLayout", async () => {
  const { Outlet } = await vi.importActual<typeof import("react-router")>("react-router");
  return { AppLayout: () => <Outlet /> };
});
// O TenantProvider real chama `useAuth` e não sobrevive sem o provider de
// verdade — aqui ele é só passagem; quem está sob teste é o guard de tool.
vi.mock("./providers/TenantProvider", () => ({
  TenantProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useTenant: () => ({ currentTenantId: "t1", setCurrentTenant: vi.fn() }),
  useTenantScope: () => ({ deferred: false, customerHeaders: undefined, scopeKey: "t1" }),
}));
vi.mock("./providers/TenantsProvider", () => ({
  TenantsProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
  useTenants: () => ({ tenants: [], create: vi.fn() }),
}));
// O RequirePhase lê a fase do ReviewContext; aqui ela vem do `ctrl.fase`.
vi.mock("./providers/ReviewContext", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./providers/ReviewContext")>();
  return {
    ...actual,
    ReviewProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    useReview: () => ({ review: ctrl.fase ? { phase: ctrl.fase } : null }),
  };
});
vi.mock("./providers/PlansProvider", () => ({
  PlansProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("./providers/PersonaGruposProvider", async () => {
  const { Outlet } = await vi.importActual<typeof import("react-router")>("react-router");
  return { PersonaGruposRouteProvider: () => <Outlet /> };
});
vi.mock("./features/aira-squad/lib/use-squad-catalog", () => ({
  SquadCatalogProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// Stubs das telas de destino.
const stub = (texto: string) => ({ default: () => <div>{texto}</div> });
vi.mock("./features/home/HomeView", () => ({ HomeView: () => <div>home</div> }));
vi.mock("./features/synthetic-users/components/HomePersonasView", () => ({ HomePersonasView: () => <div>tela de personas</div> }));
vi.mock("./features/synthetic-users/components/HomeQualiView", () => ({ HomeQualiView: () => <div>tela de quali</div> }));
vi.mock("./features/review/ReviewView", () => ({ ReviewView: () => <div>briefing</div> }));
vi.mock("./features/workspaces", () => ({
  WorkspacesView: () => <div>tela de espaços</div>,
  WorkspaceView: () => <div>espaço</div>,
}));
vi.mock("./features/workspaces/components/WorkspaceChat", () => ({ WorkspaceChat: () => <div>chat do espaço</div> }));
vi.mock("./features/forms/QualiFormsView", () => ({ QualiFormsView: () => <div>formulários</div> }));
vi.mock("./features/quali-research/QualiResearchView", () => ({ QualiResearchView: () => <div>setup da quali</div> }));
vi.mock("./features/chat/ChatView", () => ({ ChatView: () => <div>chat</div> }));
vi.mock("./features/auth/LoginView", () => ({ LoginView: () => <div>login</div> }));
vi.mock("./features/auth/ForgotPasswordView", () => ({ ForgotPasswordView: () => <div>esqueci</div> }));
vi.mock("./features/auth/AcceptInviteView", () => ({ AcceptInviteView: () => <div>convite</div> }));
vi.mock("./features/aira-squad/CanvasView", () => ({ CanvasView: () => <div>canvas</div> }));
vi.mock("./features/aira-squad/LegacySessionRedirect", () => ({ LegacySessionRedirect: () => <div>redirect legacy</div> }));
vi.mock("./features/aira-squad/LibraryView", () => ({ LibraryView: () => <div>biblioteca do squad</div> }));
vi.mock("./features/aira-squad/TriageView", () => ({ TriageView: () => <div>triagem</div> }));
vi.mock("./features/users/UsersView", () => stub("seleção de personas"));
vi.mock("./features/research/ResearchView", () => ({ ResearchView: () => <div>pesquisa</div> }));
// O App importa `m.SettingsView` no lazy — o stub precisa do export nomeado.
vi.mock("./features/settings/SettingsView", () => ({ SettingsView: () => <div>configurações</div> }));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@aira/ui/components/sonner", () => ({ Toaster: () => null }));

import App from "./App";

async function abrir(
  rota: string,
  flags: Record<string, boolean> = {},
  tenant: Record<string, boolean> = {},
) {
  ctrl.entrada = rota;
  ctrl.flags = flags;
  ctrl.tenant = tenant;
  render(<App />);
}

beforeEach(() => {
  ctrl.entrada = "/";
  ctrl.flags = {};
  ctrl.tenant = {};
  ctrl.fase = null;
  ctrl.role = "customer-member";
  vi.clearAllMocks();
});

describe("App — rota aberta quando a tool está ligada", () => {
  it.each([
    ["/personas", "tela de personas"],
    ["/quali", "tela de quali"],
    ["/workspaces", "tela de espaços"],
    ["/canvas/library", "biblioteca do squad"],
  ])("%s renderiza", async (rota, texto) => {
    await abrir(rota);
    await waitFor(() => expect(screen.getByText(texto)).toBeInTheDocument());
  });
});

// Espaços abre pela tool `workspaces` do TENANT e AI Squads pela `ai_squad`, o
// mesmo critério do sidebar (spec `ferramentas-so-no-tenant`, D-4 e emenda da
// D-6). A flag do usuário não entra.
describe("App — Espaços pela tool `workspaces` do tenant", () => {
  const rotas = [
    ["/workspaces", "tela de espaços"],
    ["/workspaces/abc", "espaço"],
  ] as const;

  it.each(rotas)(
    "barram com workspaces do tenant false mesmo com a flag do usuário true (%s)",
    async (rota, texto) => {
      await abrir(rota, { ai_squad: true, workspaces: true }, { workspaces: false, ai_squad: true });
      await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
      expect(screen.queryByText(texto)).not.toBeInTheDocument();
    },
  );

  it.each(rotas)("abrem com o tenant true e o usuário false (%s)", async (rota, texto) => {
    await abrir(rota, { ai_squad: false, workspaces: false }, { workspaces: true });
    await waitFor(() => expect(screen.getByText(texto)).toBeInTheDocument());
  });

  // O caso do UAT Cliente Teste: Espaços ligada e AI Squads desligada.
  it("a tool `ai_squad` do tenant não fecha Espaços", async () => {
    await abrir("/workspaces", {}, { workspaces: true, ai_squad: false });
    await waitFor(() => expect(screen.getByText("tela de espaços")).toBeInTheDocument());
  });
});

describe("App — AI Squads pela tool `ai_squad` do tenant", () => {
  const rotas = [
    // "/squads" da spec: a lista de squads mora em /canvas/library/squads.
    ["/canvas/library/squads", "biblioteca do squad"],
    ["/canvas/library", "biblioteca do squad"],
    ["/canvas/triage", "triagem"],
  ] as const;

  it.each(rotas)(
    "/squads barra com ai_squad do tenant false mesmo com a flag do usuário true (%s)",
    async (rota, texto) => {
      await abrir(rota, { ai_squad: true, workspaces: true }, { ai_squad: false });
      await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
      expect(screen.queryByText(texto)).not.toBeInTheDocument();
    },
  );

  it.each(rotas)("abrem com o tenant true e o usuário false (%s)", async (rota, texto) => {
    await abrir(rota, { ai_squad: false, workspaces: false }, { ai_squad: true });
    await waitFor(() => expect(screen.getByText(texto)).toBeInTheDocument());
  });
});

// A área de Personas abre pelo TENANT; a tool do usuário só a deixa em modo
// leitura (spec `personas-somente-leitura-tool-do-usuario`, D-5 de
// `ferramentas-so-no-tenant`).
describe("App — Personas desligada no tenant", () => {
  it.each([
    ["/personas", "tela de personas"],
    ["/personas/briefing", "briefing"],
  ])("%s volta para a home mesmo com a flag do usuário true", async (rota, texto) => {
    await abrir(rota, { personas_sinteticas: true }, { personas_sinteticas: false });
    await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
    expect(screen.queryByText(texto)).not.toBeInTheDocument();
  });

  // A Quali anda sozinha: Personas desligada no tenant não a fecha, e o fluxo de
  // criar segue pelas flags do usuário (spec
  // `sidebar-pesquisa-independente-de-personas`, D-1/D-2).
  it.each([
    ["/quali", "tela de quali"],
    ["/quali/setup", "setup da quali"],
    ["/quali/e1/research", "pesquisa"],
  ])("%s abre com a Pesquisa do tenant ligada", async (rota, texto) => {
    await abrir(rota, { personas_sinteticas: true }, { personas_sinteticas: false, pesquisa_quali: true });
    await waitFor(() => expect(screen.getByText(texto)).toBeInTheDocument());
  });
});

describe("App — Pesquisa desligada no tenant", () => {
  it.each([
    ["/quali", "tela de quali"],
    ["/quali/setup", "setup da quali"],
    ["/quali/e1/research", "pesquisa"],
  ])("%s volta para a home mesmo com a flag do usuário true", async (rota, texto) => {
    await abrir(rota, { personas_sinteticas: true, pesquisa_quali: true }, { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
    expect(screen.queryByText(texto)).not.toBeInTheDocument();
  });

  it("/personas segue abrindo", async () => {
    await abrir("/personas", {}, { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("tela de personas")).toBeInTheDocument());
  });
});

describe("App — Personas ligada no tenant e a tool do usuário false (modo leitura)", () => {
  const leitura = { personas_sinteticas: false };

  // "/personas/new" da spec: o fluxo de criar Personas começa em /personas/briefing.
  it("/personas/new (/personas/briefing) com tenant true e usuário false redireciona para /personas", async () => {
    await abrir("/personas/briefing", leitura, { personas_sinteticas: true });
    await waitFor(() => expect(screen.getByText("tela de personas")).toBeInTheDocument());
    expect(screen.queryByText("briefing")).not.toBeInTheDocument();
  });

  it.each([
    ["/personas", "tela de personas"],
    ["/quali", "tela de quali"],
    ["/quali/e1/research", "pesquisa"],
  ])("%s abre", async (rota, texto) => {
    await abrir(rota, leitura);
    await waitFor(() => expect(screen.getByText(texto)).toBeInTheDocument());
  });

  it.each([
    ["/personas/briefing", "briefing"],
    ["/personas/selection", "seleção de personas"],
  ])("%s volta para /personas", async (rota, texto) => {
    await abrir(rota, leitura);
    await waitFor(() => expect(screen.getByText("tela de personas")).toBeInTheDocument());
    expect(screen.queryByText(texto)).not.toBeInTheDocument();
  });

  // A tool de Personas do usuário não fecha o fluxo da Quali: ele segue só a de
  // pesquisa (spec `quali-edicao-pela-tool-de-pesquisa`, QED-02).
  it.each([
    ["/quali/setup", "setup da quali"],
    ["/quali/research", "pesquisa"],
  ])("%s abre com a Pesquisa do usuário ligada", async (rota, texto) => {
    ctrl.fase = "interviews";
    await abrir(rota, leitura);
    await waitFor(() => expect(screen.getByText(texto)).toBeInTheDocument());
  });

  // PRO-21: o questionário abre só para ver (a tela esconde o que edita).
  it("/quali/forms abre com a pesquisa na fase de audiência", async () => {
    ctrl.fase = "audience";
    await abrir("/quali/forms", leitura);
    await waitFor(() => expect(screen.getByText("formulários")).toBeInTheDocument());
  });

  it("/quali/forms sem pesquisa em andamento cai no setup", async () => {
    await abrir("/quali/forms", leitura);
    await waitFor(() => expect(screen.getByText("setup da quali")).toBeInTheDocument());
    expect(screen.queryByText("formulários")).not.toBeInTheDocument();
  });

  it("/personas e /quali seguem abrindo em sequência", async () => {
    await abrir("/personas", leitura);
    await waitFor(() => expect(screen.getByText("tela de personas")).toBeInTheDocument());
    cleanup();
    await abrir("/quali", leitura);
    await waitFor(() => expect(screen.getByText("tela de quali")).toBeInTheDocument());
  });

  // O guard fica POR FORA do SquadCatalogProvider: sem a tool, nem o catálogo
  // chega a ser montado.
  it("uma tool revogada não derruba as outras", async () => {
    await abrir("/personas", { ai_squad: false, workspaces: false });
    await waitFor(() => expect(screen.getByText("tela de personas")).toBeInTheDocument());
  });
});

// A Quali desligada pelo mjv-admin não some: /quali fica de pé (com os botões
// desabilitados) e as pesquisas prontas abrem. Só o fluxo de criar fecha, e
// volta para /quali, não para a home.
describe("App — Pesquisa Quali desligada", () => {
  it("/quali segue abrindo", async () => {
    await abrir("/quali", { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("tela de quali")).toBeInTheDocument());
  });

  it("/quali/setup volta para /quali", async () => {
    await abrir("/quali/setup", { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("tela de quali")).toBeInTheDocument());
    expect(screen.queryByText("setup da quali")).not.toBeInTheDocument();
  });

  // PRO-19: o questionário abre sem a Quali, só para ver (sem "Iniciar pesquisa").
  it("/quali/forms abre com a pesquisa na fase de audiência", async () => {
    ctrl.fase = "audience";
    await abrir("/quali/forms", { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("formulários")).toBeInTheDocument());
  });

  it("/quali/research (passo seguinte) segue voltando para /quali", async () => {
    ctrl.fase = "interviews";
    await abrir("/quali/research", { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("tela de quali")).toBeInTheDocument());
    expect(screen.queryByText("pesquisa")).not.toBeInTheDocument();
  });

  it("uma pesquisa pronta segue abrindo", async () => {
    await abrir("/quali/e1/research", { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("pesquisa")).toBeInTheDocument());
  });

  it("não fecha Personas", async () => {
    await abrir("/personas", { pesquisa_quali: false });
    await waitFor(() => expect(screen.getByText("tela de personas")).toBeInTheDocument());
  });
});

// Os atalhos antigos redirecionam ANTES de o guard ver a rota — o guard tem de
// pegá-los no destino, não na origem.
describe("App — redirects legacy caem no guard", () => {
  it("/home-personas sem Personas no tenant acaba na home", async () => {
    await abrir("/home-personas", {}, { personas_sinteticas: false });
    await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
  });

  it("/home-quali com a tool ligada chega na quali", async () => {
    await abrir("/home-quali");
    await waitFor(() => expect(screen.getByText("tela de quali")).toBeInTheDocument());
  });
});

// As 10 rotas de settings estão sob o RequireSettingsAccess (SET-01). A matriz
// completa é de app-role.test.ts e RequireSettingsAccess.test.tsx; aqui o que se
// prova é que o guard está MONTADO na árvore real, em volta das rotas certas.
describe("App — /settings sob o RequireSettingsAccess", () => {
  it.each([
    ["mjv-admin", "/settings/tenant/t1"],
    ["mjv-admin", "/settings/email-templates/notifications/x/customer-admin"],
    ["customer-admin", "/settings?tab=overview"],
    ["mjv-member", "/settings?tab=profile"],
  ])("%s em %s abre as configurações", async (role, rota) => {
    ctrl.role = role;
    await abrir(rota);
    await waitFor(() => expect(screen.getByText("configurações")).toBeInTheDocument());
    expect(ctrl.logout).not.toHaveBeenCalled();
  });

  it.each([
    ["customer-member", "/settings?tab=profile"],
    ["customer-admin", "/settings"],
    ["customer-admin", "/settings/dashboard"],
    ["mjv-member", "/settings/tenant/t1"],
  ])("%s em %s desloga e cai no login", async (role, rota) => {
    ctrl.role = role;
    await abrir(rota);
    await waitFor(() => expect(screen.getByText("login")).toBeInTheDocument());
    expect(screen.queryByText("configurações")).not.toBeInTheDocument();
    expect(ctrl.logout).toHaveBeenCalledTimes(1);
  });
});
