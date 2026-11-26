import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useKnowledgeUploads } from "./use-knowledge-uploads";
import * as chunkedUploader from "../services/chunked-uploader";
import { toast } from "sonner";

vi.mock("../services/chunked-uploader");
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "test-token" }),
}));

const mockedUploader = vi.mocked(chunkedUploader);

function createFile(name: string, size: number, type: string): File {
  const buffer = new ArrayBuffer(size);
  return new File([buffer], name, { type });
}

function lastUploadOptions(): chunkedUploader.ChunkedUploaderOptions {
  const calls = mockedUploader.startChunkedUpload.mock.calls;
  return calls[calls.length - 1][0];
}

function uploadOptionsAt(index: number): chunkedUploader.ChunkedUploaderOptions {
  return mockedUploader.startChunkedUpload.mock.calls[index][0];
}

function completeResult(
  documentId: string | null,
): Parameters<chunkedUploader.ChunkedUploaderOptions["onComplete"]>[0] {
  return {
    uploadId: "up-1",
    documentId,
    key: "key",
    bucket: "bucket",
    etag: "etag",
    size: 1024,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useKnowledgeUploads", () => {
  it("deve rejeitar arquivo com MIME type não permitido", async () => {
    const { result } = renderHook(() =>
      useKnowledgeUploads({ workspaceId: "ws-1" }),
    );

    const invalidFile = createFile("virus.exe", 1024, "application/x-msdownload");

    await act(async () => {
      await result.current.handleFileSelect([invalidFile]);
    });

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("Tipo de arquivo não suportado"),
    );
    expect(result.current.uploadRows).toHaveLength(0);
    expect(mockedUploader.startChunkedUpload).not.toHaveBeenCalled();
  });

  it("deve rejeitar arquivo maior que 500 MB", async () => {
    const { result } = renderHook(() =>
      useKnowledgeUploads({ workspaceId: "ws-1" }),
    );

    const bigFile = createFile(
      "huge.pdf",
      501 * 1024 * 1024,
      "application/pdf",
    );

    await act(async () => {
      await result.current.handleFileSelect([bigFile]);
    });

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("500 MB"),
    );
    expect(result.current.uploadRows).toHaveLength(0);
  });

  it("deve iniciar upload chunkeado com arquivo válido", async () => {
    mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

    const { result } = renderHook(() =>
      useKnowledgeUploads({ workspaceId: "ws-1" }),
    );

    const validFile = createFile("doc.pdf", 1024, "application/pdf");

    await act(async () => {
      await result.current.handleFileSelect([validFile]);
    });

    expect(mockedUploader.startChunkedUpload).toHaveBeenCalledWith(
      expect.objectContaining({
        file: validFile,
        workspaceId: "ws-1",
      }),
    );
    expect(result.current.uploadRows).toHaveLength(1);
    expect(result.current.uploadRows[0].status).toBe("uploading");
  });

  it("deve aceitar apenas 1 arquivo quando múltiplos são fornecidos", async () => {
    mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

    const { result } = renderHook(() =>
      useKnowledgeUploads({ workspaceId: "ws-1" }),
    );

    const file1 = createFile("a.pdf", 1024, "application/pdf");
    const file2 = createFile("b.pdf", 1024, "application/pdf");

    await act(async () => {
      await result.current.handleFileSelect([file1, file2]);
    });

    expect(mockedUploader.startChunkedUpload).toHaveBeenCalledTimes(1);
    expect(result.current.uploadRows).toHaveLength(1);
    expect(result.current.uploadRows[0].name).toBe("a.pdf");
  });

  it("deve chamar abort ao dismiss durante upload", async () => {
    const abortFn = vi.fn();
    mockedUploader.startChunkedUpload.mockReturnValue({ abort: abortFn });

    const { result } = renderHook(() =>
      useKnowledgeUploads({ workspaceId: "ws-1" }),
    );

    const file = createFile("doc.pdf", 1024, "application/pdf");

    await act(async () => {
      await result.current.handleFileSelect([file]);
    });

    const rowId = result.current.uploadRows[0].id;

    act(() => {
      result.current.dismissUpload(rowId);
    });

    expect(abortFn).toHaveBeenCalled();
    expect(result.current.uploadRows).toHaveLength(0);
  });

  /**
   * Callbacks do uploader (onProgress/onComplete/onError) e reenvio.
   *
   * Regressão coberta: `onComplete` e `retryUpload` decidiam lendo uma variável
   * mutada DENTRO do updater de `setUploadRows`. No React 19 esse updater é
   * diferido para o render, então a leitura via sempre o valor inicial: o bloco
   * pós-conclusão (toast, fonte nova, aviso ao dono da lista) e o reenvio nunca
   * executavam — o arquivo enviado não aparecia no painel.
   */
  describe("callbacks do upload chunkeado", () => {
    it("onProgress atualiza o progresso apenas da linha correspondente", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("a.pdf", 1024, "application/pdf"),
        ]);
      });
      await act(async () => {
        await result.current.handleFileSelect([
          createFile("b.pdf", 1024, "application/pdf"),
        ]);
      });

      expect(result.current.uploadRows).toHaveLength(2);

      act(() => {
        uploadOptionsAt(0).onProgress(42);
      });

      expect(result.current.uploadRows[0].progress).toBe(42);
      expect(result.current.uploadRows[1].progress).toBe(0);

      act(() => {
        uploadOptionsAt(1).onProgress(77);
      });

      expect(result.current.uploadRows[0].progress).toBe(42);
      expect(result.current.uploadRows[1].progress).toBe(77);
    });

    it("onComplete marca a linha como done com 100% de progresso", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("doc.pdf", 1024, "application/pdf"),
        ]);
      });

      act(() => {
        lastUploadOptions().onComplete(completeResult("doc-123"));
      });

      expect(result.current.uploadRows).toHaveLength(1);
      expect(result.current.uploadRows[0].status).toBe("done");
      expect(result.current.uploadRows[0].progress).toBe(100);
    });

    it("onComplete atualiza apenas a linha correspondente", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("a.pdf", 1024, "application/pdf"),
        ]);
      });
      await act(async () => {
        await result.current.handleFileSelect([
          createFile("b.pdf", 1024, "application/pdf"),
        ]);
      });

      act(() => {
        uploadOptionsAt(1).onComplete(completeResult("doc-b"));
      });

      expect(result.current.uploadRows[0].status).toBe("uploading");
      expect(result.current.uploadRows[0].progress).toBe(0);
      expect(result.current.uploadRows[1].status).toBe("done");
      expect(result.current.uploadRows[1].progress).toBe(100);
    });

    it("onComplete registra a fonte, avisa o dono da lista e remove a linha", async () => {
      vi.useFakeTimers();
      try {
        mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });
        const onDocumentsChanged = vi.fn();

        const { result } = renderHook(() =>
          useKnowledgeUploads({ workspaceId: "ws-1", onDocumentsChanged }),
        );

        await act(async () => {
          await result.current.handleFileSelect([
            createFile("doc.pdf", 1024, "application/pdf"),
          ]);
        });

        act(() => {
          lastUploadOptions().onComplete(completeResult("doc-123"));
        });

        expect(toast.success).toHaveBeenCalledWith("Arquivo enviado com sucesso");
        expect(result.current.uploadedSources).toEqual([
          expect.objectContaining({ id: "doc-123", title: "doc.pdf", isActive: true }),
        ]);
        expect(onDocumentsChanged).toHaveBeenCalledTimes(1);

        act(() => {
          vi.advanceTimersByTime(2000);
        });

        expect(result.current.uploadRows).toHaveLength(0);
      } finally {
        vi.useRealTimers();
      }
    });

    it("com onUploadComplete, entrega a fonte a ele em vez da lista local", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });
      const onUploadComplete = vi.fn();

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1", onUploadComplete }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("doc.pdf", 1024, "application/pdf"),
        ]);
      });

      act(() => {
        lastUploadOptions().onComplete(completeResult("doc-123"));
      });

      expect(onUploadComplete).toHaveBeenCalledWith(
        expect.objectContaining({ id: "doc-123" }),
      );
      expect(result.current.uploadedSources).toHaveLength(0);
    });

    it("repassa o cliente selecionado ao uploader", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });
      const customerHeaders = { "x-customer-id": "cust-1" };

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1", customerHeaders }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("doc.pdf", 1024, "application/pdf"),
        ]);
      });

      expect(lastUploadOptions().customerHeaders).toEqual(customerHeaders);
    });

    it("onComplete de linha já dispensada não recria a linha nem registra fonte", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });
      const onUploadComplete = vi.fn();
      const onDocumentsChanged = vi.fn();

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1", onUploadComplete, onDocumentsChanged }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("doc.pdf", 1024, "application/pdf"),
        ]);
      });

      const rowId = result.current.uploadRows[0].id;

      act(() => {
        result.current.dismissUpload(rowId);
      });

      act(() => {
        lastUploadOptions().onComplete(completeResult("doc-1"));
      });

      expect(result.current.uploadRows).toHaveLength(0);
      expect(result.current.uploadedSources).toHaveLength(0);
      expect(onUploadComplete).not.toHaveBeenCalled();
      expect(onDocumentsChanged).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    });

    it("onError marca a linha como error, avisa a falha e solta o controller", async () => {
      const abortFn = vi.fn();
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: abortFn });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("doc.pdf", 1024, "application/pdf"),
        ]);
      });

      const rowId = result.current.uploadRows[0].id;

      act(() => {
        lastUploadOptions().onError(new Error("boom"));
      });

      expect(result.current.uploadRows).toHaveLength(1);
      expect(result.current.uploadRows[0].status).toBe("error");
      expect(toast.error).toHaveBeenCalledWith("Falha no envio do arquivo");

      // controller removido no onError: o dismiss seguinte não deve abortar
      act(() => {
        result.current.dismissUpload(rowId);
      });

      expect(abortFn).not.toHaveBeenCalled();
      expect(result.current.uploadRows).toHaveLength(0);
    });

    it("onError atualiza apenas a linha correspondente", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("a.pdf", 1024, "application/pdf"),
        ]);
      });
      await act(async () => {
        await result.current.handleFileSelect([
          createFile("b.pdf", 1024, "application/pdf"),
        ]);
      });

      act(() => {
        uploadOptionsAt(0).onError(new Error("boom"));
      });

      expect(result.current.uploadRows[0].status).toBe("error");
      expect(result.current.uploadRows[1].status).toBe("uploading");
    });

    it("retryUpload zera a linha para uploading e reenvia o arquivo", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      await act(async () => {
        await result.current.handleFileSelect([
          createFile("doc.pdf", 1024, "application/pdf"),
        ]);
      });

      const rowId = result.current.uploadRows[0].id;

      act(() => {
        lastUploadOptions().onError(new Error("boom"));
      });

      act(() => {
        result.current.retryUpload(rowId);
      });

      expect(result.current.uploadRows[0].status).toBe("uploading");
      expect(result.current.uploadRows[0].progress).toBe(0);
      expect(mockedUploader.startChunkedUpload).toHaveBeenCalledTimes(2);
      expect(lastUploadOptions().file.name).toBe("doc.pdf");
    });

    it("retryUpload com id inexistente não dispara upload", async () => {
      mockedUploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() });

      const { result } = renderHook(() =>
        useKnowledgeUploads({ workspaceId: "ws-1" }),
      );

      act(() => {
        result.current.retryUpload("nao-existe");
      });

      expect(mockedUploader.startChunkedUpload).not.toHaveBeenCalled();
      expect(result.current.uploadRows).toHaveLength(0);
    });
  });
});
