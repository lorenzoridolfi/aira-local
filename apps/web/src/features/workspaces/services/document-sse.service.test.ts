import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { connectDocumentSse } from "./document-sse.service";
import type { DocumentStatusSseEvent } from "./document-sse.service";
import { API_BASE } from "@/lib/env";

type ReadResult = { done: boolean; value?: Uint8Array };

/**
 * Marcador de falha do stream. NÃO usar `instanceof Error` como sentinela:
 * no jsdom `DOMException` NÃO herda de Error (`new DOMException() instanceof
 * Error === false`), e o teste de abort passaria sem nunca ter lançado.
 */
type Throws = { throws: unknown };
const throws = (err: unknown): Throws => ({ throws: err });

type Chunk = string | Throws;

/**
 * Reader fake: entrega os chunks na ordem, depois `done`. Um item `throws(e)`
 * faz o `read()` rejeitar naquele ponto (simula queda do stream).
 */
function makeReader(chunks: Chunk[]) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    read: vi.fn(async (): Promise<ReadResult> => {
      if (i >= chunks.length) return { done: true, value: undefined };
      const next = chunks[i++];
      if (typeof next !== 'string') throw next.throws;
      return { done: false, value: encoder.encode(next) };
    }),
    releaseLock: vi.fn(),
  };
}

function mockFetch(chunks: Chunk[], init: { ok?: boolean; noBody?: boolean } = {}) {
  const reader = makeReader(chunks);
  const res = {
    ok: init.ok ?? true,
    body: init.noBody ? undefined : { getReader: () => reader },
  };
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => res);
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return { fetchMock, reader };
}

function evt(
  overrides: Partial<DocumentStatusSseEvent> = {},
): DocumentStatusSseEvent {
  return {
    documentId: "doc-1",
    status: "INDEXED",
    workspaceId: "ws-1",
    ...overrides,
  };
}

/** Frame do backend: o payload real vem embrulhado em `{ data: ... }`. */
function frame(payload: unknown): string {
  return `data: ${JSON.stringify({ data: payload })}\n`;
}

const originalFetch = globalThis.fetch;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("connectDocumentSse", () => {
  it("chama o endpoint com workspaceId encodado, Bearer e signal", async () => {
    const { fetchMock } = mockFetch([]);
    const controller = new AbortController();

    await connectDocumentSse({
      workspaceId: "ws 1/2",
      accessToken: "tok-123",
      onEvent: vi.fn(),
      signal: controller.signal,
    });

    expect(fetchMock).toHaveBeenCalledWith(
      `${API_BASE}/app/documents/events?workspaceId=${encodeURIComponent("ws 1/2")}`,
      {
        headers: { Authorization: "Bearer tok-123" },
        signal: controller.signal,
      },
    );
  });

  it("emite um onEvent por payload válido, na ordem recebida", async () => {
    const a = evt({ documentId: "doc-a", status: "PROCESSING" });
    const b = evt({ documentId: "doc-b", status: "INDEXED" });
    const { reader } = mockFetch([frame(a), frame(b)]);

    const onEvent = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent,
    });

    expect(onEvent.mock.calls.map((c) => c[0])).toEqual([a, b]);
    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it("remonta um frame partido entre dois chunks da rede", async () => {
    const payload = evt();
    const full = frame(payload);
    const cut = Math.floor(full.length / 2);
    mockFetch([full.slice(0, cut), full.slice(cut)]);

    const onEvent = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent,
    });

    expect(onEvent).toHaveBeenCalledExactlyOnceWith(payload);
  });

  it("ignora linhas fora do protocolo, data vazio, JSON quebrado e payload incompleto", async () => {
    mockFetch([
      ": keep-alive\n",
      "event: message\n",
      "\n",
      "data:\n",
      "data: {nao-e-json\n",
      frame({ documentId: "sem-status" }),
      frame({ status: "INDEXED" }),
      frame(null),
      `data: ${JSON.stringify({ semCampoData: true })}\n`,
      frame(evt()),
    ]);

    const onEvent = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent,
    });

    expect(onEvent).toHaveBeenCalledExactlyOnceWith(evt());
  });

  it("NÃO emite o último frame quando o stream fecha sem \\n final (comportamento atual)", async () => {
    // O buffer residual é descartado: diferente do personas-sse.ts, este
    // parser não faz flush da cauda ao terminar. Fixado como está para não
    // mudar o protocolo nesta refatoração.
    mockFetch([frame(evt({ documentId: "doc-a" })).replace(/\n$/, "")]);

    const onEvent = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent,
    });

    expect(onEvent).not.toHaveBeenCalled();
  });

  it("chama onError e não lê o corpo quando a resposta não é ok", async () => {
    const { reader } = mockFetch([frame(evt())], { ok: false });

    const onEvent = vi.fn();
    const onError = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent,
      onError,
    });

    expect(onError).toHaveBeenCalledOnce();
    expect(onEvent).not.toHaveBeenCalled();
    expect(reader.read).not.toHaveBeenCalled();
  });

  it("chama onError quando a resposta não tem body legível", async () => {
    mockFetch([], { noBody: true });

    const onError = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent: vi.fn(),
      onError,
    });

    expect(onError).toHaveBeenCalledOnce();
  });

  it("não quebra quando onError não é fornecido", async () => {
    mockFetch([], { ok: false });

    await expect(
      connectDocumentSse({
        workspaceId: "ws-1",
        accessToken: "tok",
        onEvent: vi.fn(),
      }),
    ).resolves.toBeUndefined();
  });

  it("abort do stream encerra em silêncio, sem onError, e libera o lock", async () => {
    const abort = new DOMException("The operation was aborted.", "AbortError");
    const { reader } = mockFetch([frame(evt()), throws(abort)]);

    const onEvent = vi.fn();
    const onError = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent,
      onError,
    });

    expect(onEvent).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it("queda do stream (erro não-abort) chama onError e libera o lock", async () => {
    const { reader } = mockFetch([throws(new Error("socket reset"))]);

    const onError = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent: vi.fn(),
      onError,
    });

    expect(onError).toHaveBeenCalledOnce();
    expect(reader.releaseLock).toHaveBeenCalledOnce();
  });

  it("DOMException de outro nome também cai em onError", async () => {
    mockFetch([throws(new DOMException("boom", "NetworkError"))]);

    const onError = vi.fn();
    await connectDocumentSse({
      workspaceId: "ws-1",
      accessToken: "tok",
      onEvent: vi.fn(),
      onError,
    });

    expect(onError).toHaveBeenCalledOnce();
  });

  it("erro do fetch (fora do try) propaga — não vira onError (comportamento atual)", async () => {
    const fetchMock = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onError = vi.fn();
    await expect(
      connectDocumentSse({
        workspaceId: "ws-1",
        accessToken: "tok",
        onEvent: vi.fn(),
        onError,
      }),
    ).rejects.toThrow("aborted");
    expect(onError).not.toHaveBeenCalled();
  });
});
