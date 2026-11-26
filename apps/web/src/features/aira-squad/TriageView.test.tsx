/**
 * TriageView — times sugeridos pelo backend e execução do time da tela.
 *
 * O hook e o reducer rodam de VERDADE aqui; o que é stubado é a fronteira de rede
 * (`suggestSquads`, `createSquadSession`). Sem isso o teste provaria só que a view
 * renderiza um stub, e o que precisa de prova é o caminho: sugestão → seleção →
 * `engineSlug` correto no POST.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { MOCK_SQUADS } from "@/mocks";
import { ApiError } from "@/lib/api";
import { RunModeProvider } from "@/providers/RunModeProvider";
import type { SquadSuggestion } from "./lib/triage-suggest";

// `RUN_MODE_TOGGLE_ENABLED` ligada de propósito: a mecânica do modo (hitl na criação,
// o seletor na barra) continua no código e é o que este arquivo prova. Na V1 (16/10) a
// chave real está desligada; ver `RunModeToggle.v1.test.tsx`.
vi.mock("@/lib/env", () => ({
  CREW_ENGINE_ENABLED: true,
  PREVIEW_SQUADS_ENABLED: false,
  USE_MOCKS: false,
  RUN_MODE_TOGGLE_ENABLED: true,
}));

// TriageView lê o accessToken (threaded pra apiFetch); stub sem AuthProvider.
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "test-token" }),
  // A triagem é do cliente: a ficha do squad pergunta o papel para o X dos chips.
  useIsMJV: () => false,
  useIsMjvAdmin: () => false,
}));

type OpcoesDaCriacao = {
  hitl?: boolean;
  attachmentIds?: string[];
  submissionId?: string;
};
const createSquadSession = vi.fn(
  (_challenge: string, _squad: string, _opts?: OpcoesDaCriacao) => Promise.resolve("sid-1"),
);
vi.mock("./lib/squad-engine", () => ({
  createSquadSession: (challenge: string, squad: string, opts?: OpcoesDaCriacao) =>
    createSquadSession(challenge, squad, opts),
}));

const suggestSquads = vi.fn<
  (challenge: string, attachmentIds?: string[]) => Promise<SquadSuggestion[]>
>();
vi.mock("./lib/triage-suggest", async (importOriginal) => {
  const real = await importOriginal<typeof import("./lib/triage-suggest")>();
  return {
    ...real,
    // Só o desafio e os ids interessam aqui; token, limite e cliente são da fronteira.
    suggestSquads: (
      challenge: string,
      _token?: string | null,
      _limit?: number,
      _customerId?: string | null,
      attachmentIds?: string[],
    ) => (attachmentIds ? suggestSquads(challenge, attachmentIds) : suggestSquads(challenge)),
  };
});

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return { ...actual, useTenant: () => ({ currentTenantId: "tenant-de-teste" }) };
});

/* Catálogo real vem do provider (fetch); stub com o `engineSlug` que o backend
   devolve — é ele que o Executar envia.

   O `vi.mock` é içado para o topo do arquivo, antes do `const SQUADS`; por isso a
   lista mora num holder içado junto e é preenchida abaixo. O hook só lê no render,
   quando a atribuição já aconteceu. */
const held = vi.hoisted(() => ({ squads: [] as Array<Record<string, any>> }));

vi.mock("./lib/use-squad-catalog", () => ({
  useSquadCatalog: () => ({
    experts: [],
    squads: held.squads,
    liveSquads: held.squads,
    previewSquads: [],
    suggestion: null,
    triageScript: {
      analysis: ["Lendo {prompt}"],
      match: ["Escolhendo {squad}"],
      finalize: ["Preparando"],
      checkpoint: "Entendi {prompt}. Confere?",
    },
    loading: false,
    error: null,
    refresh: () => {},
    squadById: (id: string) => held.squads.find((s) => s.id === id),
    expertById: () => undefined,
    expertsOf: () => [],
    leadOf: () => undefined,
    engineSlugOf: (id: string) => held.squads.find((s) => s.id === id)?.engineSlug,
  }),
}));

const SQUADS = MOCK_SQUADS.map((s) => ({ ...s, engineSlug: `slug-${s.id}` }));
held.squads = SQUADS;

// OpenSidebarButton usa useSidebar (precisa de SidebarProvider) — irrelevante aqui.
vi.mock("@/components/shared/OpenSidebarButton", () => ({
  OpenSidebarButton: () => null,
}));

// PromptBar real é pesado (Tiptap/slash); o fluxo do teste não digita.
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: () => <div data-testid="promptbar" />,
}));

import { TriageView } from "./TriageView";

const sug = (squad: (typeof SQUADS)[number], rationale = "aderente"): SquadSuggestion => ({
  squadId: squad.id,
  engineSlug: squad.engineSlug,
  name: squad.name,
  rationale,
});

/** Destino do handoff: expõe o pathname e o router state que o canvas receberia. */
function CanvasProbe() {
  const location = useLocation();
  return (
    <div data-testid="canvas" data-path={location.pathname}>
      {JSON.stringify(location.state ?? null)}
    </div>
  );
}

function renderTriage(state: Record<string, unknown>, initialAuto = false) {
  return render(
    <RunModeProvider initialAuto={initialAuto}>
      <MemoryRouter initialEntries={[{ pathname: "/canvas/triage", state }]}>
        <Routes>
          <Route path="/canvas/triage" element={<TriageView />} />
          {/* Rota REAL do canvas (params opcionais): o handoff navega para a URL
              da sessão, então o destino tem de casar /canvas/<id>/<aba>. */}
          <Route path="/canvas/:sessionId?/:tab?" element={<CanvasProbe />} />
        </Routes>
      </MemoryRouter>
    </RunModeProvider>,
  );
}

/** Passa do checkpoint (o usuário valida o entendimento) e espera o ranking. */
async function irAteORanking(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /continuar/i }));
  await screen.findByRole("button", { name: /executar/i });
}

beforeEach(() => {
  vi.clearAllMocks();
  suggestSquads.mockResolvedValue([sug(SQUADS[0]), sug(SQUADS[1], "segunda opção")]);
});

describe("TriageView — times sugeridos pelo backend", () => {
  it("pede a sugestão ao backend com o desafio informado", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);
    expect(suggestSquads).toHaveBeenCalledWith("Reduzir filas");
  });

  it("mostra o 1º do ranking como time selecionado", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    // Só o time SELECIONADO vai à tela (a lista de alternativas foi removida);
    // a troca é pelo botão "Alternar time".
    expect(screen.getByText(SQUADS[0].name)).toBeInTheDocument();
    expect(screen.queryByText(SQUADS[1].name)).not.toBeInTheDocument();

    // O time selecionado é o primeiro: é o slug dele que o Executar envia.
    await user.click(screen.getByRole("button", { name: /executar/i }));
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][1]).toBe(SQUADS[0].engineSlug);
  });

  it("CSU-16: o handoff vai para a URL da sessão (/canvas/<sid>/arquivos), sem id no state", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    await user.click(screen.getByRole("button", { name: /executar/i }));

    const canvas = await screen.findByTestId("canvas");
    expect(canvas).toHaveAttribute("data-path", "/canvas/sid-1/arquivos");
    // O id vive na URL; o state leva só o efêmero (mensagens/anexos) — nunca
    // `squadSessionId`, que era a segunda fonte de verdade.
    const state = JSON.parse(canvas.textContent || "null");
    expect(state?.squadSessionId).toBeUndefined();
    expect(Array.isArray(state?.handoffMessages)).toBe(true);
  });

  /* O anexo da home (ANX-06): ele já subiu ao RAG na home, e o que viaja daqui são só os
     ids (`attachmentIds` do `history.state`), na sugestão e na criação. O arquivo não é
     relido nem reenviado: o reload repete o mesmo state e, com ele, os mesmos ids. */
  const BRIEFING = {
    kind: "file",
    id: "a1",
    name: "briefing.pdf",
    size: 10,
    file: new File(["%PDF"], "briefing.pdf", { type: "application/pdf" }),
    documentId: "doc-1",
  };
  const COM_ANEXO = {
    prompt: "Reduzir filas",
    attachments: [BRIEFING],
    attachmentIds: ["doc-1"],
    submissionId: "envio-1",
  };

  it("os ids dos anexos vão na sugestão", async () => {
    const user = userEvent.setup();
    renderTriage(COM_ANEXO);
    await irAteORanking(user);
    expect(suggestSquads).toHaveBeenCalledWith("Reduzir filas", ["doc-1"]);
  });

  it("executar com anexo manda só os ids na criação, nunca o arquivo", async () => {
    const user = userEvent.setup();
    renderTriage(COM_ANEXO);
    await irAteORanking(user);
    await user.click(screen.getByRole("button", { name: /executar/i }));
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][2]).toEqual({
      hitl: true,
      submissionId: "envio-1",
      attachmentIds: ["doc-1"],
    });
  });

  it("o reload com o mesmo history.state repete os ids, sem reenviar arquivo", async () => {
    const primeiro = renderTriage({ ...COM_ANEXO, squadId: SQUADS[0].id });
    await waitFor(() => expect(createSquadSession).toHaveBeenCalledTimes(1));
    primeiro.unmount();
    renderTriage({ ...COM_ANEXO, squadId: SQUADS[0].id });
    await waitFor(() => expect(createSquadSession).toHaveBeenCalledTimes(2));
    const [antes, depois] = createSquadSession.mock.calls.map((c) => c[2]);
    expect(depois).toEqual(antes);
    expect(depois).toEqual({ hitl: true, submissionId: "envio-1", attachmentIds: ["doc-1"] });
  });

  it("sem anexos, nem a sugestão nem a criação levam ids", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);
    expect(suggestSquads).toHaveBeenCalledWith("Reduzir filas");
    await user.click(screen.getByRole("button", { name: /executar/i }));
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][2]).not.toHaveProperty("attachmentIds");
  });

  it("o handoff leva à sala os anexos com o documentId, sem marca de recusa", async () => {
    const user = userEvent.setup();
    renderTriage(COM_ANEXO);
    await irAteORanking(user);
    await user.click(screen.getByRole("button", { name: /executar/i }));
    const state = JSON.parse((await screen.findByTestId("canvas")).textContent || "null");
    expect(state?.attachments).toEqual([
      { kind: "file", id: "a1", name: "briefing.pdf", size: 10, file: {}, documentId: "doc-1" },
    ]);
    expect(state).not.toHaveProperty("anexosRecusados");
  });

  it("trocar de time troca o engineSlug enviado ao Executar", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    await user.click(screen.getByRole("button", { name: /alternar time/i }));
    await user.click(screen.getByRole("button", { name: /executar/i }));

    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][1]).toBe(SQUADS[1].engineSlug);
  });
});

/* Sem lista de alternativas na tela, a prova de que o botão ANDOU é o nome no
   card: só o time selecionado é renderizado, então trocar troca o nome visível.
   Ver .specs/features/triagem-alternar-time-sugerido. */
describe("TriageView — botão Alternar time", () => {
  /** Nome que está no card do time selecionado (único time na tela). */
  const naTela = (name: string) => screen.queryByText(name);

  it("avança um passo no ranking a partir do time selecionado", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    expect(naTela(SQUADS[0].name)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /alternar time/i }));

    // O card passou a ser o 2º do ranking; o 1º saiu da tela.
    expect(naTela(SQUADS[1].name)).toBeInTheDocument();
    expect(naTela(SQUADS[0].name)).not.toBeInTheDocument();
  });

  it("cicla: no fim do ranking volta ao primeiro", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    // Com 2 sugestões, dois passos fecham a volta — nunca desseleciona.
    await user.click(screen.getByRole("button", { name: /alternar time/i }));
    await user.click(screen.getByRole("button", { name: /alternar time/i }));

    expect(naTela(SQUADS[0].name)).toBeInTheDocument();
    expect(naTela(SQUADS[1].name)).not.toBeInTheDocument();
  });

  it("com uma sugestão só, o botão não monta em lugar nenhum", async () => {
    suggestSquads.mockResolvedValue([sug(SQUADS[0])]);
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    // Linha de CTA…
    expect(
      screen.queryByRole("button", { name: /alternar time/i }),
    ).not.toBeInTheDocument();

    // …e footer do modal. As duas guardas divergiram uma vez: o modal montava o
    // botão inerte (ciclar com 1 sugestão volta ao mesmo time, sem efeito visível).
    await user.click(screen.getByText(SQUADS[0].name));
    const modal = await screen.findByRole("dialog");
    expect(
      within(modal).queryByRole("button", { name: /alternar time/i }),
    ).not.toBeInTheDocument();
  });

  it("Executar depois de alternar envia o engineSlug do time da tela", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    await user.click(screen.getByRole("button", { name: /alternar time/i }));
    await user.click(screen.getByRole("button", { name: /executar/i }));

    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][1]).toBe(SQUADS[1].engineSlug);
  });

  it("na ficha do squad, alterna sem fechar o modal", async () => {
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await irAteORanking(user);

    // Card do time selecionado abre a ficha informativa.
    await user.click(screen.getByText(SQUADS[0].name));
    const modal = await screen.findByRole("dialog");
    expect(within(modal).getByText(SQUADS[0].name)).toBeInTheDocument();

    // O "Alternar time" do footer — o da linha de CTA vive fora do modal.
    await user.click(within(modal).getByRole("button", { name: /alternar time/i }));

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(within(screen.getByRole("dialog")).getByText(SQUADS[1].name)).toBeInTheDocument();
  });
});

describe("TriageView — falha da sugestão", () => {
  it("sem time sugerido não há time na tela nem botão Executar", async () => {
    suggestSquads.mockRejectedValue(new ApiError(502, "sem time"));
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await user.click(await screen.findByRole("button", { name: /continuar/i }));

    expect(
      await screen.findByText(/orquestrador não conseguiu sugerir um time/i),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /executar/i })).not.toBeInTheDocument();
    expect(createSquadSession).not.toHaveBeenCalled();
  });

  it("'Tentar novamente' refaz a MESMA requisição", async () => {
    suggestSquads.mockRejectedValueOnce(new ApiError(503, "catálogo fora"));
    const user = userEvent.setup();
    renderTriage({ prompt: "Reduzir filas" });
    await user.click(await screen.findByRole("button", { name: /continuar/i }));

    await user.click(await screen.findByRole("button", { name: /tentar novamente/i }));
    await screen.findByRole("button", { name: /executar/i });
    expect(suggestSquads).toHaveBeenCalledTimes(2);
    expect(suggestSquads.mock.calls[1][0]).toBe("Reduzir filas");
  });
});

describe("TriageView — escolha manual pelo menu /", () => {
  it("dispensa o backend e executa o time escolhido", async () => {
    renderTriage({ prompt: "Reduzir filas", squadId: SQUADS[1].id });
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(suggestSquads).not.toHaveBeenCalled();
    expect(createSquadSession.mock.calls[0][1]).toBe(SQUADS[1].engineSlug);
  });
});

describe("TriageView — modo de execução", () => {
  it("modo automático (contexto) → cria a sessão com hitl:false", async () => {
    // squadId pré-selecionado auto-confirma o review e dispara startSquad no mount.
    renderTriage({ prompt: "Reduzir filas", squadId: SQUADS[0].id }, true);
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][2]).toEqual({ hitl: false });
  });

  it("modo manual (default) → cria a sessão com hitl:true", async () => {
    renderTriage({ prompt: "Reduzir filas", squadId: SQUADS[0].id });
    await waitFor(() => expect(createSquadSession).toHaveBeenCalled());
    expect(createSquadSession.mock.calls[0][2]).toEqual({ hitl: true });
  });
});
