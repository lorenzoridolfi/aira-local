import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { useDocumentSse } from "./use-document-sse";
import { sseDouble } from "@/test/transport";
import type { UploadedSource } from "./use-knowledge-uploads";

const sse = vi.hoisted(() => ({ atual: null as ReturnType<typeof import("@/test/transport").sseDouble> | null }));

vi.mock("../services/document-sse.service", () => ({
  connectDocumentSse: (args: never) => sse.atual!.connect(args),
}));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "tok-1" }),
}));

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const doc = (over: Partial<UploadedSource> = {}): UploadedSource =>
  ({ id: "d-1", title: "Relatório anual", indexingStatus: "PENDING", ...over }) as UploadedSource;

// ⚠️ Tipo explícito: `ReturnType<typeof vi.fn>` resolve para
// `Mock<Procedure | Constructable>`, não chamável para o TS (TS2322/TS2348).
let onStatusChange: Mock<(documentId: string, status: UploadedSource["indexingStatus"]) => void>;

beforeEach(() => {
  vi.useFakeTimers();
  sse.atual = sseDouble();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  onStatusChange = vi.fn();
});

afterEach(() => vi.useRealTimers());

function montar(over: Partial<Parameters<typeof useDocumentSse>[0]> = {}) {
  return renderHook(() =>
    useDocumentSse({
      workspaceId: "w-1",
      documents: [doc()],
      onStatusChange,
      ...over,
    }),
  );
}

describe("useDocumentSse — abertura", () => {
  it("conecta com o workspace e o token da sessão", () => {
    montar();
    expect(sse.atual!.calls).toHaveLength(1);
    expect(sse.atual!.calls[0]).toMatchObject({ workspaceId: "w-1", accessToken: "tok-1" });
  });

  it("não conecta sem workspace", () => {
    montar({ workspaceId: undefined });
    expect(sse.atual!.calls).toHaveLength(0);
  });

  it("reporta conectado assim que a conexão é iniciada", () => {
    const { result } = montar();
    expect(result.current.sseConnected).toBe(true);
  });

  it("passa um signal de cancelamento à conexão", () => {
    montar();
    expect(sse.atual!.calls[0].signal).toBeDefined();
    expect(sse.atual!.aborted).toBe(false);
  });
});

describe("useDocumentSse — eventos de indexação", () => {
  it("repassa id e status ao consumidor", () => {
    montar();

    act(() => sse.atual!.emitEvent({ documentId: "d-1", status: "INDEXED" }));

    expect(onStatusChange).toHaveBeenCalledWith("d-1", "INDEXED");
  });

  it("sucesso nomeia o documento no aviso", () => {
    montar();

    act(() => sse.atual!.emitEvent({ documentId: "d-1", status: "INDEXED" }));

    expect(toastMock.success).toHaveBeenCalledWith("Relatório anual indexado com sucesso");
  });

  it("falha nomeia o documento no aviso de erro", () => {
    montar();

    act(() => sse.atual!.emitEvent({ documentId: "d-1", status: "FAILED" }));

    expect(toastMock.error).toHaveBeenCalledWith("Falha ao indexar Relatório anual");
  });

  it("documento fora da lista cai num rótulo genérico", () => {
    // O evento pode chegar para um documento que a tela ainda não conhece.
    montar();

    act(() => sse.atual!.emitEvent({ documentId: "desconhecido", status: "INDEXED" }));

    expect(toastMock.success).toHaveBeenCalledWith("Documento indexado com sucesso");
  });

  it("status intermediário não gera aviso nenhum", () => {
    montar();

    act(() => sse.atual!.emitEvent({ documentId: "d-1", status: "PROCESSING" }));

    expect(onStatusChange).toHaveBeenCalledWith("d-1", "PROCESSING");
    expect(toastMock.success).not.toHaveBeenCalled();
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("usa a lista de documentos mais recente, sem reconectar", () => {
    const { rerender } = renderHook(
      ({ docs }) => useDocumentSse({ workspaceId: "w-1", documents: docs, onStatusChange }),
      { initialProps: { docs: [doc()] } },
    );

    rerender({ docs: [doc({ title: "Título novo" })] });
    act(() => sse.atual!.emitEvent({ documentId: "d-1", status: "INDEXED" }));

    // Documentos vivem num ref: atualizar a lista não derruba o stream.
    expect(sse.atual!.calls).toHaveLength(1);
    expect(toastMock.success).toHaveBeenCalledWith("Título novo indexado com sucesso");
  });
});

describe("useDocumentSse — reconexão", () => {
  it("erro no stream marca desconectado e reagenda", () => {
    const { result } = montar();

    act(() => sse.atual!.emitError());
    expect(result.current.sseConnected).toBe(false);
    expect(sse.atual!.calls).toHaveLength(1);

    act(() => void vi.advanceTimersByTime(1000));
    expect(sse.atual!.calls).toHaveLength(2);
  });

  it("stream que TERMINA sem erro também reconecta", async () => {
    // Fim de stream não é sucesso: o servidor pode ter encerrado sozinho, e a
    // tela precisa voltar a ouvir.
    const { result } = montar();

    await act(async () => {
      sse.atual!.endStream();
      await Promise.resolve();
    });
    expect(result.current.sseConnected).toBe(false);

    act(() => void vi.advanceTimersByTime(1000));
    expect(sse.atual!.calls).toHaveLength(2);
  });

  it("stream encerrado APÓS o unmount não reconecta", async () => {
    // O `.then` do connect verifica `signal.aborted` justamente para não
    // ressuscitar a conexão de uma tela que já saiu.
    const { unmount } = montar();

    unmount();
    await act(async () => {
      sse.atual!.endStream();
      await Promise.resolve();
    });
    act(() => void vi.advanceTimersByTime(60_000));

    expect(sse.atual!.calls).toHaveLength(1);
  });

  /**
   * ⚠️⚠️ DEFEITO CARACTERIZADO, NÃO CORRIGIDO (produção fora do escopo desta spec).
   *
   * O backoff exponencial deste hook NUNCA ENGATA: o atraso é sempre 1.000 ms.
   *
   * `connect()` zera `reconnectAttemptRef` (linha 54) — ou seja, a cada
   * TENTATIVA. Como o SSE não tem evento de "abriu" (conectar já conta como
   * conectado), toda reconexão reinicia o contador antes que ele possa crescer.
   * `RECONNECT_MAX_MS = 30000` e o `2 ** attempt` são código morto na prática.
   *
   * Compare com `use-workspace-websocket`, que zera o contador dentro de
   * `ws.onopen` (linha 64) — ou seja, só depois de um sucesso REAL. Lá o
   * backoff funciona; o teste vizinho o comprova saturando em 30 s.
   *
   * Efeito prático: servidor fora do ar recebe uma tentativa por segundo,
   * indefinidamente, de cada aba aberta — exatamente o que o backoff existe
   * para evitar.
   *
   * Correção provável: mover o reset para o primeiro evento recebido, que é o
   * análogo do `onopen` num stream SSE.
   */
  it("o atraso NÃO cresce entre tentativas — fica preso em 1s", () => {
    montar();

    act(() => sse.atual!.emitError());
    act(() => void vi.advanceTimersByTime(1000));
    expect(sse.atual!.calls).toHaveLength(2);

    // Se o backoff funcionasse, a 2ª espera seria de 2.000 ms e nada teria
    // acontecido aos 1.000. Acontece.
    act(() => sse.atual!.emitError());
    act(() => void vi.advanceTimersByTime(1000));
    expect(sse.atual!.calls).toHaveLength(3);

    act(() => sse.atual!.emitError());
    act(() => void vi.advanceTimersByTime(1000));
    expect(sse.atual!.calls).toHaveLength(4);
  });
});

describe("useDocumentSse — encerramento", () => {
  it("desmontar aborta o stream em vez de fechar socket", () => {
    // O cancelamento aqui é por AbortSignal — é o `aborted` que prova o
    // cleanup, não um `close()`.
    const { unmount } = montar();
    const conexao = sse.atual!;

    unmount();

    expect(conexao.aborted).toBe(true);
  });

  it("desmontar cancela a reconexão pendente", () => {
    const { unmount } = montar();
    act(() => sse.atual!.emitError());
    const antes = sse.atual!.calls.length;

    unmount();
    act(() => void vi.advanceTimersByTime(60_000));

    expect(sse.atual!.calls).toHaveLength(antes);
  });

  it("trocar de workspace aborta o stream anterior", () => {
    const { rerender } = renderHook(
      ({ id }) => useDocumentSse({ workspaceId: id, documents: [doc()], onStatusChange }),
      { initialProps: { id: "w-1" } },
    );
    const primeiroSignal = sse.atual!.calls[0].signal;

    rerender({ id: "w-2" });

    expect(primeiroSignal?.aborted).toBe(true);
    expect(sse.atual!.calls[1]).toMatchObject({ workspaceId: "w-2" });
  });
});
