import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CanvasHeaderFrame, CanvasShell, VeuDeValidacao } from "./CanvasShell";
import { HUB_CHAT_WIDTH } from "../types";

describe("CanvasHeaderFrame", () => {
  it("tem a linha embaixo por padrão: a sessão e os arquivos do motor contam com ela", () => {
    const { container } = render(<CanvasHeaderFrame left={<span>sessão</span>} />);
    expect(container.querySelector("header")).toHaveClass("border-b");
  });

  it("borderless tira a linha, e só ela: o header continua fixo no topo", () => {
    const { container } = render(<CanvasHeaderFrame borderless left={<span>compor</span>} />);
    const header = container.querySelector("header");
    expect(header).not.toHaveClass("border-b");
    expect(header).toHaveClass("sticky");
  });

  it("com keepChatWidth, recolher o chat não move o nav: a região esquerda guarda a largura e perde só o vinco", () => {
    const regiao = (collapsed: boolean) => {
      const { container, unmount } = render(
        <CanvasHeaderFrame chatCollapsed={collapsed} keepChatWidth left={<span>sessão</span>} right={<span>abas</span>} />,
      );
      const el = container.querySelector("header > div > div")!;
      const classes = { largura: el.classList.contains(HUB_CHAT_WIDTH), vinco: el.classList.contains("border-r") };
      unmount();
      return classes;
    };
    expect(regiao(false)).toEqual({ largura: true, vinco: true });
    expect(regiao(true)).toEqual({ largura: true, vinco: false });
  });

  it("sem keepChatWidth o chat recolhido encolhe a região: é como o compor diz que não há chat", () => {
    const { container } = render(<CanvasHeaderFrame chatCollapsed left={<span>compor</span>} />);
    const el = container.querySelector("header > div > div")!;
    expect(el).not.toHaveClass(HUB_CHAT_WIDTH);
    expect(el).not.toHaveClass("border-r");
  });
});

describe("CanvasShell — o véu do gate", () => {
  it("o cartão diz uma frase só e o Responder chama quem leva ao chat", () => {
    const onVeilRespond = vi.fn();
    render(
      <CanvasShell header={null} chat={<div />} veil onVeilRespond={onVeilRespond}>
        <div />
      </CanvasShell>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("O squad precisa da sua validação no chat.");
    expect(screen.queryByText("O squad precisa de você")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Responder" }));
    expect(onVeilRespond).toHaveBeenCalledTimes(1);
  });

  it("o X fecha o véu sem ir ao chat", () => {
    const onVeilClose = vi.fn();
    const onVeilRespond = vi.fn();
    render(
      <CanvasShell header={null} chat={<div />} veil onVeilRespond={onVeilRespond} onVeilClose={onVeilClose}>
        <div />
      </CanvasShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    expect(onVeilClose).toHaveBeenCalledTimes(1);
    expect(onVeilRespond).not.toHaveBeenCalled();
  });

  it("sem gate não há véu nem Responder", () => {
    render(
      <CanvasShell header={null} chat={<div />} onVeilRespond={() => {}}>
        <div />
      </CanvasShell>,
    );
    expect(screen.queryByRole("button", { name: "Responder" })).not.toBeInTheDocument();
  });
});

describe("CanvasShell — o véu do gate", () => {
  it("o cartão diz uma frase só e o Responder chama quem leva ao chat", () => {
    const onVeilRespond = vi.fn();
    render(
      <CanvasShell header={null} chat={<div />} veil onVeilRespond={onVeilRespond}>
        <div />
      </CanvasShell>,
    );
    expect(screen.getByRole("status")).toHaveTextContent("O squad precisa da sua validação no chat.");
    expect(screen.queryByText("O squad precisa de você")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Responder" }));
    expect(onVeilRespond).toHaveBeenCalledTimes(1);
  });

  it("o X fecha o véu sem ir ao chat", () => {
    const onVeilClose = vi.fn();
    const onVeilRespond = vi.fn();
    render(
      <CanvasShell header={null} chat={<div />} veil onVeilRespond={onVeilRespond} onVeilClose={onVeilClose}>
        <div />
      </CanvasShell>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fechar aviso" }));
    expect(onVeilClose).toHaveBeenCalledTimes(1);
    expect(onVeilRespond).not.toHaveBeenCalled();
  });

  it("sem gate não há véu nem Responder", () => {
    render(
      <CanvasShell header={null} chat={<div />} onVeilRespond={() => {}}>
        <div />
      </CanvasShell>,
    );
    expect(screen.queryByRole("button", { name: "Responder" })).not.toBeInTheDocument();
  });
});

describe("VeuDeValidacao: quem espera esta validação (G1 a G4)", () => {
  it("sem ninguém na fila, o cartão diz só a frase da validação", () => {
    render(<VeuDeValidacao />);
    expect(screen.getByRole("status")).toHaveTextContent("O squad precisa da sua validação no chat.");
    expect(screen.getByRole("status")).not.toHaveTextContent("espera");
  });

  it("com alguém na fila, a segunda linha diz quem espera", () => {
    render(<VeuDeValidacao segundaLinha="Ana espera esta validação para começar." />);
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("O squad precisa da sua validação no chat.");
    expect(aviso).toHaveTextContent("Ana espera esta validação para começar.");
  });
});
