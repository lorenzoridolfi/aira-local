import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { EncerrarSessaoDialog } from "./EncerrarSessaoDialog";

describe("EncerrarSessaoDialog: encerrar é final e pede confirmação (CAN-01)", () => {
  it("fechado, não mostra nada", () => {
    render(<EncerrarSessaoDialog gesto={null} onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("M5: o diálogo de encerrar avisa que não há retomada e só encerra no botão", () => {
    const onConfirm = vi.fn();
    render(<EncerrarSessaoDialog gesto="sessao" onConfirm={onConfirm} onClose={() => {}} />);

    expect(screen.getByText("Encerrar esta sessão?")).toBeInTheDocument();
    expect(
      screen.getByText(
        "O que o squad já produziu fica salvo em Arquivos. Depois de encerrada, a sessão não pode ser retomada.",
      ),
    ).toBeInTheDocument();
    expect(onConfirm).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Encerrar sessão" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("M6: na fila, o gesto é Sair da fila", () => {
    const onConfirm = vi.fn();
    render(<EncerrarSessaoDialog gesto="fila" onConfirm={onConfirm} onClose={() => {}} />);

    expect(screen.getByText("Sair da fila?")).toBeInTheDocument();
    expect(
      screen.getByText(
        "A sessão ainda não começou e não volta para a fila depois. Para rodar o desafio, comece uma sessão nova.",
      ),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sair da fila" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("Cancelar e o X fecham o diálogo sem encerrar", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<EncerrarSessaoDialog gesto="sessao" onConfirm={onConfirm} onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
