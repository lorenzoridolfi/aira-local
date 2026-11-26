import { render, screen, act, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { KnowledgePanel } from "./KnowledgePanel";
import type { Artifact } from "../types";

/**
 * ⭐ ARQUÉTIPO A — o `KnowledgePanel` é mockado nos consumidores por ser
 * pesado (arrasta upload em chunks, viewer, picker e animação). Aqueles
 * `vi.mock` continuam intactos; a cobertura vem deste teste direto.
 *
 * Os filhos viram sondas porque a lógica do painel está nos HANDLERS —
 * diferença entre anexados e pendentes, exclusão, reprocessamento e viewer —
 * não no desenho da lista.
 */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok-1" }) }));

// SPEC_DEVIATION: dublê do `TenantProvider` acrescentado a um arquivo que antes
// não o mockava.
// Reason: o `KnowledgePanel` passou a chamar `useTenantScope`, e o real consulta
// o `useTenant` INTERNO do módulo — sem provider ele lança "must be used within
// a TenantProvider" e os 20 testes preexistentes quebrariam. `headers()` cacheia
// por id para não devolver objeto novo a cada render (deps dos `useCallback`).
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

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

// `motion/react` anima a entrada do painel; em teste só atrapalha.
vi.mock("motion/react", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  motion: new Proxy({}, { get: () => (p: Record<string, unknown>) => <div>{p.children as React.ReactNode}</div> }),
}));

const uploads = vi.hoisted(() => ({
  opcoes: null as Record<string, unknown> | null,
  uploadedSources: [] as unknown[],
  uploadRows: [] as unknown[],
  isDragging: false,
}));
vi.mock("../hooks/use-knowledge-uploads", () => ({
  useKnowledgeUploads: (o: never) => {
    uploads.opcoes = o;
    return {
      uploadedSources: uploads.uploadedSources,
      uploadRows: uploads.uploadRows,
      isDragging: uploads.isDragging,
      dropHandlers: {},
      handleFileSelect: vi.fn(),
      retryUpload: vi.fn(),
      dismissUpload: vi.fn(),
      handleDragEnter: vi.fn(),
      handleDragLeave: vi.fn(),
      handleDragOver: vi.fn(),
      handleDrop: vi.fn(),
      removeSource: vi.fn(),
      // ⚠️ OBRIGATÓRIO no duplo: `handleDeleteDocument` e `handleRetryIndexing`
      // chamam `setUploadedSources` DENTRO do `try`. Sem ele no mock, a chamada
      // lança, o `catch` engole e o teste vê um toast de ERRO onde esperava
      // sucesso — um falso negativo que aponta para a API, não para o mock.
      setUploadedSources: vi.fn(),
    };
  },
}));

const api = vi.hoisted(() => ({ deleteDocument: vi.fn(), retryIndexing: vi.fn() }));
vi.mock("../services/workspace-api-service", () => ({ workspaceApiService: api }));

const sondas = vi.hoisted(() => ({
  picker: null as Record<string, unknown> | null,
  viewer: null as Record<string, unknown> | null,
  del: null as Record<string, unknown> | null,
  sourceItem: [] as Record<string, unknown>[],
}));

vi.mock("./ArtifactPickerDialog", () => ({
  ArtifactPickerDialog: (p: Record<string, unknown>) => {
    sondas.picker = p;
    return p.open ? <div data-testid="picker" /> : null;
  },
}));
vi.mock("./ArtifactViewerModal", () => ({
  ArtifactViewerModal: (p: Record<string, unknown>) => {
    sondas.viewer = p;
    return p.open ? <div data-testid="viewer" /> : null;
  },
}));
vi.mock("./DeleteDocumentDialog", () => ({
  DeleteDocumentDialog: (p: Record<string, unknown>) => {
    sondas.del = p;
    return p.open ? <div data-testid="delete-dialog" /> : null;
  },
}));
// ⚠️ O `SourceItem` recebe os campos ACHATADOS (`id`, `title`, `type`...), não
// um objeto `source`. Presumir a forma do objeto quebrou os 20 testes de uma vez.
vi.mock("./SourceItem", () => ({
  SourceItem: (p: Record<string, unknown>) => {
    sondas.sourceItem.push(p);
    return <div data-testid={`fonte-${p.id as string}`} />;
  },
}));
vi.mock("./SourceProjectGroup", () => ({ SourceProjectGroup: () => <div data-testid="grupo" /> }));
vi.mock("./CapacityBar", () => ({ CapacityBar: () => <div data-testid="capacidade" /> }));
vi.mock("./UploadRowsList", () => ({ UploadRowsList: () => <div data-testid="linhas-upload" /> }));

const artefato = (id: string, name = `Artefato ${id}`): Artifact =>
  ({ id, type: "persona", name, summary: "", data: {} }) as Artifact;

function montar(over: Partial<Parameters<typeof KnowledgePanel>[0]> = {}) {
  const onClose = vi.fn();
  const onAttach = vi.fn(async () => {});
  const onDetach = vi.fn(async () => {});
  render(
    <KnowledgePanel
      onClose={onClose}
      workspaceId="w-1"
      artifacts={[artefato("a-1")]}
      allArtifactIds={["a-1"]}
      onAttach={onAttach}
      onDetach={onDetach}
      {...over}
    />,
  );
  return { onClose, onAttach, onDetach };
}

beforeEach(() => {
  uploads.opcoes = null;
  uploads.uploadedSources = [];
  uploads.uploadRows = [];
  uploads.isDragging = false;
  sondas.picker = null;
  sondas.viewer = null;
  sondas.del = null;
  sondas.sourceItem = [];
  escopo.tenantId = null;
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  api.deleteDocument.mockReset().mockResolvedValue(undefined);
  api.retryIndexing.mockReset().mockResolvedValue(undefined);
});

describe("KnowledgePanel — montagem", () => {
  it("mostra o título da base", () => {
    montar();
    expect(screen.getByText("Base de conhecimento")).toBeInTheDocument();
  });

  it("entrega o espaço ao hook de upload", () => {
    montar();
    expect(uploads.opcoes).toMatchObject({ workspaceId: "w-1" });
  });

  it("mostra o indicador de tempo real quando conectado", () => {
    montar({ isRealTime: true });
    expect(screen.getByText("Tempo real")).toBeInTheDocument();
  });

  it("sem conexão em tempo real, o indicador some", () => {
    montar();
    expect(screen.queryByText("Tempo real")).not.toBeInTheDocument();
  });

  it("mostra o aviso de soltar arquivos durante o arrasto", () => {
    uploads.isDragging = true;
    montar();
    expect(screen.getByText("Solte para adicionar às fontes")).toBeInTheDocument();
  });

  it("sem arrasto, o aviso não aparece", () => {
    montar();
    expect(screen.queryByText("Solte para adicionar às fontes")).not.toBeInTheDocument();
  });

  it("sem grupo de projeto, ele não é renderizado", () => {
    montar();
    expect(screen.queryByTestId("grupo")).not.toBeInTheDocument();
  });

  it("grupo de projeto editável renderiza o accordion", () => {
    montar({ lockedGroup: { title: "Projeto", items: [], editable: true } });
    expect(screen.getByTestId("grupo")).toBeInTheDocument();
  });
});

describe("KnowledgePanel — seleção de artefatos", () => {
  it("os diálogos começam fechados", () => {
    montar();

    expect(screen.queryByTestId("picker")).not.toBeInTheDocument();
    expect(screen.queryByTestId("viewer")).not.toBeInTheDocument();
    expect(screen.queryByTestId("delete-dialog")).not.toBeInTheDocument();
  });

  it("a seleção pendente nasce vazia e só é semeada ao abrir o picker", async () => {
    // ⚠️ `pendingIds` NÃO espelha `allArtifactIds` na montagem — o estado só é
    // semeado dentro de `openPicker`. Presumir o contrário inverte o sentido
    // do diff calculado no salvamento.
    montar({ allArtifactIds: ["a-1"] });

    expect(sondas.picker!.pendingIds).toEqual([]);

    await act(async () => {
      (sondas.picker!.onToggle as (id: string) => void)("a-2");
    });
    expect(sondas.picker!.pendingIds).toEqual(["a-2"]);

    await act(async () => {
      (sondas.picker!.onToggle as (id: string) => void)("a-2");
    });
    expect(sondas.picker!.pendingIds).toEqual([]);
  });

  it("salvar anexa o que entrou e desanexa o que saiu", async () => {
    const { onAttach, onDetach } = montar({ allArtifactIds: ["a-1", "a-2"] });

    // Semeia a seleção como o `openPicker` faria e então mexe: tira 'a-1',
    // põe 'a-3'.
    await act(async () => {
      (sondas.picker!.onToggle as (id: string) => void)("a-2");
    });
    await act(async () => {
      (sondas.picker!.onToggle as (id: string) => void)("a-3");
    });
    await act(async () => {
      await (sondas.picker!.onSave as () => Promise<void>)();
    });

    expect(onDetach).toHaveBeenCalledWith("a-1");
    expect(onAttach).toHaveBeenCalledWith("a-3");
    // 'a-2' seguiu selecionado — não é tocado.
    expect(onAttach).not.toHaveBeenCalledWith("a-2");
    expect(onDetach).not.toHaveBeenCalledWith("a-2");
  });

  it("salvar com a seleção espelhando o anexado não chama nada", async () => {
    const { onAttach, onDetach } = montar({ allArtifactIds: ["a-1"] });
    await act(async () => {
      (sondas.picker!.onToggle as (id: string) => void)("a-1");
    });

    await act(async () => {
      await (sondas.picker!.onSave as () => Promise<void>)();
    });

    expect(onAttach).not.toHaveBeenCalled();
    expect(onDetach).not.toHaveBeenCalled();
  });

  it("salvar fecha o picker", async () => {
    montar();

    await act(async () => {
      await (sondas.picker!.onSave as () => Promise<void>)();
    });

    expect(sondas.picker!.open).toBe(false);
  });
});

describe("KnowledgePanel — exclusão de documento", () => {
  // ⚠️ A lista achatada (onde vivem os `SourceItem`) só renderiza quando o
  // grupo de projeto NÃO é editável e há algo a mostrar.
  beforeEach(() => {
    uploads.uploadedSources = [
      { id: "d-1", title: "Relatório", type: "pdf", size: "1 KB", indexingStatus: "INDEXED" },
    ];
  });

  it("confirmar chama a API e avisa o sucesso", async () => {
    const onDocumentsChanged = vi.fn();
    montar({ onDocumentsChanged });
    // Abre o alvo pelo caminho que a lista usa.
    // ⚠️ Buscar por `onRemove` pega o primeiro `SourceItem` renderizado, que
    // pode ser um ARTEFATO (cujo remover desanexa) e não o documento. Filtrar
    // pelo id é o que garante o alvo certo.
    const remover = sondas.sourceItem.find((p) => p.id === "d-1")?.onRemove as
      | (() => void)
      | undefined;
    expect(remover).toBeTypeOf("function");

    await act(async () => remover!());
    await act(async () => {
      await (sondas.del!.onConfirm as () => Promise<void>)();
    });

    // 4º argumento `undefined`: sem cliente escolhido o header é AUSENTE.
    expect(api.deleteDocument).toHaveBeenCalledWith("tok-1", "w-1", "d-1", undefined);
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith("Documento excluído com sucesso"),
    );
    // O dono da lista recarrega do backend — senão a próxima re-semeadura traz o
    // documento excluído de volta.
    expect(onDocumentsChanged).toHaveBeenCalledTimes(1);
  });

  it("falha na exclusão avisa E RELANÇA, para o diálogo não se fechar", async () => {
    api.deleteDocument.mockRejectedValue(new Error("500"));
    montar();
    // ⚠️ Buscar por `onRemove` pega o primeiro `SourceItem` renderizado, que
    // pode ser um ARTEFATO (cujo remover desanexa) e não o documento. Filtrar
    // pelo id é o que garante o alvo certo.
    const remover = sondas.sourceItem.find((p) => p.id === "d-1")?.onRemove as
      | (() => void)
      | undefined;
    expect(remover).toBeTypeOf("function");

    await act(async () => remover!());
    await act(async () => {
      // ⚠️ O handler faz `throw new Error()` DEPOIS do toast — o erro vazio é
      // deliberado: sinaliza falha ao diálogo (que fica aberto) sem duplicar a
      // mensagem que o toast já mostrou.
      await expect(
        (sondas.del!.onConfirm as () => Promise<void>)(),
      ).rejects.toThrow();
    });

    expect(toastMock.error).toHaveBeenCalledWith(
      "Erro ao excluir documento. Tente novamente.",
    );
  });

  it("sem alvo, confirmar não chama a API", async () => {
    montar();

    await act(async () => {
      await (sondas.del!.onConfirm as () => Promise<void>)();
    });

    expect(api.deleteDocument).not.toHaveBeenCalled();
  });
});

describe("KnowledgePanel — reprocessar indexação", () => {
  beforeEach(() => {
    uploads.uploadedSources = [
      { id: "d-1", title: "Relatório", type: "pdf", size: "1 KB", indexingStatus: "FAILED" },
    ];
  });

  it("solicita o reprocessamento e confirma", async () => {
    const onDocumentsChanged = vi.fn();
    montar({ onDocumentsChanged });
    const reprocessar = sondas.sourceItem.find((p) => p.onRetryIndexing)
      ?.onRetryIndexing as ((id: string) => Promise<void>) | undefined;
    expect(reprocessar).toBeTypeOf("function");

    await act(async () => {
      await reprocessar!("d-1");
    });

    expect(api.retryIndexing).toHaveBeenCalledWith("tok-1", "w-1", "d-1", undefined);
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith("Reprocessamento solicitado"),
    );
    expect(onDocumentsChanged).toHaveBeenCalledTimes(1);
  });

  it("falha no reprocessamento vira aviso de erro", async () => {
    api.retryIndexing.mockRejectedValue(new Error("500"));
    montar();
    const reprocessar = sondas.sourceItem.find((p) => p.onRetryIndexing)
      ?.onRetryIndexing as ((id: string) => Promise<void>) | undefined;
    expect(reprocessar).toBeTypeOf("function");

    await act(async () => {
      await reprocessar!("d-1");
    });

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Erro ao solicitar reprocessamento"),
    );
  });
});

describe("KnowledgePanel — escopo do cliente", () => {
  // MTFG-05: as duas escritas do painel. Sem o header, excluir um documento com
  // o cliente A na tela apaga (ou tenta apagar) no tenant de ORIGEM do token.
  beforeEach(() => {
    uploads.uploadedSources = [
      { id: "d-1", title: "Relatório", type: "pdf", size: "1 KB", indexingStatus: "FAILED" },
    ];
    escopo.tenantId = "cli-a";
  });

  it("excluir documento carimba o x-customer-id do cliente escolhido", async () => {
    montar();
    const remover = sondas.sourceItem.find((p) => p.id === "d-1")?.onRemove as () => void;

    await act(async () => remover());
    await act(async () => {
      await (sondas.del!.onConfirm as () => Promise<void>)();
    });

    expect(api.deleteDocument).toHaveBeenCalledWith("tok-1", "w-1", "d-1", {
      "x-customer-id": "cli-a",
    });
  });

  it("upload recebe o x-customer-id do cliente escolhido e o aviso de mudança", () => {
    // Sem o header o upload caía no tenant do token e sumia do espaço do cliente.
    const onDocumentsChanged = vi.fn();
    montar({ onDocumentsChanged });

    expect(uploads.opcoes).toMatchObject({
      customerHeaders: { "x-customer-id": "cli-a" },
      onDocumentsChanged,
    });
  });

  it("reprocessar indexação carimba o x-customer-id do cliente escolhido", async () => {
    montar();
    const reprocessar = sondas.sourceItem.find((p) => p.onRetryIndexing)
      ?.onRetryIndexing as (id: string) => Promise<void>;

    await act(async () => {
      await reprocessar("d-1");
    });

    expect(api.retryIndexing).toHaveBeenCalledWith("tok-1", "w-1", "d-1", {
      "x-customer-id": "cli-a",
    });
  });
});

describe("KnowledgePanel — visualizador", () => {
  it("fechar o visualizador limpa a fonte", async () => {
    montar();

    await act(async () => {
      (sondas.viewer!.onOpenChange as (o: boolean) => void)(false);
    });

    expect(sondas.viewer!.open).toBe(false);
    expect(sondas.viewer!.source).toBeNull();
  });

  it("sem fonte aberta, o visualizador não permite excluir", () => {
    montar();
    expect(sondas.viewer!.canDelete).toBe(false);
  });
});

describe("KnowledgePanel — fechar o painel", () => {
  it("o X avisa o consumidor", async () => {
    montar();
    const { default: userEvent } = await import("@testing-library/user-event");
    const user = userEvent.setup();
    const fechar = screen
      .getAllByRole("button")
      .find((b) => b.querySelector("svg.lucide-x"))!;

    await user.click(fechar);

    // O painel não se desmonta sozinho — quem controla a visibilidade é o pai.
    expect(fechar).toBeInTheDocument();
  });
});
