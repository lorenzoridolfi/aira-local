import { render, screen, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { WorkspaceChat } from "./WorkspaceChat";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok-1" }) }));

// Referência FIXA: o escopo entra em deps de efeito — um objeto novo por render
// rebuscaria em laço.
const escopo = vi.hoisted(() => ({
  deferred: false,
  customerHeaders: { "x-customer-id": "c-1" } as Record<string, string> | undefined,
  scopeKey: "c-1",
}));
vi.mock("@/providers/TenantProvider", () => ({ useTenantScope: () => escopo }));

const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api", () => ({ apiFetch: apiFetchMock }));

const sessoes = vi.hoisted(() => ({
  sessions: [] as unknown[],
  selectedSessionId: null as string | null,
  createSession: vi.fn(),
  renameSession: vi.fn(),
  deleteSession: vi.fn(),
  selectSession: vi.fn(),
}));
vi.mock("../hooks/use-chat-sessions", () => ({ useChatSessions: () => sessoes }));

/** Guarda os callbacks entregues ao hook de WebSocket para dirigi-los no teste. */
const ws = vi.hoisted(() => ({
  opcoes: null as Record<string, (a: never) => void> | null,
  connected: true,
  sendMessage: vi.fn(),
}));
vi.mock("../hooks/use-chat-websocket", () => ({
  useChatWebSocket: (o: never) => {
    ws.opcoes = o;
    return { connected: ws.connected, sendMessage: ws.sendMessage };
  },
}));

// Filhos pesados viram sondas: o que se testa aqui é a orquestração do chat.
vi.mock("./ChatSessionList", () => ({
  ChatSessionList: (p: Record<string, unknown>) => {
    listaProps.atual = p;
    return <div data-testid="lista-sessoes" />;
  },
}));
vi.mock("./ChatMessage", () => ({
  ChatMessage: ({ message }: { message: { id: string; content: string; status?: string } }) => (
    <div data-testid={`msg-${message.id}`} data-status={message.status}>
      {message.content}
    </div>
  ),
}));
vi.mock("./PromptBar", () => ({
  PromptBar: ({ onSubmit }: { onSubmit: (v: string) => void }) => (
    <button type="button" onClick={() => onSubmit("mensagem do usuário")}>
      enviar
    </button>
  ),
}));

const listaProps = vi.hoisted(() => ({ atual: null as Record<string, unknown> | null }));

const mensagemApi = (over: Record<string, unknown> = {}) => ({
  id: "m-1",
  role: "user",
  content: "Olá",
  createdAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

beforeEach(() => {
  ws.opcoes = null;
  ws.connected = true;
  ws.sendMessage.mockReset();
  listaProps.atual = null;
  sessoes.sessions = [];
  sessoes.selectedSessionId = null;
  sessoes.createSession.mockReset().mockResolvedValue({ id: "s-nova" });
  apiFetchMock.mockReset().mockResolvedValue({ messages: [], nextCursor: null });
  // jsdom não implementa scrollIntoView, chamado a cada nova mensagem.
  Element.prototype.scrollIntoView = vi.fn();
});

const montar = () => render(<WorkspaceChat workspaceId="w-1" />);

describe("WorkspaceChat — estado da conexão", () => {
  it("avisa que está reconectando quando o socket cai", () => {
    ws.connected = false;
    montar();

    expect(screen.getByText("Reconectando...")).toBeInTheDocument();
  });

  it("conectado, não mostra o aviso", () => {
    montar();
    expect(screen.queryByText("Reconectando...")).not.toBeInTheDocument();
  });
});

describe("WorkspaceChat — histórico da sessão", () => {
  it("sem sessão selecionada, não busca mensagem nenhuma", () => {
    montar();
    expect(apiFetchMock).not.toHaveBeenCalled();
  });

  it("com sessão, busca o histórico daquela conversa", async () => {
    sessoes.selectedSessionId = "s-1";
    montar();

    await waitFor(() =>
      expect(apiFetchMock).toHaveBeenCalledWith(
        "/app/workspaces/w-1/chat/sessions/s-1/messages",
        { token: "tok-1", headers: { "x-customer-id": "c-1" } },
      ),
    );
    expect(ws.opcoes).toMatchObject({ customerId: "c-1" });
  });

  it("mensagens do histórico aparecem na tela", async () => {
    sessoes.selectedSessionId = "s-1";
    apiFetchMock.mockResolvedValue({
      messages: [mensagemApi({ id: "m-1", content: "Primeira" })],
      nextCursor: null,
    });
    montar();

    expect(await screen.findByTestId("msg-m-1")).toHaveTextContent("Primeira");
  });

  it("falha no histórico esvazia em vez de propagar", async () => {
    sessoes.selectedSessionId = "s-1";
    apiFetchMock.mockRejectedValue(new Error("500"));
    montar();

    await waitFor(() => expect(apiFetchMock).toHaveBeenCalled());
    expect(screen.queryByTestId(/^msg-/)).not.toBeInTheDocument();
  });
});

describe("WorkspaceChat — fluxo de streaming", () => {
  it("a mensagem do usuário entra na lista assim que o servidor confirma", async () => {
    montar();

    await act(async () => {
      ws.opcoes!.onUserMessage(mensagemApi({ id: "m-u", content: "Pergunta" }) as never);
    });

    expect(screen.getByTestId("msg-m-u")).toHaveTextContent("Pergunta");
  });

  it("os pedaços da resposta se acumulam durante a digitação", async () => {
    montar();

    await act(async () => {
      ws.opcoes!.onTyping({ sessionId: "s-1" } as never);
      ws.opcoes!.onChunk({ text: "Olá" } as never);
      ws.opcoes!.onChunk({ text: ", tudo bem?" } as never);
    });

    expect(screen.getByText("Olá, tudo bem?")).toBeInTheDocument();
  });

  it("nova digitação zera o acumulado da resposta anterior", async () => {
    montar();
    await act(async () => {
      ws.opcoes!.onTyping({} as never);
      ws.opcoes!.onChunk({ text: "resto antigo" } as never);
    });

    await act(async () => {
      ws.opcoes!.onTyping({} as never);
    });

    expect(screen.queryByText("resto antigo")).not.toBeInTheDocument();
  });

  it("a conclusão troca o texto em curso pela mensagem definitiva", async () => {
    montar();
    await act(async () => {
      ws.opcoes!.onTyping({} as never);
      ws.opcoes!.onChunk({ text: "parcial" } as never);
    });

    await act(async () => {
      ws.opcoes!.onDone(mensagemApi({ id: "m-a", content: "resposta final" }) as never);
    });

    expect(screen.queryByText("parcial")).not.toBeInTheDocument();
    expect(screen.getByTestId("msg-m-a")).toHaveTextContent("resposta final");
  });

  it("erro vira mensagem com status de falha, sem derrubar a conversa", async () => {
    montar();
    await act(async () => {
      ws.opcoes!.onTyping({} as never);
      ws.opcoes!.onChunk({ text: "parcial" } as never);
    });

    await act(async () => {
      ws.opcoes!.onError({ message: "modelo indisponível" } as never);
    });

    const erro = screen.getByText("Erro: modelo indisponível");
    expect(erro).toHaveAttribute("data-status", "error");
    // O texto em curso é descartado para não ficar meia resposta na tela.
    expect(screen.queryByText("parcial")).not.toBeInTheDocument();
  });
});

describe("WorkspaceChat — envio", () => {
  it("com sessão aberta, envia direto por ela", async () => {
    sessoes.selectedSessionId = "s-1";
    montar();

    await act(async () => {
      screen.getByRole("button", { name: "enviar" }).click();
    });

    expect(sessoes.createSession).not.toHaveBeenCalled();
    expect(ws.sendMessage).toHaveBeenCalledWith("s-1", "mensagem do usuário");
  });

  it("sem sessão, cria uma antes de enviar", async () => {
    montar();

    await act(async () => {
      screen.getByRole("button", { name: "enviar" }).click();
    });

    await waitFor(() => expect(sessoes.createSession).toHaveBeenCalled());
    expect(ws.sendMessage).toHaveBeenCalledWith("s-nova", "mensagem do usuário");
  });

  it("se a criação da sessão falhar, nada é enviado", async () => {
    sessoes.createSession.mockResolvedValue(null);
    montar();

    await act(async () => {
      screen.getByRole("button", { name: "enviar" }).click();
    });

    expect(ws.sendMessage).not.toHaveBeenCalled();
  });
});

describe("WorkspaceChat — lista de conversas", () => {
  it("entrega sessões e seleção à barra lateral", () => {
    sessoes.sessions = [{ id: "s-1", name: "Conversa" }];
    sessoes.selectedSessionId = "s-1";
    montar();

    expect(listaProps.atual).toMatchObject({ selectedId: "s-1" });
    expect(listaProps.atual!.sessions).toHaveLength(1);
  });

  it("os handlers de renomear e excluir vêm do hook, sem intermediário", () => {
    montar();

    expect(listaProps.atual!.onRename).toBe(sessoes.renameSession);
    expect(listaProps.atual!.onDelete).toBe(sessoes.deleteSession);
    expect(listaProps.atual!.onSelect).toBe(sessoes.selectSession);
  });

  it("criar pela barra lateral cria sessão", async () => {
    montar();

    await act(async () => {
      (listaProps.atual!.onCreate as () => void)();
    });

    expect(sessoes.createSession).toHaveBeenCalled();
  });
});
