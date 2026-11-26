import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import type {
  FollowHandlers,
  UploadOutcome,
} from "@/features/aira-squad/lib/rag-attachments";

// ── Mock do cliente W2 ─────────────────────────────────────────────────────────
// Cada upload fica pendente até o teste resolvê-lo; cada follow guarda os handlers.

interface PendingUpload {
  file: File;
  options: { token: string | null; customerId?: string | null; onProgress?: (pct: number) => void; signal?: AbortSignal };
  resolve: (o: UploadOutcome) => void;
  reject: (e: unknown) => void;
}

const uploads: PendingUpload[] = [];
const follows: { id: string; handlers: FollowHandlers; close: ReturnType<typeof vi.fn> }[] = [];

vi.mock("@/features/aira-squad/lib/rag-attachments", () => ({
  uploadAttachment: vi.fn(
    (file: File, options: PendingUpload["options"]) =>
      new Promise<UploadOutcome>((resolve, reject) => {
        const entry = { file, options, resolve, reject };
        uploads.push(entry);
        options.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      }),
  ),
  followAttachment: vi.fn((id: string, handlers: FollowHandlers) => {
    const close = vi.fn();
    follows.push({ id, handlers, close });
    return { close };
  }),
  failureMessage: (code: string) => `msg:${code}`,
}));

import { useHomeAttachments } from "./use-home-attachments";

const AUTH = { token: "tok", customerId: "c1" };

let seq = 0;
function fileRef(name = `f${++seq}.pdf`, size = 10, lastModified = seq): AttachmentRef {
  const file = new File(["x".repeat(size)], name, { lastModified });
  return { kind: "file", id: `ref-${name}-${lastModified}`, name, size: file.size, file };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setup() {
  return renderHook(() => useHomeAttachments(AUTH));
}

beforeEach(() => {
  uploads.length = 0;
  follows.length = 0;
  vi.clearAllMocks();
});

describe("useHomeAttachments", () => {
  it("5 arquivos geram no máximo 3 uploads simultâneos", async () => {
    const { result } = setup();
    const refs = Array.from({ length: 5 }, () => fileRef());
    act(() => result.current.add(refs));
    expect(uploads).toHaveLength(3);
    expect(uploads[0].options.token).toBe("tok");
    expect(uploads[0].options.customerId).toBe("c1");

    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    await flush();
    expect(uploads).toHaveLength(4);

    await act(async () => uploads[1].resolve({ ok: true, id: "d2" }));
    await flush();
    expect(uploads).toHaveLength(5);
  });

  it("mostra o progresso e a etapa", async () => {
    const { result } = setup();
    const ref = fileRef();
    act(() => result.current.add([ref]));
    act(() => uploads[0].options.onProgress?.(42));
    expect(result.current.statusById[ref.id]).toEqual({ kind: "uploading", pct: 42 });

    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    expect(follows[0].id).toBe("d1");
    act(() => follows[0].handlers.onStage?.("indexing"));
    expect(result.current.statusById[ref.id]).toEqual({ kind: "processing", stage: "indexing" });
    expect(result.current.documentIdByRef[ref.id]).toBe("d1");
  });

  it("ignora duplicata (nome+tamanho+lastModified) e tipos que não são arquivo", () => {
    const { result } = setup();
    const a = fileRef("a.pdf", 10, 1);
    const dup = { ...fileRef("a.pdf", 10, 1), id: "outro-id" };
    const quali: AttachmentRef = { kind: "quali", id: "q1", title: "Q" };
    act(() => result.current.add([a, dup, quali]));
    act(() => result.current.add([{ ...a, id: "mais-um" }]));
    expect(uploads).toHaveLength(1);
    expect(Object.keys(result.current.statusById)).toEqual([a.id]);
  });

  it("recusa o 21º arquivo com aviso", () => {
    const { result } = setup();
    const refs = Array.from({ length: 21 }, () => fileRef());
    act(() => result.current.add(refs));
    expect(Object.keys(result.current.statusById)).toHaveLength(20);
    expect(result.current.statusById[refs[20].id]).toBeUndefined();
    expect(result.current.notice).toMatch(/20/);
  });

  it("blocking vale true até o terminal; ready_without_summary entra em readyIds", async () => {
    const { result } = setup();
    const a = fileRef();
    const b = fileRef();
    act(() => result.current.add([a, b]));
    expect(result.current.blocking).toBe(true);
    expect(result.current.blockReason).toBe("Aguarde os anexos terminarem de processar");

    await act(async () => uploads[1].resolve({ ok: true, id: "d2" }));
    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    expect(result.current.blocking).toBe(true);

    act(() => follows.find((f) => f.id === "d2")!.handlers.onTerminal?.({ kind: "ready" }));
    expect(result.current.blocking).toBe(true);
    act(() =>
      follows.find((f) => f.id === "d1")!.handlers.onTerminal?.({ kind: "ready_without_summary" }),
    );
    expect(result.current.blocking).toBe(false);
    expect(result.current.blockReason).toBeUndefined();
    // Ordem de anexo, não de conclusão; ids de documento.
    expect(result.current.readyIds).toEqual(["d1", "d2"]);
    expect(result.current.statusById[a.id]).toEqual({ kind: "ready_without_summary" });
  });

  it("failed fica fora de readyIds e não bloqueia", async () => {
    const { result } = setup();
    const a = fileRef();
    act(() => result.current.add([a]));
    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    act(() => follows[0].handlers.onTerminal?.({ kind: "failed", code: "no_text" }));
    expect(result.current.statusById[a.id]).toEqual({ kind: "failed", message: "msg:no_text" });
    expect(result.current.readyIds).toEqual([]);
    expect(result.current.blocking).toBe(false);
  });

  it("onLost vira failed com o texto de timeout", async () => {
    const { result } = setup();
    const a = fileRef();
    act(() => result.current.add([a]));
    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    act(() => follows[0].handlers.onLost?.());
    expect(result.current.statusById[a.id]).toEqual({ kind: "failed", message: "msg:timeout" });
  });

  it("503 marca unavailable e desliga o clipe; 400 pede cliente", async () => {
    const { result } = setup();
    const a = fileRef();
    const b = fileRef();
    act(() => result.current.add([a, b]));
    await act(async () =>
      uploads[0].resolve({ ok: false, reason: "unavailable", message: "anexos indisponíveis no momento" }),
    );
    await act(async () =>
      uploads[1].resolve({ ok: false, reason: "needs_customer", message: "escolha um cliente antes de anexar" }),
    );
    expect(result.current.statusById[a.id]).toEqual({
      kind: "unavailable",
      message: "anexos indisponíveis no momento",
    });
    expect(result.current.attachDisabledReason).toBe("anexos indisponíveis no momento");
    expect(result.current.statusById[b.id]).toEqual({
      kind: "failed",
      message: "escolha um cliente antes de anexar",
    });
    expect(result.current.blocking).toBe(false);
  });

  it("remove cancela o upload e libera a vaga da fila", async () => {
    const { result } = setup();
    const refs = Array.from({ length: 4 }, () => fileRef());
    act(() => result.current.add(refs));
    act(() => result.current.remove(refs[0].id));
    expect(uploads[0].options.signal?.aborted).toBe(true);
    expect(result.current.statusById[refs[0].id]).toBeUndefined();
    await flush();
    expect(uploads).toHaveLength(4);
  });

  it("remove fecha o SSE e permite reanexar o mesmo arquivo", async () => {
    const { result } = setup();
    const a = fileRef("a.pdf", 10, 7);
    act(() => result.current.add([a]));
    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    act(() => result.current.remove(a.id));
    expect(follows[0].close).toHaveBeenCalled();
    expect(result.current.blocking).toBe(false);
    act(() => result.current.add([{ ...a, id: "de-novo" }]));
    expect(uploads).toHaveLength(2);
  });

  it("o unmount aborta uploads e fecha os SSEs", async () => {
    const { result, unmount } = setup();
    const a = fileRef();
    const b = fileRef();
    act(() => result.current.add([a, b]));
    await act(async () => uploads[0].resolve({ ok: true, id: "d1" }));
    unmount();
    expect(uploads[1].options.signal?.aborted).toBe(true);
    expect(follows[0].close).toHaveBeenCalled();
  });
});
