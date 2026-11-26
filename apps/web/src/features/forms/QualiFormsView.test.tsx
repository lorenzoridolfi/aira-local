import { act, render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QualiFormsView } from "./QualiFormsView";
import { ReviewProvider, useReview, type ReviewState } from "@/providers/ReviewContext";
import type { PersonaProfile } from "@/features/users/types";

// Espiona o disparo da entrevista sem exercer o hook real (rede/SSE).
const { iniciarSpy } = vi.hoisted(() => ({ iniciarSpy: vi.fn() }));
vi.mock("./hooks/use-iniciar-pesquisa", () => ({
  useIniciarPesquisa: () => ({ iniciar: iniciarSpy }),
}));

// Autosave no rascunho: o hook tem teste próprio; aqui só o que a tela pede a ele.
const autosave = vi.hoisted(() => ({
  agendar: vi.fn(),
  cancelar: vi.fn(),
  ativo: undefined as boolean | undefined,
}));
vi.mock("./hooks/use-autosave-questionario", () => ({
  useAutosaveQuestionario: (_grupoId: string, ativo: boolean) => {
    autosave.ativo = ativo;
    return { agendar: autosave.agendar, cancelar: autosave.cancelar };
  },
}));

// QualiFormsView usa usePersonas → useFetch → useAuth. Mockamos useAuth para
// não montar o AuthProvider, mantendo os demais exports reais.
// `quali.ligada` simula a tool `pesquisa_quali` do usuário logado (o
// `useCanUseFeature` real também chamaria o `useAuth` + `useTenant`).
const quali = vi.hoisted(() => ({ ligada: true, personas: true }));
vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return {
    ...actual,
    useAuth: () => ({ accessToken: "test-token" }),
    useCanUseFeature: (key: string) => {
      if (key === "pesquisa_quali") return quali.ligada;
      if (key === "personas_sinteticas") return quali.personas;
      return true;
    },
  };
});

// Estado controlável do hook de personas — cada teste ajusta antes de renderizar.
const refetchSpy = vi.fn();
let personasState: {
  personas: PersonaProfile[] | null;
  loading: boolean;
  error: string | null;
  refetch: () => void;
};

vi.mock("@/features/synthetic-users/hooks/use-personas", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@/features/synthetic-users/hooks/use-personas")>();
  return { ...actual, usePersonas: () => personasState };
});

// Resultados da pesquisa realizada (GET /resultados): controlável por teste.
// `lastId` guarda com que id o hook foi chamado (undefined = inerte).
const resultados = vi.hoisted(() => ({
  data: null as unknown,
  loading: false,
  error: null as string | null,
  lastId: undefined as string | undefined,
}));
vi.mock("@/features/research/hooks/use-entrevista-resultados", () => ({
  useEntrevistaResultados: (id: string | undefined) => {
    resultados.lastId = id;
    return { data: id ? resultados.data : null, loading: id ? resultados.loading : false, error: resultados.error, refetch: vi.fn() };
  },
}));

/** Persona mínima: só os campos que o card de participante consome. */
function makePersona(id: string, nome: string): PersonaProfile {
  return {
    id,
    nome,
    sexo: "Feminino",
    idade: 30,
    classe: "B",
    profissao: "Designer",
    clusterId: "ouvintes-mundo-livre",
  } as PersonaProfile;
}

function renderView() {
  return render(
    <MemoryRouter initialEntries={["/quali/forms"]}>
      <ReviewProvider>
        <QualiFormsView />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

const reviewComGrupo: ReviewState = {
  descricao: "d",
  objetivos: "o",
  participantes: 0,
  groups: [{ id: "ouvintes-mundo-livre", label: "Ouvintes Mundo Livre" }],
  phase: "interviews",
};

/** Render com review seedado — o questionário do grupo é semeado pelo hook. */
function renderWithReview() {
  return render(
    <MemoryRouter initialEntries={["/quali/forms"]}>
      <ReviewProvider initialReview={reviewComGrupo}>
        <QualiFormsView />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

/**
 * Ativa a aba "Participantes". Radix Tabs (activationMode automático) só troca
 * de aba no focus do trigger, então usamos userEvent (que foca) e não fireEvent.click.
 */
async function openParticipantsTab() {
  await userEvent.click(screen.getByRole("tab", { name: /participantes/i }));
}

describe("QualiFormsView — aba Participantes carrega personas reais", () => {
  beforeEach(() => {
    refetchSpy.mockClear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("exibe estado de carregamento (não o empty state) enquanto busca personas", async () => {
    personasState = { personas: null, loading: true, error: null, refetch: refetchSpy };
    renderView();
    await openParticipantsTab();

    expect(screen.getByTestId("participants-loading")).toBeInTheDocument();
    expect(
      screen.queryByText(/nenhum participante ainda/i),
    ).not.toBeInTheDocument();
  });

  it("renderiza as personas reais retornadas pela API", async () => {
    personasState = {
      personas: [makePersona("p1", "Ana Souza"), makePersona("p2", "Bruno Lima")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
    renderView();
    await openParticipantsTab();

    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    expect(
      screen.queryByText(/nenhum participante ainda/i),
    ).not.toBeInTheDocument();
  });

  it("exibe erro com ação de tentar novamente e chama refetch", async () => {
    personasState = {
      personas: null,
      loading: false,
      error: "Erro 500",
      refetch: refetchSpy,
    };
    renderView();
    await openParticipantsTab();

    expect(screen.getByText(/não foi possível carregar os participantes/i)).toBeInTheDocument();
    const retry = screen.getByRole("button", { name: /tentar novamente/i });
    fireEvent.click(retry);
    expect(refetchSpy).toHaveBeenCalledTimes(1);
  });

  it("exibe o empty state quando a busca conclui sem personas", async () => {
    personasState = { personas: [], loading: false, error: null, refetch: refetchSpy };
    renderView();
    await openParticipantsTab();

    expect(screen.getByText(/nenhum participante ainda/i)).toBeInTheDocument();
  });
});

describe("QualiFormsView — botão Iniciar pesquisa", () => {
  afterEach(() => {
    vi.clearAllMocks();
    quali.ligada = true;
    quali.personas = true;
  });

  // PRO-19: sem a tool de pesquisa o questionário abre só para ver.
  it("com a tool de pesquisa desligada oculta o Iniciar pesquisa (desktop e mobile)", async () => {
    quali.ligada = false;
    personasState = {
      personas: [makePersona("p1", "Ana Souza")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
    renderWithReview();

    // A página renderiza (o questionário está lá); só o CTA some.
    expect(await screen.findByRole("tab", { name: /questionário/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /iniciar pesquisa/i })).not.toBeInTheDocument();
  });

  it("dispara iniciar com scope do grupo e participantes selecionados", async () => {
    personasState = {
      personas: [makePersona("p1", "Ana Souza"), makePersona("p2", "Bruno Lima")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
    renderWithReview();

    // Há dois botões (desktop + mobile); ambos chamam o mesmo handler.
    const buttons = await screen.findAllByRole("button", { name: /iniciar pesquisa/i });
    await waitFor(() => expect(buttons[0]).not.toBeDisabled());

    fireEvent.click(buttons[0]);

    expect(iniciarSpy).toHaveBeenCalledTimes(1);
    const arg = iniciarSpy.mock.calls[0][0];
    expect(arg.scope).toBe("ouvintes-mundo-livre");
    expect(arg.personaIds).toEqual(["p1", "p2"]);
    expect(arg.blocks.length).toBeGreaterThan(0);
  });

  it("não dispara quando não há participantes selecionados (validação falha)", async () => {
    personasState = { personas: [], loading: false, error: null, refetch: refetchSpy };
    renderWithReview();

    const buttons = await screen.findAllByRole("button", { name: /iniciar pesquisa/i });
    expect(buttons[0]).toBeDisabled();

    fireEvent.click(buttons[0]);
    expect(iniciarSpy).not.toHaveBeenCalled();
  });
});

describe("QualiFormsView — Iniciar pesquisa narra a fase em curso", () => {
  /** Expõe os controles de processing do provider real para o teste dirigi-los. */
  let ctrl: ReturnType<typeof useReview>;
  function Captura() {
    ctrl = useReview();
    return null;
  }

  function renderComCaptura() {
    personasState = {
      personas: [makePersona("p1", "Ana Souza")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
    return render(
      <MemoryRouter initialEntries={["/quali/forms"]}>
        <ReviewProvider initialReview={reviewComGrupo}>
          <Captura />
          <QualiFormsView />
        </ReviewProvider>
      </MemoryRouter>,
    );
  }

  afterEach(() => vi.clearAllMocks());

  it("troca o texto pela fase do progresso (desktop e mobile) e volta ao fim", async () => {
    renderComCaptura();
    await screen.findAllByRole("button", { name: /iniciar pesquisa/i });

    act(() => ctrl.beginProcessing("interviews"));
    let botoes = screen.getAllByRole("button", { name: /entrevistando personas…/i });
    expect(botoes).toHaveLength(2);
    for (const b of botoes) {
      expect(b).toBeDisabled();
      expect(b).toHaveAttribute("aria-busy", "true");
    }

    act(() => ctrl.updateProcessing(60, { subEtapaLabel: "Sintetizando respostas…" }));
    expect(screen.getAllByRole("button", { name: /sintetizando respostas…/i })).toHaveLength(2);

    act(() => ctrl.updateProcessing(90, { subEtapaLabel: "Gerando síntese executiva…" }));
    expect(screen.getAllByRole("button", { name: /gerando síntese executiva…/i })).toHaveLength(2);

    // endProcessing fecha o processing após 200 ms (a barra chega a 100%).
    act(() => ctrl.endProcessing());
    botoes = await screen.findAllByRole("button", { name: /iniciar pesquisa/i });
    expect(botoes).toHaveLength(2);
    expect(botoes[0]).not.toHaveAttribute("aria-busy");
  });

  it("processing de outro fluxo não mexe no botão", async () => {
    renderComCaptura();
    await screen.findAllByRole("button", { name: /iniciar pesquisa/i });

    act(() => ctrl.beginProcessing("personas"));
    expect(screen.getAllByRole("button", { name: /iniciar pesquisa/i })).toHaveLength(2);
  });
});

// PRO-20: sem a tool de pesquisa o questionário e os participantes ficam só
// para ver — nada de adicionar, editar ou remover.
describe("QualiFormsView — tool de pesquisa desligada (modo leitura)", () => {
  afterEach(() => {
    vi.clearAllMocks();
    quali.ligada = true;
    quali.personas = true;
  });

  const comParticipantes = () => {
    personasState = {
      personas: [makePersona("p1", "Ana Souza")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
  };

  it("com a tool ligada o questionário oferece adicionar bloco, pergunta e editar o nome", async () => {
    comParticipantes();
    renderWithReview();

    expect(await screen.findByRole("button", { name: "Adicionar bloco" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /adicionar pergunta/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar nome do bloco" })).toBeInTheDocument();
  });

  it("oculta adicionar bloco, adicionar pergunta e editar o nome do bloco", async () => {
    quali.ligada = false;
    comParticipantes();
    renderWithReview();

    await screen.findByRole("tab", { name: /questionário/i });
    expect(screen.queryByRole("button", { name: "Adicionar bloco" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /adicionar pergunta/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar nome do bloco" })).not.toBeInTheDocument();
  });

  it("os participantes aparecem sem checkbox e o clique não os tira da pesquisa", async () => {
    quali.ligada = false;
    comParticipantes();
    renderWithReview();
    await openParticipantsTab();

    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await userEvent.click(screen.getByText("Ana Souza"));
    // O contador da aba segue em 1: o clique não mexeu na seleção.
    expect(screen.getByRole("tab", { name: /participantes/i })).toHaveTextContent("1");
  });

  it("com a tool ligada os participantes têm checkbox", async () => {
    comParticipantes();
    renderWithReview();
    await openParticipantsTab();

    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });

  it("o vazio de participantes não oferece adicionar em Personas", async () => {
    quali.ligada = false;
    personasState = { personas: [], loading: false, error: null, refetch: refetchSpy };
    renderWithReview();
    await openParticipantsTab();

    expect(screen.getByText(/nenhum participante ainda/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /adicionar em personas/i })).not.toBeInTheDocument();
  });
});

// A edição segue a tool de pesquisa do usuário, não a de Personas (spec
// `quali-edicao-pela-tool-de-pesquisa`, QED-04/QED-06).
describe("QualiFormsView — tool de Personas desligada", () => {
  afterEach(() => {
    vi.clearAllMocks();
    quali.personas = true;
  });

  it("com a pesquisa ligada segue editável: Iniciar pesquisa e adicionar pergunta", async () => {
    quali.personas = false;
    personasState = {
      personas: [makePersona("p1", "Ana Souza")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
    renderWithReview();

    await screen.findByRole("tab", { name: /questionário/i });
    expect(screen.getAllByRole("button", { name: /iniciar pesquisa/i }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /adicionar pergunta/i })).toBeInTheDocument();
  });

  it("o vazio de participantes não oferece adicionar em Personas", async () => {
    quali.personas = false;
    personasState = { personas: [], loading: false, error: null, refetch: refetchSpy };
    renderWithReview();
    await openParticipantsTab();

    expect(screen.getByText(/nenhum participante ainda/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /adicionar em personas/i })).not.toBeInTheDocument();
  });
});

// Aberto pela aba "Questionário" do resultado: os participantes são os que a
// pesquisa ENTREVISTOU (GET /resultados), não as personas atuais do grupo.
describe("QualiFormsView — pesquisa já realizada", () => {
  afterEach(() => {
    vi.clearAllMocks();
    resultados.data = null;
    resultados.lastId = undefined;
  });

  function renderRealizada() {
    return render(
      <MemoryRouter initialEntries={["/quali/forms"]}>
        <ReviewProvider
          initialReview={{
            ...reviewComGrupo,
            // hydrateReviewForResultados põe o NOME do grupo no id.
            groups: [{ id: "Ouvintes Mundo Livre", label: "Ouvintes Mundo Livre" }],
            entrevistaId: "e-1",
          }}
        >
          <QualiFormsView />
        </ReviewProvider>
      </MemoryRouter>,
    );
  }

  it("lista os participantes entrevistados, vindos do resultado da pesquisa", async () => {
    // As personas do grupo NÃO devem aparecer.
    personasState = { personas: [makePersona("px", "Do Grupo")], loading: false, error: null, refetch: refetchSpy };
    resultados.data = {
      nome: "Pesquisa",
      stats: { personas: 2, blocos: 0, perguntas: 0, respostas: 0 },
      blocos: [],
      sintese: {},
      sintese_perguntas: [],
      personas: [
        { persona_id: "p1", nome: "Ana Souza", info: { idade: 30, ocupacao: "Designer" }, respostas: [] },
        { persona_id: "p2", nome: "Bruno Lima", info: { idade: 40, ocupacao: "Médico" }, respostas: [] },
      ],
    };
    renderRealizada();
    await openParticipantsTab();

    expect(resultados.lastId).toBe("e-1");
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.getByText("Bruno Lima")).toBeInTheDocument();
    expect(screen.queryByText("Do Grupo")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /participantes/i })).toHaveTextContent("2");
  });

  it("enquanto o resultado carrega mostra o skeleton", async () => {
    resultados.loading = true;
    renderRealizada();
    await openParticipantsTab();

    expect(screen.getByTestId("participants-loading")).toBeInTheDocument();
    resultados.loading = false;
  });

  it("pesquisa em montagem (sem entrevistaId) segue usando as personas do grupo", async () => {
    personasState = { personas: [makePersona("p1", "Ana Souza")], loading: false, error: null, refetch: refetchSpy };
    renderWithReview();
    await openParticipantsTab();

    expect(resultados.lastId).toBeUndefined();
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
  });
});

describe("QualiFormsView — autosave do questionário no rascunho", () => {
  beforeEach(() => {
    autosave.agendar.mockReset();
    autosave.cancelar.mockReset();
    personasState = {
      personas: [makePersona("p1", "Ana Souza")],
      loading: false,
      error: null,
      refetch: refetchSpy,
    };
  });

  it("cada edição agenda a gravação, e iniciar descarta a pendente", async () => {
    renderWithReview();

    await userEvent.click(await screen.findByRole("button", { name: "Adicionar bloco" }));
    expect(autosave.agendar).toHaveBeenCalled();
    expect(autosave.ativo).toBe(true);

    const [iniciar] = await screen.findAllByRole("button", { name: /iniciar pesquisa/i });
    await waitFor(() => expect(iniciar).not.toBeDisabled());
    fireEvent.click(iniciar);

    expect(autosave.cancelar).toHaveBeenCalled();
  });

  it("pesquisa existente em edição não usa o rascunho", () => {
    render(
      <MemoryRouter initialEntries={["/quali/forms"]}>
        <ReviewProvider initialReview={{ ...reviewComGrupo, editingEntrevistaId: "ent-1" }}>
          <QualiFormsView />
        </ReviewProvider>
      </MemoryRouter>,
    );

    expect(autosave.ativo).toBe(false);
  });
});
