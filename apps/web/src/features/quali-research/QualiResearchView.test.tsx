import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QualiResearchView } from "./QualiResearchView";
import { ReviewProvider, type ReviewState } from "@/providers/ReviewContext";
import { MOCK_PERSONA_GROUPS } from "@/mocks/persona-groups-mock-data";
import { ApiError } from "@/lib/api";

// react-router é mockado preservando os exports reais (MemoryRouter, etc.); só
// useNavigate é substituído por um spy para asserir navegação no modo edição.
const navigateMock = vi.fn();
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigateMock };
});

// QualiResearchView usa useCriarQuestionario → useAuth + useTenant; este teste
// não monta os providers, então mockamos apenas esses hooks.
// `useCanUseFeature` responde por chave: `flags` é mutável para simular a tool
// de Personas do usuário desligada (o "Criar novo" do passo de personas a exige).
const flags = vi.hoisted(() => ({ personas_sinteticas: true } as Record<string, boolean>));
vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return {
    ...actual,
    useAuth: () => ({ accessToken: "test-token" }),
    useCanUseFeature: (key: string) => flags[key] ?? true,
  };
});

// `useTenantScope` também precisa ser substituído: o real chama o `useTenant`
// INTERNO do módulo (não o mockado acima) e lança fora de um TenantProvider.
// `tenantScope` é mutável para simular o mjv-admin sem cliente escolhido.
const tenantScope = vi.hoisted(() => ({ deferred: false }));
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: "tenant-1" }),
    useTenantScope: () => ({
      deferred: tenantScope.deferred,
      customerHeaders: undefined,
      scopeKey: "",
    }),
  };
});

// Cliente HTTP de entrevistas: só updateEntrevista é espionado; o resto (mappers,
// hydrate) permanece real.
const updateEntrevistaMock = vi.fn();
vi.mock("@/features/research/services/entrevistas-api", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/research/services/entrevistas-api")>();
  return {
    ...actual,
    updateEntrevista: (...args: unknown[]) => updateEntrevistaMock(...args),
  };
});

// Personas vêm do PersonaGruposProvider (Context alimentado por SSE); aqui
// servimos os grupos de mock diretamente, sem search/filteredGrupos/refetch
// (que agora são estado local do componente).
vi.mock("@/providers/PersonaGruposProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/PersonaGruposProvider")>();
  return {
    ...actual,
    usePersonaGruposContext: () => ({
      grupos: MOCK_PERSONA_GROUPS,
      loading: false,
      error: null,
    }),
  };
});

// Questionário de outra pesquisa: o rascunho e a geração são espionados para
// provar que usar um pronto não chama o LLM.
const fetchQuestionariosDePesquisasMock = vi.fn();
vi.mock("@/features/research/services/questionarios-api", () => ({
  fetchQuestionariosDePesquisas: (...a: unknown[]) => fetchQuestionariosDePesquisasMock(...a),
}));
const gravarNoRascunhoMock = vi.fn();
vi.mock("./services/rascunho", () => ({
  gravarNoRascunho: (...a: unknown[]) => gravarNoRascunhoMock(...a),
}));
const gerarMock = vi.fn();
vi.mock("./services/questionario-api", () => ({
  questionarioApi: { gerar: (...a: unknown[]) => gerarMock(...a) },
}));
// Reserva da vaga do clique (teto "Pesquisas quali"): o resto da sessão de setup
// segue real.
const reservarLoteMock = vi.fn();
vi.mock("./services/setup-session", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./services/setup-session")>();
  return { ...actual, reservarLote: (...a: unknown[]) => reservarLoteMock(...a) };
});

const toastSuccess = vi.fn();
const toastError = vi.fn();
vi.mock("sonner", () => ({
  toast: { success: (...a: unknown[]) => toastSuccess(...a), error: (...a: unknown[]) => toastError(...a) },
}));

function renderWithProviders(initialReview?: ReviewState) {
  // MemoryRouter real (vem do mock que preserva os exports), com useNavigate
  // espionado. Estado do fluxo é seeded em memória via `initialReview`.
  return render(
    <MemoryRouter initialEntries={["/quali/setup"]}>
      <ReviewProvider initialReview={initialReview}>
        <QualiResearchView />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

describe("QualiResearchView — mjv-admin sem cliente escolhido (deferred)", () => {
  afterEach(() => {
    tenantScope.deferred = false;
  });

  it("explica que falta escolher um cliente em vez de listar os grupos", () => {
    tenantScope.deferred = true;
    renderWithProviders();

    expect(
      screen.getByText(/escolha um cliente para ver grupos de personas/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /selecione as personas/i }),
    ).not.toBeInTheDocument();
  });

  it("com cliente escolhido volta a listar os grupos de personas", () => {
    renderWithProviders();

    expect(
      screen.getByRole("heading", { name: /selecione as personas/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/escolha um cliente para ver grupos de personas/i),
    ).not.toBeInTheDocument();
  });
});

// O setup segue a tool de pesquisa do usuário; só o atalho que leva ao briefing
// de Personas exige também a de Personas (spec
// `quali-edicao-pela-tool-de-pesquisa`, QED-06).
describe("QualiResearchView — Criar novo do passo de personas", () => {
  afterEach(() => {
    flags.personas_sinteticas = true;
  });

  it("com a tool de Personas do usuário mostra Criar novo", () => {
    renderWithProviders();

    expect(screen.getByRole("button", { name: /criar novo/i })).toBeInTheDocument();
  });

  it("sem a tool de Personas do usuário oculta Criar novo e segue listando os grupos", () => {
    flags.personas_sinteticas = false;
    renderWithProviders();

    expect(screen.queryByRole("button", { name: /criar novo/i })).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /selecione as personas/i }),
    ).toBeInTheDocument();
  });
});

describe("QualiResearchView — persona select delay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("highlights the selected persona immediately and advances to the template step after 300ms", () => {
    renderWithProviders();

    expect(
      screen.getByRole("heading", { name: /selecione as personas/i }),
    ).toBeInTheDocument();

    // Click the first persona row (role=button aria-pressed=false via PersonaListItem).
    const row = screen.getAllByRole("button", { pressed: false })[0];
    fireEvent.click(row);

    // Still on personas step immediately (setTimeout not fired yet).
    expect(
      screen.queryByRole("heading", { name: /selecione as personas/i }),
    ).toBeInTheDocument();

    // 299ms — still on personas.
    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(
      screen.queryByRole("heading", { name: /selecione as personas/i }),
    ).toBeInTheDocument();

    // 300ms — template step mounted.
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(
      screen.queryByRole("heading", { name: /selecione as personas/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /pesquisa quali/i }),
    ).toBeInTheDocument();
  });
});

describe("QualiResearchView — modo edição (Salvar alterações)", () => {
  beforeEach(() => {
    navigateMock.mockReset();
    updateEntrevistaMock.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  const editingReview: ReviewState = {
    name: "Pesquisa editada",
    descricao: "",
    objetivos: "",
    participantes: 3,
    groups: [{ id: "grupo-1", label: "Grupo 1" }],
    questionnaireBlocks: [
      { id: "grupo-1-0-bloco", label: "Bloco 1", questions: ["P1", "P2"], scope: "grupo-1" },
    ],
    phase: "audience",
    editingEntrevistaId: "ent-123",
  };

  it("salva as alterações chamando updateEntrevista com o id e navega de volta à lista", async () => {
    updateEntrevistaMock.mockResolvedValue({ id: "ent-123" });
    renderWithProviders(editingReview);

    const saveBtn = screen.getByRole("button", { name: /salvar alterações/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateEntrevistaMock).toHaveBeenCalledTimes(1);
    });
    const [id, payload, token, customerId] = updateEntrevistaMock.mock.calls[0];
    expect(id).toBe("ent-123");
    expect(payload).toEqual({
      nome: "Pesquisa editada",
      roteiro: JSON.stringify({
        blocos: [{ titulo_bloco: "Bloco 1", perguntas: ["P1", "P2"] }],
      }),
    });
    expect(token).toBe("test-token");
    expect(customerId).toBe("tenant-1");

    await waitFor(() => {
      expect(navigateMock).toHaveBeenCalledWith("/quali");
    });
    expect(toastSuccess).toHaveBeenCalledWith("Alterações salvas");
  });

  it("em erro de update exibe toast de erro e NÃO navega", async () => {
    updateEntrevistaMock.mockRejectedValue(new Error("falha"));
    renderWithProviders(editingReview);

    const saveBtn = screen.getByRole("button", { name: /salvar alterações/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateEntrevistaMock).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(toastError).toHaveBeenCalledWith(
        "Não foi possível salvar as alterações.",
        expect.anything(),
      );
    });
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

describe("QualiResearchView — questionário de outra pesquisa", () => {
  const BLOCOS = [{ titulo_bloco: "Hábitos", perguntas: ["O que você ouve?"] }];

  beforeEach(() => {
    gravarNoRascunhoMock.mockReset();
    gerarMock.mockReset();
    reservarLoteMock.mockReset();
    reservarLoteMock.mockResolvedValue(undefined);
    fetchQuestionariosDePesquisasMock.mockResolvedValue([
      { id: "p1", nome: "Ouvintes", criado_em: null, grupo: null, blocos: BLOCOS },
    ]);
  });

  it("abre o questionário sem gerar e grava no rascunho de cada grupo", async () => {
    render(
      <MemoryRouter
        initialEntries={[{ pathname: "/quali/setup", state: { startAt: "objectives" } }]}
      >
        <ReviewProvider
          initialReview={{
            name: "Nova",
            descricao: "",
            objetivos: "",
            participantes: 3,
            groups: [{ id: "grupo-1", label: "Grupo 1" }],
            groupObjectives: [
              { groupId: "grupo-1", nome: "Grupo 1", objetivo: "", contextFileNames: [] },
            ],
            phase: "audience",
          }}
        >
          <QualiResearchView />
        </ReviewProvider>
      </MemoryRouter>,
    );

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /usar questionário salvo/i }));
    await user.click(await screen.findByRole("menuitem", { name: /Ouvintes/ }));

    expect(gerarMock).not.toHaveBeenCalled();
    expect(reservarLoteMock).toHaveBeenCalledWith("test-token", undefined);
    expect(gravarNoRascunhoMock).toHaveBeenCalledWith("grupo-1", BLOCOS, "test-token", undefined);
  });
});

describe("QualiResearchView — teto Pesquisas quali da Capacidade", () => {
  const MENSAGEM = "Este cliente atingiu o limite de 2 pesquisas quali.";
  const BLOCOS = [{ titulo_bloco: "Hábitos", perguntas: ["O que você ouve?"] }];

  function renderObjetivos(objetivo: string) {
    return render(
      <MemoryRouter
        initialEntries={[{ pathname: "/quali/setup", state: { startAt: "objectives" } }]}
      >
        <ReviewProvider
          initialReview={{
            name: "Nova",
            descricao: "",
            objetivos: "",
            participantes: 3,
            groups: [{ id: "grupo-1", label: "Grupo 1" }],
            groupObjectives: [
              { groupId: "grupo-1", nome: "Grupo 1", objetivo, contextFileNames: [] },
            ],
            phase: "audience",
          }}
        >
          <QualiResearchView />
        </ReviewProvider>
      </MemoryRouter>,
    );
  }

  beforeEach(() => {
    gravarNoRascunhoMock.mockReset();
    gerarMock.mockReset();
    toastError.mockReset();
    navigateMock.mockReset();
    reservarLoteMock.mockReset();
    reservarLoteMock.mockRejectedValue(
      new ApiError(422, JSON.stringify({ detail: { code: "limite_capacidade", message: MENSAGEM } })),
    );
    fetchQuestionariosDePesquisasMock.mockResolvedValue([
      { id: "p1", nome: "Ouvintes", criado_em: null, grupo: null, blocos: BLOCOS },
    ]);
  });

  it("Criar questionário no limite: toast com a mensagem e nada é gerado", async () => {
    renderObjetivos("Entender hábitos de consumo");

    const user = userEvent.setup();
    const [botao] = await screen.findAllByRole("button", { name: /criar questionário/i });
    await user.click(botao);

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(MENSAGEM));
    expect(gerarMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("Usar questionário salvo no limite: toast com a mensagem e nada é gravado", async () => {
    renderObjetivos("");

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /usar questionário salvo/i }));
    await user.click(await screen.findByRole("menuitem", { name: /Ouvintes/ }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(MENSAGEM));
    expect(gravarNoRascunhoMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});
