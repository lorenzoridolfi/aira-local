import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, act, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

vi.mock("@/lib/env", () => ({ CREW_ENGINE_ENABLED: true, PREVIEW_SQUADS_ENABLED: false, RUN_MODE_TOGGLE_ENABLED: true }));

// CanvasView agora lê o accessToken (threaded pra apiFetch); stub sem AuthProvider.
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "test-token" }) }));

// Sem <Toaster/> na árvore o toast não vira DOM — espiona a chamada.
const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

const approveSquadGate = vi.fn(
  (_sessionId: string, _body: { adjustment?: string; winner?: string }) => Promise.resolve(),
);
const createSquadSession = vi.fn(
  (_challenge: string, _squad: string, _opts?: { hitl?: boolean }) => Promise.resolve("sid-1"),
);
const askSquadSession = vi.fn((_sessionId: string, _prompt: string) =>
  Promise.resolve({
    answer: "resposta do motor",
    destino: "pergunta",
    momento: "entregue",
    efeito: null,
  }),
);
const confirmSquadChatProposal = vi.fn((_sessionId: string, _propostaId: string) =>
  Promise.resolve({ session_id: "sid-2", versao: 2, status: "running", queue_position: 0 }),
);
const listSquadSessionVersions = vi.fn((_sessionId: string) => Promise.resolve([]));
type StreamHandlers = {
  onPhase: (p: unknown) => void;
  onGate: (g: unknown) => void;
  onEnded: (d: unknown) => void;
  onError: (m: string) => void;
  /** Roteiro e transição de fase — substituíram o `onToken`, que entregava um
      fragmento de texto do LLM por vez. */
  onPlan: (p: unknown) => void;
  onProgress: (p: unknown) => void;
};
let streamHandlers: StreamHandlers | null = null;
/** Quantos streams foram abertos (hoisted: a fábrica do mock roda antes). */
const streamOpened = vi.hoisted(() => vi.fn((_sid: string) => {}));

vi.mock("./lib/squad-engine", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSquadSession: (challenge: string, squad: string, opts?: { hitl?: boolean }) =>
    createSquadSession(challenge, squad, opts),
  streamSquadSession: vi.fn((sid: string, handlers: StreamHandlers) => {
    streamOpened(sid);
    streamHandlers = handlers;
    return { close: vi.fn() };
  }),
  approveSquadGate: (sessionId: string, body: { adjustment?: string; winner?: string }) =>
    approveSquadGate(sessionId, body),
  askSquadSession: (sessionId: string, prompt: string) => askSquadSession(sessionId, prompt),
  /* O stream do chat, no teste, é a resposta inteira de uma vez: o que se mede aqui é o
     destino e o efeito, não os pedaços (ver `squad-engine.stream.test.ts`). */
  askSquadSessionStream: (
    sessionId: string,
    prompt: string,
    _token: string | null,
    customer: string | null | undefined,
    handlers: { onText?: (t: string) => void },
  ) =>
    (clientesDoStream.push(customer), askSquadSession(sessionId, prompt)).then((reply: { answer: string }) => {
      handlers.onText?.(reply.answer);
      return reply;
    }),
  confirmSquadChatProposal: (sessionId: string, propostaId: string) =>
    confirmSquadChatProposal(sessionId, propostaId),
  listSquadSessionVersions: (sessionId: string) => listSquadSessionVersions(sessionId),
  getSquadChatHistory: () => Promise.resolve([]),
  renameSquadSession: (sessionId: string, name: string) => renameSquadSession(sessionId, name),
}));

/* Título curado do entregável renomeia a sessão no motor (fire-and-forget). */
const renameSquadSession = vi.hoisted(() =>
  vi.fn((_sessionId: string, _name: string) => Promise.resolve()),
);

/* PDF do readout estruturado: o print real monta um documento A4 inteiro (tem
   teste próprio em readout-print.test.tsx). Aqui só interessa QUAL caminho de
   geração o canvas escolhe. */
const printDeliverable = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock("./components/readout-print", () => ({ printDeliverable }));

/** Promessa do envio por email, guardada pelo botão do header duplo — o disparo
    é @mock e assíncrono, então o teste precisa esperar por ela. */

// PromptBar real é pesado (editor com slash menu); o mock expõe o placeholder e
// um botão que envia um ajuste — suficiente pro roteamento do handleSend.
// `attach` e `slash` cobrem os outros dois canais que o composer expõe ao canvas.
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: ({
    onSubmit,
    onAttach,
    placeholder,
    onSlashSelect,
  }: {
    onSubmit: (t: string) => void;
    onAttach?: (refs: Array<{ id: string; name: string }>) => void;
    placeholder?: string;
    onSlashSelect?: (id: string | null) => void;
  }) => (
    <div>
      <div data-testid="placeholder">{placeholder}</div>
      <button data-testid="send-adjust" onClick={() => onSubmit("troque o peso do critério 2")}>
        send
      </button>
      <button
        data-testid="attach"
        onClick={() =>
          onAttach?.([
            { id: "att-1", name: "briefing.pdf" },
            { id: "att-2", name: "planilha.xlsx" },
          ])
        }
      >
        anexar
      </button>
      <button data-testid="slash-pick" onClick={() => onSlashSelect?.("squad-innovation-v3")}>
        escolher time
      </button>
      <button data-testid="slash-clear" onClick={() => onSlashSelect?.(null)}>
        limpar time
      </button>
    </div>
  ),
}));

// A barra da janela mockada com as duas abas clicáveis: é por elas que o USUÁRIO
// troca de aba, e numa sessão isso tem de NAVEGAR (push), não só mudar estado. O
// botão de download expõe o handler do menu real (DropdownMenu do Radix), que tem
// teste próprio (`JanelaDaSessao.test`). O Compartilhar saiu da sessão em 23/10.
vi.mock("./components/JanelaDaSessao", () => ({
  JanelaDaSessao: ({
    tab,
    onTabChange,
    onDownload,
    downloadDisabled,
    janela,
    children,
  }: {
    tab: string | null;
    onTabChange: (t: "deliverable" | "files") => void;
    onDownload?: (format: "pdf" | "md") => void;
    downloadDisabled?: boolean;
    janela: { cabecalho: { inicio: React.ReactNode; titulo: React.ReactNode; fim: React.ReactNode } | null };
    children: React.ReactNode;
  }) => (
    <div data-testid="janela" data-tab={tab ?? ""} data-download-disabled={String(!!downloadDisabled)}>
      {/* Com o chat recolhido a barra hospeda o header: é por aqui que o Mostrar volta. */}
      {janela.cabecalho?.inicio}
      {janela.cabecalho?.titulo}
      {janela.cabecalho?.fim}
      <button data-testid="tab-files" onClick={() => onTabChange("files")}>
        Arquivos
      </button>
      <button data-testid="tab-deliverable" onClick={() => onTabChange("deliverable")}>
        Entregável
      </button>
      <button data-testid="download-md" onClick={() => onDownload?.("md")}>
        baixar md
      </button>
      <button data-testid="download-pdf" onClick={() => onDownload?.("pdf")}>
        baixar pdf
      </button>
      {children}
    </div>
  ),
}));
// O header real mora no `CanvasComJanela`, sobre a coluna do chat: o recolher é o
// botão de verdade (Recolher · Mostrar). Sem layout no jsdom o grupo de painéis
// mede zero e os ouvintes de ponteiro do `react-resizable-panels` lançam; o logo
// exige o contexto do AppSidebar, que não é assunto daqui.
vi.mock("@aira/ui/components/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizablePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizableHandle: () => null,
}));
vi.mock("@/components/shared/OpenSidebarButton", () => ({
  OpenSidebarButton: () => <button type="button">Abrir painel</button>,
}));

// Canvas mockado expõe a coreografia de abas/foco como data-attrs. `data-phases`
// dá ao teste o tamanho da lista de fases (dedup do onPhase); `data-attachments`
// e o botão de remover cobrem a base "Anexos" da sessão.
vi.mock("./components/SquadSessionCanvas", () => ({
  SquadSessionCanvas: ({
    tab,
    focusPhaseId,
    phases,
    attachments,
  }: {
    tab: string;
    focusPhaseId?: string | null;
    phases?: unknown[];
    attachments?: Array<{ id: string; name: string }>;
  }) => (
    <div
      data-testid="canvas"
      data-tab={tab}
      data-focus={focusPhaseId ?? ""}
      data-phases={String(phases?.length ?? 0)}
      data-attachments={(attachments ?? []).map((a) => a.id).join(",")}
    />
  ),
}));

// Catálogo real vem do provider (fetch); aqui um stub pronto (loading:false, 1 squad
// live) para o guard de loading do CanvasView passar e o engineSlug resolver.
/* Estado do catálogo por teste: os dois estados de fallback (carregando / falha)
   são telas inteiras do canvas, então precisam ser alcançáveis sem trocar o mock. */
const catalogState = vi.hoisted(() => ({
  loading: false,
  error: null as string | null,
  empty: false,
}));
const catalogRefresh = vi.hoisted(() => vi.fn());
vi.mock("./lib/use-squad-catalog", () => {
  const squad = {
    id: "squad-innovation-v3",
    name: "Inovação",
    mission: "m",
    status: "live",
    leadId: "lead",
    leadTitle: "Lead",
    keywords: [],
    members: [],
    engineSlug: "innovation-crew-v3",
  };
  /* Arrays fixos: `liveSquads` entra em deps de efeito do CanvasView. */
  const withSquad = [squad];
  const noSquads: (typeof squad)[] = [];
  const catalog = {
    experts: [],
    get squads() {
      return catalogState.empty ? noSquads : withSquad;
    },
    get liveSquads() {
      return catalogState.empty ? noSquads : withSquad;
    },
    previewSquads: [],
    triageScript: null,
    get loading() {
      return catalogState.loading;
    },
    get error() {
      return catalogState.error;
    },
    refresh: catalogRefresh,
    squadById: (id: string) => (id === squad.id ? squad : undefined),
    expertById: () => undefined,
    expertsOf: () => [],
    leadOf: () => undefined,
    engineSlugOf: (id: string) => (id === squad.id ? "innovation-crew-v3" : undefined),
  };
  return { useSquadCatalog: () => catalog };
});

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
/* O cliente selecionado, mutável para o teste da troca de cliente; e o cliente com que cada
   mensagem do chat saiu. */
const tenantDeTeste = vi.hoisted(() => ({ atual: "tenant-de-teste" }));
const clientesDoStream = vi.hoisted(() => [] as (string | null | undefined)[]);
const escopoDeTeste = vi.hoisted(() => ({
  deferred: false,
  customerHeaders: { "x-customer-id": "tenant-de-teste" },
  scopeKey: "tenant-de-teste",
}));
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  /* O `useTenantScope` REAL chama o `useTenant` interno do módulo, não este dublê:
     espalhar `actual` e trocar só o `useTenant` o deixaria lançar "must be used
     within a TenantProvider" assim que o CanvasView passasse a consumi-lo. O
     objeto de escopo é fixo (não literal por render) porque entra em deps de
     efeito de quem o consome. */
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: tenantDeTeste.atual }),
    useTenantScope: () => escopoDeTeste,
  };
});

import { RunModeProvider, useRunMode } from "@/providers/RunModeProvider";
import { CanvasView } from "./CanvasView";

/** Canvas + sonda de URL: a sessão vive na URL, então quase toda asserção nova
    é sobre o pathname. Uma sonda só, montada com o canvas em toda rota. */
function CanvasShell() {
  const location = useLocation();
  return (
    <>
      <CanvasView />
      <div data-testid="location">{location.pathname}</div>
    </>
  );
}

const at = () => screen.getByTestId("location").textContent;

/** Sonda do modo global: o toggle real vive no PromptBar (mockado); a sonda dá
    ao teste um botão que troca o `auto` do contexto como o toggle faria. */
function ModeProbe() {
  const { auto, setAuto } = useRunMode();
  return (
    <button data-testid="toggle-auto" onClick={() => setAuto(!auto)}>
      toggle
    </button>
  );
}

function renderCanvas() {
  return render(
    <RunModeProvider>
      <ModeProbe />
      <MemoryRouter
        initialEntries={[
          {
            pathname: "/canvas",
            state: {
              prompt: "Reduzir filas no caixa",
              // O plano carrega o slug RESOLVIDO na triagem — o canvas não
              // reresolve nem assume default.
              triage: {
                squadId: "squad-innovation-v3",
                engineSlug: "innovation-crew-v3",
                expertIds: [],
              },
            },
          },
        ]}
      >
        <Routes>
          <Route path="/canvas/:sessionId?/:tab?" element={<CanvasShell />} />
          <Route path="/canvas/triage" element={<div>triage</div>} />
        </Routes>
      </MemoryRouter>
    </RunModeProvider>,
  );
}

/** Canvas em /canvas sem router state: entra em idle (sem prompt, sem triagem). */
function renderIdleCanvas() {
  return render(
    <RunModeProvider>
      <MemoryRouter initialEntries={["/canvas"]}>
        <Routes>
          <Route path="/canvas/:sessionId?/:tab?" element={<CanvasShell />} />
          <Route path="/canvas/triage" element={<div>triage</div>} />
        </Routes>
      </MemoryRouter>
    </RunModeProvider>,
  );
}

beforeEach(() => {
  streamHandlers = null;
  vi.clearAllMocks();
  sessionStorage.clear();
  catalogState.loading = false;
  catalogState.error = null;
  catalogState.empty = false;
});

describe("CanvasView — gates na timeline do chat", () => {
  it("gate: card na timeline, texto do PromptBar aprova com ajuste e volta aos Arquivos", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    // Começa em Arquivos: enquanto processa, é a aba que tem o que mostrar (as
    // fases entram ao vivo); o Entregável só teria um "Processando…".
    expect(screen.getByTestId("canvas").dataset.tab).toBe("files");

    act(() => {
      streamHandlers!.onPhase({
        phase_id: "p2",
        name: "Enquadrar o Problema",
        primitive: "framing",
        text: "doc da fase",
        contributors: [],
      });
      streamHandlers!.onGate({ kind: "framing", phase_id: "p2" });
    });

    // Card pendente no chat + canvas foca o doc em validação na aba Arquivos.
    expect(screen.getByText("Valide o problema e os critérios")).toBeInTheDocument();
    expect(screen.getByTestId("canvas").dataset.tab).toBe("files");
    expect(screen.getByTestId("canvas").dataset.focus).toBe("p2");
    expect(screen.getByTestId("placeholder").textContent).toMatch(/Aprove no card/);
    // O gate escurece o canvas como um modal; o X tira o véu sem responder.
    expect(screen.getByText("O squad precisa da sua validação no chat.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    expect(screen.queryByText("O squad precisa da sua validação no chat.")).not.toBeInTheDocument();

    // Texto no PromptBar vai ao chat da sessão; o motor o classifica como ajuste
    // do gate, responde o gate e retoma (chat-da-sessao-v4, CHT-02).
    askSquadSession.mockResolvedValueOnce({
      answer: "Ajuste registrado na fase Enquadrar. O squad segue daqui com ele.",
      destino: "ajuste_conteudo",
      momento: "gate",
      efeito: { gate: { fase: "p2", retomada: true } },
    });
    fireEvent.click(screen.getByTestId("send-adjust"));
    await waitFor(() =>
      expect(askSquadSession).toHaveBeenCalledWith("sid-1", "troque o peso do critério 2"),
    );
    expect(approveSquadGate).not.toHaveBeenCalled();
    // Registro do gate aprovado (a bolha do usuário também mostra o texto —
    // por isso o match é no formato do registro, com a nota citada).
    await waitFor(() =>
      expect(screen.getByText(/Aprovado · “troque o peso do critério 2”/)).toBeInTheDocument(),
    );
    expect(
      screen.getByText("Ajuste registrado na fase Enquadrar. O squad segue daqui com ele."),
    ).toBeInTheDocument();
    /* Responder devolve a sala aos Arquivos, onde as próximas fases aparecem:
       o Entregável só abre no `ended` (antes ia para o Entregável, que ficava
       em "Processando…" pelo resto da sessão). */
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/arquivos"));
    expect(screen.getByTestId("canvas").dataset.tab).toBe("files");
  });

  it("botão do card aprova sem ajuste", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onGate({ kind: "winner", phase_id: "p5" });
    });
    fireEvent.click(screen.getByRole("button", { name: /Aprovar e continuar/ }));
    await waitFor(() => expect(approveSquadGate).toHaveBeenCalledWith("sid-1", {}));
    await waitFor(() => expect(screen.getByText("Aprovado")).toBeInTheDocument());
  });

  it("pergunta do gate: a opção escolhida responde e retoma, e o registro cita o rótulo", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onGate({
        kind: "framing",
        phase_id: "p2",
        question: {
          prompt: "Qual recorte seguimos?",
          multi: false,
          options: [
            { id: "a", label: "Foco em PJ", description: "" },
            { id: "b", label: "Foco em PF", description: "" },
          ],
        },
      });
    });
    fireEvent.click(screen.getByRole("option", { name: /Foco em PF/ }));
    // O `/approve` do v4 recebe texto: a opção vai pelo rótulo, como ajuste da fase.
    await waitFor(() =>
      expect(approveSquadGate).toHaveBeenCalledWith("sid-1", { adjustment: "Foco em PF" }),
    );
    await waitFor(() => expect(screen.getByText(/Respondido · “Foco em PF”/)).toBeInTheDocument());
  });

  it("conclusão: mensagem final + recibo de artefatos na timeline", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });
    expect(await screen.findByText(/Sessão concluída/)).toBeInTheDocument();
    // Recibo: linha do entregável (título fallback sem data) + linha dos arquivos.
    expect(screen.getByText("Entregável final")).toBeInTheDocument();
    expect(screen.getByText(/Arquivos da sessão/)).toBeInTheDocument();
  });
});

describe("CanvasView — a sessão nova ganha URL (CSU-13/14/15)", () => {
  it("após o create, a URL vira /canvas/<sid>/arquivos", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    await waitFor(() => expect(at()).toBe("/canvas/sid-1/arquivos"));
    expect(screen.getByTestId("canvas").dataset.tab).toBe("files");
  });

  it("a navegação NÃO remonta o canvas nem duplica sessão/stream", async () => {
    renderCanvas();
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/arquivos"));

    // Prova de que não remontou: as mensagens semeadas na criação (antes da
    // navegação) continuam na timeline. Um remount as perderia — e o efeito de
    // entrada tem cleanup que faz setItems([]).
    expect(screen.getByText(/Desafio recebido/)).toBeInTheDocument();
    // Uma sessão criada, um stream aberto — a URL apontar pra sessão não
    // dispara reidratação (selfCreatedId).
    expect(createSquadSession).toHaveBeenCalledTimes(1);
    expect(streamOpened).toHaveBeenCalledTimes(1);
    expect(streamOpened).toHaveBeenCalledWith("sid-1");
  });

  it("a URL segue os eventos do motor: gate → /arquivos, conclusão → /entregavel", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/arquivos"));

    act(() => {
      streamHandlers!.onGate({ kind: "framing", phase_id: "p2" });
    });
    expect(at()).toBe("/canvas/sid-1/arquivos");

    act(() => {
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/entregavel"));
    expect(screen.getByTestId("canvas").dataset.tab).toBe("deliverable");
  });
});

describe("CanvasView — clique nas abas navega (CSU-3)", () => {
  it("Entregável e Arquivos trocam o path da sessão", async () => {
    renderCanvas();
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/arquivos"));

    fireEvent.click(screen.getByTestId("tab-deliverable"));
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/entregavel"));
    expect(screen.getByTestId("canvas").dataset.tab).toBe("deliverable");

    fireEvent.click(screen.getByTestId("tab-files"));
    await waitFor(() => expect(at()).toBe("/canvas/sid-1/arquivos"));
    expect(screen.getByTestId("canvas").dataset.tab).toBe("files");
  });
});

describe("CanvasView — modo de execução via triagem", () => {
  function renderWithTriage(
    initialAuto: boolean,
    triage: Record<string, unknown> | undefined = {
      squadId: "squad-innovation-v3",
      engineSlug: "innovation-crew-v3",
      expertIds: [],
    },
  ) {
    return render(
      <RunModeProvider initialAuto={initialAuto}>
        <MemoryRouter
          initialEntries={[
            { pathname: "/canvas", state: { prompt: "Reduzir filas", triage } },
          ]}
        >
          <Routes>
            <Route path="/canvas/:sessionId?/:tab?" element={<CanvasShell />} />
            <Route path="/canvas/triage" element={<div>triage</div>} />
          </Routes>
        </MemoryRouter>
      </RunModeProvider>,
    );
  }

  it("usa o engineSlug que veio no plano da triagem", async () => {
    renderWithTriage(false);
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][1]).toBe("innovation-crew-v3");
  });

  it("plano sem engineSlug NÃO cria sessão (nada de time default)", async () => {
    renderWithTriage(false, { squadId: "squad-innovation-v3", expertIds: [] });
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(String(toastError.mock.calls[0][0])).toMatch(/não está plugado no motor/i);
    expect(createSquadSession).not.toHaveBeenCalled();
  });

  it("modo automático (contexto) → sessão criada com hitl:false", async () => {
    renderWithTriage(true);
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][2]).toEqual({ hitl: false });
  });

  it("modo manual (default) → hitl:true", async () => {
    renderWithTriage(false);
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][2]).toEqual({ hitl: true });
  });

  it("sem plano de triagem, o prompt vai para a triagem em vez de rodar um time", async () => {
    render(
      <RunModeProvider>
        <MemoryRouter
          initialEntries={[{ pathname: "/canvas", state: { prompt: "Reduzir filas" } }]}
        >
          <Routes>
            <Route path="/canvas/:sessionId?/:tab?" element={<CanvasShell />} />
            <Route path="/canvas/triage" element={<div>triage</div>} />
          </Routes>
        </MemoryRouter>
      </RunModeProvider>,
    );
    await screen.findByText("triage");
    expect(createSquadSession).not.toHaveBeenCalled();
  });
});

describe("CanvasView — checklist na sessão nova", () => {
  /* O caminho da REIDRATAÇÃO (o segundo call site dos handlers, hoje unificados numa
     fábrica só) é exercitado em CanvasView.session.test.tsx, que tem a montagem com
     auth. Provar só um dos dois seria o clássico verde numa amostra de 1. */

  it("sessão nova: o roteiro recebido vira checklist", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onPlan({
        session_id: "sid-1",
        total: 3,
        phases: [
          { phase_id: "1", name: "Enquadramento", index: 1, status: "pending" },
          { phase_id: "2", name: "Debate", index: 2, status: "pending" },
          { phase_id: "__deliverable__", name: "Entregável", index: 3, status: "pending" },
        ],
      });
      streamHandlers!.onProgress({
        phase_id: "2",
        name: "Debate",
        index: 2,
        total: 3,
        status: "running",
        elapsed_s: 5,
      });
    });

    expect(screen.getAllByText(/2 de 3/).length).toBeGreaterThan(0);
  });

});

describe("CanvasView — palco e placeholder por estágio", () => {
  it("idle: empty state no canvas e placeholder de desafio", async () => {
    renderIdleCanvas();
    expect(await screen.findByText("Nenhuma tarefa em andamento")).toBeInTheDocument();
    expect(screen.getByTestId("placeholder").textContent).toBe("Qual desafio vamos trabalhar?");
  });

  it("sessão rodando: canvas do squad e placeholder de contexto", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    expect(screen.getByTestId("canvas")).toBeInTheDocument();
    expect(screen.getByTestId("placeholder").textContent).toBe(
      "Pergunte ou traga um contexto novo para o squad…",
    );
  });

  it("sessão concluída: o chat responde sobre o entregável (ajuste não vira versão aqui)", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });
    await waitFor(() =>
      expect(screen.getByTestId("placeholder").textContent).toBe("Pergunte sobre o entregável…"),
    );
  });
});

describe("CanvasView — roteamento do envio", () => {
  it("idle com time do catálogo selecionado: roda direto, sem passar pela triagem", async () => {
    renderIdleCanvas();
    await screen.findByText("Nenhuma tarefa em andamento");

    fireEvent.click(screen.getByTestId("send-adjust"));

    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession).toHaveBeenCalledWith(
      "troque o peso do critério 2",
      "innovation-crew-v3",
      { hitl: true },
    );
  });

  it("sessão concluída: o texto vira pergunta sobre a sessão (não re-roda nada)", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });

    fireEvent.click(screen.getByTestId("send-adjust"));

    await waitFor(() =>
      expect(askSquadSession).toHaveBeenCalledWith("sid-1", "troque o peso do critério 2"),
    );
    expect(await screen.findByText("resposta do motor")).toBeInTheDocument();
    expect(createSquadSession).toHaveBeenCalledTimes(1);
  });

  it("mensagem em voo: reenvio no gate não dispara uma segunda chamada ao chat", async () => {
    askSquadSession.mockImplementationOnce(() => new Promise<never>(() => {}));
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onGate({ kind: "framing", phase_id: "p2" });
    });

    fireEvent.click(screen.getByTestId("send-adjust"));
    await waitFor(() => expect(askSquadSession).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByTestId("send-adjust"));

    await waitFor(() => expect(askSquadSession).toHaveBeenCalledTimes(1));
    expect(approveSquadGate).not.toHaveBeenCalled();
  });

  it("pergunta no gate: o chat responde e o card continua pendente", async () => {
    askSquadSession.mockResolvedValueOnce({
      answer: "A fase enquadrou o problema em três critérios.",
      destino: "pergunta",
      momento: "gate",
      efeito: null,
    });
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onGate({ kind: "winner", phase_id: "p5" });
    });

    fireEvent.click(screen.getByTestId("send-adjust"));

    expect(
      await screen.findByText("A fase enquadrou o problema em três critérios."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Aprovar e continuar/ })).toBeInTheDocument();
    expect(approveSquadGate).not.toHaveBeenCalled();
  });
});

describe("CanvasView — dedup do stream (reconexão reenvia eventos)", () => {
  it("a mesma fase duas vezes entra uma vez só", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    const phase = {
      phase_id: "p2",
      name: "Enquadrar o Problema",
      primitive: "framing",
      text: "doc da fase",
      contributors: [],
    };

    act(() => {
      streamHandlers!.onPhase(phase);
      streamHandlers!.onPhase({ ...phase });
    });

    expect(screen.getByTestId("canvas").dataset.phases).toBe("1");
  });

  it("o mesmo gate duas vezes vira um card só", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onGate({ kind: "framing", phase_id: "p2" });
      streamHandlers!.onGate({ kind: "framing", phase_id: "p2" });
    });

    expect(screen.getAllByText("Valide o problema e os critérios")).toHaveLength(1);
  });
});

describe("CanvasView — download do entregável", () => {
  /** Âncoras disparadas por `triggerDownload` (jsdom não baixa nada). */
  const downloads: Array<{ name: string; type: string }> = [];
  /** Janela de impressão do fallback HTML — jsdom não implementa `window.open`. */
  let printWindow: {
    document: { write: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> };
    focus: ReturnType<typeof vi.fn>;
    print: ReturnType<typeof vi.fn>;
    onload: (() => void) | null;
  };

  beforeEach(() => {
    downloads.length = 0;
    // jsdom não tem createObjectURL; o blob é lido aqui pra provar o conteúdo.
    URL.createObjectURL = vi.fn((blob: Blob) => {
      downloads.push({ name: "", type: blob.type });
      return "blob:mock";
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads[downloads.length - 1]!.name = this.download;
    });
    printWindow = {
      document: { write: vi.fn(), close: vi.fn() },
      focus: vi.fn(),
      print: vi.fn(),
      onload: null,
    };
    vi.spyOn(window, "open").mockReturnValue(printWindow as unknown as Window);
  });

  /** Sessão concluída com o entregável estruturado que o teste pedir. */
  async function deliveredWith(ended: Record<string, unknown>) {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onEnded({ status: "done", readout_format: "html", ...ended });
    });
    await waitFor(() => expect(screen.getByText(/Sessão concluída/)).toBeInTheDocument());
  }

  it(".md do entregável estruturado: nome do arquivo sai do título curado", async () => {
    await deliveredWith({
      readout: "<h1>x</h1>",
      data: { titulo: "Ações para Reduzir Filas" },
    });

    fireEvent.click(screen.getByTestId("download-md"));

    expect(downloads).toEqual([{ name: "acoes-para-reduzir-filas.md", type: "text/markdown;charset=utf-8" }]);
  });

  it(".md sem dado estruturado cai no texto da síntese", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onPhase({
        phase_id: "p9",
        name: "Síntese",
        primitive: "synthesis",
        text: "## Conclusões\ntexto consolidado",
        contributors: [],
      });
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });

    fireEvent.click(screen.getByTestId("download-md"));

    expect(downloads).toEqual([{ name: "entregavel.md", type: "text/markdown;charset=utf-8" }]);
  });

  it("sem síntese e sem dado, o .md avisa em vez de baixar arquivo vazio", async () => {
    await deliveredWith({ readout: "", data: null });

    fireEvent.click(screen.getByTestId("download-md"));

    expect(downloads).toHaveLength(0);
    expect(toastError).toHaveBeenCalledWith("Sem conteúdo para baixar.");
  });

  it("PDF com dado estruturado imprime o readout nativo (não o HTML do motor)", async () => {
    await deliveredWith({ readout: "<h1>do motor</h1>", data: { titulo: "Plano" } });

    fireEvent.click(screen.getByTestId("download-pdf"));

    expect(printDeliverable).toHaveBeenCalledWith({ titulo: "Plano" });
    expect(window.open).not.toHaveBeenCalled();
  });

  it("PDF sem dado estruturado imprime o HTML do motor numa janela", async () => {
    await deliveredWith({ readout: "<h1>do motor</h1>", data: null });

    fireEvent.click(screen.getByTestId("download-pdf"));

    expect(printDeliverable).not.toHaveBeenCalled();
    expect(printWindow.document.write).toHaveBeenCalledWith("<h1>do motor</h1>");
    expect(printWindow.document.close).toHaveBeenCalled();
    // O print dispara no load da janela (e de novo por timeout, como salvaguarda).
    printWindow.onload!();
    expect(printWindow.print).toHaveBeenCalled();
  });

  it("PDF sem readout nenhum imprime o texto cru da síntese", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onPhase({
        phase_id: "p9",
        name: "Síntese",
        primitive: "synthesis",
        text: "texto consolidado",
        contributors: [],
      });
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });

    fireEvent.click(screen.getByTestId("download-pdf"));

    expect(String(printWindow.document.write.mock.calls[0][0])).toContain("texto consolidado");
  });

  it("PDF sem conteúdo nenhum avisa em vez de abrir janela em branco", async () => {
    await deliveredWith({ readout: "", data: null });

    fireEvent.click(screen.getByTestId("download-pdf"));

    expect(window.open).not.toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("Sem conteúdo para gerar PDF.");
  });

  it("pop-up bloqueado vira aviso, não erro silencioso", async () => {
    vi.mocked(window.open).mockReturnValue(null);
    await deliveredWith({ readout: "<h1>do motor</h1>", data: null });

    fireEvent.click(screen.getByTestId("download-pdf"));

    expect(toastError).toHaveBeenCalledWith("Permita pop-ups para gerar o PDF.");
  });
});

describe("CanvasView — entregável consolidado renomeia a sessão", () => {
  it("título curado vira nome da sessão e é persistido no motor", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onEnded({
        status: "done",
        readout: "<h1>r</h1>",
        readout_format: "html",
        data: { titulo: "Ações para reduzir filas" },
      });
    });

    await waitFor(() =>
      expect(renameSquadSession).toHaveBeenCalledWith("sid-1", "Ações para reduzir filas"),
    );
    // O título vai aos dois lugares: o nome editável do header e o recibo da entrega no
    // chat (e não o fallback genérico).
    expect(screen.getByTitle("Ações para reduzir filas")).toBeInTheDocument();
    expect(screen.getAllByText("Ações para reduzir filas")).toHaveLength(2);
  });

  it("entregável sem título não renomeia nada", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onEnded({
        status: "done",
        readout: "",
        readout_format: "html",
        // "não disponível" é como o motor marca campo sem fonte — não é título.
        data: { titulo: "não disponível" },
      });
    });

    await waitFor(() => expect(screen.getByText(/Sessão concluída/)).toBeInTheDocument());
    expect(renameSquadSession).not.toHaveBeenCalled();
    expect(screen.getByText("Entregável final")).toBeInTheDocument();
  });
});

describe("CanvasView — falhas do motor", () => {
  it("motor sem vagas: mensagem específica, sem sessão criada", async () => {
    createSquadSession.mockRejectedValueOnce(new Error("429 Too Many Requests"));
    renderCanvas();

    expect(await screen.findByText(/vagas de sessão estão ocupadas/)).toBeInTheDocument();
    // Volta pro idle: o desafio pode ser reenviado.
    expect(screen.getByTestId("placeholder").textContent).toBe("Qual desafio vamos trabalhar?");
  });

  it("motor fora do ar: o chat fala com a pessoa, sem endereço nem erro técnico", async () => {
    createSquadSession.mockRejectedValueOnce(new Error("connection refused"));
    renderCanvas();

    expect(await screen.findByText("Não foi possível começar a sessão agora. Tente de novo em instantes.")).toBeInTheDocument();
    expect(screen.queryByText(/localhost/)).not.toBeInTheDocument();
  });

  it("stream perdido: destrava a UI e orienta reabrir pelo histórico", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onError("boom");
    });

    // A sessão nova avisa no chat (a reaberta, não — ver CanvasView.session).
    expect(
      await screen.findByText(/Sem conexão com o motor. A sessão pode continuar no servidor/),
    ).toBeInTheDocument();
    expect(screen.getByTestId("placeholder").textContent).toBe("Pergunte sobre o entregável…");
  });

  it("sessão que termina em erro mostra o motivo", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onEnded({ status: "error", error: "o motor caiu", readout_format: "html" });
    });

    expect(await screen.findByText(/A sessão falhou: o motor caiu/)).toBeInTheDocument();
    // Sem entrega, sem recibo de artefatos na timeline.
    expect(screen.queryByText(/Arquivos da sessão/)).not.toBeInTheDocument();
  });

  it("falha ao retomar o gate vira toast, e o card continua pendente", async () => {
    approveSquadGate.mockRejectedValueOnce(new Error("500"));
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onGate({ kind: "winner", phase_id: "p5" });
    });

    fireEvent.click(screen.getByRole("button", { name: /Aprovar e continuar/ }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        expect.stringContaining("Não foi possível retomar a sessão"),
      ),
    );
    expect(screen.getByRole("button", { name: /Aprovar e continuar/ })).toBeInTheDocument();
  });

  it("proposta no chat: o Confirmar começa a versão nova e abre a sessão dela", async () => {
    askSquadSession.mockResolvedValueOnce({
      answer: "Posso refazer só a síntese do entregável com esse ajuste.",
      destino: "ajuste_forma",
      momento: "entregue",
      efeito: {
        proposta: {
          id: "prop-1",
          tipo: "sintese",
          desde_fase: 5,
          instrucao: "troque o peso do critério 2",
          resumo: "Pediu outro peso no critério 2.",
        },
      },
    });
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });

    fireEvent.click(screen.getByTestId("send-adjust"));
    expect(await screen.findByText("Refazer só a síntese do entregável")).toBeInTheDocument();
    expect(confirmSquadChatProposal).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar e começar a versão nova" }));

    await waitFor(() => expect(confirmSquadChatProposal).toHaveBeenCalledWith("sid-1", "prop-1"));
    await waitFor(() => expect(at()).toBe("/canvas/sid-2/arquivos"));
    // A timeline desta sessão sai: a sala da versão nova semeia o histórico da linhagem.
    expect(screen.queryByText("Refazer só a síntese do entregável")).not.toBeInTheDocument();
  });

  it("follow-up sai com o cliente selecionado agora, não o da primeira renderização", async () => {
    // Ajuste da revisão: o currentTenantId faltava nas dependências do sendFollowUp.
    clientesDoStream.length = 0;
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    tenantDeTeste.atual = "tenant-b";
    try {
      act(() => {
        streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
      });

      fireEvent.click(screen.getByTestId("send-adjust"));

      await waitFor(() => expect(clientesDoStream).toEqual(["tenant-b"]));
    } finally {
      tenantDeTeste.atual = "tenant-de-teste";
    }
  });

  it("follow-up que falha responde no próprio balão", async () => {
    askSquadSession.mockRejectedValueOnce(new Error("timeout"));
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    act(() => {
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });

    fireEvent.click(screen.getByTestId("send-adjust"));

    expect(await screen.findByText(/Não foi possível responder agora/)).toBeInTheDocument();
  });
});

describe("CanvasView — anexos, time do menu e compartilhamento", () => {
  it("anexos do composer entram na base da sessão, sem repetir", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    fireEvent.click(screen.getByTestId("attach"));
    // O PromptBar reenvia a lista inteira a cada anexo — o canvas dedupa por id.
    fireEvent.click(screen.getByTestId("attach"));

    expect(screen.getByTestId("canvas").dataset.attachments).toBe("att-1,att-2");
  });

  it("o menu / troca o time do próximo envio; limpar mantém o anterior", async () => {
    renderIdleCanvas();
    await screen.findByText("Nenhuma tarefa em andamento");

    fireEvent.click(screen.getByTestId("slash-clear"));
    fireEvent.click(screen.getByTestId("slash-pick"));
    fireEvent.click(screen.getByTestId("send-adjust"));

    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][1]).toBe("innovation-crew-v3");
  });

  it("baixar só libera com a sessão entregue", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());
    expect(screen.getByTestId("janela").dataset.downloadDisabled).toBe("true");

    act(() => {
      streamHandlers!.onPhase({ phase_id: "p1", name: "Análise", primitive: "convene", text: "texto", contributors: [] });
      streamHandlers!.onEnded({ status: "done", readout: "", readout_format: "html", data: null });
    });
    await waitFor(() => expect(screen.getByTestId("janela").dataset.downloadDisabled).toBe("false"));
  });

  it("encerrada antes de concluir alguma fase: nada a baixar, e o chat não promete arquivos", async () => {
    renderCanvas();
    await waitFor(() => expect(streamHandlers).not.toBeNull());

    act(() => {
      streamHandlers!.onEnded({ status: "interrupted", readout: "", readout_format: "html", data: null });
    });

    expect(await screen.findByText("Sessão encerrada antes de concluir alguma fase.")).toBeInTheDocument();
    expect(screen.getByTestId("janela").dataset.downloadDisabled).toBe("true");
  });
});

describe("CanvasView — catálogo indisponível", () => {
  it("carregando: canvas em espera, sem empty state", async () => {
    catalogState.loading = true;
    renderIdleCanvas();
    expect(await screen.findByText("Carregando catálogo…")).toBeInTheDocument();
    expect(screen.queryByText("Nenhuma tarefa em andamento")).not.toBeInTheDocument();
  });

  it("carregado e vazio (cliente sem squad na audiência): o canvas monta", async () => {
    catalogState.empty = true;
    renderIdleCanvas();
    expect(await screen.findByText("Nenhuma tarefa em andamento")).toBeInTheDocument();
    expect(screen.queryByText("Carregando catálogo…")).not.toBeInTheDocument();
  });

  it("falha: mensagem de erro e botão que tenta de novo", async () => {
    catalogState.error = "boom";
    renderIdleCanvas();
    expect(
      await screen.findByText("Não foi possível carregar o catálogo de squads."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Tentar de novo/ }));

    expect(catalogRefresh).toHaveBeenCalled();
  });
});
