import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { chatService } from "./chat-service";
import { API_BASE } from "@/lib/env";
import { DEFAULT_OLLAMA_CONFIG } from "../types";
import type { Message } from "../types";

const CONFIG_KEY = "aira_ollama_config";

type ReadResult = { done: boolean; value?: Uint8Array };

/** Reader fake que devolve os chunks na ordem e depois `done`. */
function makeReader(chunks: string[]) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    read: vi.fn(
      async (): Promise<ReadResult> =>
        i < chunks.length
          ? { done: false, value: encoder.encode(chunks[i++]) }
          : { done: true, value: undefined },
    ),
    releaseLock: vi.fn(),
  };
}

interface ResponseInit {
  ok?: boolean;
  status?: number;
  statusText?: string;
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
  noBody?: boolean;
}

function makeResponse(chunks: string[], init: ResponseInit = {}) {
  const reader = makeReader(chunks);
  const res = {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: init.statusText ?? "OK",
    text: init.text ?? (async () => ""),
    json: init.json ?? (async () => ({})),
    body: init.noBody ? undefined : { getReader: () => reader },
  };
  return { res, reader };
}

// Params tipados de propósito: com `vi.fn(async () => ...)` o TS infere
// `mock.calls: [][]` e indexar `calls[0][1]` vira TS2493.
function mockFetch(res: unknown) {
  const fn = vi.fn(async (_url: string, _init?: RequestInit) => res);
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

/** Monta um frame SSE `event:`/`data:` como o backend NestJS emite. */
function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

function message(overrides: Partial<Message> = {}): Message {
  return {
    id: "assistant-1",
    role: "assistant",
    content: "resposta",
    sources_used: [],
    created_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  } as Message;
}

const originalFetch = globalThis.fetch;

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("chatService.getConfig / saveConfig", () => {
  it("devolve o default quando não há nada salvo", () => {
    expect(chatService.getConfig()).toEqual(DEFAULT_OLLAMA_CONFIG);
  });

  it("faz merge do salvo por cima do default", () => {
    localStorage.setItem(CONFIG_KEY, JSON.stringify({ model: "llama3" }));
    expect(chatService.getConfig()).toEqual({
      ...DEFAULT_OLLAMA_CONFIG,
      model: "llama3",
    });
  });

  it("cai no default quando o JSON salvo está corrompido", () => {
    localStorage.setItem(CONFIG_KEY, "{nao-e-json");
    expect(chatService.getConfig()).toEqual(DEFAULT_OLLAMA_CONFIG);
  });

  it("saveConfig funde o parcial com a config atual", () => {
    chatService.saveConfig({ model: "mistral" });
    chatService.saveConfig({ url: "http://ollama:11434" });
    expect(chatService.getConfig()).toEqual({
      ...DEFAULT_OLLAMA_CONFIG,
      model: "mistral",
      url: "http://ollama:11434",
    });
  });
});

describe("chatService.getChatHistory", () => {
  it("chama o endpoint de mensagens e devolve o JSON", async () => {
    const history = [message()];
    const fetchMock = mockFetch({
      ok: true,
      json: async () => history,
    });

    await expect(chatService.getChatHistory("ws-1", "conv-1")).resolves.toEqual(
      history,
    );
    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE}/workspaces/ws-1/messages?conversation_id=conv-1`,
      { headers: { "Content-Type": "application/json" } },
    );
  });

  it("propaga erro com o corpo do backend", async () => {
    mockFetch({
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: async () => "boom",
    });

    await expect(chatService.getChatHistory("ws-1", "conv-1")).rejects.toThrow(
      "Backend 500: boom",
    );
  });

  it("usa statusText quando o corpo do erro não pode ser lido", async () => {
    mockFetch({
      ok: false,
      status: 503,
      statusText: "Service Unavailable",
      text: async () => {
        throw new Error("stream quebrado");
      },
    });

    await expect(chatService.getChatHistory("ws-1", "conv-1")).rejects.toThrow(
      "Backend 503: Service Unavailable",
    );
  });
});

describe("chatService.sendMessage", () => {
  it("faz POST no endpoint de stream com o corpo e o signal", async () => {
    const { res } = makeResponse([]);
    const fetchMock = mockFetch(res);
    const controller = new AbortController();

    await chatService.sendMessage(
      "ws-1",
      "conv-1",
      "oi",
      vi.fn(),
      undefined,
      controller.signal,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE}/workspaces/ws-1/messages/stream`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversation_id: "conv-1", content: "oi" }),
        signal: controller.signal,
      },
    );
  });

  it("emite meta, depois os chunks, e devolve a mensagem do evento done", async () => {
    const user = message({ id: "user-1", role: "user", content: "oi" });
    const final = message({ content: "olá!" });
    const { res } = makeResponse([
      sse("meta", { user, sources_used: [{ ref_id: "doc-1" }] }),
      sse("chunk", { text: "ol" }),
      sse("chunk", { text: "á!" }),
      sse("done", final),
    ]);
    mockFetch(res);

    const order: string[] = [];
    const onChunk = vi.fn((c: string) => order.push(`chunk:${c}`));
    const onMeta = vi.fn(() => order.push("meta"));

    const result = await chatService.sendMessage(
      "ws-1",
      "conv-1",
      "oi",
      onChunk,
      onMeta,
    );

    expect(onMeta).toHaveBeenCalledWith({
      userMessage: user,
      sourcesUsed: [{ ref_id: "doc-1" }],
    });
    expect(order).toEqual(["meta", "chunk:ol", "chunk:á!"]);
    expect(result).toEqual(final);
  });

  it("remonta eventos partidos entre dois chunks da rede", async () => {
    const frame = sse("chunk", { text: "partido" });
    const cut = Math.floor(frame.length / 2);
    const { res } = makeResponse([frame.slice(0, cut), frame.slice(cut)]);
    mockFetch(res);

    const onChunk = vi.fn();
    await chatService.sendMessage("ws-1", "conv-1", "oi", onChunk);

    expect(onChunk).toHaveBeenCalledExactlyOnceWith("partido");
  });

  it("ignora frames sem event, sem data, com JSON inválido ou de tipo desconhecido", async () => {
    const { res } = makeResponse([
      "data: {}\n\n",
      "event: chunk\n\n",
      "event: chunk\ndata: {nao-e-json\n\n",
      "event: desconhecido\ndata: {}\n\n",
      ": comentario keep-alive\n\n",
      sse("chunk", { text: "ok" }),
    ]);
    mockFetch(res);

    const onChunk = vi.fn();
    const result = await chatService.sendMessage(
      "ws-1",
      "conv-1",
      "oi",
      onChunk,
    );

    expect(onChunk).toHaveBeenCalledExactlyOnceWith("ok");
    expect(result).toBeNull();
  });

  it("não quebra quando o evento meta chega sem onMeta registrado", async () => {
    const { res } = makeResponse([
      sse("meta", { user: message(), sources_used: [] }),
      sse("chunk", { text: "x" }),
    ]);
    mockFetch(res);

    const onChunk = vi.fn();
    await expect(
      chatService.sendMessage("ws-1", "conv-1", "oi", onChunk),
    ).resolves.toBeNull();
    expect(onChunk).toHaveBeenCalledExactlyOnceWith("x");
  });

  it("devolve null quando o stream termina sem evento done", async () => {
    const { res } = makeResponse([sse("chunk", { text: "a" })]);
    mockFetch(res);

    await expect(
      chatService.sendMessage("ws-1", "conv-1", "oi", vi.fn()),
    ).resolves.toBeNull();
  });

  it("lança com o corpo do erro quando a resposta não é ok", async () => {
    const { res } = makeResponse([], {
      ok: false,
      status: 400,
      statusText: "Bad Request",
      text: async () => "payload inválido",
    });
    mockFetch(res);

    await expect(
      chatService.sendMessage("ws-1", "conv-1", "oi", vi.fn()),
    ).rejects.toThrow("Backend error (400): payload inválido");
  });

  it("usa statusText quando o corpo do erro é ilegível", async () => {
    const { res } = makeResponse([], {
      ok: false,
      status: 502,
      statusText: "Bad Gateway",
      text: async () => {
        throw new Error("sem corpo");
      },
    });
    mockFetch(res);

    await expect(
      chatService.sendMessage("ws-1", "conv-1", "oi", vi.fn()),
    ).rejects.toThrow("Backend error (502): Bad Gateway");
  });

  it("lança quando a resposta não tem body legível", async () => {
    const { res } = makeResponse([], { noBody: true });
    mockFetch(res);

    await expect(
      chatService.sendMessage("ws-1", "conv-1", "oi", vi.fn()),
    ).rejects.toThrow("Stream não disponível");
  });
});

describe("chatService.sendMessageOllama", () => {
  function ollamaLines(...objs: unknown[]): string {
    return objs.map((o) => JSON.stringify(o)).join("\n") + "\n";
  }

  it("monta o prompt (system + instruções + contexto + histórico) — golden master", async () => {
    const { res } = makeResponse([]);
    const fetchMock = mockFetch(res);

    await chatService.sendMessageOllama(
      [
        message({ role: "user", content: "quem é você?" }),
        message({ role: "assistant", content: "sou a Flint" }),
      ],
      "ARTEFATO: relatório X",
      vi.fn(),
      undefined,
      "Fale como um analista sênior.",
    );

    const init = fetchMock.mock.calls[0]?.[1] as unknown as {
      body: string;
    };
    expect(JSON.parse(init.body)).toMatchInlineSnapshot(`
      {
        "model": "llama3.2",
        "options": {
          "temperature": 0.5,
        },
        "prompt": "Você é a Flint, uma assistente de inteligência estratégica especializada em análise de personas e pesquisa de mercado.
      Responda sempre em Português do Brasil. Seja concisa, precisa e estratégica.
      Use o contexto dos artefatos quando disponível. Se não souber algo com certeza, diga claramente.
      Nunca invente dados ou fontes.

      ## Instruções personalizadas:
      Fale como um analista sênior.

      ## Contexto dos artefatos:
      ARTEFATO: relatório X

      Usuário: quem é você?
      Flint: sou a Flint
      Flint:",
        "stream": true,
      }
    `);
  });

  it("usa customInstructions da config quando não vem workspaceInstructions", async () => {
    localStorage.setItem(
      CONFIG_KEY,
      JSON.stringify({ customInstructions: "Seja telegráfica." }),
    );
    const { res } = makeResponse([]);
    const fetchMock = mockFetch(res);

    await chatService.sendMessageOllama([], "", vi.fn());

    const init = fetchMock.mock.calls[0]?.[1] as unknown as { body: string };
    const prompt = (JSON.parse(init.body) as { prompt: string }).prompt;
    expect(prompt).toContain("## Instruções personalizadas:\nSeja telegráfica.");
    expect(prompt).not.toContain("## Contexto dos artefatos");
  });

  it("mantém apenas as 20 últimas mensagens no histórico", async () => {
    const msgs = Array.from({ length: 25 }, (_, i) =>
      message({ role: "user", content: `m${i}` }),
    );
    const { res } = makeResponse([]);
    const fetchMock = mockFetch(res);

    await chatService.sendMessageOllama(msgs, "", vi.fn());

    const init = fetchMock.mock.calls[0]?.[1] as unknown as { body: string };
    const prompt = (JSON.parse(init.body) as { prompt: string }).prompt;
    expect(prompt).not.toContain("Usuário: m4\n");
    expect(prompt).toContain("Usuário: m5");
    expect(prompt).toContain("Usuário: m24");
  });

  it("emite onChunk para cada linha com response e ignora as demais", async () => {
    const { res } = makeResponse([
      ollamaLines({ response: "Olá" }, { response: " mundo" }),
      "{sem-json}\n",
      ollamaLines({ done: true }),
      ollamaLines({ response: "!" }),
    ]);
    mockFetch(res);

    const onChunk = vi.fn();
    await chatService.sendMessageOllama([], "", onChunk);

    expect(onChunk.mock.calls.map((c) => c[0])).toEqual(["Olá", " mundo", "!"]);
  });

  it("erro de modelo inexistente vira mensagem com instrução de pull", async () => {
    const { res } = makeResponse([], {
      ok: false,
      status: 404,
      statusText: "Not Found",
      text: async () => 'model "llama3" not found, try pulling it first',
    });
    mockFetch(res);

    await expect(
      chatService.sendMessageOllama([], "", vi.fn()),
    ).rejects.toThrow(
      `Modelo "${DEFAULT_OLLAMA_CONFIG.model}" não encontrado. Execute: ollama pull ${DEFAULT_OLLAMA_CONFIG.model}`,
    );
  });

  it("outros erros HTTP viram a mensagem genérica de conexão", async () => {
    const { res } = makeResponse([], {
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: async () => "boom",
    });
    mockFetch(res);

    await expect(
      chatService.sendMessageOllama([], "", vi.fn()),
    ).rejects.toThrow("Erro ao conectar com Ollama (500)");
  });

  it("erro sem corpo legível também cai na mensagem genérica", async () => {
    const { res } = makeResponse([], {
      ok: false,
      status: 500,
      statusText: "Internal Server Error",
      text: async () => {
        throw new Error("sem corpo");
      },
    });
    mockFetch(res);

    await expect(
      chatService.sendMessageOllama([], "", vi.fn()),
    ).rejects.toThrow("Erro ao conectar com Ollama (500)");
  });

  it("lança quando a resposta do Ollama não tem body", async () => {
    const { res } = makeResponse([], { noBody: true });
    mockFetch(res);

    await expect(
      chatService.sendMessageOllama([], "", vi.fn()),
    ).rejects.toThrow("Stream não disponível");
  });
});

describe("chatService.clearHistory", () => {
  it("é um no-op (histórico persiste no backend)", () => {
    expect(() => chatService.clearHistory("ws-1")).not.toThrow();
  });
});
