import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useChat } from "./use-chat";
import { chatService } from "../services/chat-service";
import { streamMockResponse } from "../mock-chat-responses";
import type { Message } from "../types";

const MOCK_WS = "ws-mock";
const MOCK_TEXT = "Texto final canônico do mock";

vi.mock("../services/chat-service", () => ({
  chatService: {
    getChatHistory: vi.fn(),
    sendMessage: vi.fn(),
    clearHistory: vi.fn(),
  },
}));

vi.mock("../mock-chat-responses", () => ({
  WORKSPACE_MOCK_CHAT: {
    "ws-mock": {
      text: "Texto final canônico do mock",
      sources: [
        {
          ref_id: "doc-1",
          kind: "file",
          name: "Documento 1",
          origin: "source",
        },
      ],
    },
  },
  streamMockResponse: vi.fn(),
  // função simples (não vi.fn) para sobreviver ao clearAllMocks do beforeEach
  workspaceHasMockChat: (id?: string) => id === "ws-mock",
}));

const mockedService = vi.mocked(chatService);
const mockedStreamMock = vi.mocked(streamMockResponse);

type SendArgs = Parameters<typeof chatService.sendMessage>;
type OnChunk = SendArgs[3];
type OnMeta = NonNullable<SendArgs[4]>;

function backendMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: "backend-id",
    role: "assistant",
    content: "resposta do backend",
    sources_used: [],
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

/** Captura os callbacks passados a chatService.sendMessage e segura a promise. */
function deferSendMessage() {
  const captured: {
    onChunk?: OnChunk;
    onMeta?: OnMeta;
    signal?: AbortSignal;
    resolve?: (value: Message | null) => void;
    reject?: (reason: unknown) => void;
  } = {};

  mockedService.sendMessage.mockImplementation(
    (_ws, _conv, _content, onChunk, onMeta, signal) =>
      new Promise<Message | null>((resolve, reject) => {
        captured.onChunk = onChunk;
        captured.onMeta = onMeta;
        captured.signal = signal;
        captured.resolve = resolve;
        captured.reject = reject;
      }),
  );

  return captured;
}

/** Captura o onChunk passado a streamMockResponse e segura a promise. */
function deferStreamMock() {
  const captured: {
    onChunk?: (chunk: string) => void;
    resolve?: (value: string) => void;
  } = {};

  mockedStreamMock.mockImplementation(
    (_ws, onChunk) =>
      new Promise<string>((resolve) => {
        captured.onChunk = onChunk;
        captured.resolve = resolve;
      }),
  );

  return captured;
}

/** Monta o hook e drena o efeito de carga de histórico. */
async function mountChat(workspaceId: string | undefined) {
  const rendered = renderHook(({ id }) => useChat(id), {
    initialProps: { id: workspaceId },
  });
  await act(async () => {
    await Promise.resolve();
  });
  return rendered;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mockedService.getChatHistory.mockResolvedValue([]);
});

afterEach(() => {
  localStorage.clear();
});

describe("useChat", () => {
  describe("carga de histórico", () => {
    it("popula messages com o histórico do backend", async () => {
      const history = [backendMessage({ id: "h1", role: "user" })];
      mockedService.getChatHistory.mockResolvedValue(history);

      const { result } = await mountChat("ws-1");

      expect(mockedService.getChatHistory).toHaveBeenCalledWith(
        "ws-1",
        expect.any(String),
      );
      expect(result.current.messages).toEqual(history);
      expect(result.current.error).toBeNull();
    });

    it("zera as mensagens quando o histórico falha", async () => {
      mockedService.getChatHistory.mockRejectedValue(new Error("500"));

      const { result } = await mountChat("ws-1");

      expect(result.current.messages).toEqual([]);
      expect(result.current.error).toBeNull();
    });

    it("não consulta o backend sem workspaceId", async () => {
      const { result } = await mountChat(undefined);

      expect(mockedService.getChatHistory).not.toHaveBeenCalled();
      expect(result.current.messages).toEqual([]);
    });

    it("reaproveita o conversationId persistido no localStorage", async () => {
      localStorage.setItem("aira_conv_ws-1", "conv-fixa");

      const { result } = await mountChat("ws-1");

      expect(mockedService.getChatHistory).toHaveBeenCalledWith(
        "ws-1",
        "conv-fixa",
      );

      const deferred = deferSendMessage();
      act(() => {
        void result.current.sendMessage("oi");
      });

      expect(mockedService.sendMessage).toHaveBeenCalledWith(
        "ws-1",
        "conv-fixa",
        "oi",
        expect.any(Function),
        expect.any(Function),
        expect.any(AbortSignal),
      );
      expect(deferred.resolve).toBeTypeOf("function");
    });
  });

  describe("sendMessage — caminho do backend", () => {
    it("adiciona bolha otimista do usuário e placeholder do assistente", async () => {
      const { result } = await mountChat("ws-1");
      deferSendMessage();

      act(() => {
        void result.current.sendMessage("  pergunta  ");
      });

      expect(result.current.messages).toHaveLength(2);
      expect(result.current.messages[0]).toMatchObject({
        role: "user",
        content: "pergunta",
      });
      expect(result.current.messages[1]).toMatchObject({
        role: "assistant",
        content: "",
      });
      expect(result.current.streaming).toBe(true);
      // o conteúdo enviado ao serviço vem trimado
      expect(mockedService.sendMessage).toHaveBeenCalledWith(
        "ws-1",
        expect.any(String),
        "pergunta",
        expect.any(Function),
        expect.any(Function),
        expect.any(AbortSignal),
      );
    });

    it("onChunk acumula o texto apenas na bolha do assistente", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      act(() => {
        void result.current.sendMessage("pergunta");
      });

      act(() => {
        deferred.onChunk!("Olá");
      });

      expect(result.current.messages[1].content).toBe("Olá");
      expect(result.current.messages[0].content).toBe("pergunta");

      act(() => {
        deferred.onChunk!(" mundo");
      });

      // acumulativo: o hook mantém o fullResponse entre chunks
      expect(result.current.messages[1].content).toBe("Olá mundo");
      expect(result.current.messages[0].content).toBe("pergunta");
    });

    it("onMeta troca a bolha otimista do usuário preservando o id local", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      act(() => {
        void result.current.sendMessage("pergunta");
      });

      const tempUserId = result.current.messages[0].id;
      const assistantId = result.current.messages[1].id;

      act(() => {
        deferred.onMeta!({
          userMessage: backendMessage({
            id: "persistido-no-banco",
            role: "user",
            content: "pergunta persistida",
            workspace_id: "ws-1",
          }),
          sourcesUsed: [],
        });
      });

      expect(result.current.messages[0]).toMatchObject({
        id: tempUserId,
        role: "user",
        content: "pergunta persistida",
        workspace_id: "ws-1",
      });
      // a bolha do assistente não é tocada pelo meta
      expect(result.current.messages[1]).toMatchObject({
        id: assistantId,
        content: "",
      });
    });

    it("substitui o placeholder pela mensagem final do backend e encerra o streaming", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta");
      });

      const assistantId = result.current.messages[1].id;

      act(() => {
        deferred.onChunk!("parcial");
      });

      await act(async () => {
        deferred.resolve!(
          backendMessage({
            id: "id-do-backend",
            content: "resposta completa",
            sources_used: [
              {
                ref_id: "r1",
                kind: "file",
                name: "Doc",
                origin: "source",
              },
            ],
            resolved_mode: "sources",
          }),
        );
        await pending;
      });

      expect(result.current.messages[1]).toMatchObject({
        id: assistantId,
        content: "resposta completa",
        resolved_mode: "sources",
      });
      expect(result.current.messages[1].sources_used).toHaveLength(1);
      expect(result.current.streaming).toBe(false);
      expect(result.current.error).toBeNull();
    });

    it("mantém o texto acumulado quando o backend não devolve mensagem final", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta");
      });

      act(() => {
        deferred.onChunk!("só o stream");
      });

      await act(async () => {
        deferred.resolve!(null);
        await pending;
      });

      expect(result.current.messages[1].content).toBe("só o stream");
      expect(result.current.streaming).toBe(false);
    });

    it("marca a bolha do assistente como erro e guarda o prompt para retry", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta");
      });

      await act(async () => {
        deferred.reject!(new Error("Backend error (500)"));
        await pending;
      });

      expect(result.current.error).toBe("Backend error (500)");
      expect(result.current.messages[1]).toMatchObject({
        content: "",
        status: "error",
      });
      expect(result.current.streaming).toBe(false);
    });

    it("usa mensagem genérica quando a rejeição não é um Error", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta");
      });

      await act(async () => {
        deferred.reject!("string solta");
        await pending;
      });

      expect(result.current.error).toBe("Erro desconhecido");
    });

    it("ignora envio vazio, sem workspace ou durante streaming", async () => {
      const { result: semWs } = await mountChat(undefined);
      await act(async () => {
        await semWs.current.sendMessage("oi");
      });
      expect(mockedService.sendMessage).not.toHaveBeenCalled();

      const { result } = await mountChat("ws-1");
      await act(async () => {
        await result.current.sendMessage("   ");
      });
      expect(mockedService.sendMessage).not.toHaveBeenCalled();

      deferSendMessage();
      act(() => {
        void result.current.sendMessage("primeira");
      });
      expect(mockedService.sendMessage).toHaveBeenCalledTimes(1);

      // streaming=true bloqueia o segundo envio
      await act(async () => {
        await result.current.sendMessage("segunda");
      });
      expect(mockedService.sendMessage).toHaveBeenCalledTimes(1);
    });
  });

  describe("sendMessage — caminho do mock (demo)", () => {
    it("faz streaming do texto mock na bolha do assistente", async () => {
      const { result } = await mountChat(MOCK_WS);
      const deferred = deferStreamMock();

      act(() => {
        void result.current.sendMessage("pergunta");
      });

      expect(mockedService.sendMessage).not.toHaveBeenCalled();
      expect(mockedStreamMock).toHaveBeenCalledWith(
        MOCK_WS,
        expect.any(Function),
        expect.any(AbortSignal),
      );

      act(() => {
        deferred.onChunk!("Tex");
      });
      expect(result.current.messages[1].content).toBe("Tex");
      expect(result.current.messages[0].content).toBe("pergunta");

      act(() => {
        deferred.onChunk!("to");
      });
      expect(result.current.messages[1].content).toBe("Texto");
    });

    it("fixa o texto canônico e as fontes do mock ao concluir", async () => {
      const { result } = await mountChat(MOCK_WS);
      const deferred = deferStreamMock();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta");
      });

      const assistantId = result.current.messages[1].id;

      act(() => {
        deferred.onChunk!("parcial");
      });

      await act(async () => {
        deferred.resolve!(MOCK_TEXT);
        await pending;
      });

      expect(result.current.messages[1]).toMatchObject({
        id: assistantId,
        content: MOCK_TEXT,
        resolved_mode: "sources",
      });
      expect(result.current.messages[1].sources_used).toEqual([
        {
          ref_id: "doc-1",
          kind: "file",
          name: "Documento 1",
          origin: "source",
        },
      ]);
      expect(result.current.streaming).toBe(false);
    });
  });

  describe("clearChat / retryLastMessage / dismissError", () => {
    it("clearChat limpa a UI e gira o conversationId", async () => {
      localStorage.setItem("aira_conv_ws-1", "conv-antiga");
      mockedService.getChatHistory.mockResolvedValue([
        backendMessage({ id: "h1" }),
      ]);

      const { result } = await mountChat("ws-1");
      expect(result.current.messages).toHaveLength(1);

      act(() => {
        result.current.clearChat();
      });

      expect(result.current.messages).toEqual([]);
      expect(result.current.error).toBeNull();
      expect(mockedService.clearHistory).toHaveBeenCalledWith("ws-1");
      const novo = localStorage.getItem("aira_conv_ws-1");
      expect(novo).toBeTruthy();
      expect(novo).not.toBe("conv-antiga");
    });

    it("clearChat é no-op sem workspaceId", async () => {
      const { result } = await mountChat(undefined);

      act(() => {
        result.current.clearChat();
      });

      expect(mockedService.clearHistory).not.toHaveBeenCalled();
    });

    it("retryLastMessage remove a bolha de erro e reenvia o último prompt", async () => {
      const { result } = await mountChat("ws-1");
      const primeiro = deferSendMessage();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta original");
      });

      await act(async () => {
        primeiro.reject!(new Error("falhou"));
        await pending;
      });

      expect(result.current.messages.some((m) => m.status === "error")).toBe(
        true,
      );

      const segundo = deferSendMessage();
      act(() => {
        void result.current.retryLastMessage();
      });

      expect(result.current.error).toBeNull();
      expect(result.current.messages.some((m) => m.status === "error")).toBe(
        false,
      );
      expect(mockedService.sendMessage).toHaveBeenLastCalledWith(
        "ws-1",
        expect.any(String),
        "pergunta original",
        expect.any(Function),
        expect.any(Function),
        expect.any(AbortSignal),
      );
      expect(segundo.resolve).toBeTypeOf("function");
    });

    it("retryLastMessage é no-op sem falha anterior", async () => {
      const { result } = await mountChat("ws-1");

      act(() => {
        void result.current.retryLastMessage();
      });

      expect(mockedService.sendMessage).not.toHaveBeenCalled();
    });

    it("dismissError limpa o erro e a bolha marcada", async () => {
      const { result } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      let pending: Promise<void> | undefined;
      act(() => {
        pending = result.current.sendMessage("pergunta");
      });

      await act(async () => {
        deferred.reject!(new Error("falhou"));
        await pending;
      });

      act(() => {
        result.current.dismissError();
      });

      expect(result.current.error).toBeNull();
      expect(result.current.messages.some((m) => m.status === "error")).toBe(
        false,
      );
      // a bolha do usuário permanece
      expect(result.current.messages).toHaveLength(1);
      expect(result.current.messages[0].role).toBe("user");

      // o retry seguinte vira no-op (o prompt guardado foi descartado)
      act(() => {
        void result.current.retryLastMessage();
      });
      expect(mockedService.sendMessage).toHaveBeenCalledTimes(1);
    });
  });

  describe("aborto", () => {
    it("aborta o request em andamento ao desmontar", async () => {
      const { result, unmount } = await mountChat("ws-1");
      const deferred = deferSendMessage();

      act(() => {
        void result.current.sendMessage("pergunta");
      });

      expect(deferred.signal!.aborted).toBe(false);

      unmount();

      expect(deferred.signal!.aborted).toBe(true);
    });
  });
});
