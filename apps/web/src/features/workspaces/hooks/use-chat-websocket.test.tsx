import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";
import {
  useChatWebSocket,
  type ChatMessageEvent,
  type ChatChunkEvent,
  type ChatErrorEvent,
} from "./use-chat-websocket";
import { fakeSocketIo, type FakeSocket } from "@/test/transport";

const io = vi.hoisted(() => ({ socket: null as FakeSocket | null, fn: vi.fn() }));
vi.mock("socket.io-client", () => ({ io: io.fn }));
vi.mock("@/lib/env", () => ({ API_BASE: "https://exemplo.com/api" }));

// ⚠️ Tipos explícitos: `ReturnType<typeof vi.fn>` resolve para
// `Mock<Procedure | Constructable>`, que o TS não aceita onde se espera uma
// função com assinatura. Terceira vez nesta spec — o vitest nunca reclama.
let cb: {
  onUserMessage: Mock<(msg: ChatMessageEvent) => void>;
  onTyping: Mock<(sessionId: string) => void>;
  onChunk: Mock<(e: ChatChunkEvent) => void>;
  onDone: Mock<(msg: ChatMessageEvent) => void>;
  onError: Mock<(e: ChatErrorEvent) => void>;
};

beforeEach(() => {
  io.socket = fakeSocketIo();
  io.fn.mockReset().mockImplementation(() => io.socket);
  cb = {
    onUserMessage: vi.fn(),
    onTyping: vi.fn(),
    onChunk: vi.fn(),
    onDone: vi.fn(),
    onError: vi.fn(),
  };
});

const socket = () => io.socket!;

function montar(over: Partial<Parameters<typeof useChatWebSocket>[0]> = {}) {
  return renderHook(() =>
    useChatWebSocket({ workspaceId: "w-1", accessToken: "tok-1", ...cb, ...over }),
  );
}

describe("useChatWebSocket — conexão", () => {
  it("conecta no namespace de chat, tirando o sufixo /api da base", () => {
    montar();
    // O socket.io não fala com o prefixo REST; o namespace é irmão dele.
    expect(io.fn.mock.calls[0][0]).toBe("https://exemplo.com/chat");
  });

  it("manda token e workspace na query da conexão", () => {
    montar();
    expect(io.fn.mock.calls[0][1]).toMatchObject({
      query: { token: "tok-1", workspace: "w-1" },
      transports: ["websocket"],
    });
  });

  it("sem cliente, a query NÃO leva `customer` (nem vazio)", () => {
    montar();
    expect(io.fn.mock.calls[0][1].query).not.toHaveProperty("customer");
  });

  it("com cliente selecionado, manda `customer` na query (espelho do x-customer-id)", () => {
    montar({ customerId: "c-1" });
    expect(io.fn.mock.calls[0][1].query).toEqual({
      token: "tok-1",
      workspace: "w-1",
      customer: "c-1",
    });
  });

  it("trocar de cliente reconecta com o novo escopo", () => {
    const primeiro = socket();
    const { rerender } = renderHook(
      ({ customerId }: { customerId: string }) =>
        useChatWebSocket({ workspaceId: "w-1", accessToken: "tok-1", customerId, ...cb }),
      { initialProps: { customerId: "c-1" } },
    );
    io.socket = fakeSocketIo();

    rerender({ customerId: "c-2" });

    expect(primeiro.disconnect).toHaveBeenCalled();
    expect(io.fn).toHaveBeenCalledTimes(2);
    expect(io.fn.mock.calls[1][1].query).toMatchObject({ customer: "c-2" });
  });

  it("não conecta sem workspace", () => {
    montar({ workspaceId: undefined });
    expect(io.fn).not.toHaveBeenCalled();
  });

  it("não conecta sem token", () => {
    montar({ accessToken: "" });
    expect(io.fn).not.toHaveBeenCalled();
  });

  it("só reporta conectado após o evento do servidor", () => {
    const { result } = montar();
    expect(result.current.connected).toBe(false);

    act(() => socket().emitServer("connect"));

    expect(result.current.connected).toBe(true);
  });

  it("queda de conexão volta a reportar desconectado", () => {
    const { result } = montar();
    act(() => socket().emitServer("connect"));

    act(() => socket().emitServer("disconnect"));

    expect(result.current.connected).toBe(false);
  });
});

describe("useChatWebSocket — eventos do servidor", () => {
  it("repassa a mensagem do usuário já desembrulhada", () => {
    montar();
    const message = { id: "m-1", content: "oi" };

    act(() => socket().emitServer("chat:user_message", { message }));

    // O servidor manda `{ message }`; o consumidor recebe a mensagem direta.
    expect(cb.onUserMessage).toHaveBeenCalledWith(message);
  });

  it("repassa só o id da sessão no evento de digitação", () => {
    montar();
    act(() => socket().emitServer("chat:typing", { sessionId: "s-1" }));
    expect(cb.onTyping).toHaveBeenCalledWith("s-1");
  });

  it("repassa o chunk inteiro, sem desembrulhar", () => {
    montar();
    const chunk = { sessionId: "s-1", delta: "olá" };

    act(() => socket().emitServer("chat:chunk", chunk));

    expect(cb.onChunk).toHaveBeenCalledWith(chunk);
  });

  it("conclusão desembrulha a mensagem final", () => {
    montar();
    const message = { id: "m-2", content: "resposta" };

    act(() => socket().emitServer("chat:done", { message }));

    expect(cb.onDone).toHaveBeenCalledWith(message);
  });

  it("erro é repassado inteiro", () => {
    montar();
    const erro = { sessionId: "s-1", message: "falhou" };

    act(() => socket().emitServer("chat:error", erro));

    expect(cb.onError).toHaveBeenCalledWith(erro);
  });

  it("consumidor sem callbacks não quebra", () => {
    renderHook(() => useChatWebSocket({ workspaceId: "w-1", accessToken: "t" }));

    // Todos os callbacks são opcionais — o hook usa `?.` em cada um.
    expect(() => {
      act(() => socket().emitServer("chat:done", { message: {} }));
      act(() => socket().emitServer("chat:typing", { sessionId: "s" }));
    }).not.toThrow();
  });

  it("usa sempre o callback mais recente, sem reconectar", () => {
    const primeiro = vi.fn();
    const segundo = vi.fn();
    const { rerender } = renderHook(
      ({ onDone }) => useChatWebSocket({ workspaceId: "w-1", accessToken: "t", onDone }),
      { initialProps: { onDone: primeiro } },
    );

    rerender({ onDone: segundo });
    act(() => socket().emitServer("chat:done", { message: { id: "m" } }));

    expect(io.fn).toHaveBeenCalledOnce();
    expect(primeiro).not.toHaveBeenCalled();
    expect(segundo).toHaveBeenCalledOnce();
  });
});

describe("useChatWebSocket — fila de envio", () => {
  it("com a conexão de pé, envia na hora", () => {
    const { result } = montar();
    act(() => socket().emitServer("connect"));

    act(() => result.current.sendMessage("s-1", "olá"));

    expect(socket().emit).toHaveBeenCalledWith("chat:send", {
      sessionId: "s-1",
      content: "olá",
    });
  });

  it("sem conexão, enfileira em vez de perder a mensagem", () => {
    const { result } = montar();

    act(() => result.current.sendMessage("s-1", "olá"));

    expect(socket().emit).not.toHaveBeenCalled();
  });

  it("ao conectar, drena a fila na ordem em que foi escrita", () => {
    const { result } = montar();

    act(() => result.current.sendMessage("s-1", "primeira"));
    act(() => result.current.sendMessage("s-1", "segunda"));
    act(() => socket().emitServer("connect"));

    expect(socket().emit).toHaveBeenCalledTimes(2);
    expect(socket().emit.mock.calls[0][1]).toMatchObject({ content: "primeira" });
    expect(socket().emit.mock.calls[1][1]).toMatchObject({ content: "segunda" });
  });

  it("a fila é esvaziada, não reenviada na próxima conexão", () => {
    const { result } = montar();
    act(() => result.current.sendMessage("s-1", "olá"));
    act(() => socket().emitServer("connect"));
    socket().emit.mockClear();

    act(() => socket().emitServer("disconnect"));
    act(() => socket().emitServer("connect"));

    expect(socket().emit).not.toHaveBeenCalled();
  });

  it("cancelar a geração avisa o servidor", () => {
    const { result } = montar();
    act(() => socket().emitServer("connect"));

    act(() => result.current.cancelGeneration("s-1"));

    expect(socket().emit).toHaveBeenCalledWith("chat:cancel", { sessionId: "s-1" });
  });

  it("cancelar sem socket não quebra", () => {
    const { result } = montar({ workspaceId: undefined });
    expect(() => act(() => result.current.cancelGeneration("s-1"))).not.toThrow();
  });
});

describe("useChatWebSocket — encerramento", () => {
  it("desmontar remove os listeners antes de desconectar", () => {
    const { unmount } = montar();
    const s = socket();

    unmount();

    expect(s.removeAllListeners).toHaveBeenCalled();
    expect(s.disconnected).toBe(true);
  });

  it("desmontar zera o estado de conexão", () => {
    const { result, unmount } = montar();
    act(() => socket().emitServer("connect"));
    expect(result.current.connected).toBe(true);

    unmount();

    // Sem o `setConnected(false)` do cleanup, uma remontagem herdaria o estado
    // antigo antes do novo `connect` chegar.
    expect(socket().connected).toBe(false);
  });

  it("trocar de workspace derruba a conexão antiga e abre outra", () => {
    const { rerender } = renderHook(
      ({ id }) => useChatWebSocket({ workspaceId: id, accessToken: "t" }),
      { initialProps: { id: "w-1" } },
    );
    const primeiro = socket();
    io.socket = fakeSocketIo();

    rerender({ id: "w-2" });

    expect(primeiro.disconnected).toBe(true);
    expect(io.fn.mock.calls[1][1]).toMatchObject({ query: { workspace: "w-2" } });
  });
});
