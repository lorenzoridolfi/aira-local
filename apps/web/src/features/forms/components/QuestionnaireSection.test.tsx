import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QuestionnaireSection } from "./QuestionnaireSection";
import type { QuestionnaireBlock } from "@/mocks";

const BLOCOS: QuestionnaireBlock[] = [
  { id: "a", label: "Empatização", questions: ["Um?", "Dois?"], scope: "g" },
  { id: "b", label: "Rádio", questions: [], scope: "g" },
];

function renderSection(onBlocksChange = vi.fn()) {
  render(
    <QuestionnaireSection
      blocks={BLOCOS}
      createBlock={() => ({ id: "c", label: "Novo bloco 3", questions: [], scope: "g" })}
      onBlocksChange={onBlocksChange}
      emptyState="Nenhum bloco criado ainda."
    />,
  );
  return onBlocksChange;
}

/** Abre o ⋮ do bloco e escolhe a ação. */
async function acaoDoBloco(rotulo: string, acao: "Renomear" | "Excluir") {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: `Mais opções do bloco ${rotulo}` }));
  await user.click(await screen.findByRole("menuitem", { name: acao }));
}

describe("QuestionnaireSection — ações do bloco", () => {
  it("renomeia no lugar: Enter grava o nome novo", async () => {
    const onBlocksChange = renderSection();

    await acaoDoBloco("Rádio", "Renomear");
    const campo = screen.getByRole("textbox", { name: "Nome do bloco" });
    fireEvent.change(campo, { target: { value: "Rádio e streaming" } });
    fireEvent.keyDown(campo, { key: "Enter" });
    fireEvent.blur(campo);

    expect(onBlocksChange).toHaveBeenCalledWith([
      BLOCOS[0],
      { ...BLOCOS[1], label: "Rádio e streaming" },
    ]);
  });

  it("o campo do nome fica com o foco depois que o menu fecha", async () => {
    renderSection();

    await acaoDoBloco("Rádio", "Renomear");

    expect(screen.getByRole("textbox", { name: "Nome do bloco" })).toHaveFocus();
  });

  it("Esc desiste sem gravar", async () => {
    const onBlocksChange = renderSection();

    await acaoDoBloco("Rádio", "Renomear");
    const campo = screen.getByRole("textbox", { name: "Nome do bloco" });
    fireEvent.change(campo, { target: { value: "Outro" } });
    fireEvent.keyDown(campo, { key: "Escape" });

    expect(onBlocksChange).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Rádio" })).toBeInTheDocument();
  });

  it("bloco vazio sai na hora", async () => {
    const onBlocksChange = renderSection();

    await acaoDoBloco("Rádio", "Excluir");

    expect(onBlocksChange).toHaveBeenCalledWith([BLOCOS[0]]);
  });

  it("a lixeira do título exclui o bloco aberto, com a mesma confirmação", () => {
    const onBlocksChange = renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Excluir bloco" }));
    expect(screen.getByText("As 2 perguntas dele saem do questionário.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Excluir bloco" }));
    expect(onBlocksChange).toHaveBeenCalledWith([BLOCOS[1]]);
  });

  it("bloco com perguntas pede confirmação antes de sair", async () => {
    const onBlocksChange = renderSection();

    await acaoDoBloco("Empatização", "Excluir");
    expect(screen.getByText("As 2 perguntas dele saem do questionário.")).toBeInTheDocument();
    expect(onBlocksChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Excluir bloco" }));
    expect(onBlocksChange).toHaveBeenCalledWith([BLOCOS[1]]);
  });
});
