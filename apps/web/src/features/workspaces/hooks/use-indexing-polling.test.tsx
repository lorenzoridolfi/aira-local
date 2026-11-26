import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from "vitest";
import { useIndexingPolling } from "./use-indexing-polling";
import type { UploadedSource } from "./use-knowledge-uploads";

const api = vi.hoisted(() => ({ getDocuments: vi.fn() }));
vi.mock("../services/workspace-api-service", () => ({ workspaceApiService: api }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok-1" }) }));

// SPEC_DEVIATION: dublê do `TenantProvider` acrescentado a um arquivo que antes
// não o mockava.
// Reason: o `useIndexingPolling` passou a chamar `useTenantScope`, e o real
// consulta o `useTenant` INTERNO do módulo — sem provider ele lança "must be
// used within a TenantProvider" e os 15 testes preexistentes quebrariam.
// `headersDe` cacheia por id: dublê que devolve objeto novo a cada render
// mudaria as deps do `poll` e o efeito rearmaria o intervalo em laço.
const escopo = vi.hoisted(() => {
  const cache = new Map<string, Record<string, string>>();
  return {
    tenantId: null as string | null,
    headers(): Record<string, string> | undefined {
      const id = this.tenantId;
      if (!id) return undefined;
      if (!cache.has(id)) cache.set(id, { "x-customer-id": id });
      return cache.get(id);
    },
  };
});
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({
    deferred: false,
    customerHeaders: escopo.headers(),
    scopeKey: escopo.tenantId ?? "",
  }),
}));

const INTERVALO = 10_000;

const doc = (over: Partial<UploadedSource> = {}): UploadedSource =>
  ({ id: "d-1", title: "Doc", indexingStatus: "PENDING", ...over }) as UploadedSource;

const respostaApi = (over: Record<string, unknown> = {}) => ({
  data: [
    {
      id: "d-1",
      title: "Relatório",
      fileName: "relatorio.pdf",
      fileSize: 2048,
      signedUrl: "https://exemplo/d-1",
      indexingStatus: "INDEXED",
      ...over,
    },
  ],
});

let onUpdate: Mock<(docs: UploadedSource[]) => void>;

beforeEach(() => {
  vi.useFakeTimers();
  api.getDocuments.mockReset().mockResolvedValue(respostaApi());
  onUpdate = vi.fn();
  escopo.tenantId = null;
});

afterEach(() => vi.useRealTimers());

function montar(over: Partial<Parameters<typeof useIndexingPolling>[0]> = {}) {
  return renderHook(
    (props: Partial<Parameters<typeof useIndexingPolling>[0]>) =>
      useIndexingPolling({
        workspaceId: "w-1",
        documents: [doc()],
        onUpdate,
        ...over,
        ...props,
      }),
    { initialProps: {} },
  );
}

describe("useIndexingPolling — quando o relógio roda", () => {
  it("consulta enquanto houver documento pendente", async () => {
    montar({ documents: [doc({ indexingStatus: "PENDING" })] });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    // Sem cliente escolhido o 5º argumento é `undefined`: header AUSENTE, nunca
    // um `x-customer-id` vazio.
    expect(api.getDocuments).toHaveBeenCalledWith("tok-1", "w-1", 1, 100, undefined);
  });

  it("consulta enquanto houver documento em processamento", async () => {
    montar({ documents: [doc({ indexingStatus: "PROCESSING" })] });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(api.getDocuments).toHaveBeenCalled();
  });

  it("não consulta com tudo já indexado", async () => {
    montar({ documents: [doc({ indexingStatus: "INDEXED" })] });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 5);
    });

    expect(api.getDocuments).not.toHaveBeenCalled();
  });

  it("não consulta com a lista vazia", async () => {
    montar({ documents: [] });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 5);
    });

    expect(api.getDocuments).not.toHaveBeenCalled();
  });

  it("basta UM documento ativo para manter a consulta", async () => {
    montar({
      documents: [doc({ id: "a", indexingStatus: "INDEXED" }), doc({ id: "b", indexingStatus: "PENDING" })],
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(api.getDocuments).toHaveBeenCalled();
  });

  it("desligado não consulta, mesmo com pendências", async () => {
    montar({ enabled: false });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 5);
    });

    expect(api.getDocuments).not.toHaveBeenCalled();
  });

  it("nada acontece antes do intervalo completar", async () => {
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO - 1);
    });

    expect(api.getDocuments).not.toHaveBeenCalled();
  });

  it("repete a cada intervalo enquanto a indexação não termina", async () => {
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 3);
    });

    expect(api.getDocuments).toHaveBeenCalledTimes(3);
  });
});

describe("useIndexingPolling — resultado da consulta", () => {
  it("entrega a lista já no formato da tela", async () => {
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(onUpdate).toHaveBeenCalledWith([
      expect.objectContaining({
        id: "d-1",
        title: "Relatório",
        signedUrl: "https://exemplo/d-1",
        indexingStatus: "INDEXED",
        isActive: true,
      }),
    ]);
  });

  it("documento sem título cai no nome do arquivo", async () => {
    api.getDocuments.mockResolvedValue(respostaApi({ title: "" }));
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(onUpdate).toHaveBeenCalledWith([
      expect.objectContaining({ title: "relatorio.pdf" }),
    ]);
  });

  it("falha na consulta é engolida — a tela não pisca erro a cada 10s", async () => {
    api.getDocuments.mockRejectedValue(new Error("500"));
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(onUpdate).not.toHaveBeenCalled();
  });

  it("uma falha não interrompe o ciclo", async () => {
    api.getDocuments.mockRejectedValueOnce(new Error("500")).mockResolvedValue(respostaApi());
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 2);
    });

    expect(api.getDocuments).toHaveBeenCalledTimes(2);
    expect(onUpdate).toHaveBeenCalledOnce();
  });

  it("sem workspace não chega a consultar", async () => {
    montar({ workspaceId: undefined });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 2);
    });

    expect(api.getDocuments).not.toHaveBeenCalled();
  });
});

describe("useIndexingPolling — escopo do cliente", () => {
  // MTFG-05: o polling é a única leitura de documentos que sobrevive à tela —
  // sem o header ele lê a base do tenant de ORIGEM do token e sobrescreve a
  // lista do cliente selecionado com a de outro.
  it("com cliente escolhido, o x-customer-id vai em toda consulta", async () => {
    escopo.tenantId = "cli-a";
    montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(api.getDocuments).toHaveBeenCalledWith("tok-1", "w-1", 1, 100, {
      "x-customer-id": "cli-a",
    });
  });
});

describe("useIndexingPolling — parada", () => {
  it("para quando a indexação termina", async () => {
    const { rerender } = montar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });
    expect(api.getDocuments).toHaveBeenCalledTimes(1);

    // A lista volta sem pendências: o ciclo tem de ser desarmado.
    rerender({ documents: [doc({ indexingStatus: "INDEXED" })] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 3);
    });

    expect(api.getDocuments).toHaveBeenCalledTimes(1);
  });

  it("desmontar desarma o relógio", async () => {
    const { unmount } = montar();

    unmount();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO * 5);
    });

    expect(api.getDocuments).not.toHaveBeenCalled();
  });

  it("volta a consultar se aparecer nova pendência", async () => {
    const { rerender } = montar({ documents: [doc({ indexingStatus: "INDEXED" })] });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });
    expect(api.getDocuments).not.toHaveBeenCalled();

    rerender({ documents: [doc({ indexingStatus: "PENDING" })] });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(INTERVALO);
    });

    expect(api.getDocuments).toHaveBeenCalledOnce();
  });
});
