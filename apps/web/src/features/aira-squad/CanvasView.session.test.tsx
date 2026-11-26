/**
 * CanvasView — reidratação da sessão endereçada pela URL (`/canvas/<id>/<aba>`).
 *
 * Arquivo separado do `CanvasView.test.tsx` de propósito: aquele harness monta
 * pelo `router state` com `prompt`/`triage` e **sem `<StrictMode>`**. Este monta
 * na URL da sessão e SOB StrictMode, que é onde o bug de requisição duplicada
 * existe — medido: `render()` sob StrictMode invoca os efeitos 2x (como o browser),
 * `renderHook({wrapper})` invoca 1x. Sem o StrictMode aqui, SQSD-1 passa contra o
 * código antigo e não prova nada.
 *
 * O harness monta a rota REAL do App (`/canvas/:sessionId?/:tab?`, params
 * opcionais) — é ela que garante que /canvas e /canvas/<id>/<aba> são a MESMA
 * rota, e portanto que ganhar o id não remonta o canvas.
 *
 * Espiona `@/lib/api` (`apiFetch`) e não `getSquadSession`: é o ponto por onde as
 * duas versões passam — a antiga via `getSquadSession`, a nova via `useFetch`.
 */

import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { StrictMode } from "react";

// `API_BASE`: o chat da sessão (`askSquadSessionStream`) chama o `fetch` com ele; sem a
// chave no mock, o acesso lança e o chat cai no reenvio pelo `apiFetch`.
vi.mock("@/lib/env", () => ({
  API_BASE: "",
  CREW_ENGINE_ENABLED: true,
  PREVIEW_SQUADS_ENABLED: false,
  RUN_MODE_TOGGLE_ENABLED: true,
}));
// O token é mutável: girá-lo re-busca o detail da sessão (o `useFetch` o tem na chave).
const auth = vi.hoisted(() => ({ accessToken: "test-token" }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: auth.accessToken }) }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock("@/lib/api", () => ({
  apiFetch: vi.fn(),
  // O CanvasView importa ApiError indiretamente (isEngineBusy); mantém a classe.
  ApiError: class ApiError extends Error {
    constructor(
      public readonly status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));

// Assinatura explícita: sem ela `mock.calls[0][0]` é tupla vazia para o tsc.
const streamSquadSession = vi.hoisted(() =>
  vi.fn((_sessionId: string, _handlers?: unknown, _token?: string | null) => ({
    close: vi.fn(),
  })),
);
vi.mock("./lib/squad-engine", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  streamSquadSession,
}));

// Leva o placeholder, o slot da barra e o lugar do enviar (o Pausar e a seta que retoma,
// PAU-01). O botão "enviar (teste)" manda `mensagemDoTeste.texto` pelo `onSubmit`.
const mensagemDoTeste = vi.hoisted(() => ({ texto: "" }));
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: ({
    placeholder,
    toolbarSlot,
    stopAction,
    onSubmit,
  }: {
    placeholder?: string;
    toolbarSlot?: React.ReactNode;
    stopAction?: React.ReactNode;
    onSubmit?: (text: string) => void;
  }) => (
    <div data-testid="promptbar" data-placeholder={placeholder} data-stop={stopAction ? "sim" : "nao"}>
      {toolbarSlot}
      {stopAction}
      <button type="button" onClick={() => onSubmit?.(mensagemDoTeste.texto)}>
        enviar (teste)
      </button>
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

// Expõe como data-attrs tudo que prova que o detail foi aplicado (SQSD-2).
vi.mock("./components/SquadSessionCanvas", () => ({
  SquadSessionCanvas: ({
    tab,
    title,
    phases,
    error,
    running,
    momento,
  }: {
    tab: string;
    title: string;
    phases: Array<unknown>;
    error: string | null;
    running: boolean;
    momento?: string | null;
  }) => (
    <div
      data-testid="canvas"
      data-tab={tab}
      data-title={title}
      data-phases={phases.length}
      data-error={error ?? ""}
      data-running={String(running)}
      data-momento={momento ?? ""}
    />
  ),
}));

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
  return {
    useSquadCatalog: () => ({
      experts: [],
      squads: [squad],
      liveSquads: [squad],
      previewSquads: [],
      triageScript: null,
      loading: false,
      error: null,
      refresh: () => {},
      squadById: () => squad,
      expertById: () => undefined,
      expertsOf: () => [],
      leadOf: () => undefined,
      engineSlugOf: () => "innovation-crew-v3",
    }),
  };
});

/** Escopo de cliente do harness. Mutável por teste (ver MTFG-03 abaixo). */
const tenantScope = vi.hoisted(() => ({
  currentTenantId: "tenant-de-teste" as string | null,
  isMjvAdmin: false,
}));

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
// `useTenantScope` também é substituído: o real lê o contexto do `TenantProvider`
// (ausente neste harness, o hook lançaria). A regra reproduzida é a mesma do real —
// só o `mjv-admin` sem cliente adia.
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return {
    ...actual,
    useTenant: () => ({ currentTenantId: tenantScope.currentTenantId }),
    useTenantScope: () => ({
      deferred: tenantScope.isMjvAdmin && tenantScope.currentTenantId === null,
      customerHeaders: tenantScope.currentTenantId
        ? { "x-customer-id": tenantScope.currentTenantId }
        : undefined,
      scopeKey: tenantScope.currentTenantId ?? "",
    }),
  };
});

import { apiFetch, ApiError } from "@/lib/api";
import { RunModeProvider } from "@/providers/RunModeProvider";
import { CanvasView } from "./CanvasView";

const apiFetchMock = vi.mocked(apiFetch);

const SESSION_ID = "d095687e35da";
const SESSION_PATH = `/squad/v1/session/${SESSION_ID}`;

/** Detail do motor. `status` é o que decide reatachar o stream ou só reidratar. */
function detail(over: Record<string, unknown> = {}) {
  return {
    session_id: SESSION_ID,
    squad: "squad-innovation-v3",
    recipe: "innovation-crew-v3",
    challenge: "Reduzir filas no caixa",
    status: "done",
    error: null,
    artifacts: [
      { phase_id: "p1", title: "Enquadramento", text: "texto 1" },
      { phase_id: "p2", title: "Ideação", text: "texto 2" },
    ],
    readout: "<h1>Readout</h1>",
    readout_format: "html",
    deliverable: null,
    ...over,
  };
}

function Probe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

const at = () => screen.getByTestId("location").textContent;

function renderSession(
  path: string | { pathname: string; state?: unknown } = `/canvas/${SESSION_ID}/entregavel`,
) {
  return render(
    <StrictMode>
      <RunModeProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/canvas/:sessionId?/:tab?"
              element={
                <>
                  <CanvasView />
                  <Probe />
                </>
              }
            />
            <Route path="/canvas/triage" element={<div>triage</div>} />
          </Routes>
        </MemoryRouter>
      </RunModeProvider>
    </StrictMode>,
  );
}

describe("CanvasView — versões do entregável (CHT-13, CHT-18)", () => {
  const detalhe = (id: string) => ({
    session_id: id,
    squad: "Comitê",
    squad_slug: "comite",
    recipe: "",
    challenge: "Desafio",
    status: "done",
    error: null,
    artifacts: [],
    readout: "readout",
    readout_format: "markdown",
    versao: id === "sid-2" ? 2 : 1,
    root_session_id: "sid-1",
  });
  const versoes = [
    { session_id: "sid-1", versao: 1, status: "done", criada_em: "2026-11-01T12:00:00Z", derivacao: null },
    {
      session_id: "sid-2",
      versao: 2,
      status: "done",
      criada_em: "2026-11-01T13:00:00Z",
      derivacao: { tipo: "sintese", desde_fase: 5, instrucao: "x" },
    },
  ];

  it("com a versão nova ainda rodando, o histórico já leva de volta à concluída", async () => {
    // Ajuste da revisão: as versões só carregavam com a sessão entregue, e a v1 ficava só
    // pela URL enquanto a v2 rodava.
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path.endsWith("/versions")) return [versoes[0], { ...versoes[1], status: "running" }];
      if (path.endsWith("/chat")) return [];
      if (path.endsWith("/session/sid-2")) return { ...detalhe("sid-2"), status: "running" };
      if (path.endsWith("/session/sid-1")) return detalhe("sid-1");
      return [];
    });
    const user = userEvent.setup();
    renderSession("/canvas/sid-2/arquivos");

    await user.click(await screen.findByRole("button", { name: "Histórico de versões" }));
    expect(await screen.findByRole("menuitem", { name: /Versão 1/ })).toBeInTheDocument();
  });

  it("voltar a uma versão já aberta semeia o histórico do chat de novo", async () => {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path.endsWith("/versions")) return versoes;
      if (path.endsWith("/chat")) {
        return path.includes("sid-1")
          ? [{ role: "user", text: "oi da versão 1" }]
          : [{ role: "user", text: "oi da versão 2" }];
      }
      if (path.endsWith("/session/sid-1")) return detalhe("sid-1");
      if (path.endsWith("/session/sid-2")) return detalhe("sid-2");
      return [];
    });
    const user = userEvent.setup();
    renderSession("/canvas/sid-1/entregavel");
    expect(await screen.findByText("oi da versão 1")).toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: "Histórico de versões" }));
    await user.click(await screen.findByRole("menuitem", { name: /Versão 2/ }));
    expect(await screen.findByText("oi da versão 2")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Histórico de versões" }));
    await user.click(await screen.findByRole("menuitem", { name: /Versão 1/ }));

    expect(await screen.findByText("oi da versão 1")).toBeInTheDocument();
    expect(screen.queryByText("oi da versão 2")).not.toBeInTheDocument();
  });
});

/** Quantas vezes o GET do detail saiu (ignora outros paths). */
function sessionGets(): number {
  return apiFetchMock.mock.calls.filter(([path]) => String(path) === SESSION_PATH).length;
}

const canvas = () => screen.getByTestId("canvas");

/** As bolhas do chat com este texto. O cabeçalho também mostra o nome da sessão
    (derivado do desafio), num elemento com `title`; a bolha não tem. */
const bolhas = (text: string) =>
  screen.queryAllByText(text).filter((el) => !el.closest("[title]"));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  tenantScope.currentTenantId = "tenant-de-teste";
  tenantScope.isMjvAdmin = false;
  auth.accessToken = "test-token";
  apiFetchMock.mockResolvedValue(detail());
});

describe("CanvasView — sessão reaberta do histórico", () => {
  it("SQSD-1: pede o detail UMA vez sob StrictMode (eram 2)", async () => {
    renderSession();

    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));

    expect(sessionGets()).toBe(1);
  });

  it("SQSD-2: o canvas monta com o detail — não fica em branco após o teardown", async () => {
    renderSession();

    // Título derivado do challenge, fases do detail, sem erro: o detail foi
    // aplicado DEPOIS do cleanup do primeiro invoke do StrictMode. Este é o caso
    // que pega a armadilha da guarda ingênua (estado zerado e nunca remontado).
    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));
    expect(canvas().getAttribute("data-title")).toBeTruthy();
    expect(canvas()).toHaveAttribute("data-error", "");
    expect(canvas()).toHaveAttribute("data-running", "false");
  });

  it("SQSD-3: sessão running reatacha exatamente um stream SSE", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));

    renderSession(`/canvas/${SESSION_ID}/arquivos`);

    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    expect(streamSquadSession.mock.calls[0][0]).toBe(SESSION_ID);
    // A aba é a da URL (quem abre a sessão escolhe pelo status; ver
    // initialSessionTab). Aqui: link em /arquivos, é onde as fases aparecem.
    await waitFor(() => expect(canvas()).toHaveAttribute("data-tab", "files"));
    expect(sessionGets()).toBe(1);
  });

  it("SQSD-3c: a sessão REABERTA recebe o mesmo checklist da sessão nova", async () => {
    /* Os handlers do stream existiam duplicados — um bloco no início da sessão, outro
       aqui na reidratação — e agora vêm de uma fábrica só. Este teste é o outro lado da
       amostra: sem ele, uma regressão no caminho reaberto (F5, deep-link, rotação de
       token) passaria despercebida, que é exatamente o caminho menos exercitado. */
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));

    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));

    // O mock é hoisted e não tipado; o cast declara o contrato que se está afirmando.
    const handlers = streamSquadSession.mock.calls[0][1] as {
      onPlan: (p: unknown) => void;
      onProgress: (p: unknown) => void;
      onToken?: unknown;
    };
    expect(typeof handlers.onPlan).toBe("function");
    expect(typeof handlers.onProgress).toBe("function");
    // `onToken` saiu do contrato: o backend não publica mais fragmento de texto.
    expect(handlers.onToken).toBeUndefined();

    act(() => {
      handlers.onPlan({
        session_id: SESSION_ID,
        total: 2,
        phases: [
          { phase_id: "1", name: "Enquadramento", index: 1, status: "done" },
          { phase_id: "2", name: "Debate", index: 2, status: "pending" },
        ],
      });
      handlers.onProgress({
        phase_id: "2",
        name: "Debate",
        index: 2,
        total: 2,
        status: "running",
        elapsed_s: 4,
      });
    });

    expect(screen.getAllByText(/2 de 2/).length).toBeGreaterThan(0);
  });

  it("SQSD-3b: sessão running em /entregavel NÃO é desviada — a URL manda (CSU-1)", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));

    renderSession(`/canvas/${SESSION_ID}/entregavel`);

    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    expect(canvas()).toHaveAttribute("data-tab", "deliverable");
    expect(at()).toBe(`/canvas/${SESSION_ID}/entregavel`);
  });

  it("SQSD-3d: o handoff da triagem preserva a conversa no topo da timeline", async () => {
    /* Único caminho em que o chat NÃO começa do zero: a triagem entrega a sessão
       já criada e passa as mensagens pelo router state (memória, some no F5). */
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));

    renderSession({
      pathname: `/canvas/${SESSION_ID}/arquivos`,
      state: {
        handoffMessages: [
          {
            id: "m1",
            role: "user",
            content: "Preciso reduzir as filas do caixa",
            sources_used: [],
            created_at: "2026-08-01T10:00:00.000Z",
          },
          {
            id: "m2",
            role: "assistant",
            content: "Entendi o desafio e montei o time.",
            sources_used: [],
            created_at: "2026-08-01T10:00:01.000Z",
          },
        ],
      },
    });

    expect(await screen.findByText("Preciso reduzir as filas do caixa")).toBeInTheDocument();
    expect(screen.getByText("Entendi o desafio e montei o time.")).toBeInTheDocument();
    // Copy de continuidade — não a de "sessão aberta do histórico".
    expect(screen.getByText(/O squad está trabalhando\. As fases vão surgindo/)).toBeInTheDocument();
    expect(screen.queryByText(/Pergunte sobre eles por aqui/)).not.toBeInTheDocument();
  });

  it("SQSD-3e: sessão do histórico abre o chat com o desafio e o contexto recolhido (SDC-02/03)", async () => {
    apiFetchMock.mockResolvedValue(
      detail({ challenge_context: "## Anexos\n\nPlanilha de filas por agência." }),
    );

    renderSession();

    await waitFor(() => expect(bolhas("Reduzir filas no caixa")).toHaveLength(1));
    const bloco = screen.getByRole("button", { name: /Contexto dos documentos anexados/ });
    expect(bloco).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Planilha de filas por agência.")).not.toBeInTheDocument();
    // Ordem: desafio → contexto → abertura do histórico.
    const texto = screen.getByText(/Contexto dos documentos anexados/).closest("[data-radix-scroll-area-viewport]")?.textContent ?? "";
    expect(texto.indexOf("Reduzir filas no caixa")).toBeGreaterThanOrEqual(0);
    expect(texto.indexOf("Reduzir filas no caixa")).toBeLessThan(
      texto.indexOf("Contexto dos documentos anexados"),
    );
    expect(texto.indexOf("Contexto dos documentos anexados")).toBeLessThan(
      texto.search(/O entregável está na aba Entregável/),
    );

    act(() => bloco.click());
    expect(await screen.findByText("Planilha de filas por agência.")).toBeInTheDocument();
  });

  it("SQSD-3f: sem contexto, só a bolha do desafio — nenhum bloco (SDC-04)", async () => {
    apiFetchMock.mockResolvedValue(detail({ challenge_context: null }));

    renderSession();

    await waitFor(() => expect(bolhas("Reduzir filas no caixa")).toHaveLength(1));
    expect(screen.queryByText(/Contexto dos documentos anexados/)).not.toBeInTheDocument();
  });

  it("SQSD-3g: o handoff da triagem não repete a bolha do desafio; o contexto vem logo depois dela", async () => {
    apiFetchMock.mockResolvedValue(
      detail({ status: "running", challenge_context: "Resumo dos anexos." }),
    );

    renderSession({
      pathname: `/canvas/${SESSION_ID}/arquivos`,
      state: {
        handoffMessages: [
          {
            id: "m1",
            role: "user",
            content: "  Reduzir filas no caixa ",
            sources_used: [],
            created_at: "2026-08-01T10:00:00.000Z",
          },
          {
            id: "m2",
            role: "assistant",
            content: "Entendi o desafio e montei o time.",
            sources_used: [],
            created_at: "2026-08-01T10:00:01.000Z",
          },
        ],
      },
    });

    expect(await screen.findByText("Entendi o desafio e montei o time.")).toBeInTheDocument();
    expect(bolhas("Reduzir filas no caixa")).toHaveLength(1);
    const texto = screen.getByText(/Contexto dos documentos anexados/).closest("[data-radix-scroll-area-viewport]")?.textContent ?? "";
    expect(texto.indexOf("Reduzir filas no caixa")).toBeGreaterThanOrEqual(0);
    expect(texto.indexOf("Reduzir filas no caixa")).toBeLessThan(
      texto.indexOf("Contexto dos documentos anexados"),
    );
    expect(texto.indexOf("Contexto dos documentos anexados")).toBeLessThan(
      texto.indexOf("Entendi o desafio e montei o time."),
    );
  });

  it("SQSD-4: sessão concluída não abre stream; erro do motor vira squadError", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "error", error: "o motor caiu" }));

    renderSession();

    await waitFor(() => expect(canvas()).toHaveAttribute("data-error", "o motor caiu"));
    expect(streamSquadSession).not.toHaveBeenCalled();
    expect(canvas()).toHaveAttribute("data-running", "false");
  });

  it("SQSD-5: falha no GET mostra o erro e não trava em working", async () => {
    apiFetchMock.mockRejectedValue(new Error("500 no motor"));

    renderSession();

    await waitFor(() => expect(canvas()).toHaveAttribute("data-error", "500 no motor"));
    expect(canvas()).toHaveAttribute("data-running", "false");
    expect(streamSquadSession).not.toHaveBeenCalled();
  });

  it("SQSD-6: awaiting com paused_gate reapresenta o gate e foca Arquivos (CSU-11)", async () => {
    // SquadGate tem só `kind` e `phase_id`; o texto do card sai do `kind`
    // (GateChatCard), não de um título vindo do motor.
    apiFetchMock.mockResolvedValue(
      detail({ status: "awaiting", paused_gate: { kind: "framing", phase_id: "p2" } }),
    );

    // Abre em /entregavel: um gate pendente é decisão do usuário sobre um doc,
    // então este é o único caso em que a reidratação troca a aba — e a URL
    // acompanha (replace).
    renderSession(`/canvas/${SESSION_ID}/entregavel`);

    await waitFor(() => expect(canvas()).toHaveAttribute("data-tab", "files"));
    expect(at()).toBe(`/canvas/${SESSION_ID}/arquivos`);
    expect(await screen.findByText("Valide o problema e os critérios")).toBeInTheDocument();
  });

  it("SQSD-7: desmontar fecha o stream aberto", async () => {
    const close = vi.fn();
    streamSquadSession.mockReturnValue({ close });
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));

    const { unmount } = renderSession();
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));

    unmount();

    expect(close).toHaveBeenCalled();
  });

  it("SQSD-8: URL sem aba redireciona para /entregavel com replace (CSU-2)", async () => {
    renderSession(`/canvas/${SESSION_ID}`);

    await waitFor(() => expect(at()).toBe(`/canvas/${SESSION_ID}/entregavel`));
    expect(canvas()).toHaveAttribute("data-tab", "deliverable");
    // A sessão é carregada mesmo assim (o redirect não cancela a reidratação).
    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));
  });

  it("SQSD-9: slug de aba inválido cai em /entregavel", async () => {
    renderSession(`/canvas/${SESSION_ID}/xpto`);

    await waitFor(() => expect(at()).toBe(`/canvas/${SESSION_ID}/entregavel`));
  });
});

describe("CanvasView — fim da persistência em storage (CSU-8/CSU-9)", () => {
  it("SQSD-10: sessão antiga no sessionStorage é IGNORADA — nenhum GET sai em /canvas", async () => {
    // Chave do deploy anterior. O código não a lê mais: sem id na URL, o canvas
    // abre idle e não busca sessão nenhuma.
    sessionStorage.setItem(
      "aira-squad:session",
      JSON.stringify({ squadSessionId: SESSION_ID, prompt: "desafio antigo" }),
    );

    renderSession("/canvas");

    await waitFor(() => expect(at()).toBe("/canvas"));
    expect(sessionGets()).toBe(0);
    expect(streamSquadSession).not.toHaveBeenCalled();
    expect(screen.queryByTestId("canvas")).not.toBeInTheDocument();
  });

  it("SQSD-11: o canvas não escreve nada em storage", async () => {
    renderSession();

    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));

    expect(sessionStorage.length).toBe(0);
    expect(localStorage.length).toBe(0);
  });
});

describe("CanvasView — segmento reservado não é sessão (CSU-7)", () => {
  it("SQSD-12: /canvas/squads volta para / sem pedir detail de sessão", async () => {
    render(
      <StrictMode>
        <RunModeProvider>
          <MemoryRouter initialEntries={["/canvas/squads"]}>
            <Routes>
              <Route
                path="/canvas/:sessionId?/:tab?"
                element={
                  <>
                    <CanvasView />
                    <Probe />
                  </>
                }
              />
              <Route path="/" element={<Probe />} />
            </Routes>
          </MemoryRouter>
        </RunModeProvider>
      </StrictMode>,
    );

    await waitFor(() => expect(at()).toBe("/"));
    expect(
      apiFetchMock.mock.calls.filter(([p]) => String(p).startsWith("/squad/v1/session/")),
    ).toHaveLength(0);
  });
});

describe("CanvasView — deep link sem cliente selecionado (MTFG-03)", () => {
  it("SQSD-13: mjv-admin sem cliente NÃO busca o detail da sessão da URL", async () => {
    /* Sem cliente, o `x-customer-id` não vai no GET e o motor resolveria o customer
       DEFAULT do usuário MJV — a sessão de OUTRO tenant apareceria (ou daria 404).
       O deep link espera o cliente ser escolhido em vez de buscar sem escopo. */
    tenantScope.isMjvAdmin = true;
    tenantScope.currentTenantId = null;

    renderSession();

    // O canvas monta (o id da URL liga a sessão), mas nenhum GET de detail sai.
    await waitFor(() => expect(screen.getByTestId("canvas")).toBeInTheDocument());
    expect(sessionGets()).toBe(0);
    expect(streamSquadSession).not.toHaveBeenCalled();
  });

  it("SQSD-14: mjv-admin COM cliente busca o detail normalmente", async () => {
    tenantScope.isMjvAdmin = true;
    tenantScope.currentTenantId = "tenant-de-teste";

    renderSession();

    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));
    expect(sessionGets()).toBe(1);
  });
});

describe("CanvasView — pausar, retomar e cancelar (spec api-ai-squad-v4-pausar-sessao)", () => {
  const pauseCalls = () =>
    apiFetchMock.mock.calls.filter(([path]) => String(path).endsWith("/pause"));

  it("PAU-15: sessão reaberta pausada mostra a seta que retoma no lugar do enviar, a faixa e o chat aberto, sem encerrar na sala", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "paused", pausing: false }));

    renderSession(`/canvas/${SESSION_ID}/arquivos`);

    // Pausada segue viva: o stream reatacha para ouvir o `pause running` e o `ended`.
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    expect(await screen.findByRole("button", { name: "Retomar o squad" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pausar o squad" })).not.toBeInTheDocument();
    // Encerrar não mora na sala: é um item do menu da sessão na biblioteca.
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    // A faixa diz o momento, e não a regra da vaga do cliente.
    const faixa = screen.getAllByRole("status").find((el) => /Pausada|Sessão pausada/.test(el.textContent ?? ""));
    expect(faixa).toBeDefined();
    expect(faixa).not.toHaveTextContent(/outras sessões/);
    expect(screen.getByTestId("promptbar")).toHaveAttribute(
      "data-placeholder",
      "Pergunte ou traga um contexto para retomar…",
    );
    // A seta que retoma ocupa o lugar do enviar com o campo vazio; ao digitar, o PromptBar devolve o enviar.
    expect(screen.getByTestId("promptbar")).toHaveAttribute("data-stop", "sim");
  });

  it("na pausa, mandar uma pergunta responde e retoma o squad", async () => {
    apiFetchMock.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path.endsWith("/pause")) return { session_id: SESSION_ID, status: "running", queue_position: 0 };
      if (path.endsWith("/chat") || path.endsWith("/versions")) return [];
      return detail({ status: "paused", pausing: false });
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ answer: "A Análise ainda está em andamento.", destino: "pergunta", momento: "pausada" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const user = userEvent.setup();
    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await screen.findByRole("button", { name: "Retomar o squad" });

    mensagemDoTeste.texto = "o squad já produziu?";
    await user.click(screen.getByRole("button", { name: "enviar (teste)" }));

    expect(await screen.findByText("A Análise ainda está em andamento.")).toBeInTheDocument();
    await waitFor(() =>
      expect(pauseCalls().map(([, init]) => (init as { method?: string }).method)).toEqual(["DELETE"]),
    );
    fetchMock.mockRestore();
  });

  it("PAU-02/05/11: Pausar sai sem diálogo; o stream confirma e Retomar devolve a sessão", async () => {
    apiFetchMock.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (path.endsWith("/pause")) {
        return init?.method === "DELETE"
          ? { session_id: SESSION_ID, status: "running", queue_position: 0 }
          : { session_id: SESSION_ID, status: "pausing" };
      }
      if (path.endsWith("/chat") || path.endsWith("/versions")) return [];
      return detail({ status: "running" });
    });
    const user = userEvent.setup();
    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    const handlers = streamSquadSession.mock.calls[0][1] as {
      onPause: (p: { status: string }) => void;
    };

    // Rodando, o encerrar não existe: só o Pausar, no lugar do enviar.
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Pausar o squad" }));

    expect(pauseCalls()).toHaveLength(1);
    expect((pauseCalls()[0][1] as { method?: string }).method).toBe("POST");
    expect(await screen.findByRole("button", { name: "Pausando…" })).toBeDisabled();

    act(() => handlers.onPause({ status: "paused" }));
    // O aviso do sistema entra no chat uma vez, e o reenvio do frame não o repete.
    expect(await screen.findByText("Sessão pausada.")).toBeInTheDocument();
    act(() => handlers.onPause({ status: "paused" }));
    expect(screen.getAllByText("Sessão pausada.")).toHaveLength(1);
    // Pausada, a sala segue sem encerrar: o gesto sem volta mora na biblioteca.
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Retomar o squad" }));

    expect(pauseCalls()).toHaveLength(2);
    expect((pauseCalls()[1][1] as { method?: string }).method).toBe("DELETE");
    expect(await screen.findByRole("button", { name: "Pausar o squad" })).toBeEnabled();
  });

  it("CAN-04: encerrada não é falha — o chat diz 'Sessão encerrada', não 'erro desconhecido'", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));
    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    const handlers = streamSquadSession.mock.calls[0][1] as {
      onEnded: (e: { status: string }) => void;
    };

    act(() => handlers.onEnded({ status: "interrupted" }));

    expect(await screen.findByText(/Sessão encerrada/)).toBeInTheDocument();
    expect(screen.queryByText(/A sessão falhou/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    // Final: a conversa fica só leitura, sem campo de digitar.
    expect(screen.queryByTestId("promptbar")).not.toBeInTheDocument();
  });

  it("cancelada reaberta pelo histórico também abre sem o campo de digitar", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "interrupted" }));

    renderSession(`/canvas/${SESSION_ID}/arquivos`);

    expect(await screen.findByText(/foi encerrada antes de consolidar/)).toBeInTheDocument();
    expect(screen.queryByTestId("promptbar")).not.toBeInTheDocument();
  });

  it("falha de verdade continua dizendo o erro", async () => {
    apiFetchMock.mockResolvedValue(detail({ status: "running" }));
    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    const handlers = streamSquadSession.mock.calls[0][1] as {
      onEnded: (e: { status: string; error?: string }) => void;
    };

    act(() => handlers.onEnded({ status: "error", error: "limite de custo" }));

    expect(await screen.findByText("A sessão falhou: limite de custo.")).toBeInTheDocument();
    expect(screen.getByTestId("promptbar")).toBeInTheDocument(); // só a encerrada some
  });

  it("sessão concluída não mostra os controles", async () => {
    apiFetchMock.mockResolvedValue(detail());

    renderSession(`/canvas/${SESSION_ID}/arquivos`);

    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));
    expect(screen.queryByRole("button", { name: "Pausar o squad" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
  });
});

describe("CanvasView — contexto novo com a sessão em curso (pausar-sessao, Parte 2)", () => {
  const CARD = {
    id: "ctx-1",
    resumo: "O público mudou para PMEs.",
    fase_atual: { n: 2, chave: "p2", nome: "Ideação" },
    sugerida: null,
    fases_anteriores: [{ n: 1, chave: "p1", nome: "Enquadramento" }],
    total_fases: 3,
    estado: "pendente",
    escolha: null,
  };
  const PLANO = {
    session_id: SESSION_ID,
    total: 3,
    phases: [
      { phase_id: "p1", name: "Enquadramento", index: 1, status: "done" },
      { phase_id: "p2", name: "Ideação", index: 2, status: "running" },
      { phase_id: "__deliverable__", name: "Entregável", index: 3, status: "pending" },
    ],
  };
  const choiceCalls = () => apiFetchMock.mock.calls.filter(([path]) => String(path).includes("/context/"));

  /** Sessão rodando aberta pela URL; devolve os handlers do stream. */
  async function abrirRodando(choice: (init?: { body?: string }) => unknown) {
    apiFetchMock.mockImplementation(async (path: string, init?: { body?: string }) => {
      if (path.includes("/context/")) return choice(init);
      if (path.endsWith("/chat") || path.endsWith("/versions")) return [];
      return detail({ status: "running" });
    });
    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(canvas()).toHaveAttribute("data-phases", "2"));
    return streamSquadSession.mock.calls[0][1] as {
      onPlan: (p: unknown) => void;
      onProgress: (p: unknown) => void;
      onRewind: (r: unknown) => void;
    };
  }

  /** Manda uma mensagem pelo chat; o `POST /chat` do v4 responde JSON com o card. */
  async function mandarContexto(user: ReturnType<typeof userEvent.setup>) {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "Recebi um contexto novo. Até onde ele vale?",
          destino: "contexto_novo",
          momento: "rodando",
          efeito: { escolha_contexto: CARD },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    mensagemDoTeste.texto = "O público mudou para PMEs.";
    await user.click(screen.getByRole("button", { name: "enviar (teste)" }));
    expect(await screen.findByText("Recebi um contexto novo. Até onde ele vale?")).toBeInTheDocument();
    // Um POST só: a resposta JSON não é reenviada (a mensagem era gravada duas vezes).
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  }

  it("a resposta com escolha_contexto empilha o card; Aplicar refaz desde a fase e confirma no chat", async () => {
    const handlers = await abrirRodando(() => ({
      session_id: SESSION_ID,
      status: "running",
      opcao: "refazer",
      desde_fase: 1,
      fase: "p1",
      mensagem: "Refazendo desde a fase 1 (Enquadramento) com o contexto novo.",
    }));
    act(() => handlers.onPlan(PLANO));
    const user = userEvent.setup();

    await mandarContexto(user);
    expect(screen.getByRole("radio", { name: "Só dali em diante" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Refazer de uma fase anterior" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Fase de onde refazer" }), "1");
    await user.click(screen.getByRole("button", { name: "Aplicar" }));

    expect(choiceCalls()).toHaveLength(1);
    expect(String(choiceCalls()[0][0])).toBe(`${SESSION_PATH}/context/ctx-1/choice`);
    expect(JSON.parse(String((choiceCalls()[0][1] as { body?: string }).body))).toEqual({
      opcao: "refazer",
      desde_fase: 1,
    });
    expect(await screen.findByText("Refazendo desde a fase 1 (Enquadramento) com o contexto novo.")).toBeInTheDocument();
    expect(screen.getByText(/Contexto novo · Refez desde a fase 1 \(Enquadramento\)/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplicar" })).not.toBeInTheDocument();
    // A sala já zerou as fases desde a 1 e mostra a faixa.
    expect(canvas()).toHaveAttribute("data-phases", "0");
    expect(screen.getByText("Refazendo desde a fase 1 (Enquadramento)…")).toBeInTheDocument();
  });

  it("o token girar no meio do refazer não apaga do chat o contexto, o card e a confirmação", async () => {
    const handlers = await abrirRodando(() => ({
      session_id: SESSION_ID,
      status: "running",
      opcao: "refazer",
      desde_fase: 2,
      fase: "p2",
      mensagem: "Refazendo desde a fase 2 (Ideação) com o contexto novo.",
    }));
    act(() => handlers.onPlan(PLANO));
    const user = userEvent.setup();

    await mandarContexto(user);
    await user.click(screen.getByRole("radio", { name: "Refazer a fase atual" }));
    await user.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(await screen.findByText("Refazendo desde a fase 2 (Ideação) com o contexto novo.")).toBeInTheDocument();

    const detailCalls = () => apiFetchMock.mock.calls.filter(([path]) => path === SESSION_PATH);
    expect(detailCalls()).toHaveLength(1);
    // O access token gira (refresh) enquanto a fase refeita roda: o detail é buscado de novo.
    auth.accessToken = "token-girado";
    act(() =>
      handlers.onProgress({ phase_id: "p2", name: "Ideação", index: 2, total: 3, status: "running", elapsed_s: 1 }),
    );
    await waitFor(() => expect(detailCalls()).toHaveLength(2));
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(2));

    expect(screen.getByText("O público mudou para PMEs.")).toBeInTheDocument();
    expect(screen.getByText("Recebi um contexto novo. Até onde ele vale?")).toBeInTheDocument();
    expect(screen.getByText(/Contexto novo · Refez a fase atual \(fase 2\)/)).toBeInTheDocument();
    expect(screen.getByText("Refazendo desde a fase 2 (Ideação) com o contexto novo.")).toBeInTheDocument();
  });

  it("409 na escolha: o card fecha com o aviso de que a sessão mudou (CTX-14)", async () => {
    await abrirRodando(() => {
      throw new ApiError(409, "sessão não está em curso");
    });
    const user = userEvent.setup();

    await mandarContexto(user);
    await user.click(screen.getByRole("button", { name: "Aplicar" }));

    expect(
      await screen.findByText(/O contexto não entrou: a sessão mudou de estado enquanto você escolhia\./),
    ).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  });

  it("o frame rewind limpa as fases desde K e a faixa some quando a fase K volta a rodar", async () => {
    const handlers = await abrirRodando(() => ({}));

    act(() => {
      handlers.onPlan(PLANO);
      handlers.onRewind({ desde_fase: 2, fase: "p2" });
    });

    expect(canvas()).toHaveAttribute("data-phases", "1");
    expect(screen.getByText("Refazendo desde a fase 2 (Ideação)…")).toBeInTheDocument();

    act(() =>
      handlers.onProgress({ phase_id: "p2", name: "Ideação", index: 2, total: 3, status: "running", elapsed_s: 1 }),
    );

    expect(screen.queryByText(/Refazendo desde a fase 2/)).not.toBeInTheDocument();
  });
});

/* A fila do cliente na sala. O motor roda uma sessão por cliente: a sala diz quem está à
   frente, avisa quando a vez chega e, na pausa e no gate, quem espera por esta sessão. A
   lista de sessões (`GET /squad/v1/session`) é a mesma da biblioteca; os campos
   `created_by_name` e `holds_slot` são opcionais, e cada texto tem a versão sem eles. */
describe("CanvasView — a fila do cliente na sala (pausa e fila da sessão)", () => {
  const LISTA_PATH = "/squad/v1/session";
  const item = (over: Record<string, unknown>) => ({
    id: "outra",
    squad: "Squad",
    recipe: "r",
    challenge: "Outro desafio",
    status: "running",
    created: "2026-11-19T12:00:00Z",
    ...over,
  });
  const estaSessao = (over: Record<string, unknown>) => item({ id: SESSION_ID, challenge: "Reduzir filas no caixa", ...over });

  /** Abre a sala com o detalhe e a lista dados; `pause` responde o Retomar. */
  async function abrir({
    detalhe,
    lista,
    retomar,
  }: {
    detalhe: Record<string, unknown>;
    lista: unknown[];
    retomar?: Record<string, unknown>;
  }) {
    apiFetchMock.mockImplementation(async (path: string) => {
      if (path === LISTA_PATH) return lista;
      if (path.endsWith("/pause")) return retomar ?? { session_id: SESSION_ID, status: "running", queue_position: 0 };
      if (path.endsWith("/chat") || path.endsWith("/versions")) return [];
      return detail(detalhe);
    });
    renderSession(`/canvas/${SESSION_ID}/arquivos`);
    await waitFor(() => expect(streamSquadSession).toHaveBeenCalledTimes(1));
    return streamSquadSession.mock.calls[0][1] as {
      onQueue: (q: { status: string; position: number }) => void;
      onPause: (p: { status: string; holds_slot?: boolean }) => void;
      onProgress: (p: unknown) => void;
    };
  }
  const faixa = (trecho: RegExp) =>
    screen.getAllByRole("status").find((el) => trecho.test(el.textContent ?? ""));
  const FASE = { phase_id: "p1", name: "Análise", index: 1, total: 3, status: "running", elapsed_s: 1 };

  describe("item 3: na fila", () => {
    it("SEM o nome de quem criou: aviso do sistema, faixa, linha da fase e campo dizem a fila, e não que o squad trabalha", async () => {
      await abrir({
        detalhe: { status: "queued", queue_position: 1, artifacts: [] },
        lista: [item({}), estaSessao({ status: "queued", queue_position: 1 })],
      });

      expect(
        await screen.findByText(
          "Sua sessão entrou na fila: outra sessão do seu time está à frente. A sua começa sozinha quando chegar a vez.",
        ),
      ).toBeInTheDocument();
      expect(faixa(/^Na fila:/)).toHaveTextContent("Na fila: 1 sessão do seu time à frente.");
      expect(screen.getByText("Na fila · aguardando a vez")).toBeInTheDocument();
      expect(screen.getByTestId("promptbar")).toHaveAttribute(
        "data-placeholder",
        "Traga um contexto novo; ele entra desde a fase 1…",
      );
      expect(screen.getByTestId("canvas")).toHaveAttribute("data-momento", "na-fila");
      // Na fila nada começou: a sala não diz que o squad trabalha nem que está iniciando.
      expect(screen.queryByText(/O squad está trabalhando/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Iniciando/)).not.toBeInTheDocument();
      // Sair da fila mora na biblioteca.
      expect(screen.queryByRole("button", { name: "Sair da fila" })).not.toBeInTheDocument();
    });

    it("COM o nome de quem criou: o aviso e a faixa dizem de quem é a sessão à frente", async () => {
      await abrir({
        detalhe: { status: "queued", queue_position: 1, artifacts: [] },
        lista: [item({ created_by_name: "Ana Souza" }), estaSessao({ status: "queued", queue_position: 1 })],
      });

      expect(
        await screen.findByText(
          "Sua sessão entrou na fila: a sessão de Ana está à frente. A sua começa sozinha quando chegar a vez.",
        ),
      ).toBeInTheDocument();
      expect(faixa(/^Na fila:/)).toHaveTextContent("Na fila: a sessão de Ana está à frente.");
    });

    it("à frente uma pausada: COM holds_slot a faixa dá o prazo; SEM o campo, não promete", async () => {
      await abrir({
        detalhe: { status: "queued", queue_position: 1, artifacts: [] },
        lista: [
          item({ status: "paused", holds_slot: true, created_by_name: "Ana Souza" }),
          estaSessao({ status: "queued", queue_position: 1 }),
        ],
      });
      await waitFor(() =>
        expect(faixa(/^Na fila:/)).toHaveTextContent("Na fila: a sessão de Ana está pausada. A sua começa em até 10 min."),
      );
    });

    it("à frente uma pausada SEM holds_slot: a faixa cai na versão sem prazo", async () => {
      await abrir({
        detalhe: { status: "queued", queue_position: 1, artifacts: [] },
        lista: [item({ status: "paused" }), estaSessao({ status: "queued", queue_position: 1 })],
      });
      await screen.findByText(/Sua sessão entrou na fila/);
      expect(faixa(/^Na fila:/)).toHaveTextContent("Na fila: 1 sessão do seu time à frente.");
      expect(faixa(/^Na fila:/)).not.toHaveTextContent("10 min");
    });

    it("sem a lista (rede fora), a sala usa só a posição do motor", async () => {
      apiFetchMock.mockImplementation(async (path: string) => {
        if (path === LISTA_PATH) throw new Error("offline");
        if (path.endsWith("/chat") || path.endsWith("/versions")) return [];
        return detail({ status: "queued", queue_position: 2, artifacts: [] });
      });
      renderSession(`/canvas/${SESSION_ID}/arquivos`);

      expect(await screen.findByText(/Sua sessão entrou na fila: outra sessão do seu time está à frente/)).toBeInTheDocument();
      expect(faixa(/^Na fila:/)).toHaveTextContent("Na fila: 2 sessões do seu time à frente.");
    });

    it("o aviso de entrada não repete quando o stream reenvia o frame", async () => {
      const handlers = await abrir({
        detalhe: { status: "queued", queue_position: 1, artifacts: [] },
        lista: [item({}), estaSessao({ status: "queued", queue_position: 1 })],
      });
      await screen.findByText(/Sua sessão entrou na fila/);

      act(() => handlers.onQueue({ status: "queued", position: 1 }));
      act(() => handlers.onQueue({ status: "queued", position: 1 }));

      expect(screen.getAllByText(/Sua sessão entrou na fila/)).toHaveLength(1);
    });

    it("chegou a vez: aviso do sistema, toast e título da aba em segundo plano; a faixa sai", async () => {
      const handlers = await abrir({
        detalhe: { status: "queued", queue_position: 1, artifacts: [] },
        lista: [item({}), estaSessao({ status: "queued", queue_position: 1 })],
      });
      await screen.findByText(/Sua sessão entrou na fila/);
      const { toast } = await import("sonner");
      const tituloAntes = document.title;
      const visibilidade = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");

      act(() => handlers.onQueue({ status: "running", position: 0 }));

      expect(await screen.findByText("Chegou a vez: o squad começou a trabalhar.")).toBeInTheDocument();
      expect(toast.success).toHaveBeenCalledWith("Sua sessão começou");
      expect(document.title).toMatch(/^Começou · /);
      expect(faixa(/^Na fila:/)).toBeUndefined();
      // O reenvio do frame não repete o aviso.
      act(() => handlers.onQueue({ status: "running", position: 0 }));
      expect(screen.getAllByText("Chegou a vez: o squad começou a trabalhar.")).toHaveLength(1);

      // A pessoa volta para a aba: o título de antes retorna.
      visibilidade.mockReturnValue("visible");
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(document.title).toBe(tituloAntes);
      visibilidade.mockRestore();
    });

    it("sessão que já nasce rodando não anuncia 'chegou a vez'", async () => {
      const handlers = await abrir({ detalhe: { status: "running" }, lista: [estaSessao({})] });
      const { toast } = await import("sonner");

      act(() => handlers.onQueue({ status: "running", position: 0 }));

      expect(screen.queryByText("Chegou a vez: o squad começou a trabalhar.")).not.toBeInTheDocument();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("a notificação do navegador só sai para quem clicou em 'Avisar quando começar' e deu a permissão", async () => {
      const criadas: Array<{ titulo: string; corpo?: string }> = [];
      class NotificacaoFalsa {
        static permission = "default";
        static requestPermission = vi.fn(async () => {
          NotificacaoFalsa.permission = "granted";
          return "granted";
        });
        constructor(titulo: string, opcoes?: { body?: string }) {
          criadas.push({ titulo, corpo: opcoes?.body });
        }
      }
      vi.stubGlobal("Notification", NotificacaoFalsa);
      try {
        const user = userEvent.setup();
        const handlers = await abrir({
          detalhe: { status: "queued", queue_position: 1, artifacts: [] },
          lista: [item({}), estaSessao({ status: "queued", queue_position: 1 })],
        });

        await user.click(await screen.findByRole("button", { name: "Avisar quando começar" }));
        expect(NotificacaoFalsa.requestPermission).toHaveBeenCalledTimes(1);
        expect(await screen.findByText("Aviso ativado")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Avisar quando começar" })).not.toBeInTheDocument();

        act(() => handlers.onQueue({ status: "running", position: 0 }));

        expect(criadas).toEqual([
          { titulo: "Sua sessão começou", corpo: "O squad saiu da fila e está trabalhando." },
        ]);
      } finally {
        vi.unstubAllGlobals();
      }
    });

    it("sem o clique, a permissão já dada ao site não basta: nenhuma notificação sai", async () => {
      const criadas: string[] = [];
      class NotificacaoFalsa {
        static permission = "granted";
        static requestPermission = vi.fn(async () => "granted");
        constructor(titulo: string) {
          criadas.push(titulo);
        }
      }
      vi.stubGlobal("Notification", NotificacaoFalsa);
      try {
        const handlers = await abrir({
          detalhe: { status: "queued", queue_position: 1, artifacts: [] },
          lista: [item({}), estaSessao({ status: "queued", queue_position: 1 })],
        });
        await screen.findByRole("button", { name: "Avisar quando começar" });

        act(() => handlers.onQueue({ status: "running", position: 0 }));

        expect(await screen.findByText("Chegou a vez: o squad começou a trabalhar.")).toBeInTheDocument();
        expect(criadas).toEqual([]);
      } finally {
        vi.unstubAllGlobals();
      }
    });
  });

  describe("item 4: no gate, quem espera esta validação", () => {
    const noGate = { status: "awaiting", paused_gate: { kind: "framing", phase_id: "p2" } };
    const veu = () => screen.getAllByRole("status").find((el) => /precisa da sua validação/.test(el.textContent ?? ""));

    it("sem ninguém na fila, o véu diz só a validação", async () => {
      await abrir({ detalhe: noGate, lista: [estaSessao({ status: "awaiting" })] });

      expect(await screen.findByText("O squad precisa da sua validação no chat.")).toBeInTheDocument();
      expect(veu()).not.toHaveTextContent("espera esta validação");
      // No gate a sala também não encerra.
      expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    });

    it("SEM o nome: uma pessoa do time espera", async () => {
      await abrir({
        detalhe: noGate,
        lista: [estaSessao({ status: "awaiting" }), item({ status: "queued", queue_position: 1 })],
      });

      await waitFor(() =>
        expect(veu()).toHaveTextContent("Uma pessoa do seu time espera esta validação para começar."),
      );
    });

    it("COM o nome: diz quem espera", async () => {
      await abrir({
        detalhe: noGate,
        lista: [
          estaSessao({ status: "awaiting" }),
          item({ status: "queued", queue_position: 1, created_by_name: "Ana Souza" }),
        ],
      });
      await waitFor(() => expect(veu()).toHaveTextContent("Ana espera esta validação para começar."));
    });

    it("COM holds_slot false no gate: a faixa avisa que, depois da validação, a sessão entra na fila", async () => {
      await abrir({
        detalhe: { ...noGate, holds_slot: false },
        lista: [estaSessao({ status: "awaiting", holds_slot: false }), item({ status: "running" })],
      });

      await waitFor(() =>
        expect(faixa(/^A vez passou/)).toHaveTextContent(
          "A vez passou para outra sessão do seu time. Depois da validação, esta entra na fila.",
        ),
      );
    });

    it("mais de uma na fila: diz quantas", async () => {
      await abrir({
        detalhe: noGate,
        lista: [
          estaSessao({ status: "awaiting" }),
          item({ id: "q1", status: "queued", queue_position: 1, created_by_name: "Ana Souza" }),
          item({ id: "q2", status: "queued", queue_position: 2 }),
        ],
      });
      await waitFor(() =>
        expect(veu()).toHaveTextContent("2 pessoas do seu time esperam esta validação para começar."),
      );
    });
  });

  describe("item 5: pausa e retomar sem a vez", () => {
    it("pausada com alguém na fila: a faixa diz que uma pessoa do time espera", async () => {
      const handlers = await abrir({
        detalhe: { status: "paused", pausing: false },
        lista: [estaSessao({ status: "paused" }), item({ status: "queued", queue_position: 1 })],
      });
      act(() => handlers.onProgress(FASE));

      await waitFor(() =>
        expect(faixa(/^Pausada/)).toHaveTextContent(
          "Pausada na fase 1 · Análise. Uma pessoa do seu time espera na fila.",
        ),
      );
    });

    it("SEM holds_slot: outra sessão do cliente em andamento na lista = a vez passou, e a faixa avisa antes do clique", async () => {
      const handlers = await abrir({
        detalhe: { status: "paused", pausing: false },
        lista: [estaSessao({ status: "paused" }), item({ status: "running" })],
      });
      act(() => handlers.onProgress(FASE));

      await waitFor(() =>
        expect(faixa(/^Pausada/)).toHaveTextContent(
          "Pausada na fase 1 · Análise. A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila.",
        ),
      );
      // A seta que retoma continua lá: o aviso não tira o gesto.
      expect(screen.getByRole("button", { name: "Retomar o squad" })).toBeEnabled();
    });

    it("COM holds_slot false no frame da pausa: a faixa troca e o chat registra uma vez", async () => {
      const handlers = await abrir({
        detalhe: { status: "paused", pausing: false },
        lista: [estaSessao({ status: "paused", holds_slot: true })],
      });
      act(() => handlers.onProgress(FASE));
      await waitFor(() =>
        expect(faixa(/^Pausada/)).toHaveTextContent(
          "Pausada na fase 1 · Análise. Ao mandar uma mensagem, o squad retoma.",
        ),
      );

      act(() => handlers.onPause({ status: "paused", holds_slot: false }));
      act(() => handlers.onPause({ status: "paused", holds_slot: false }));

      expect(faixa(/^Pausada/)).toHaveTextContent(
        "Pausada na fase 1 · Análise. A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila.",
      );
      expect(
        screen.getAllByText(
          "A sessão ficou pausada por mais de 10 min e a vez passou para a próxima da fila. Ela segue pausada.",
        ),
      ).toHaveLength(1);
    });

    it("COM holds_slot false já no detalhe: a sala reabre avisando, sem repetir o registro no chat", async () => {
      const handlers = await abrir({
        detalhe: { status: "paused", pausing: false, holds_slot: false },
        lista: [],
      });
      act(() => handlers.onProgress(FASE));

      await waitFor(() => expect(faixa(/^Pausada/)).toHaveTextContent("A vez passou para outra sessão do seu time."));
      act(() => handlers.onPause({ status: "paused", holds_slot: false }));
      expect(screen.queryByText(/ficou pausada por mais de 10 min/)).not.toBeInTheDocument();
    });

    it("retomou sem a vez, SEM nome: a faixa e o aviso dizem 'na fila para retomar'", async () => {
      const user = userEvent.setup();
      const handlers = await abrir({
        detalhe: { status: "paused", pausing: false },
        lista: [estaSessao({ status: "paused" }), item({ status: "running" })],
        retomar: { session_id: SESSION_ID, status: "queued", queue_position: 1 },
      });
      act(() => handlers.onProgress(FASE));

      await user.click(await screen.findByRole("button", { name: "Retomar o squad" }));

      await waitFor(() =>
        expect(faixa(/^Na fila/)).toHaveTextContent("Na fila para retomar: 1 sessão do seu time à frente."),
      );
      expect(
        await screen.findByText(
          "Sessão na fila para retomar. O squad continua da fase 1 · Análise quando chegar a vez.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByText("Na fila · aguardando a vez")).toBeInTheDocument();
      expect(screen.queryByText(/Sua sessão entrou na fila/)).not.toBeInTheDocument();
      // R4 e R5: a sessão já começou, então Arquivos e o campo não repetem os textos de
      // quem ainda não começou; a sala inteira recebe o mesmo momento da faixa.
      expect(screen.getByTestId("canvas")).toHaveAttribute("data-momento", "na-fila-para-retomar");
      expect(screen.getByTestId("promptbar")).toHaveAttribute(
        "data-placeholder",
        "Pergunte ou traga um contexto novo…",
      );
    });

    it("reabriu na fila com fases já salvas: Arquivos e o campo dizem que a sessão continua", async () => {
      await abrir({
        detalhe: {
          status: "queued",
          queue_position: 1,
          artifacts: [{ phase_id: "p1", name: "Análise", primitive: "diverge", text: "# análise", contributors: [] }],
        },
        lista: [item({}), estaSessao({ status: "queued", queue_position: 1 })],
      });

      await waitFor(() =>
        expect(faixa(/^Na fila/)).toHaveTextContent("Na fila para retomar: 1 sessão do seu time à frente."),
      );
      expect(screen.getByTestId("canvas")).toHaveAttribute("data-momento", "na-fila-para-retomar");
      expect(screen.getByTestId("promptbar")).toHaveAttribute(
        "data-placeholder",
        "Pergunte ou traga um contexto novo…",
      );
    });

    it("retomou sem a vez, COM nome: a faixa diz de quem é a sessão à frente", async () => {
      const user = userEvent.setup();
      await abrir({
        detalhe: { status: "paused", pausing: false },
        lista: [estaSessao({ status: "paused" }), item({ status: "running", created_by_name: "Ana Souza" })],
        retomar: { session_id: SESSION_ID, status: "queued", queue_position: 1 },
      });

      await user.click(await screen.findByRole("button", { name: "Retomar o squad" }));

      await waitFor(() =>
        expect(faixa(/^Na fila/)).toHaveTextContent("Na fila para retomar: a sessão de Ana está à frente."),
      );
    });
  });

  describe("item 6: a sala não encerra", () => {
    it.each([
      ["pausada", { status: "paused", pausing: false }],
      ["no gate", { status: "awaiting", paused_gate: { kind: "framing", phase_id: "p2" } }],
      ["na fila", { status: "queued", queue_position: 1, artifacts: [] }],
      ["rodando", { status: "running" }],
    ])("%s: sem Encerrar sessão nem Sair da fila", async (_nome, detalhe) => {
      await abrir({ detalhe, lista: [] });
      await screen.findByTestId("promptbar");

      expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Sair da fila" })).not.toBeInTheDocument();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });
  });
});
