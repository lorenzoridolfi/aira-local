// Rede de caracterização do WorkspaceView.
//
// A tela é um orquestrador: dados vêm de 3 hooks (workspace, sessões de chat e
// websocket) e o que aparece depende de decisões independentes — são elas, e
// não o markup, que geram a complexidade:
//   1. loading × erro/ausente × pronto
//   2. corpo do chat: lista de sessões × mensagens/streaming × estado vazio
//   3. PromptBar: placeholder e `disabled` em 3 combinações de sessão/streaming
//   4. permissão de publicar (`useCanPublishWorkspace`) → engrenagem, publicar
//   5. painel de conhecimento: grupo do projeto bloqueado (tenant) × editável
//      (mjv-admin) × lista flat de anexos mock × documentos do backend
//   6. painéis laterais mutuamente exclusivos, e os efeitos vindos de
//      `location.state` (openKnowledgePanel, initialPrompt, focusQuali)
//
// Estratégia: hooks de dados e componentes-folha são stubs que expõem as props
// recebidas (data-*), então cada asserção olha a DECISÃO do WorkspaceView, não
// a renderização do filho.

import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { MOCK_USERS } from "@/mocks";
import type { Artifact, Message, Workspace } from "../types";
import type { ChatSession } from "../hooks/use-chat-sessions";

/* ── Estado mutável compartilhado com os mocks ───────────────────────── */

interface ChatWsHandlers {
  onUserMessage?: (msg: unknown) => void;
  onTyping?: () => void;
  onChunk?: (event: { text: string }) => void;
  onDone?: (msg: unknown) => void;
  onError?: (event: { message: string }) => void;
}

const h = vi.hoisted(() => ({
  id: "ws-comum" as string | undefined,
  locationState: null as unknown,
  navigate: vi.fn(),
  canPublish: false,
  workspace: null as unknown,
  artifacts: [] as unknown[],
  documents: [] as unknown[],
  loading: false,
  error: null as string | null,
  connected: false,
  update: vi.fn(),
  attachArtifact: vi.fn(),
  detachArtifact: vi.fn(),
  sessions: [] as unknown[],
  selectedSessionId: null as string | null,
  createSession: vi.fn(),
  renameSession: vi.fn(),
  deleteSession: vi.fn(),
  selectSession: vi.fn(),
  wsSend: vi.fn(),
  wsHandlers: {} as ChatWsHandlers,
  apiFetch: vi.fn(),
  availableArtifacts: [] as unknown[],
}));

vi.mock("react-router", () => ({
  useParams: () => ({ id: h.id }),
  useNavigate: () => h.navigate,
  useLocation: () => ({ state: h.locationState, pathname: "/workspaces" }),
}));

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

vi.mock("../hooks/use-workspace", () => ({
  useWorkspace: () => ({
    workspace: h.workspace,
    artifacts: h.artifacts,
    documents: h.documents,
    loading: h.loading,
    error: h.error,
    update: h.update,
    attachArtifact: h.attachArtifact,
    detachArtifact: h.detachArtifact,
    connected: h.connected,
  }),
}));

vi.mock("../hooks/use-chat-sessions", () => ({
  useChatSessions: () => ({
    sessions: h.sessions,
    isLoading: false,
    selectedSessionId: h.selectedSessionId,
    createSession: h.createSession,
    renameSession: h.renameSession,
    deleteSession: h.deleteSession,
    selectSession: h.selectSession,
  }),
}));

vi.mock("../hooks/use-chat-websocket", () => ({
  useChatWebSocket: (opts: ChatWsHandlers) => {
    h.wsHandlers = opts;
    return { connected: true, sendMessage: h.wsSend };
  },
}));

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok" }) }));

/**
 * Escopo de cliente (MTFG-08). Os dois objetos são FIXOS: o dublê precisa
 * devolver a mesma referência entre renders, senão qualquer consumidor que
 * ponha o escopo em deps de efeito rebusca em laço.
 */
const tenant = vi.hoisted(() => ({
  deferred: false,
  comCliente: {
    deferred: false,
    customerHeaders: { "x-customer-id": "c1" } as Record<string, string> | undefined,
    scopeKey: "c1",
  },
  semCliente: {
    deferred: true,
    customerHeaders: undefined as Record<string, string> | undefined,
    scopeKey: "",
  },
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: tenant.deferred ? null : "c1" }),
  useTenantScope: () => (tenant.deferred ? tenant.semCliente : tenant.comCliente),
}));
vi.mock("@/providers/app-role", () => ({ useCanPublishWorkspace: () => h.canPublish }));
vi.mock("@/lib/api", () => ({ apiFetch: (...args: unknown[]) => h.apiFetch(...args) }));
vi.mock("../services/artifact-service", () => ({
  artifactService: { getAvailableArtifacts: () => h.availableArtifacts },
}));

/* ── Stubs dos componentes-folha: expõem as props recebidas ──────────── */

vi.mock("./WorkspaceHeader", () => ({
  WorkspaceHeader: (props: {
    name: string;
    isKnowledgePanelOpen: boolean;
    isChatPanelOpen: boolean;
    isPublished?: boolean;
    onToggleKnowledgePanel: () => void;
    onToggleChatPanel: () => void;
    onOpenSettings?: () => void;
    onPublish?: () => void;
  }) => (
    <div
      data-testid="header"
      data-name={props.name}
      data-kb-open={String(props.isKnowledgePanelOpen)}
      data-chat-open={String(props.isChatPanelOpen)}
      data-published={String(props.isPublished)}
      data-has-settings={String(!!props.onOpenSettings)}
      data-has-publish={String(!!props.onPublish)}
    >
      <button type="button" onClick={props.onToggleKnowledgePanel}>
        toggle-kb
      </button>
      <button type="button" onClick={props.onToggleChatPanel}>
        toggle-chat
      </button>
      {props.onOpenSettings && (
        <button type="button" onClick={props.onOpenSettings}>
          abrir-config
        </button>
      )}
      {props.onPublish && (
        <button type="button" onClick={props.onPublish}>
          publicar
        </button>
      )}
    </div>
  ),
}));

vi.mock("./PromptBar", () => ({
  PromptBar: (props: {
    onSubmit?: (text: string) => void;
    disabled?: boolean;
    placeholder?: string;
    focusedResearch?: { id: string; title: string };
    onSwitchResearch?: (id: string) => void;
    onRemoveResearch?: () => void;
  }) => (
    <div
      data-testid="prompt-bar"
      data-disabled={String(!!props.disabled)}
      data-placeholder={props.placeholder ?? ""}
      data-focused={props.focusedResearch ? props.focusedResearch.title : ""}
    >
      <button type="button" onClick={() => props.onSubmit?.("olá aira")}>
        enviar
      </button>
      <button type="button" onClick={() => props.onSwitchResearch?.("r2")}>
        trocar-pesquisa
      </button>
      <button type="button" onClick={() => props.onRemoveResearch?.()}>
        remover-pesquisa
      </button>
    </div>
  ),
}));

vi.mock("./ChatMessage", () => ({
  ChatMessage: (props: { message: Message; isStreaming?: boolean }) => (
    <div data-testid="chat-message" data-streaming={String(!!props.isStreaming)}>
      {props.message.role}: {props.message.content}
    </div>
  ),
}));

vi.mock("./KnowledgePanel", () => ({
  KnowledgePanel: (props: {
    workspaceId: string;
    isRealTime?: boolean;
    initialUploadedSources?: { id: string }[];
    lockedGroup?: {
      title: string;
      items: { id: string }[];
      editable?: boolean;
      onAddItem?: (s: { id: string; title: string }) => void;
      onRemoveItem?: (id: string) => void;
    };
    onClose: () => void;
  }) => (
    <div
      data-testid="kb-panel"
      data-workspace-id={props.workspaceId}
      data-realtime={String(!!props.isRealTime)}
      data-initial-sources={(props.initialUploadedSources ?? []).map((s) => s.id).join(",")}
      data-has-initial={String(props.initialUploadedSources !== undefined)}
      data-locked-title={props.lockedGroup?.title ?? ""}
      data-locked-editable={String(!!props.lockedGroup?.editable)}
      data-locked-items={(props.lockedGroup?.items ?? []).map((s) => s.id).join(",")}
      data-has-add={String(!!props.lockedGroup?.onAddItem)}
      data-has-remove={String(!!props.lockedGroup?.onRemoveItem)}
    >
      <button
        type="button"
        onClick={() => props.lockedGroup?.onAddItem?.({ id: "novo-1", title: "Novo doc" })}
      >
        kb-add
      </button>
      <button
        type="button"
        onClick={() => props.lockedGroup?.onRemoveItem?.(props.lockedGroup.items[0]?.id)}
      >
        kb-remove
      </button>
      <button type="button" onClick={props.onClose}>
        kb-close
      </button>
    </div>
  ),
}));

vi.mock("./ChatSessionsPanel", () => ({
  ChatSessionsPanel: (props: {
    sessions: ChatSession[];
    onRenameSession: (id: string, name: string) => void;
    onDeleteSession: (id: string) => void;
    onClose: () => void;
  }) => (
    <div data-testid="chat-panel" data-count={String(props.sessions.length)}>
      <button type="button" onClick={() => props.onRenameSession("s1", "Antigo")}>
        pedir-rename
      </button>
      <button type="button" onClick={() => props.onDeleteSession("s1")}>
        pedir-delete
      </button>
      <button type="button" onClick={props.onClose}>
        chat-close
      </button>
    </div>
  ),
}));

vi.mock("./RenameSessionDialog", () => ({
  RenameSessionDialog: (props: {
    open: boolean;
    currentName: string;
    onConfirm: (name: string) => void;
  }) =>
    props.open ? (
      <div data-testid="rename-dialog" data-current={props.currentName}>
        <button type="button" onClick={() => props.onConfirm("Novo nome")}>
          confirmar-rename
        </button>
      </div>
    ) : null,
}));

vi.mock("@/components/shared/DestructiveConfirmDialog", () => ({
  DestructiveConfirmDialog: (props: { open: boolean; onConfirm: () => void }) =>
    props.open ? (
      <div data-testid="delete-dialog">
        <button type="button" onClick={props.onConfirm}>
          confirmar-delete
        </button>
      </div>
    ) : null,
}));

vi.mock("./CreateWorkspaceModal", () => ({
  CreateWorkspaceModal: (props: { open: boolean }) =>
    props.open ? <div data-testid="config-modal" /> : null,
}));

import { toast } from "sonner";
import { WorkspaceView } from "./WorkspaceView";
import { WORKSPACE_MOCK_SOURCES } from "../mock-workspace-sources";

/* ── Fixtures ────────────────────────────────────────────────────────── */

function makeWorkspace(over: Partial<Workspace> = {}): Workspace {
  return {
    id: "ws-comum",
    name: "Espaço comum",
    color: "#6366f1",
    rag_status: "empty",
    artifact_ids: ["a-existente"],
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    ...over,
  };
}

const SESSIONS: ChatSession[] = [
  {
    id: "s1",
    name: "Nova conversa",
    createdAt: "2026-03-04T15:07:00Z",
    updatedAt: "2026-03-04T15:07:00Z",
  },
  {
    id: "s2",
    name: "Briefing do cliente",
    createdAt: "2026-03-05T10:00:00Z",
    updatedAt: "2026-03-05T10:00:00Z",
  },
];

const ARTIFACTS: Artifact[] = [
  { id: "a-existente", type: "persona", name: "Persona A", summary: "12 KB", data: MOCK_USERS[0] },
];

beforeEach(() => {
  tenant.deferred = false;
  h.id = "ws-comum";
  h.locationState = null;
  h.navigate = vi.fn();
  h.canPublish = false;
  h.workspace = makeWorkspace();
  h.artifacts = ARTIFACTS;
  h.documents = [];
  h.loading = false;
  h.error = null;
  h.connected = false;
  h.update = vi.fn().mockResolvedValue(undefined);
  h.sessions = [];
  h.selectedSessionId = null;
  h.createSession = vi.fn().mockResolvedValue({ id: "s-nova" });
  h.renameSession = vi.fn().mockResolvedValue(undefined);
  h.deleteSession = vi.fn().mockResolvedValue(undefined);
  h.selectSession = vi.fn();
  h.wsSend = vi.fn();
  h.apiFetch = vi.fn().mockResolvedValue({ messages: [], nextCursor: null });
  h.availableArtifacts = [];
  vi.mocked(toast.success).mockClear();
  window.history.replaceState({}, "");
});

/* ── 1. loading × erro × pronto ──────────────────────────────────────── */

describe("estados de carregamento", () => {
  it("mostra só o carregando enquanto loading", () => {
    h.loading = true;
    render(<WorkspaceView />);
    expect(screen.getByText("Carregando...")).toBeInTheDocument();
    expect(screen.queryByTestId("header")).not.toBeInTheDocument();
  });

  it("erro mostra a mensagem do hook e o Voltar navega para a lista", async () => {
    h.error = "Falha ao carregar";
    h.workspace = makeWorkspace();
    render(<WorkspaceView />);
    expect(screen.getByText("Falha ao carregar")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(h.navigate).toHaveBeenCalledWith("/workspaces");
  });

  it("sem workspace e sem erro cai na mensagem genérica", () => {
    h.workspace = null;
    render(<WorkspaceView />);
    expect(screen.getByText("Workspace não encontrado")).toBeInTheDocument();
  });
});

/* ── 1b. Cliente pendente (MTFG-08) ──────────────────────────────────── */

describe("cliente pendente", () => {
  it("mjv-admin sem cliente vê o convite a escolher, não 'Workspace não encontrado'", async () => {
    // A rota é alcançável por link direto/recarga: o espaço pode muito bem
    // existir, só falta o cliente para lê-lo. "Não encontrado" mentiria.
    tenant.deferred = true;
    h.workspace = null;
    render(<WorkspaceView />);

    expect(screen.getByText("Escolha um cliente para ver espaços")).toBeInTheDocument();
    expect(screen.queryByText("Workspace não encontrado")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(h.navigate).toHaveBeenCalledWith("/workspaces");
  });

  it("o ramo do cliente pendente precede o carregando", () => {
    tenant.deferred = true;
    h.loading = true;
    render(<WorkspaceView />);

    expect(screen.queryByText("Carregando...")).not.toBeInTheDocument();
    expect(screen.getByText("Escolha um cliente para ver espaços")).toBeInTheDocument();
  });

  it("com cliente escolhido o espaço carregado aparece normalmente", () => {
    render(<WorkspaceView />);

    expect(screen.queryByText("Escolha um cliente para ver espaços")).not.toBeInTheDocument();
    expect(screen.getByTestId("header")).toBeInTheDocument();
  });
});

/* ── 2. Corpo do chat ────────────────────────────────────────────────── */

describe("corpo do chat", () => {
  it("sem sessão e sem mensagem mostra o estado vazio", () => {
    render(<WorkspaceView />);
    expect(screen.getByText("Olá! Como posso ajudar?")).toBeInTheDocument();
    expect(screen.queryByText("Suas conversas")).not.toBeInTheDocument();
  });

  it("com sessões e nenhuma selecionada lista as conversas com nome formatado", async () => {
    h.sessions = SESSIONS;
    render(<WorkspaceView />);

    expect(screen.getByText("Suas conversas")).toBeInTheDocument();
    // "Nova conversa" é nome-placeholder: virou data/hora de criação.
    expect(screen.getByText(/^Sessão 04\/03\/2026 - \d{2}:\d{2}$/)).toBeInTheDocument();
    expect(screen.getByText("Briefing do cliente")).toBeInTheDocument();

    await userEvent.click(screen.getByText("Briefing do cliente"));
    expect(h.selectSession).toHaveBeenCalledWith("s2");

    await userEvent.click(screen.getByRole("button", { name: /Nova conversa/ }));
    expect(h.createSession).toHaveBeenCalled();
  });

  it("com sessão selecionada renderiza as mensagens carregadas do backend", async () => {
    h.selectedSessionId = "s1";
    h.sessions = SESSIONS;
    h.apiFetch = vi.fn().mockResolvedValue({
      messages: [
        { id: "m1", role: "user", content: "oi", sourcesUsed: null, createdAt: "2026-03-04" },
        { id: "m2", role: "agent", content: "olá", sourcesUsed: [], createdAt: "2026-03-04" },
      ],
      nextCursor: null,
    });
    render(<WorkspaceView />);

    await waitFor(() => expect(screen.getAllByTestId("chat-message")).toHaveLength(2));
    expect(screen.getByText("user: oi")).toBeInTheDocument();
    // role "agent" do backend é mapeado para "assistant".
    expect(screen.getByText("assistant: olá")).toBeInTheDocument();
    expect(h.apiFetch).toHaveBeenCalledWith(
      "/app/workspaces/ws-comum/chat/sessions/s1/messages",
      // Mesmo escopo do POST que criou a sessão: sem o header, o mjv-admin
      // procurava a sessão do cliente no tenant da MJV e levava 404.
      { token: "tok", headers: { "x-customer-id": "c1" } },
    );
    expect(h.wsHandlers).toMatchObject({ customerId: "c1" });
  });

  it("falha ao carregar mensagens deixa a lista vazia", async () => {
    h.selectedSessionId = "s1";
    h.apiFetch = vi.fn().mockRejectedValue(new Error("500"));
    render(<WorkspaceView />);
    await waitFor(() => expect(h.apiFetch).toHaveBeenCalled());
    expect(screen.queryByTestId("chat-message")).not.toBeInTheDocument();
  });

  it("eventos do websocket produzem streaming e mensagem final", async () => {
    h.selectedSessionId = "s1";
    render(<WorkspaceView />);
    await waitFor(() => expect(h.wsHandlers.onTyping).toBeTypeOf("function"));

    h.wsHandlers.onUserMessage?.({
      id: "m1",
      role: "user",
      content: "pergunta",
      sourcesUsed: [],
      createdAt: "x",
    });
    await waitFor(() => expect(screen.getByText("user: pergunta")).toBeInTheDocument());

    h.wsHandlers.onTyping?.();
    h.wsHandlers.onChunk?.({ text: "par" });
    h.wsHandlers.onChunk?.({ text: "cial" });
    await waitFor(() => expect(screen.getByText("assistant: parcial")).toBeInTheDocument());
    // Enquanto streama, o PromptBar bloqueia e avisa.
    expect(screen.getByTestId("prompt-bar")).toHaveAttribute("data-disabled", "true");
    expect(screen.getByTestId("prompt-bar")).toHaveAttribute(
      "data-placeholder",
      "Flint está respondendo...",
    );

    h.wsHandlers.onDone?.({
      id: "m2",
      role: "agent",
      content: "resposta",
      sourcesUsed: [],
      createdAt: "x",
    });
    await waitFor(() => expect(screen.getByText("assistant: resposta")).toBeInTheDocument());
    expect(screen.getByTestId("prompt-bar")).toHaveAttribute("data-disabled", "false");
  });

  it("erro do websocket vira banner e destrava o prompt", async () => {
    h.selectedSessionId = "s1";
    render(<WorkspaceView />);
    await waitFor(() => expect(h.wsHandlers.onError).toBeTypeOf("function"));

    h.wsHandlers.onTyping?.();
    h.wsHandlers.onError?.({ message: "Perdi a conexão" });

    await waitFor(() => expect(screen.getByText("Perdi a conexão")).toBeInTheDocument());
    expect(screen.getByTestId("prompt-bar")).toHaveAttribute("data-disabled", "false");
  });
});

/* ── 3. PromptBar: envio e placeholders ──────────────────────────────── */

describe("envio de mensagem", () => {
  it("com sessão selecionada envia direto pelo websocket", async () => {
    h.selectedSessionId = "s1";
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "enviar" }));
    expect(h.createSession).not.toHaveBeenCalled();
    expect(h.wsSend).toHaveBeenCalledWith("s1", "olá aira");
  });

  it("sem sessão cria uma antes de enviar", async () => {
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "enviar" }));
    await waitFor(() => expect(h.wsSend).toHaveBeenCalledWith("s-nova", "olá aira"));
  });

  it("se a criação da sessão falhar, nada é enviado", async () => {
    h.createSession = vi.fn().mockResolvedValue(null);
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "enviar" }));
    await waitFor(() => expect(h.createSession).toHaveBeenCalled());
    expect(h.wsSend).not.toHaveBeenCalled();
  });

  it("com sessões existentes e nenhuma escolhida o prompt pede a escolha", () => {
    h.sessions = SESSIONS;
    render(<WorkspaceView />);
    const bar = screen.getByTestId("prompt-bar");
    expect(bar).toHaveAttribute("data-disabled", "true");
    expect(bar).toHaveAttribute("data-placeholder", "Selecione uma conversa para começar");
  });

  it("sem sessão nenhuma o prompt fica livre e sem placeholder", () => {
    render(<WorkspaceView />);
    const bar = screen.getByTestId("prompt-bar");
    expect(bar).toHaveAttribute("data-disabled", "false");
    expect(bar).toHaveAttribute("data-placeholder", "");
  });
});

/* ── 4. Permissão de publicar ────────────────────────────────────────── */

describe("permissão de publicar", () => {
  it("sem permissão o header não recebe engrenagem nem publicar", () => {
    render(<WorkspaceView />);
    const header = screen.getByTestId("header");
    expect(header).toHaveAttribute("data-has-settings", "false");
    expect(header).toHaveAttribute("data-has-publish", "false");
  });

  it("com permissão publica, avisa e marca como publicado", async () => {
    h.canPublish = true;
    render(<WorkspaceView />);
    expect(screen.getByTestId("header")).toHaveAttribute("data-published", "false");

    await userEvent.click(screen.getByRole("button", { name: "publicar" }));

    expect(toast.success).toHaveBeenCalledWith(
      "Espaço publicado",
      expect.objectContaining({ description: expect.stringContaining("Espaço comum") }),
    );
    expect(screen.getByTestId("header")).toHaveAttribute("data-published", "true");
  });

  it("com permissão a engrenagem abre o modal de configuração", async () => {
    h.canPublish = true;
    render(<WorkspaceView />);
    expect(screen.queryByTestId("config-modal")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "abrir-config" }));
    expect(screen.getByTestId("config-modal")).toBeInTheDocument();
  });
});

/* ── 5. Painel de conhecimento ───────────────────────────────────────── */

describe("painel de conhecimento", () => {
  it("space sem fontes mock começa fechado e abre pelo header", async () => {
    render(<WorkspaceView />);
    expect(screen.queryByTestId("kb-panel")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    expect(screen.getByTestId("kb-panel")).toBeInTheDocument();
  });

  it("space com fontes mock já abre o painel", () => {
    h.id = "ws-aderencia-auto-resolve";
    h.workspace = makeWorkspace({ id: "ws-aderencia-auto-resolve" });
    render(<WorkspaceView />);
    const panel = screen.getByTestId("kb-panel");
    // Sem título de projeto bloqueado: as fontes mock entram como lista flat.
    expect(panel).toHaveAttribute("data-locked-title", "");
    expect(panel).toHaveAttribute("data-initial-sources", "quali-auto-resolve-md");
  });

  it("sem mock e sem documentos, repassa a lista vazia do backend", async () => {
    // Vazia, não indefinida: excluir o último documento precisa re-semear o painel.
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    const panel = screen.getByTestId("kb-panel");
    expect(panel).toHaveAttribute("data-has-initial", "true");
    expect(panel).toHaveAttribute("data-initial-sources", "");
  });

  it("sem mock mas com documentos do backend, usa os documentos", async () => {
    h.documents = [{ id: "doc-1", title: "Doc do backend", type: "pdf", size: "1 KB" }];
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    expect(screen.getByTestId("kb-panel")).toHaveAttribute("data-initial-sources", "doc-1");
  });

  it("space MJV para tenant: grupo bloqueado, read-only, sem lista flat", () => {
    h.id = "mjv-jornada-cx";
    h.workspace = makeWorkspace({ id: "mjv-jornada-cx" });
    render(<WorkspaceView />);
    const panel = screen.getByTestId("kb-panel");
    expect(panel).toHaveAttribute("data-locked-title", "Projeto Jornada CX");
    expect(panel).toHaveAttribute("data-locked-editable", "false");
    expect(panel).toHaveAttribute("data-has-add", "false");
    expect(panel).toHaveAttribute("data-has-remove", "false");
    expect(panel).toHaveAttribute("data-has-initial", "false");
    expect(panel).toHaveAttribute(
      "data-locked-items",
      WORKSPACE_MOCK_SOURCES["mjv-jornada-cx"].map((s) => s.id).join(","),
    );
  });

  it("space MJV para mjv-admin: grupo editável que aceita adicionar e remover", async () => {
    h.canPublish = true;
    h.id = "mjv-jornada-cx";
    h.workspace = makeWorkspace({ id: "mjv-jornada-cx" });
    render(<WorkspaceView />);

    const panel = () => screen.getByTestId("kb-panel");
    expect(panel()).toHaveAttribute("data-locked-editable", "true");
    expect(panel()).toHaveAttribute("data-has-add", "true");
    expect(panel()).toHaveAttribute("data-has-remove", "true");

    const originais = WORKSPACE_MOCK_SOURCES["mjv-jornada-cx"].map((s) => s.id);
    await userEvent.click(screen.getByRole("button", { name: "kb-add" }));
    expect(panel()).toHaveAttribute("data-locked-items", [...originais, "novo-1"].join(","));

    await userEvent.click(screen.getByRole("button", { name: "kb-remove" }));
    expect(panel()).toHaveAttribute(
      "data-locked-items",
      [...originais.slice(1), "novo-1"].join(","),
    );
  });

  it("space com título bloqueado mas sem fontes mock: grupo vazio", async () => {
    h.id = "mjv-colab";
    h.workspace = makeWorkspace({ id: "mjv-colab" });
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    const panel = screen.getByTestId("kb-panel");
    expect(panel).toHaveAttribute("data-locked-title", "Projeto Colab");
    expect(panel).toHaveAttribute("data-locked-items", "");
  });

  it("repassa o estado de conexão como tempo real", async () => {
    h.connected = true;
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    expect(screen.getByTestId("kb-panel")).toHaveAttribute("data-realtime", "true");
  });
});

/* ── 6. Painéis exclusivos, sessões e efeitos de navegação ───────────── */

describe("painéis laterais", () => {
  it("abrir o de conhecimento fecha o de conversas e vice-versa", async () => {
    render(<WorkspaceView />);

    await userEvent.click(screen.getByRole("button", { name: "toggle-chat" }));
    expect(screen.getByTestId("chat-panel")).toBeInTheDocument();
    expect(screen.queryByTestId("kb-panel")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    expect(screen.getByTestId("kb-panel")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("chat-panel")).not.toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "toggle-kb" }));
    await waitFor(() => expect(screen.queryByTestId("kb-panel")).not.toBeInTheDocument());
  });

  it("o painel de conversas fecha por conta própria", async () => {
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-chat" }));
    await userEvent.click(screen.getByRole("button", { name: "chat-close" }));
    await waitFor(() => expect(screen.queryByTestId("chat-panel")).not.toBeInTheDocument());
  });

  it("renomear passa pelo diálogo antes de chamar o hook", async () => {
    h.sessions = SESSIONS;
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-chat" }));

    expect(screen.queryByTestId("rename-dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "pedir-rename" }));
    expect(screen.getByTestId("rename-dialog")).toHaveAttribute("data-current", "Antigo");

    await userEvent.click(screen.getByRole("button", { name: "confirmar-rename" }));
    await waitFor(() => expect(h.renameSession).toHaveBeenCalledWith("s1", "Novo nome"));
    expect(toast.success).toHaveBeenCalledWith("Conversa renomeada");
  });

  it("excluir passa pelo diálogo destrutivo e limpa a seleção", async () => {
    h.sessions = SESSIONS;
    render(<WorkspaceView />);
    await userEvent.click(screen.getByRole("button", { name: "toggle-chat" }));
    await userEvent.click(screen.getByRole("button", { name: "pedir-delete" }));
    await userEvent.click(screen.getByRole("button", { name: "confirmar-delete" }));

    await waitFor(() => expect(h.deleteSession).toHaveBeenCalledWith("s1"));
    expect(toast.success).toHaveBeenCalledWith("Conversa excluída");
    expect(h.selectSession).toHaveBeenCalledWith(null);
  });
});

describe("efeitos vindos da navegação", () => {
  it("openKnowledgePanel abre o painel logo no mount", () => {
    h.locationState = { openKnowledgePanel: true };
    render(<WorkspaceView />);
    expect(screen.getByTestId("kb-panel")).toBeInTheDocument();
  });

  it("initialPrompt é enviado uma única vez", async () => {
    h.locationState = { initialPrompt: "resuma o projeto" };
    h.selectedSessionId = "s1";
    const { rerender } = render(<WorkspaceView />);
    await waitFor(() => expect(h.wsSend).toHaveBeenCalledWith("s1", "resuma o projeto"));
    rerender(<WorkspaceView />);
    expect(h.wsSend).toHaveBeenCalledTimes(1);
  });

  it("focusQuali anexa os artefatos da pesquisa e abre o painel", async () => {
    h.locationState = { focusQuali: { id: "r2", title: "Percepção de marca" } };
    h.availableArtifacts = [{ id: "art-1" }, { id: "art-2" }];
    render(<WorkspaceView />);

    await waitFor(() =>
      expect(h.update).toHaveBeenCalledWith({
        focus_quali_id: "r2",
        artifact_ids: ["a-existente", "art-1", "art-2"],
      }),
    );
    expect(screen.getByTestId("kb-panel")).toBeInTheDocument();
  });

  it("pesquisa em foco aparece no PromptBar e pode ser trocada ou removida", async () => {
    h.workspace = makeWorkspace({ focus_quali_id: "r1" });
    h.availableArtifacts = [{ id: "art-1" }];
    render(<WorkspaceView />);

    expect(screen.getByTestId("prompt-bar")).toHaveAttribute(
      "data-focused",
      "Hábitos digitais Gen Z 2026",
    );

    await userEvent.click(screen.getByRole("button", { name: "trocar-pesquisa" }));
    await waitFor(() =>
      expect(h.update).toHaveBeenCalledWith({
        focus_quali_id: "r2",
        artifact_ids: ["a-existente", "art-1"],
      }),
    );

    await userEvent.click(screen.getByRole("button", { name: "remover-pesquisa" }));
    await waitFor(() => expect(h.update).toHaveBeenCalledWith({ focus_quali_id: null }));
  });

  it("focus_quali_id desconhecido não vira pesquisa em foco", () => {
    h.workspace = makeWorkspace({ focus_quali_id: "inexistente" });
    render(<WorkspaceView />);
    expect(screen.getByTestId("prompt-bar")).toHaveAttribute("data-focused", "");
  });
});
