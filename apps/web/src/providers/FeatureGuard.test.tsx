import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router";
import { toast } from "sonner";
import { RequireFeature, RequireTenantTool } from "./FeatureGuard";
import * as Auth from "./AuthProvider";
import { AuthProvider } from "./AuthProvider";
import { TenantProvider } from "./TenantProvider";
import * as Tenant from "./TenantProvider";
import { AuthGuard } from "./AuthGuard";

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn() },
}));

function renderGuard(initial = "/canvas/library") {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path="/" element={<div>home</div>} />
        <Route element={<RequireFeature feature="ai_squad" message="AI Squads desativados pelo admin" />}>
          <Route path="/canvas/library" element={<div>biblioteca do squad</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.restoreAllMocks());

describe("RequireFeature", () => {
  it("flag ligada → renderiza a rota", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(true);
    renderGuard();
    expect(screen.getByText("biblioteca do squad")).toBeInTheDocument();
  });

  it("flag ligada → não avisa nada", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(true);
    renderGuard();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("flag desligada → redireciona para a raiz", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(false);
    renderGuard();
    expect(screen.queryByText("biblioteca do squad")).not.toBeInTheDocument();
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  // Redirect mudo deixa o usuário sem saber por que a tela sumiu — o
  // RequirePhase já resolve assim, e aqui é a mesma regra.
  it("flag desligada → avisa o motivo, uma vez só", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(false);
    renderGuard();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("AI Squads desativados pelo admin");
  });

  it("respeita o redirectTo quando informado", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(false);
    render(
      <MemoryRouter initialEntries={["/quali/forms"]}>
        <Routes>
          <Route path="/quali" element={<div>home da quali</div>} />
          <Route element={<RequireFeature feature="personas_sinteticas" redirectTo="/quali" message="off" />}>
            <Route path="/quali/forms" element={<div>formulários</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("home da quali")).toBeInTheDocument();
  });
});

/* PRO-01/PRO-02 de `personas-somente-leitura-tool-do-usuario` e D-4 de
   `ferramentas-so-no-tenant`: a área abre pela tool do TENANT; a tool do usuário
   (`useCanUseFeature`) nem é consultada. */
describe("RequireTenantTool", () => {
  function renderTenantGuard({
    noTenant,
    isMJV = false,
    currentTenantId = "t-1",
  }: {
    noTenant: boolean;
    isMJV?: boolean;
    currentTenantId?: string | null;
  }) {
    vi.spyOn(Auth, "useTenantTool").mockReturnValue(noTenant);
    vi.spyOn(Auth, "useIsMJV").mockReturnValue(isMJV);
    vi.spyOn(Tenant, "useTenant").mockReturnValue({ currentTenantId } as ReturnType<typeof Tenant.useTenant>);
    return render(
      <MemoryRouter initialEntries={["/personas"]}>
        <Routes>
          <Route path="/" element={<div>home</div>} />
          <Route element={<RequireTenantTool tool="personas_sinteticas" message="Personas off" />}>
            <Route path="/personas" element={<div>área de personas</div>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
  }

  it("libera com o tenant true mesmo com a flag do usuário false", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(false);
    renderTenantGuard({ noTenant: true });
    expect(screen.getByText("área de personas")).toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("barra com o tenant desligado, com o aviso", () => {
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(true);
    renderTenantGuard({ noTenant: false });
    expect(screen.getByText("home")).toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledExactlyOnceWith("Personas off");
  });

  it("RequireTenantTool deixa mjv sem cliente entrar", () => {
    renderTenantGuard({ noTenant: false, isMJV: true, currentTenantId: null });
    expect(screen.getByText("área de personas")).toBeInTheDocument();
  });

  it("mjv com cliente segue o tenant do cliente", () => {
    renderTenantGuard({ noTenant: false, isMJV: true, currentTenantId: "t-1" });
    expect(screen.getByText("home")).toBeInTheDocument();
  });

  it("customer sem cliente em contexto não ganha o escape do mjv", () => {
    renderTenantGuard({ noTenant: false, isMJV: false, currentTenantId: null });
    expect(screen.getByText("home")).toBeInTheDocument();
  });
});

// O guard chama `useCanUseFeature`, que chama `useTenant` — e o `useTenant`
// LANÇA fora do provider. Sem este caso, um spy no hook esconderia isso.
describe("RequireFeature — dentro da árvore real de providers", () => {
  it("monta sob AuthProvider + TenantProvider sem lançar", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      headers: new Headers(),
      json: () => Promise.resolve({}),
    } as unknown as Response);

    render(
      <AuthProvider>
        <TenantProvider>
          <MemoryRouter initialEntries={["/canvas/library"]}>
            <Routes>
              <Route path="/" element={<div>home</div>} />
              <Route element={<RequireFeature feature="ai_squad" message="off" />}>
                <Route path="/canvas/library" element={<div>biblioteca do squad</div>} />
              </Route>
            </Routes>
          </MemoryRouter>
        </TenantProvider>
      </AuthProvider>,
    );

    // Deslogado, `useCanUseFeature` devolve false: o guard barra em vez de quebrar.
    await waitFor(() => expect(screen.getByText("home")).toBeInTheDocument());
  });
});

/* `useCanUseFeature` devolve false enquanto `user` é null — inclusive durante o
   refresh de boot. Se o guard montasse aí, um F5 em /canvas/library jogaria para
   a home com um toast, mesmo para quem TEM a tool.

   Quem impede isso é a ordem no App.tsx: todo RequireFeature vive dentro do
   AuthGuard, que segura o render enquanto `isLoading`. Este teste fixa essa
   invariante — ela quebra em silêncio se alguém tirar o guard de lá. */
describe("RequireFeature — sob o AuthGuard, não redireciona durante o boot", () => {
  function renderSobAuthGuard() {
    return render(
      <MemoryRouter initialEntries={["/canvas/library"]}>
        <Routes>
          <Route path="/" element={<div>home</div>} />
          <Route element={<AuthGuard />}>
            <Route element={<RequireFeature feature="ai_squad" message="off" />}>
              <Route path="/canvas/library" element={<div>biblioteca do squad</div>} />
            </Route>
          </Route>
        </Routes>
      </MemoryRouter>,
    );
  }

  it("sessão ainda carregando → spinner, sem redirect e sem aviso", () => {
    vi.spyOn(Auth, "useAuth").mockReturnValue({
      isLoading: true,
      isAuthenticated: false,
      user: null,
    } as ReturnType<typeof Auth.useAuth>);
    const canUse = vi.spyOn(Auth, "useCanUseFeature");

    renderSobAuthGuard();

    expect(screen.getByText("Carregando sessão")).toBeInTheDocument();
    expect(screen.queryByText("home")).not.toBeInTheDocument();
    expect(toast.error).not.toHaveBeenCalled();
    // O guard de tool nem chega a ser consultado.
    expect(canUse).not.toHaveBeenCalled();
  });

  it("sessão resolvida e tool liberada → a rota abre", () => {
    vi.spyOn(Auth, "useAuth").mockReturnValue({
      isLoading: false,
      isAuthenticated: true,
      user: { appRole: "customer-member" },
    } as ReturnType<typeof Auth.useAuth>);
    vi.spyOn(Auth, "useCanUseFeature").mockReturnValue(true);

    renderSobAuthGuard();

    expect(screen.getByText("biblioteca do squad")).toBeInTheDocument();
  });
});
