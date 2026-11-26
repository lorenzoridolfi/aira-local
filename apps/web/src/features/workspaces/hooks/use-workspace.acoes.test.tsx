import { renderHook, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { useWorkspace } from "./use-workspace";

/**
 * Segundo arquivo do hook. O `use-workspace.test.ts` existente mira só o
 * `onReconnect` do WebSocket; aqui ficam a carga (com o fallback local), o
 * repasse de estado vindo dos hooks filhos e as três mutações.
 */
const filhos = vi.hoisted(() => ({
  sse: null as
    | { workspaceId?: string; onStatusChange: (id: string, s: string) => void }
    | null,
  polling: null as
    | { workspaceId?: string; onUpdate: (docs: unknown[]) => void; enabled?: boolean }
    | null,
  ws: null as { workspaceId?: string; onMessage: (e: unknown) => void } | null,
  sseConnected: true,
}));

vi.mock("./use-document-sse", () => ({
  useDocumentSse: (o: never) => {
    filhos.sse = o;
    return { sseConnected: filhos.sseConnected };
  },
}));
vi.mock("./use-indexing-polling", () => ({
  useIndexingPolling: (o: never) => {
    filhos.polling = o;
  },
}));
vi.mock("./use-workspace-websocket", () => ({
  useWorkspaceWebSocket: (o: never) => {
    filhos.ws = o;
    return { connected: true };
  },
}));

const api = vi.hoisted(() => ({ getWorkspace: vi.fn(), getDocuments: vi.fn() }));
vi.mock("../services/workspace-api-service", () => ({ workspaceApiService: api }));

const local = vi.hoisted(() => ({
  getWorkspaceWithArtifacts: vi.fn(),
  updateWorkspace: vi.fn(),
}));
vi.mock("../services/workspace-service", () => ({ workspaceService: local }));

const artefatos = vi.hoisted(() => ({ attachArtifact: vi.fn(), detachArtifact: vi.fn() }));
vi.mock("../services/artifact-service", () => ({ artifactService: artefatos }));

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok-1" }) }));

const escopo = vi.hoisted(() => {
  // O `useTenantScope` real memoiza o objeto de headers; o dublê precisa fazer o
  // mesmo, senão cada render entregaria um objeto novo às deps do `refresh` e o
  // hook rebuscaria em laço.
  const cache = new Map<string, Record<string, string>>();
  const headersDe = (id: string | null): Record<string, string> | undefined => {
    if (!id) return undefined;
    if (!cache.has(id)) cache.set(id, { "x-customer-id": id });
    return cache.get(id);
  };
  return { tenantId: null as string | null, deferred: false, headersDe };
});

vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: escopo.tenantId }),
  useTenantScope: () => ({
    deferred: escopo.deferred,
    customerHeaders: escopo.headersDe(escopo.tenantId),
    scopeKey: escopo.tenantId ?? "",
  }),
}));

const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const ESPACO = { id: "w-1", name: "Espaço" };
const docApi = (over: Record<string, unknown> = {}) => ({
  id: "d-1",
  title: "Relatório",
  fileName: "relatorio.pdf",
  fileSize: 2048,
  signedUrl: "https://exemplo/d-1",
  indexingStatus: "PENDING",
  ...over,
});

beforeEach(() => {
  escopo.tenantId = null;
  escopo.deferred = false;
  filhos.sse = null;
  filhos.polling = null;
  filhos.ws = null;
  filhos.sseConnected = true;
  api.getWorkspace.mockReset().mockResolvedValue(ESPACO);
  api.getDocuments.mockReset().mockResolvedValue({ data: [docApi()] });
  local.getWorkspaceWithArtifacts.mockReset().mockResolvedValue({ workspace: ESPACO, artifacts: [] });
  local.updateWorkspace.mockReset().mockResolvedValue(undefined);
  artefatos.attachArtifact.mockReset().mockResolvedValue(undefined);
  artefatos.detachArtifact.mockReset().mockResolvedValue(undefined);
  toastMock.error.mockClear();
});

const montar = (id?: string) => renderHook(() => useWorkspace(id));
const montarComId = () => montar("w-1");

describe("useWorkspace — carga", () => {
  it("busca o espaço e os documentos no servidor", async () => {
    const { result } = montarComId();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.workspace).toEqual(ESPACO);
    // Sem cliente escolhido, o header de cliente é AUSENTE — nunca vazio.
    expect(api.getWorkspace).toHaveBeenCalledWith("tok-1", "w-1", undefined);
  });

  it("mapeia o documento para o formato da tela", async () => {
    const { result } = montarComId();

    await waitFor(() => expect(result.current.documents).toHaveLength(1));
    expect(result.current.documents[0]).toMatchObject({
      id: "d-1",
      title: "Relatório",
      signedUrl: "https://exemplo/d-1",
      indexingStatus: "PENDING",
      isActive: true,
    });
  });

  it("documento sem título usa o nome do arquivo", async () => {
    api.getDocuments.mockResolvedValue({ data: [docApi({ title: "" })] });
    const { result } = montarComId();

    await waitFor(() => expect(result.current.documents).toHaveLength(1));
    expect(result.current.documents[0].title).toBe("relatorio.pdf");
  });

  it("falha só nos documentos preserva o espaço já carregado", async () => {
    api.getDocuments.mockRejectedValue(new Error("500"));
    const { result } = montarComId();

    await waitFor(() => expect(result.current.loading).toBe(false));
    // O `catch` interno é o que separa "espaço carregou" de "documentos falharam".
    expect(result.current.workspace).toEqual(ESPACO);
    expect(result.current.documents).toEqual([]);
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("servidor fora do ar cai no armazenamento local", async () => {
    api.getWorkspace.mockRejectedValue(new Error("offline"));
    local.getWorkspaceWithArtifacts.mockResolvedValue({
      workspace: ESPACO,
      artifacts: [{ id: "a-1" }],
    });
    const { result } = montarComId();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.workspace).toEqual(ESPACO);
    expect(result.current.artifacts).toEqual([{ id: "a-1" }]);
    expect(result.current.error).toBeNull();
  });

  it("falha nos dois caminhos reporta erro e avisa o usuário", async () => {
    api.getWorkspace.mockRejectedValue(new Error("offline"));
    local.getWorkspaceWithArtifacts.mockRejectedValue(new Error("sem cache"));
    const { result } = montarComId();

    await waitFor(() => expect(result.current.error).toBe("sem cache"));
    expect(toastMock.error).toHaveBeenCalledWith("Não foi possível carregar o espaço", {
      description: "sem cache",
    });
  });

  it("erro sem mensagem cai num texto genérico", async () => {
    api.getWorkspace.mockRejectedValue(new Error("offline"));
    local.getWorkspaceWithArtifacts.mockRejectedValue("falha crua");
    const { result } = montarComId();

    await waitFor(() => expect(result.current.error).toBe("Erro desconhecido"));
  });

  it("sem id não busca nada — mas fica preso em 'carregando'", async () => {
    const { result } = montar(undefined);

    await act(async () => {});

    expect(api.getWorkspace).not.toHaveBeenCalled();
    // ⚠️ ARESTA REGISTRADA: `loading` nasce `true` e o `refresh` faz
    // `if (!id) return` ANTES de qualquer `setLoading`, então o estado nunca
    // sai da carga. Uma tela que monte este hook sem id gira o spinner
    // indefinidamente. Não é corrigido aqui (produção fora do escopo da spec);
    // fica caracterizado para que a correção quebre este teste de propósito.
    expect(result.current.loading).toBe(true);
    expect(result.current.workspace).toBeNull();
  });

  it("recarregar refaz as duas buscas", async () => {
    const { result } = montarComId();
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.refresh();
    });

    expect(api.getWorkspace).toHaveBeenCalledTimes(2);
  });
});

describe("useWorkspace — cliente selecionado", () => {
  it("mjv-admin sem cliente: não busca, limpa o estado e sai do carregando", async () => {
    escopo.deferred = true;
    const { result } = montarComId();

    await act(async () => {});

    expect(api.getWorkspace).not.toHaveBeenCalled();
    expect(api.getDocuments).not.toHaveBeenCalled();
    expect(local.getWorkspaceWithArtifacts).not.toHaveBeenCalled();
    expect(result.current.workspace).toBeNull();
    expect(result.current.documents).toEqual([]);
    expect(result.current.artifacts).toEqual([]);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("sem cliente, SSE, WebSocket e polling não recebem espaço nenhum", async () => {
    escopo.deferred = true;
    montarComId();

    await act(async () => {});

    // Passar o id aqui abriria conexão para um espaço que não deveria nem ser lido.
    expect(filhos.sse!.workspaceId).toBeUndefined();
    expect(filhos.ws!.workspaceId).toBeUndefined();
    expect(filhos.polling!.workspaceId).toBeUndefined();
  });

  it("com cliente, o espaço e os documentos vão no escopo dele", async () => {
    escopo.tenantId = "cli-a";
    const { result } = montarComId();

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(api.getWorkspace).toHaveBeenCalledWith("tok-1", "w-1", {
      "x-customer-id": "cli-a",
    });
    expect(api.getDocuments).toHaveBeenCalledWith(
      "tok-1",
      "w-1",
      1,
      100,
      { "x-customer-id": "cli-a" },
    );
  });

  it("trocar o cliente com a tela aberta refaz a carga no novo escopo", async () => {
    escopo.deferred = true;
    const { result, rerender } = montarComId();
    await act(async () => {});
    expect(api.getWorkspace).not.toHaveBeenCalled();

    escopo.deferred = false;
    escopo.tenantId = "cli-a";
    rerender();

    await waitFor(() => expect(api.getWorkspace).toHaveBeenCalledTimes(1));
    expect(api.getWorkspace).toHaveBeenLastCalledWith("tok-1", "w-1", {
      "x-customer-id": "cli-a",
    });

    escopo.tenantId = "cli-b";
    rerender();

    await waitFor(() => expect(api.getWorkspace).toHaveBeenCalledTimes(2));
    expect(api.getWorkspace).toHaveBeenLastCalledWith("tok-1", "w-1", {
      "x-customer-id": "cli-b",
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
  });
});

describe("useWorkspace — estado vindo dos hooks filhos", () => {
  it("evento do SSE altera o status só do documento alvo", async () => {
    api.getDocuments.mockResolvedValue({
      data: [docApi({ id: "d-1" }), docApi({ id: "d-2" })],
    });
    const { result } = montarComId();
    await waitFor(() => expect(result.current.documents).toHaveLength(2));

    act(() => filhos.sse!.onStatusChange("d-1", "INDEXED"));

    expect(result.current.documents.find((d) => d.id === "d-1")?.indexingStatus).toBe("INDEXED");
    expect(result.current.documents.find((d) => d.id === "d-2")?.indexingStatus).toBe("PENDING");
  });

  it("evento para documento desconhecido não altera nada", async () => {
    const { result } = montarComId();
    await waitFor(() => expect(result.current.documents).toHaveLength(1));
    const antes = result.current.documents;

    act(() => filhos.sse!.onStatusChange("inexistente", "INDEXED"));

    expect(result.current.documents).toEqual(antes);
  });

  it("o polling substitui a lista inteira", async () => {
    const { result } = montarComId();
    await waitFor(() => expect(result.current.documents).toHaveLength(1));

    act(() => filhos.polling!.onUpdate([{ id: "novo" } as never]));

    expect(result.current.documents).toEqual([{ id: "novo" }]);
  });

  it("com SSE ligado, o polling fica desarmado", async () => {
    montarComId();
    await waitFor(() => expect(filhos.polling).not.toBeNull());
    // Os dois mecanismos servem ao mesmo fim; ligar ambos dobraria a carga.
    expect(filhos.polling!.enabled).toBe(false);
  });

  it("sem SSE, o polling assume", async () => {
    filhos.sseConnected = false;
    montarComId();
    await waitFor(() => expect(filhos.polling).not.toBeNull());
    expect(filhos.polling!.enabled).toBe(true);
  });

  it("mensagem de WebSocket de mudança de status é ignorada aqui", async () => {
    // Quem trata esse evento é o SSE; o WS o descarta para não duplicar.
    const { result } = montarComId();
    await waitFor(() => expect(result.current.documents).toHaveLength(1));

    expect(() =>
      act(() => filhos.ws!.onMessage({ event: "document:status-changed", channel: "c", data: {} })),
    ).not.toThrow();
  });
});

describe("useWorkspace — mutações", () => {
  async function montarPronto() {
    const r = montarComId();
    await waitFor(() => expect(r.result.current.loading).toBe(false));
    return r;
  }

  it("atualizar persiste e recarrega", async () => {
    const { result } = await montarPronto();

    await act(async () => {
      await result.current.update({ name: "Novo nome" } as never);
    });

    expect(local.updateWorkspace).toHaveBeenCalledWith("w-1", { name: "Novo nome" });
    expect(api.getWorkspace).toHaveBeenCalledTimes(2);
  });

  it("falha ao atualizar avisa e propaga", async () => {
    local.updateWorkspace.mockRejectedValue(new Error("400"));
    const { result } = await montarPronto();

    await act(async () => {
      await expect(result.current.update({ name: "X" } as never)).rejects.toThrow("400");
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Nao foi possivel atualizar o espaco",
      expect.objectContaining({ description: "400" }),
    );
  });

  it("anexar artefato persiste e recarrega", async () => {
    const { result } = await montarPronto();

    await act(async () => {
      await result.current.attachArtifact("a-1");
    });

    expect(artefatos.attachArtifact).toHaveBeenCalledWith("w-1", "a-1");
    expect(api.getWorkspace).toHaveBeenCalledTimes(2);
  });

  it("falha ao anexar avisa e propaga", async () => {
    artefatos.attachArtifact.mockRejectedValue(new Error("409"));
    const { result } = await montarPronto();

    await act(async () => {
      await expect(result.current.attachArtifact("a-1")).rejects.toThrow("409");
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Nao foi possivel anexar o artefato",
      expect.objectContaining({ description: "409" }),
    );
  });

  it("desanexar artefato persiste e recarrega", async () => {
    const { result } = await montarPronto();

    await act(async () => {
      await result.current.detachArtifact("a-1");
    });

    expect(artefatos.detachArtifact).toHaveBeenCalledWith("w-1", "a-1");
  });

  it("falha ao desanexar avisa e propaga", async () => {
    artefatos.detachArtifact.mockRejectedValue("falha crua");
    const { result } = await montarPronto();

    await act(async () => {
      await expect(result.current.detachArtifact("a-1")).rejects.toBe("falha crua");
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Nao foi possivel desanexar o artefato",
      expect.objectContaining({ description: undefined }),
    );
  });

  it("sem id, as mutações não chamam serviço nenhum", async () => {
    const { result } = montar(undefined);
    await act(async () => {});

    await act(async () => {
      await result.current.update({ name: "X" } as never);
      await result.current.attachArtifact("a-1");
      await result.current.detachArtifact("a-1");
    });

    expect(local.updateWorkspace).not.toHaveBeenCalled();
    expect(artefatos.attachArtifact).not.toHaveBeenCalled();
    expect(artefatos.detachArtifact).not.toHaveBeenCalled();
  });
});
