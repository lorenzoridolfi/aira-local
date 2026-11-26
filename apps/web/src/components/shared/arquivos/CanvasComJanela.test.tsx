import { createRef } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasComJanela, JanelaComArvore, type CanvasComJanelaHandle } from "./CanvasComJanela";

// Sem layout no jsdom o grupo mede zero, e os ouvintes de ponteiro do
// `react-resizable-panels` lançam. O estado vem dos botões e do handle, que o teste
// cobre; o arrasto só se confere na tela.
vi.mock("@aira/ui/components/resizable", () => ({
  ResizablePanelGroup: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizablePanel: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ResizableHandle: () => null,
}));

function montar({ chatRecolhivel = true, onChatRecolhidoChange = vi.fn() } = {}) {
  const ref = createRef<CanvasComJanelaHandle>();
  render(
    <CanvasComJanela
      ref={ref}
      chatRecolhivel={chatRecolhivel}
      onChatRecolhidoChange={onChatRecolhidoChange}
      header={{
        logo: <span>logo</span>,
        titulo: "Sessão de teste",
        fim: (c) => <span data-testid="estado">{c.janelaFechada ? "janela fechada" : "janela aberta"}</span>,
      }}
      chat={<div>chat</div>}
      janela={(j) => (
        <div data-testid="janela">
          {j.cabecalho && (
            <div data-testid="cabecalho-na-janela">
              {j.cabecalho.inicio}
              {j.cabecalho.titulo}
              {j.cabecalho.fim}
            </div>
          )}
          <button type="button" onClick={j.fechar}>
            Fechar
          </button>
        </div>
      )}
    />,
  );
  return { ref, onChatRecolhidoChange };
}

describe("CanvasComJanela · o handle", () => {
  it("recolherChat avisa e, no fim do movimento, leva logo e título à janela; mostrarChat desfaz", async () => {
    const { ref, onChatRecolhidoChange } = montar();
    expect(screen.queryByTestId("cabecalho-na-janela")).not.toBeInTheDocument();

    act(() => ref.current!.recolherChat());
    expect(onChatRecolhidoChange).toHaveBeenLastCalledWith(true);
    const cabecalho = await screen.findByTestId("cabecalho-na-janela");
    expect(cabecalho).toHaveTextContent("logo");
    expect(cabecalho).toHaveTextContent("Sessão de teste");
    expect(cabecalho).toHaveTextContent("janela aberta");

    act(() => ref.current!.mostrarChat());
    expect(onChatRecolhidoChange).toHaveBeenLastCalledWith(false);
    await waitFor(() => expect(screen.queryByTestId("cabecalho-na-janela")).not.toBeInTheDocument());
    expect(screen.getByText("Sessão de teste")).toBeInTheDocument();
  });

  it("sem chatRecolhivel o handle não recolhe o chat", () => {
    const { ref, onChatRecolhidoChange } = montar({ chatRecolhivel: false });
    act(() => ref.current!.recolherChat());
    expect(onChatRecolhidoChange).not.toHaveBeenCalled();
    expect(screen.queryByTestId("cabecalho-na-janela")).not.toBeInTheDocument();
  });

  it("fecharJanela e mostrarJanela abrem e fecham a janela; recolher o chat com ela fechada a reabre", async () => {
    const user = userEvent.setup();
    const { ref } = montar();
    expect(screen.getByTestId("estado")).toHaveTextContent("janela aberta");

    act(() => ref.current!.fecharJanela());
    expect(screen.getByTestId("estado")).toHaveTextContent("janela fechada");
    act(() => ref.current!.mostrarJanela());
    expect(screen.getByTestId("estado")).toHaveTextContent("janela aberta");

    // Pelo X de dentro da janela, igual.
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.getByTestId("estado")).toHaveTextContent("janela fechada");

    // Recolher o chat sem janela deixaria a tela vazia: a janela volta junto.
    act(() => ref.current!.recolherChat());
    const cabecalho = await screen.findByTestId("cabecalho-na-janela");
    expect(cabecalho).toHaveTextContent("janela aberta");
  });
});

describe("JanelaComArvore", () => {
  it("sem título não há a linha do título, e o arquivo recolhe e mostra a coluna", async () => {
    const user = userEvent.setup();
    render(
      <JanelaComArvore
        arvore={<div>árvore</div>}
        arquivo={(c) => (
          <div>
            <span data-testid="arvore">{c.arvoreFechada ? "recolhida" : "aberta"}</span>
            <button type="button" onClick={c.arvoreFechada ? c.mostrarArvore : c.recolherArvore}>
              {c.arvoreFechada ? "Mostrar arquivos" : "Recolher arquivos"}
            </button>
          </div>
        )}
      />,
    );
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Recolher conhecimento/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Recolher arquivos" }));
    expect(screen.getByTestId("arvore")).toHaveTextContent("recolhida");
    await user.click(screen.getByRole("button", { name: "Mostrar arquivos" }));
    expect(screen.getByTestId("arvore")).toHaveTextContent("aberta");
  });

  it("com título, a linha tem o nome e o recolher, e o inicio só vai ao arquivo com a coluna recolhida", async () => {
    const user = userEvent.setup();
    render(
      <JanelaComArvore
        titulo="Conhecimento"
        inicio={<span>logo</span>}
        arvore={<div>árvore</div>}
        arquivo={(c) => <div data-testid="barra">{c.inicio ?? "sem logo"}</div>}
      />,
    );
    expect(screen.getByRole("heading", { name: "Conhecimento" })).toBeInTheDocument();
    expect(screen.getByTestId("barra")).toHaveTextContent("sem logo");

    await user.click(screen.getByRole("button", { name: "Recolher conhecimento" }));
    expect(screen.getByTestId("barra")).toHaveTextContent("logo");
  });
});
