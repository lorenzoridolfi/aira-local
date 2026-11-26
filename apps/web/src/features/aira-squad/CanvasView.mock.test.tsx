/**
 * CanvasView — fluxo MOCK (motor desligado, `CREW_ENGINE_ENABLED: false`).
 *
 * Arquivo separado dos outros dois de propósito: `CREW_ENGINE_ENABLED` é lido de
 * `@/lib/env` no topo do módulo e mockado por ARQUIVO — `CanvasView.test.tsx` e
 * `CanvasView.session.test.tsx` o fixam em `true`, então tudo que só roda com o
 * motor DESLIGADO (o time simulado, a entrega aberta da biblioteca, o ajuste sem
 * sessão no motor) fica inalcançável de lá.
 *
 * Aqui só o `CanvasView` é exercitado: header, canvas de entrega e PromptBar são
 * duplos com sondas — o alvo é a máquina de estados da view, não o que os filhos
 * pintam (cada um tem teste próprio).
 *
 * ⏱️ Relógio falso: `startSquad` encadeia `streamMockText` (1,6 s) e um
 * `sleep(EXPERT_WORK_MS)` por membro. Com timers reais a suíte esperaria ~5 s por
 * teste. `userEvent` e `waitFor` TRAVAM sob `vi.useFakeTimers()` — daí `fireEvent`
 * e `advanceTimersByTimeAsync` dentro de `act`.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

vi.mock("@/lib/env", () => ({ CREW_ENGINE_ENABLED: false, PREVIEW_SQUADS_ENABLED: false, RUN_MODE_TOGGLE_ENABLED: true }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "test-token" }) }));

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: vi.fn() } }));

/* O motor não deve ser tocado em NENHUM caminho deste arquivo — os espiões abaixo
   são a asserção negativa de "sem motor, nada de HTTP pro squad". */
const createSquadSession = vi.hoisted(() => vi.fn(() => Promise.resolve("sid-1")));
const streamSquadSession = vi.hoisted(() => vi.fn(() => ({ close: vi.fn() })));
vi.mock("./lib/squad-engine", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  createSquadSession,
  streamSquadSession,
}));

/** PromptBar real é o editor Tiptap com slash menu; o duplo expõe o placeholder e
    um botão que envia o texto corrente (trocável pelo teste). */
const promptText = vi.hoisted(() => ({ value: "quero ajustar o relatório" }));
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: ({
    onSubmit,
    placeholder,
    disabled,
  }: {
    onSubmit: (t: string) => void;
    placeholder?: string;
    disabled?: boolean;
  }) => (
    <div>
      <div data-testid="placeholder">{placeholder}</div>
      <button
        data-testid="send"
        disabled={disabled}
        onClick={() => onSubmit(promptText.value)}
      >
        send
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

/** Canvas da entrega: sondas de qual palco montou e com que conteúdo. */
vi.mock("./components/DeliveryCanvas", () => ({
  CanvasSkeleton: () => <div data-testid="skeleton" />,
  ProcessFilesView: ({
    tab,
    process,
    readoutSlot,
  }: {
    tab: string;
    process: Array<{ skill: { name: string } }>;
    readoutSlot: React.ReactNode;
  }) => (
    <div data-testid="delivery" data-tab={tab} data-docs={String(process.length)}>
      {readoutSlot}
    </div>
  ),
  FinalDeliverableView: ({ final }: { final: { skill: { name: string } } | null }) => (
    <div data-testid="final" data-skill={final?.skill.name ?? ""} />
  ),
}));

const LEAD_SKILL = {
  id: "skill-sintese",
  name: "Síntese executiva",
  description: "consolida",
  icon: "synthesis" as const,
  files: [],
  folders: [],
};
const MEMBER_SKILL = {
  id: "skill-pesquisa",
  name: "Pesquisa de campo",
  description: "investiga",
  icon: "analysis" as const,
  files: [],
  folders: [],
};
const LEAD = {
  id: "exp-lead",
  name: "Estratégia de operações",
  role: "Lead",
  description: "d",
  traits: [],
  sexo: "Feminino" as const,
  idade: 40,
  tone: "blue" as const,
  skills: [LEAD_SKILL],
};
const MEMBER = {
  id: "exp-pesquisa",
  name: "Pesquisa de campo",
  role: "Pesquisa",
  description: "d",
  traits: [],
  sexo: "Masculino" as const,
  idade: 33,
  tone: "teal" as const,
  skills: [MEMBER_SKILL],
};
const SQUAD = {
  id: "squad-ops",
  name: "Operações",
  mission: "m",
  status: "live" as const,
  leadId: LEAD.id,
  leadTitle: "Operations lead",
  keywords: [],
  members: [
    { expertId: LEAD.id, skillIds: [LEAD_SKILL.id] },
    { expertId: MEMBER.id, skillIds: [MEMBER_SKILL.id] },
  ],
};

/* Sugestão proativa do orquestrador — presente por padrão, cada teste desliga
   quando quer o empty state.

   ⚠️ `instance` NÃO é otimização: o hook real devolve a MESMA referência entre
   renders, e o `startSquad` do CanvasView tem `catalog` nas deps. Um objeto novo
   a cada chamada faz o efeito de entrada re-rodar a cada render — loop infinito
   ("Maximum update depth exceeded"), medido. É criado na primeira chamada (não
   na fábrica do mock) porque a fábrica corre antes das consts acima. */
const catalogState = vi.hoisted(() => ({
  instance: null as Record<string, unknown> | null,
}));
vi.mock("./lib/use-squad-catalog", () => ({
  useSquadCatalog: () => {
    catalogState.instance ??= {
      experts: [LEAD, MEMBER],
      squads: [SQUAD],
      liveSquads: [SQUAD],
      previewSquads: [],
      triageScript: null,
      loading: false,
      error: null,
      refresh: () => {},
      squadById: (id: string) => (id === SQUAD.id ? SQUAD : undefined),
      expertById: (id: string) => [LEAD, MEMBER].find((e) => e.id === id),
      expertsOf: () => [LEAD, MEMBER],
      leadOf: () => LEAD,
      // Motor desligado: o slug nunca é consultado (o próprio CanvasView guarda
      // por CREW_ENGINE_ENABLED). Devolver undefined documenta isso.
      engineSlugOf: () => undefined,
    };
    return catalogState.instance;
  },
}));

import { RunModeProvider } from "@/providers/RunModeProvider";
import { CanvasView } from "./CanvasView";

function Probe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname}</div>;
}

const at = () => screen.getByTestId("location").textContent;
const janela = () => screen.getByTestId("janela");
/* O recolher do chat é o botão real do header: só o verbo, e o rótulo diz o estado. */
const botaoDoChat = () => screen.queryByRole("button", { name: /^(Recolher|Mostrar)$/ });

function renderAt(entry: { pathname: string; state?: unknown } | string) {
  return render(
    <RunModeProvider>
      <MemoryRouter initialEntries={[entry]}>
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
    </RunModeProvider>,
  );
}

/** Entrada com o plano da triagem: o caminho que aciona o time a partir do idle. */
const PLAN_ENTRY = {
  pathname: "/canvas",
  state: {
    prompt: "Reduzir filas no caixa da loja",
    triage: { squadId: SQUAD.id, engineSlug: "", expertIds: [LEAD.id, MEMBER.id] },
  },
};

/** Avança o relógio falso até a sessão mock terminar (2 streams de 1,6 s + um
    sleep por membro). Generoso de propósito: o teste afirma o fim, não a duração. */
async function runMockSession() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  promptText.value = "quero ajustar o relatório";
  vi.useFakeTimers();
});

// O componente passou a ler o cliente selecionado (`x-customer-id` nas rotas de sessão,
// que agora são escopadas por tenant). Mesma convenção do mock de `AuthProvider` logo
// acima — e a mesma que `ResearchView.test.tsx` já usa para o Quali.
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
    useTenant: () => ({ currentTenantId: "tenant-de-teste" }),
    useTenantScope: () => escopoDeTeste,
  };
});

afterEach(() => {
  vi.useRealTimers();
});

describe("CanvasView (mock) — idle e execução do time", () => {
  it("o plano da triagem aciona o time e entrega sem tocar no motor", async () => {
    renderAt(PLAN_ENTRY);

    // Enquanto processa o canvas é só skeleton — a cadência vive no log do chat.
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    expect(screen.getByText(/Operations lead assumiu a condução/)).toBeInTheDocument();

    await runMockSession();

    // Entregue: o palco vira a entrega, com o consolidado do lead no slot e o
    // .md de processo do membro na aba Arquivos.
    expect(screen.getByTestId("delivery")).toBeInTheDocument();
    expect(screen.getByTestId("final").dataset.skill).toBe("Síntese executiva");
    expect(screen.getByTestId("delivery").dataset.docs).toBe("1");
    expect(screen.getByText(/Entrega concluída/)).toBeInTheDocument();
    // Sem motor, nenhuma sessão é criada no backend.
    expect(createSquadSession).not.toHaveBeenCalled();
    expect(streamSquadSession).not.toHaveBeenCalled();
  });

  it("o log narra cada contribuição, recolhe ao concluir e guarda o registro", async () => {
    renderAt(PLAN_ENTRY);

    /* O accordion fica ABERTO enquanto `running`; a contribuição do membro é
       observável em voo. A do lead não: `setLogRunning(false)` acontece no mesmo
       commit e fecha o accordion, desmontando a lista. */
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_400);
    });
    expect(screen.getByText(/Pesquisa de campo concluiu a contribuição/)).toBeInTheDocument();

    await runMockSession();
    expect(screen.queryByText(/Pesquisa de campo concluiu a contribuição/)).not.toBeInTheDocument();

    // Recolhido, não perdido: reabrir mostra as três interações da sessão.
    fireEvent.click(screen.getByRole("button", { name: /Interações do squad/ }));
    expect(screen.getByText(/Operations lead assumiu a condução/)).toBeInTheDocument();
    expect(screen.getByText(/Pesquisa de campo concluiu a contribuição/)).toBeInTheDocument();
    expect(screen.getByText(/Operations lead consolidou o entregável final/)).toBeInTheDocument();
  });

  it("o idle abre no empty state, com atalho pra triagem", () => {
    renderAt("/canvas");

    expect(screen.getByText("Nenhuma tarefa em andamento")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Iniciar triagem/ }));
    // A rota da triagem substitui o canvas (e a sonda de URL com ele).
    expect(screen.getByText("triage")).toBeInTheDocument();
  });

  it("o idle não tem o que ler no canvas", () => {
    renderAt("/canvas");

    expect(screen.getByText("Nenhuma tarefa em andamento")).toBeInTheDocument();
    expect(screen.getByTestId("placeholder").textContent).toBe("Qual desafio vamos trabalhar?");
    // Idle não tem o que ler no canvas: recolher o chat fica travado.
    expect(botaoDoChat()).toBeNull();
    expect(janela().dataset.tab).toBe("");
  });
});

describe("CanvasView (mock) — entrada com plano da triagem", () => {
  it("semeia o desafio no chat e roda o time do plano", async () => {
    renderAt({
      pathname: "/canvas",
      state: {
        prompt: "Reduzir filas no caixa da loja",
        triage: { squadId: SQUAD.id, engineSlug: "", expertIds: [LEAD.id, MEMBER.id] },
      },
    });

    // A mensagem do usuário abre a timeline e o nome da sessão sai do prompt.
    expect(screen.getByText("Reduzir filas no caixa da loja")).toBeInTheDocument();
    expect(screen.getByTitle("Reduzir filas no caixa da")).toBeInTheDocument();
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();

    await runMockSession();

    expect(screen.getByTestId("delivery")).toBeInTheDocument();
    expect(screen.getByText(/O Operações começou a trabalhar/)).toBeInTheDocument();
  });

  it("sem plano de triagem, o prompt é devolvido para a triagem", () => {
    renderAt({ pathname: "/canvas", state: { prompt: "Reduzir filas" } });

    expect(screen.getByText("triage")).toBeInTheDocument();
  });
});

describe("CanvasView (mock) — ajuste pelo chat depois da entrega", () => {
  it("o texto vira pedido de ajuste e o orquestrador aceita citando o time", async () => {
    renderAt(PLAN_ENTRY);
    await runMockSession();

    expect(screen.getByTestId("placeholder").textContent).toBe("Peça ajustes nos artefatos…");

    fireEvent.click(screen.getByTestId("send"));
    await runMockSession();

    expect(screen.getByText("quero ajustar o relatório")).toBeInTheDocument();
    expect(screen.getByText(/O Operações revisa os artefatos/)).toBeInTheDocument();
  });

  it("texto em branco não vira mensagem nenhuma", async () => {
    promptText.value = "   ";
    renderAt("/canvas");

    fireEvent.click(screen.getByTestId("send"));
    await runMockSession();

    // Continua no empty state: nada foi enviado nem roteado pra triagem.
    expect(screen.getByText("Nenhuma tarefa em andamento")).toBeInTheDocument();
    expect(at()).toBe("/canvas");
  });

  it("em idle sem motor, o envio vai para a triagem (é lá que o time é escolhido)", async () => {
    renderAt("/canvas");

    fireEvent.click(screen.getByTestId("send"));

    expect(screen.getByText("triage")).toBeInTheDocument();
  });
});

describe("CanvasView (mock) — entrega aberta pela biblioteca", () => {
  const delivery = {
    id: "d1",
    name: "Diagnóstico de filas",
    expertId: MEMBER.id,
    skillId: MEMBER_SKILL.id,
    squadId: SQUAD.id,
    date: "2026-08-01",
    deliverables: [],
  };

  it("monta o canvas já entregue, com o entregável da entrega clicada", () => {
    renderAt({ pathname: "/canvas", state: { delivery } });

    // Nada de processamento: vai direto pro palco da entrega.
    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
    expect(screen.getByTestId("delivery")).toBeInTheDocument();
    // O entregável é o do par expert+habilidade clicado, não o consolidado do lead.
    expect(screen.getByTestId("final").dataset.skill).toBe("Pesquisa de campo");
    expect(screen.getByTitle("Diagnóstico de filas")).toBeInTheDocument();
    expect(screen.getByText(/Entrega aberta/)).toBeInTheDocument();
  });

  it("habilidade que não resolve cai no consolidado do lead", () => {
    renderAt({ pathname: "/canvas", state: { delivery: { ...delivery, skillId: "sumiu" } } });

    expect(screen.getByTestId("final").dataset.skill).toBe("Síntese executiva");
  });

  it("time desconhecido não monta entrega nenhuma", () => {
    renderAt({ pathname: "/canvas", state: { delivery: { ...delivery, squadId: "squad-x" } } });

    expect(screen.queryByTestId("delivery")).not.toBeInTheDocument();
    expect(screen.getByText("Nenhuma tarefa em andamento")).toBeInTheDocument();
  });

  it("entregue: o chat pode recolher e o Baixar segue travado sem motor", () => {
    renderAt({ pathname: "/canvas", state: { delivery } });

    expect(botaoDoChat()).toHaveAttribute("aria-label", "Recolher");

    fireEvent.click(botaoDoChat()!);

    expect(botaoDoChat()).toHaveAttribute("aria-label", "Mostrar");
    // O Baixar exige sessão do motor — no fluxo mock nunca libera.
    expect(janela().dataset.downloadDisabled).toBe("true");
  });

  it("clicar na aba fora de uma sessão troca o palco sem mexer na URL", () => {
    renderAt({ pathname: "/canvas", state: { delivery } });

    expect(screen.getByTestId("delivery").dataset.tab).toBe("deliverable");

    fireEvent.click(screen.getByTestId("tab-files"));

    expect(screen.getByTestId("delivery").dataset.tab).toBe("files");
    // Sem id na URL não há o que endereçar: a aba é estado, não rota.
    expect(at()).toBe("/canvas");
  });
});
