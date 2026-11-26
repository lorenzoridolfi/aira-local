/**
 * JanelaDaSessao — a barra de cima da janela da sessão: as abas, o Baixar e o X (ou as
 * partes do header, com o chat recolhido). Sem o Compartilhar, que saiu na fase 3 da
 * spec `2026-10-23-arquivos`.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JanelaDoCanvas } from "@/components/shared/arquivos/CanvasComJanela";
import { JanelaDaSessao } from "./JanelaDaSessao";

function janelaDe(over: Partial<JanelaDoCanvas> = {}): JanelaDoCanvas {
  return { fechar: vi.fn(), chatRecolhido: false, cabecalho: null, ...over };
}

function setup(over: Partial<Parameters<typeof JanelaDaSessao>[0]> = {}) {
  const props = {
    tab: "files" as const,
    onTabChange: vi.fn(),
    onDownload: vi.fn(),
    janela: janelaDe(),
    children: <p>corpo da janela</p>,
    ...over,
  };
  const view = render(<JanelaDaSessao {...props} />);
  return { ...view, props };
}

describe("JanelaDaSessao", () => {
  it("as abas levam Arquivos e Entregável; clicar avisa o pai", async () => {
    const user = userEvent.setup();
    const { props } = setup();

    expect(screen.getByRole("tab", { name: /Arquivos/ })).toBeInTheDocument();
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    await user.click(screen.getByRole("tab", { name: /Entregável/ }));

    expect(props.onTabChange).toHaveBeenCalledWith("deliverable");
    expect(screen.getByText("corpo da janela")).toBeInTheDocument();
  });

  it("baixar oferece .md e PDF", async () => {
    const user = userEvent.setup();
    const { props } = setup();

    await user.click(screen.getByRole("button", { name: "Baixar" }));
    await user.click(screen.getByRole("menuitem", { name: /Baixar \.md/ }));
    expect(props.onDownload).toHaveBeenCalledWith("md");

    await user.click(screen.getByRole("button", { name: "Baixar" }));
    await user.click(screen.getByRole("menuitem", { name: /Baixar PDF/ }));
    expect(props.onDownload).toHaveBeenCalledWith("pdf");

  });

  it("com a sessão processando, o Baixar fica travado", () => {
    setup({ downloadDisabled: true });
    expect(screen.getByRole("button", { name: "Baixar" })).toBeDisabled();
  });

  it("não há Compartilhar", () => {
    setup();
    expect(screen.queryByRole("button", { name: /Compartilhar/ })).not.toBeInTheDocument();
  });

  it("sem aba (idle) some tudo menos o X, que fecha a janela", async () => {
    const user = userEvent.setup();
    const { props } = setup({ tab: null });

    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Baixar" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(props.janela.fechar).toHaveBeenCalledTimes(1);
  });

  it("com o chat recolhido, os botões do header seguem o nome, antes das abas, e o X some", () => {
    setup({
      janela: janelaDe({
        chatRecolhido: true,
        cabecalho: { inicio: <span>logo</span>, titulo: <span>Filas no caixa</span>, fim: <button type="button">Mostrar</button> },
      }),
    });

    expect(screen.getByText("logo")).toBeInTheDocument();
    expect(screen.getByText("Filas no caixa")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mostrar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
    const mostrar = screen.getByRole("button", { name: "Mostrar" });
    const nome = screen.getByText("Filas no caixa");
    const aba = screen.getByRole("tab", { name: /Arquivos/ });
    expect(nome.compareDocumentPosition(mostrar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(mostrar.compareDocumentPosition(aba) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
