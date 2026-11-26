import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useKnowledgeUploads } from "./use-knowledge-uploads";
import * as chunkedUploader from "../services/chunked-uploader";

/**
 * Segundo arquivo do hook. O `use-knowledge-uploads.test.ts` existente cobre
 * validação e o ciclo de upload; aqui ficam os caminhos que sobraram —
 * arrastar-e-soltar, cancelamento, repetição e a entrega do resultado quando o
 * consumidor não informa callback.
 */
vi.mock("../services/chunked-uploader");
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tok-1" }) }));

const uploader = vi.mocked(chunkedUploader);

const arquivo = (nome = "doc.pdf") =>
  new File([new ArrayBuffer(1024)], nome, { type: "application/pdf" });

/** Evento de arrasto mínimo — só o que os handlers realmente leem. */
function eventoArrasto(over: Record<string, unknown> = {}) {
  return {
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
    dataTransfer: { items: [{}], files: [] },
    ...over,
  } as unknown as React.DragEvent;
}

const opcoesDoUpload = () => {
  const calls = uploader.startChunkedUpload.mock.calls;
  return calls[calls.length - 1][0];
};

beforeEach(() => {
  vi.clearAllMocks();
});

function montar(over: Partial<Parameters<typeof useKnowledgeUploads>[0]> = {}) {
  return renderHook(() => useKnowledgeUploads({ workspaceId: "w-1", ...over }));
}

describe("useKnowledgeUploads — arrastar e soltar", () => {
  it("entrar com itens liga o destaque da área", () => {
    const { result } = montar();

    act(() => result.current.handleDragEnter(eventoArrasto()));

    expect(result.current.isDragging).toBe(true);
  });

  it("entrar sem itens NÃO liga o destaque", () => {
    const { result } = montar();

    // Arrastar texto selecionado, por exemplo, não deve acender a área de drop.
    act(() =>
      result.current.handleDragEnter(eventoArrasto({ dataTransfer: { items: [], files: [] } })),
    );

    expect(result.current.isDragging).toBe(false);
  });

  it("sair de um filho não desliga o destaque — só sair de tudo desliga", () => {
    const { result } = montar();

    // O contador existe justamente porque `dragleave` dispara ao cruzar cada
    // elemento filho; sem ele o destaque piscaria.
    act(() => result.current.handleDragEnter(eventoArrasto()));
    act(() => result.current.handleDragEnter(eventoArrasto()));
    act(() => result.current.handleDragLeave(eventoArrasto()));
    expect(result.current.isDragging).toBe(true);

    act(() => result.current.handleDragLeave(eventoArrasto()));
    expect(result.current.isDragging).toBe(false);
  });

  it("passar por cima só impede o comportamento padrão do navegador", () => {
    const { result } = montar();
    const evt = eventoArrasto();

    act(() => result.current.handleDragOver(evt));

    // Sem isto o navegador abriria o arquivo numa aba nova.
    expect(evt.preventDefault).toHaveBeenCalled();
    expect(evt.stopPropagation).toHaveBeenCalled();
  });

  it("soltar arquivos inicia o envio e apaga o destaque", () => {
    const { result } = montar();
    act(() => result.current.handleDragEnter(eventoArrasto()));

    act(() =>
      result.current.handleDrop(
        eventoArrasto({ dataTransfer: { items: [{}], files: [arquivo()] } }),
      ),
    );

    expect(result.current.isDragging).toBe(false);
    expect(uploader.startChunkedUpload).toHaveBeenCalled();
  });

  it("soltar sem arquivo nenhum não inicia envio", () => {
    const { result } = montar();

    act(() =>
      result.current.handleDrop(eventoArrasto({ dataTransfer: { items: [], files: [] } })),
    );

    expect(uploader.startChunkedUpload).not.toHaveBeenCalled();
  });

  it("soltar zera o contador de arrasto, não só o destaque", () => {
    const { result } = montar();
    act(() => result.current.handleDragEnter(eventoArrasto()));
    act(() => result.current.handleDragEnter(eventoArrasto()));

    act(() =>
      result.current.handleDrop(
        eventoArrasto({ dataTransfer: { items: [{}], files: [arquivo()] } }),
      ),
    );

    // Se o contador não fosse zerado, o próximo `dragenter` já entraria com
    // saldo antigo e o destaque não desligaria mais.
    act(() => result.current.handleDragEnter(eventoArrasto()));
    act(() => result.current.handleDragLeave(eventoArrasto()));
    expect(result.current.isDragging).toBe(false);
  });
});

/**
 * ⚠️ `handleFileSelect` é `async`: valida o arquivo e só então cria a linha de
 * upload. Chamá-lo dentro de um `act` SÍNCRONO deixa `uploadRows` vazio, e o
 * teste quebra em `uploadRows[0].id` — erro que aponta para o índice, não para
 * a causa.
 *
 * O bloco pós-conclusão do `onComplete` é coberto em `use-knowledge-uploads.test.ts`.
 */

describe("useKnowledgeUploads — cancelar e repetir", () => {
  it("descartar remove a linha da lista", async () => {
    const { result } = montar();
    await act(async () => {
      await result.current.handleFileSelect([arquivo()] as never);
    });
    const id = result.current.uploadRows[0].id;

    act(() => result.current.dismissUpload(id));

    expect(result.current.uploadRows).toHaveLength(0);
  });

  it("descartar um envio em curso aborta a requisição", async () => {
    // ⚠️ O cancelamento vem do CONTROLLER DEVOLVIDO por `startChunkedUpload`,
    // não de um `signal` passado nas opções. Com o auto-mock devolvendo
    // `undefined`, `controllersRef` guarda `undefined` e o abort nunca é
    // observável — daí o `mockReturnValue` explícito.
    const abort = vi.fn();
    uploader.startChunkedUpload.mockReturnValue({ abort } as never);
    const { result } = montar();
    await act(async () => {
      await result.current.handleFileSelect([arquivo()] as never);
    });
    const id = result.current.uploadRows[0].id;

    act(() => result.current.dismissUpload(id));

    // Sem o abort, os bytes continuariam subindo depois de o usuário desistir.
    expect(abort).toHaveBeenCalled();
  });

  it("descartar id inexistente não quebra", () => {
    const { result } = montar();
    expect(() => act(() => result.current.dismissUpload("nao-existe"))).not.toThrow();
  });

  /**
   * Regressão: `retryUpload` lia a linha de dentro do updater de `setUploadRows`,
   * que o React adia para o render — a guarda via `undefined` e nenhum byte
   * subia, embora a tela mostrasse "enviando". Agora a linha vem do último render.
   */
  it("repetir reenvia o arquivo da linha que falhou", async () => {
    uploader.startChunkedUpload.mockReturnValue({ abort: vi.fn() } as never);
    const { result } = montar();
    await act(async () => {
      await result.current.handleFileSelect([arquivo()] as never);
    });
    const id = result.current.uploadRows[0].id;
    act(() => opcoesDoUpload().onError(new Error("falhou")));
    expect(result.current.uploadRows[0].status).toBe("error");

    act(() => result.current.retryUpload(id));

    expect(result.current.uploadRows[0].status).toBe("uploading");
    expect(result.current.uploadRows[0].progress).toBe(0);
    expect(uploader.startChunkedUpload).toHaveBeenCalledTimes(2);
  });

  it("repetir id inexistente não inicia envio novo", () => {
    const { result } = montar();

    act(() => result.current.retryUpload("nao-existe"));

    expect(uploader.startChunkedUpload).not.toHaveBeenCalled();
  });
});
