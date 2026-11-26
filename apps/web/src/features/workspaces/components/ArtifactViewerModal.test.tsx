import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ArtifactViewerModal, type ArtifactViewerSource } from "./ArtifactViewerModal";

const toastMock = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMock }));

const fonte = (over: Partial<ArtifactViewerSource> = {}): ArtifactViewerSource => ({
  id: "d-1",
  title: "Relatório anual.pdf",
  type: "pdf",
  size: "2.4 MB",
  signedUrl: "https://exemplo/arquivo",
  ...over,
});

function montar(over: Partial<Parameters<typeof ArtifactViewerModal>[0]> = {}) {
  const onOpenChange = vi.fn();
  const onDelete = vi.fn();
  render(
    <ArtifactViewerModal
      open
      onOpenChange={onOpenChange}
      source={fonte()}
      canDelete={false}
      onDelete={onDelete}
      {...over}
    />,
  );
  return { onOpenChange, onDelete };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  fetchMock = vi.fn().mockResolvedValue({ ok: true, blob: async () => new Blob(["x"]) });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  // jsdom não implementa a API de object URL, usada para disparar o download.
  URL.createObjectURL = vi.fn(() => "blob:fake");
  URL.revokeObjectURL = vi.fn();
});

describe("ArtifactViewerModal — montagem", () => {
  it("sem fonte, não renderiza nada", () => {
    const { container } = render(
      <ArtifactViewerModal open onOpenChange={vi.fn()} source={null} canDelete />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  // ⚠️ Título e tipo aparecem DUAS vezes: no cabeçalho e no corpo gerado por
  // `buildMockContent`, que começa com `# ${title}`. `getAllBy` é o correto
  // aqui — `getBy` falha por ambiguidade, não por ausência.
  it("mostra o título da fonte", () => {
    montar();
    expect(screen.getAllByText("Relatório anual.pdf").length).toBeGreaterThan(0);
  });

  it("traduz o tipo técnico para o rótulo do usuário", () => {
    montar({ source: fonte({ type: "excel" }) });
    // O usuário não precisa ver "excel" cru.
    expect(screen.getAllByText(/Excel/).length).toBeGreaterThan(0);
  });

  it("cada tipo tem rótulo próprio", () => {
    montar({ source: fonte({ type: "md" }) });
    expect(screen.getAllByText(/Markdown/).length).toBeGreaterThan(0);
  });
});

describe("ArtifactViewerModal — download", () => {
  it("baixa o arquivo e confirma", async () => {
    const user = userEvent.setup();
    montar();

    await user.click(screen.getByRole("button", { name: "Baixar" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("https://exemplo/arquivo"));
    expect(toastMock.success).toHaveBeenCalledWith("Download iniciado");
  });

  it("libera a URL temporária depois de disparar o download", async () => {
    const user = userEvent.setup();
    montar();

    await user.click(screen.getByRole("button", { name: "Baixar" }));

    // Sem o revoke, o blob fica retido em memória pela vida da aba.
    await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:fake"));
  });

  it("fonte sem URL assinada avisa em vez de tentar baixar", async () => {
    const user = userEvent.setup();
    montar({ source: fonte({ signedUrl: undefined }) });

    await user.click(screen.getByRole("button", { name: "Baixar" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(toastMock.error).toHaveBeenCalledWith("Erro ao baixar arquivo");
  });

  it("resposta não-ok vira aviso de erro", async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValue({ ok: false });
    montar();

    await user.click(screen.getByRole("button", { name: "Baixar" }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Erro ao baixar arquivo"),
    );
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("falha de rede também é tratada", async () => {
    const user = userEvent.setup();
    fetchMock.mockRejectedValue(new Error("offline"));
    montar();

    await user.click(screen.getByRole("button", { name: "Baixar" }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Erro ao baixar arquivo"),
    );
  });
});

describe("ArtifactViewerModal — remoção", () => {
  it("sem permissão, o botão de remover não existe", () => {
    montar({ canDelete: false });
    expect(
      screen.queryByRole("button", { name: "Remover da base de conhecimento" }),
    ).not.toBeInTheDocument();
  });

  it("com permissão, remover avisa e fecha o modal", async () => {
    const user = userEvent.setup();
    const { onDelete, onOpenChange } = montar({ canDelete: true });

    await user.click(
      screen.getByRole("button", { name: "Remover da base de conhecimento" }),
    );

    expect(onDelete).toHaveBeenCalledOnce();
    // Fechar junto evita o modal ficar apontando para algo que já não existe.
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("sem handler de remoção, o clique ainda fecha sem quebrar", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <ArtifactViewerModal
        open
        onOpenChange={onOpenChange}
        source={fonte()}
        canDelete
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Remover da base de conhecimento" }),
    );

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
