import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { useWorkspace } from "./use-workspace";
import { workspaceApiService } from "../services/workspace-api-service";
import { workspaceService } from "../services/workspace-service";
import type { Workspace } from "../types";

/**
 * O alvo destes testes é o `onReconnect` passado ao `useWorkspaceWebSocket`
 * (use-workspace.ts:98-100): o callback é síncrono (`() => void`) e dispara o
 * `refresh`, que é `async`. Para exercitá-lo, o hook de WebSocket é mockado e
 * as opções recebidas ficam guardadas para o teste chamar o `onReconnect`.
 */
const wsHook = vi.hoisted(() => ({
  lastOptions: null as { onReconnect?: () => void } | null,
}));

vi.mock("./use-workspace-websocket", () => ({
  useWorkspaceWebSocket: (options: { onReconnect?: () => void }) => {
    wsHook.lastOptions = options;
    return { connected: true };
  },
}));

// SSE e polling não participam do caminho testado; conectado = polling desligado.
vi.mock("./use-document-sse", () => ({
  useDocumentSse: () => ({ sseConnected: true }),
}));
vi.mock("./use-indexing-polling", () => ({
  useIndexingPolling: () => undefined,
}));

vi.mock("../services/workspace-api-service", () => ({
  workspaceApiService: {
    getWorkspace: vi.fn(),
    getDocuments: vi.fn(),
  },
}));
vi.mock("../services/workspace-service", () => ({
  workspaceService: {
    getWorkspaceWithArtifacts: vi.fn(),
    updateWorkspace: vi.fn(),
  },
}));
vi.mock("../services/artifact-service", () => ({
  artifactService: {
    attachArtifact: vi.fn(),
    detachArtifact: vi.fn(),
  },
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "token-1" }),
}));
// SPEC_DEVIATION: arquivo fora do "Where" da T8, mockado aqui mesmo assim.
// Reason: o `useWorkspace` passou a chamar `useTenantScope`, que exige o
// TenantProvider; sem este dublê o hook lança e os 3 testes do `onReconnect`
// (alheios ao escopo de cliente) quebram. Papel comum, sem cliente escolhido.
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: null }),
  useTenantScope: () => ({ deferred: false, customerHeaders: undefined, scopeKey: "" }),
}));

const mockedApi = vi.mocked(workspaceApiService);
const mockedService = vi.mocked(workspaceService);
const mockedToast = vi.mocked(toast);

function makeWorkspace(id: string): Workspace {
  return {
    id,
    name: `Espaço ${id}`,
    tenantIds: [],
    allClients: false,
    challenge: `Espaço ${id}`,
    icon: "Box",
    color: "#6366f1",
    rag_status: "empty",
    artifact_ids: [],
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function triggerReconnect(): void {
  const onReconnect = wsHook.lastOptions?.onReconnect;
  if (!onReconnect) throw new Error("onReconnect não foi registrado pelo hook");
  onReconnect();
}

beforeEach(() => {
  vi.clearAllMocks();
  wsHook.lastOptions = null;
  mockedApi.getWorkspace.mockResolvedValue(makeWorkspace("ws-1"));
  mockedApi.getDocuments.mockResolvedValue({ data: [], total: 0 });
});

describe("useWorkspace — onReconnect do WebSocket", () => {
  it("recarrega o espaço quando o WebSocket reconecta", async () => {
    const { result } = renderHook(() => useWorkspace("ws-1"));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.workspace?.name).toBe("Espaço ws-1");
    expect(mockedApi.getWorkspace).toHaveBeenCalledTimes(1);

    mockedApi.getWorkspace.mockResolvedValue({
      ...makeWorkspace("ws-1"),
      name: "Espaço renomeado",
    });

    await act(async () => {
      triggerReconnect();
    });

    await waitFor(() =>
      expect(result.current.workspace?.name).toBe("Espaço renomeado"),
    );
    expect(mockedApi.getWorkspace).toHaveBeenCalledTimes(2);
    expect(result.current.loading).toBe(false);
  });

  it("propaga o erro tratado pelo refresh quando as duas fontes falham", async () => {
    const { result } = renderHook(() => useWorkspace("ws-1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedApi.getWorkspace.mockRejectedValue(new Error("api fora do ar"));
    mockedService.getWorkspaceWithArtifacts.mockRejectedValue(
      new Error("fallback fora do ar"),
    );

    await act(async () => {
      triggerReconnect();
    });

    await waitFor(() => expect(result.current.error).toBe("fallback fora do ar"));
    expect(mockedToast.error).toHaveBeenCalledWith(
      "Não foi possível carregar o espaço",
      { description: "fallback fora do ar" },
    );
    expect(result.current.loading).toBe(false);
  });

  /**
   * O `refresh` trata os próprios erros de rede, mas o tratamento em si pode
   * falhar (aqui, o `toast.error` lançando) — e aí a promise do `refresh`
   * rejeita. Como o `onReconnect` é síncrono, sem um `.catch` explícito essa
   * rejeição não tem dono e vira unhandled rejection: nada no estado do hook
   * registra a falha. Este teste exige que a rejeição inesperada apareça em
   * `error`, que é a forma como o próprio arquivo reporta falha.
   */
  it("registra em error a rejeição inesperada do refresh disparado pela reconexão", async () => {
    const { result } = renderHook(() => useWorkspace("ws-1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    mockedApi.getWorkspace.mockRejectedValue(new Error("api fora do ar"));
    mockedService.getWorkspaceWithArtifacts.mockRejectedValue(
      new Error("fallback fora do ar"),
    );
    mockedToast.error.mockImplementation(() => {
      throw new Error("toast indisponível");
    });

    await act(async () => {
      triggerReconnect();
    });

    await waitFor(() => expect(result.current.error).toBe("toast indisponível"));
    expect(result.current.loading).toBe(false);
  });
});

describe("useWorkspace — refreshDocuments", () => {
  const doc = {
    id: "doc-1",
    title: "",
    fileName: "relatorio.pdf",
    mimeType: "application/pdf",
    fileSize: 2048,
    indexingStatus: "PENDING",
    signedUrl: "https://s3/doc-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  it("recarrega só os documentos, sem voltar a carregando nem rebuscar o espaço", async () => {
    // `refresh` trocaria a tela inteira por "Carregando..." a cada upload.
    const { result } = renderHook(() => useWorkspace("ws-1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.documents).toEqual([]);

    mockedApi.getDocuments.mockResolvedValue({ data: [doc], total: 1 });
    await act(async () => {
      await result.current.refreshDocuments();
    });

    expect(result.current.documents).toEqual([
      expect.objectContaining({ id: "doc-1", title: "relatorio.pdf", indexingStatus: "PENDING" }),
    ]);
    expect(result.current.loading).toBe(false);
    expect(mockedApi.getWorkspace).toHaveBeenCalledTimes(1);
  });

  it("falha ao recarregar mantém a lista atual", async () => {
    mockedApi.getDocuments.mockResolvedValue({ data: [doc], total: 1 });
    const { result } = renderHook(() => useWorkspace("ws-1"));
    await waitFor(() => expect(result.current.documents).toHaveLength(1));

    mockedApi.getDocuments.mockRejectedValue(new Error("rede"));
    await act(async () => {
      await result.current.refreshDocuments();
    });

    expect(result.current.documents).toHaveLength(1);
    expect(result.current.error).toBeNull();
  });
});
