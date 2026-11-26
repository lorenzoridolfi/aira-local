import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// --- Mocks de dependências externas ao componente ---------------------------
const navigateMock = vi.fn();
vi.mock("react-router", () => ({
  useNavigate: () => navigateMock,
  useLocation: () => ({ state: null }),
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({
  toast: toastMock,
}));

const quali = vi.hoisted(() => ({ ligada: true, personas: true }));
// Papel do usuário: os hooks de papel derivam dele, como no AuthProvider real.
const papel = vi.hoisted(() => ({ appRole: "customer-member" as string }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token", user: { appRole: papel.appRole } }),
  useIsMjvAdmin: () => papel.appRole === "mjv-admin",
  useIsMJV: () => papel.appRole.startsWith("mjv-"),
  useCanUseFeature: (key: string) => {
    if (key === "pesquisa_quali") return quali.ligada;
    if (key === "personas_sinteticas") return quali.personas;
    return true;
  },
}));

// SPEC_DEVIATION: arquivo fora do "Where" da T12.
// Reason: o `useEntrevistas` (consumido por este componente) passou a chamar
// `useTenantScope`, e este mock parcial de `@/providers/TenantProvider` fazia os 10
// testes quebrarem com "No useTenantScope export is defined on the mock".
// `tenantScope` é mutável para simular o mjv-admin sem cliente escolhido.
const tenantScope = vi.hoisted(() => ({ deferred: false }));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: null }),
  useTenantScope: () => ({
    deferred: tenantScope.deferred,
    customerHeaders: undefined,
    scopeKey: "",
  }),
}));

vi.mock("@/providers/ReviewContext", () => ({
  useReview: () => ({ setReview: setReviewMock }),
}));

const fetchEntrevistas = vi.fn();
const deleteEntrevista = vi.fn();
const fetchEntrevista = vi.fn();
const hydrateReviewFromEntrevista = vi.fn();
const hydrateReviewForResultados = vi.fn();
const setReviewMock = vi.fn();
const exportarRelatorioLlmPesquisa = vi.fn();
const baixarTextoMock = vi.fn();
vi.mock("@/components/shared/arquivos/baixar", () => ({
  baixarTexto: (...args: unknown[]) => baixarTextoMock(...args),
}));
vi.mock("@/features/research/services/entrevistas-api", async (importActual) => {
  const actual = await importActual<
    typeof import("./../../research/services/entrevistas-api")
  >();
  return {
    ...actual,
    fetchEntrevistas: (...args: unknown[]) => fetchEntrevistas(...args),
    deleteEntrevista: (...args: unknown[]) => deleteEntrevista(...args),
    fetchEntrevista: (...args: unknown[]) => fetchEntrevista(...args),
    hydrateReviewFromEntrevista: (...args: unknown[]) =>
      hydrateReviewFromEntrevista(...args),
    hydrateReviewForResultados: (...args: unknown[]) =>
      hydrateReviewForResultados(...args),
    exportarRelatorioLlmPesquisa: (...args: unknown[]) =>
      exportarRelatorioLlmPesquisa(...args),
  };
});

// Stub do grid: expõe botões que disparam os handlers quali recebidos por props,
// para verificar a orquestração de I/O em HomeQualiView (delete/edit/open) sem montar
// QualiCard/QualiListItem reais (cobertos em T10). As props ficam em `gridProps`
// para dirigir os handlers sem UI no stub.
const gridProps = vi.hoisted(() => ({ atual: {} as Record<string, unknown> }));
vi.mock("./SyntheticUsersGrid", () => ({
  SyntheticUsersGrid: (props: Record<string, unknown>) => {
    gridProps.atual = props;
    return GridStub(props as never);
  },
}));

function GridStub({
    researches,
    onDeleteResearch,
    onEditResearch,
    onOpenResearch,
    showCreateNewCard,
    selectable,
    viewMode,
  }: {
    researches?: { id: string; title: string }[];
    showCreateNewCard?: boolean;
    selectable?: boolean;
    viewMode?: "grid" | "list";
    onDeleteResearch?: (id: string) => Promise<void>;
    onEditResearch?: (id: string) => void | Promise<void>;
    onOpenResearch?: (id: string) => Promise<void>;
  }) {
  return (
    <div data-testid="grid" data-selectable={String(selectable)} data-view-mode={viewMode}>
      {showCreateNewCard && <div data-testid="create-card" />}
      {(researches ?? []).map((r) => (
        <div key={r.id}>
          <span>{r.title}</span>
          {onDeleteResearch && (
            <button onClick={() => onDeleteResearch(r.id)}>delete-{r.id}</button>
          )}
          <button onClick={() => onEditResearch?.(r.id)}>edit-{r.id}</button>
          <button onClick={() => onOpenResearch?.(r.id)}>open-{r.id}</button>
        </div>
      ))}
    </div>
  );
}

import { HomeQualiView } from "./HomeQualiView";
import { ApiError } from "@/lib/api";

describe("HomeQualiView", () => {
  beforeEach(() => {
    fetchEntrevistas.mockReset();
    tenantScope.deferred = false;
    quali.ligada = true;
    quali.personas = true;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("lista as entrevistas retornadas pela API mapeadas em cards", async () => {
    fetchEntrevistas.mockResolvedValue([
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
      { id: "e2", nome: "Pesquisa Beta", status: "pendente", criado_em: "2026-06-02", total_personas: 3, processadas: 0 },
    ]);

    render(<HomeQualiView />);

    expect(await screen.findByText("Pesquisa Alpha")).toBeInTheDocument();
    expect(screen.getByText("Pesquisa Beta")).toBeInTheDocument();
  });

  it("sem entrevistas mostra a grade com o card \"Criar novo\"", async () => {
    fetchEntrevistas.mockResolvedValue([]);

    render(<HomeQualiView />);

    expect(await screen.findByTestId("create-card")).toBeInTheDocument();
  });

  it("envia o customerId (currentTenantId) ao buscar", async () => {
    fetchEntrevistas.mockResolvedValue([]);
    render(<HomeQualiView />);
    await waitFor(() => expect(fetchEntrevistas).toHaveBeenCalled());
    expect(fetchEntrevistas).toHaveBeenCalledWith("fake-token", null);
  });

  it("apagar: chama deleteEntrevista e refaz a listagem (refetch)", async () => {
    fetchEntrevistas.mockResolvedValue([
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ]);
    deleteEntrevista.mockResolvedValue(undefined);

    render(<HomeQualiView />);
    await screen.findByText("Pesquisa Alpha");
    expect(fetchEntrevistas).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText("delete-e1"));

    await waitFor(() => {
      expect(deleteEntrevista).toHaveBeenCalledWith("e1", "fake-token", null);
    });
    await waitFor(() => {
      expect(fetchEntrevistas).toHaveBeenCalledTimes(2);
    });
  });

  it("editar: busca o detalhe, hidrata o review e navega para /quali/setup", async () => {
    fetchEntrevistas.mockResolvedValue([
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ]);
    const dto = { id: "e1", nome: "Pesquisa Alpha" };
    fetchEntrevista.mockResolvedValue(dto);
    hydrateReviewFromEntrevista.mockReturnValue({ editingEntrevistaId: "e1" });

    render(<HomeQualiView />);
    await screen.findByText("Pesquisa Alpha");

    fireEvent.click(screen.getByText("edit-e1"));

    await waitFor(() => {
      expect(fetchEntrevista).toHaveBeenCalledWith("e1", "fake-token", null);
    });
    await waitFor(() => {
      expect(hydrateReviewFromEntrevista).toHaveBeenCalledWith(dto);
      expect(setReviewMock).toHaveBeenCalledWith({ editingEntrevistaId: "e1" });
      expect(navigateMock).toHaveBeenCalledWith("/quali/setup");
    });
  });

  // Com a Quali desligada o setup está fechado pelo guard: editar avisa o motivo
  // em vez de buscar o detalhe para tomar o redirect.
  it("editar com a Quali desligada avisa e não abre o setup", async () => {
    quali.ligada = false;
    fetchEntrevistas.mockResolvedValue([
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ]);

    render(<HomeQualiView />);
    await screen.findByText("Pesquisa Alpha");
    fireEvent.click(screen.getByText("edit-e1"));

    expect(toastMock.info).toHaveBeenCalledWith("Pesquisa Quali desativada pelo admin");
    expect(fetchEntrevista).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalledWith("/quali/setup");
  });

  describe("Criar novo segue a tool pesquisa_quali do usuário", () => {
    const umaPesquisa = [
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ];

    it("com a Quali ligada mostra o botão e o card, e o botão abre o setup", async () => {
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.getByTestId("create-card")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /criar novo/i }));
      expect(navigateMock).toHaveBeenCalledWith("/quali/setup");
    });

    it("com a Quali desligada não mostra o botão nem o card", async () => {
      quali.ligada = false;
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.queryByRole("button", { name: /criar novo/i })).not.toBeInTheDocument();
      expect(screen.queryByTestId("create-card")).not.toBeInTheDocument();
    });
  });

  describe("Apagar segue a tool pesquisa_quali do usuário", () => {
    const umaPesquisa = [
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ];

    it("com a Quali ligada o card recebe a ação de apagar", async () => {
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.getByText("delete-e1")).toBeInTheDocument();
    });

    it("com a Quali desligada o card não recebe a ação de apagar", async () => {
      quali.ligada = false;
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.queryByText("delete-e1")).not.toBeInTheDocument();
      expect(deleteEntrevista).not.toHaveBeenCalled();
    });
  });

  // A tool de Personas do USUÁRIO desligada não tira a edição da Quali: ela
  // segue só a tool de pesquisa (spec `quali-edicao-pela-tool-de-pesquisa`, QED-03).
  describe("tool de Personas do usuário desligada", () => {
    const umaPesquisa = [
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ];

    beforeEach(() => {
      quali.personas = false;
    });

    it("com a Quali ligada mostra criar e apagar pesquisa", async () => {
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.getByRole("button", { name: /criar novo/i })).toBeInTheDocument();
      expect(screen.getByTestId("create-card")).toBeInTheDocument();
      expect(screen.getByText("delete-e1")).toBeInTheDocument();
    });

    it("com a Quali ligada mostra o checkbox de seleção dos cards", async () => {
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.getByTestId("grid")).toHaveAttribute("data-selectable", "true");
    });

    it("com a Quali desligada fica em modo leitura", async () => {
      quali.ligada = false;
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.queryByRole("button", { name: /criar novo/i })).not.toBeInTheDocument();
      expect(screen.queryByText("delete-e1")).not.toBeInTheDocument();
      expect(screen.getByTestId("grid")).toHaveAttribute("data-selectable", "false");
    });

    it("o resultado da pesquisa segue abrindo", async () => {
      fetchEntrevistas.mockResolvedValue(umaPesquisa);
      fetchEntrevista.mockResolvedValue({ id: "e1" });
      hydrateReviewForResultados.mockReturnValue({ entrevistaId: "e1", phase: "interviews" });

      render(<HomeQualiView />);
      fireEvent.click(await screen.findByText("open-e1"));

      await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/quali/e1/research"));
    });

    it("com a lista vazia mostra o card \"Criar novo\"", async () => {
      fetchEntrevistas.mockResolvedValue([]);

      render(<HomeQualiView />);

      expect(await screen.findByTestId("create-card")).toBeInTheDocument();
    });
  });

  describe("checkbox de seleção segue a tool pesquisa_quali do usuário", () => {
    const umaPesquisa = [
      { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
    ];

    it("com a Quali ligada o grid mostra o checkbox", async () => {
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.getByTestId("grid")).toHaveAttribute("data-selectable", "true");
    });

    it("com a Quali desligada o grid oculta o checkbox", async () => {
      quali.ligada = false;
      fetchEntrevistas.mockResolvedValue(umaPesquisa);

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      expect(screen.getByTestId("grid")).toHaveAttribute("data-selectable", "false");
    });
  });

  describe("abrir resultado (handleOpenResearch)", () => {
    it("chama fetchEntrevista com o id correto ao clicar em abrir", async () => {
      fetchEntrevistas.mockResolvedValue([
        { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
      ]);
      fetchEntrevista.mockResolvedValue({ id: "e1", nome: "Pesquisa Alpha" });
      hydrateReviewForResultados.mockReturnValue({ phase: "interviews", entrevistaId: "e1" });

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      fireEvent.click(screen.getByText("open-e1"));

      await waitFor(() => {
        expect(fetchEntrevista).toHaveBeenCalledWith("e1", "fake-token", null);
      });
    });

    it("setReview recebe objeto com { entrevistaId: id, phase: 'interviews' }", async () => {
      fetchEntrevistas.mockResolvedValue([
        { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
      ]);
      const dto = { id: "e1", nome: "Pesquisa Alpha" };
      fetchEntrevista.mockResolvedValue(dto);
      hydrateReviewForResultados.mockReturnValue({ phase: "interviews", entrevistaId: "e1" });

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      fireEvent.click(screen.getByText("open-e1"));

      await waitFor(() => {
        expect(hydrateReviewForResultados).toHaveBeenCalledWith(dto);
        expect(setReviewMock).toHaveBeenCalledWith({ phase: "interviews", entrevistaId: "e1" });
      });
    });

    it("navega para /quali/:id/research após sucesso", async () => {
      fetchEntrevistas.mockResolvedValue([
        { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
      ]);
      fetchEntrevista.mockResolvedValue({ id: "e1", nome: "Pesquisa Alpha" });
      hydrateReviewForResultados.mockReturnValue({ phase: "interviews", entrevistaId: "e1" });

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      fireEvent.click(screen.getByText("open-e1"));

      await waitFor(() => {
        expect(navigateMock).toHaveBeenCalledWith("/quali/e1/research");
      });
    });

    it("quando fetchEntrevista rejeita: exibe toast de erro e NÃO navega", async () => {
      fetchEntrevistas.mockResolvedValue([
        { id: "e1", nome: "Pesquisa Alpha", status: "concluido", criado_em: "2026-06-01", total_personas: 5, processadas: 5 },
      ]);
      fetchEntrevista.mockRejectedValue(new Error("network error"));

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Alpha");

      fireEvent.click(screen.getByText("open-e1"));

      await waitFor(() => {
        expect(toastMock.error).toHaveBeenCalledWith("Não foi possível abrir a pesquisa.");
      });
      expect(navigateMock).not.toHaveBeenCalledWith("/quali/e1/research");
    });

    it("encaminha currentTenantId ao fetchEntrevista (header x-customer-id)", async () => {
      fetchEntrevistas.mockResolvedValue([
        { id: "e2", nome: "Pesquisa Beta", status: "pendente", criado_em: "2026-06-02", total_personas: 3, processadas: 0 },
      ]);
      fetchEntrevista.mockResolvedValue({ id: "e2", nome: "Pesquisa Beta" });
      hydrateReviewForResultados.mockReturnValue({ phase: "interviews", entrevistaId: "e2" });

      render(<HomeQualiView />);
      await screen.findByText("Pesquisa Beta");

      fireEvent.click(screen.getByText("open-e2"));

      await waitFor(() => {
        // currentTenantId = null (mock de TenantProvider)
        expect(fetchEntrevista).toHaveBeenCalledWith("e2", "fake-token", null);
      });
    });
  });

  describe("mjv-admin sem cliente escolhido (deferred)", () => {
    it("explica que falta escolher um cliente em vez de mostrar a grade", async () => {
      tenantScope.deferred = true;
      fetchEntrevistas.mockResolvedValue([]);

      render(<HomeQualiView />);

      expect(
        await screen.findByText(/escolha um cliente para ver pesquisas/i),
      ).toBeInTheDocument();
      expect(screen.queryByTestId("grid")).not.toBeInTheDocument();
    });

    it("com cliente escolhido volta à grade com o card \"Criar novo\"", async () => {
      fetchEntrevistas.mockResolvedValue([]);

      render(<HomeQualiView />);

      expect(await screen.findByTestId("create-card")).toBeInTheDocument();
      expect(
        screen.queryByText(/escolha um cliente para ver pesquisas/i),
      ).not.toBeInTheDocument();
    });
  });
});

// Spec `api-personas-relatorio-llm-pesquisa`, PRP-09/10.
describe("HomeQualiView — relatório de LLM da pesquisa", () => {
  const pesquisa = { id: "e1", title: "Pesquisa Alpha" } as never;
  const exportar = () =>
    (gridProps.atual.onExportResearchLlmReport as (r: unknown) => void)(pesquisa);

  beforeEach(() => {
    fetchEntrevistas.mockResolvedValue([]);
    papel.appRole = "mjv-admin";
    quali.ligada = true;
    exportarRelatorioLlmPesquisa.mockResolvedValue({ filename: "r.md", conteudo: "# r" });
  });

  afterEach(() => {
    vi.clearAllMocks();
    papel.appRole = "customer-member";
  });

  it.each(["mjv-member", "customer-member", "customer-admin", "admin"])(
    "%s: o grid não recebe o handler (item escondido)",
    (role) => {
      papel.appRole = role;
      render(<HomeQualiView />);
      expect(gridProps.atual.onExportResearchLlmReport).toBeUndefined();
    },
  );

  it("mjv-admin recebe o handler mesmo sem a tool de pesquisa (é leitura)", () => {
    quali.ligada = false;
    render(<HomeQualiView />);
    expect(gridProps.atual.onExportResearchLlmReport).toBeTypeOf("function");
  });

  it("mjv-admin baixa o markdown com o nome do backend, no escopo do cliente", async () => {
    render(<HomeQualiView />);
    exportar();
    await waitFor(() =>
      expect(baixarTextoMock).toHaveBeenCalledWith("r.md", "# r", "text/markdown"),
    );
    expect(exportarRelatorioLlmPesquisa).toHaveBeenCalledWith("e1", "fake-token", null);
  });

  it("não dispara duas vezes enquanto a primeira está em voo", async () => {
    let soltar: (v: { filename: string; conteudo: string }) => void = () => {};
    exportarRelatorioLlmPesquisa.mockImplementationOnce(
      () => new Promise((r) => { soltar = r; }),
    );
    render(<HomeQualiView />);
    exportar();
    exportar();
    expect(exportarRelatorioLlmPesquisa).toHaveBeenCalledTimes(1);
    soltar({ filename: "r.md", conteudo: "# r" });
    await waitFor(() => expect(baixarTextoMock).toHaveBeenCalledTimes(1));
  });

  it("404 mostra o detail do backend no toast", async () => {
    const detail = "Relatório indisponível: esta pesquisa não tem chamadas registradas.";
    exportarRelatorioLlmPesquisa.mockRejectedValueOnce(new ApiError(404, detail));
    render(<HomeQualiView />);
    exportar();
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(detail));
    expect(baixarTextoMock).not.toHaveBeenCalled();
  });

  it("outro erro cai na mensagem genérica", async () => {
    exportarRelatorioLlmPesquisa.mockRejectedValueOnce(new ApiError(500, "boom"));
    render(<HomeQualiView />);
    exportar();
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith(
        "Não foi possível exportar o relatório. Tente novamente.",
      ),
    );
  });
});
