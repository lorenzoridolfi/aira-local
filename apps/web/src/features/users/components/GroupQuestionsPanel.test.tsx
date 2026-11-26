import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { GroupQuestionsPanel } from "./GroupQuestionsPanel";

/* Rodapé da lista: três estados mutuamente exclusivos, e `adding` tem
   precedência sobre `disabled` — quem já abriu o campo não pode perdê-lo. */

function renderPanel(props: Partial<React.ComponentProps<typeof GroupQuestionsPanel>> = {}) {
  return render(
    <GroupQuestionsPanel
      groupLabel="Ouvintes"
      attributes={[]}
      questions={["Como você escolhe o que ouvir?"]}
      onQuestionsChange={vi.fn()}
      {...props}
    />,
  );
}

describe("GroupQuestionsPanel — rodapé da lista", () => {
  it("em repouso oferece o botão de adicionar pergunta", () => {
    renderPanel();

    expect(screen.getByRole("button", { name: /Adicionar pergunta/ })).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Nova pergunta...")).not.toBeInTheDocument();
  });

  it("ao adicionar, o botão dá lugar ao campo (com os controles de confirmar/cancelar)", () => {
    const { container } = renderPanel();

    fireEvent.click(screen.getByRole("button", { name: /Adicionar pergunta/ }));

    expect(screen.getByPlaceholderText("Nova pergunta...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Adicionar pergunta/ })).not.toBeInTheDocument();
    // O campo vive num container próprio com a numeração da próxima pergunta.
    expect(container.textContent).toContain("2.");
  });

  it("desabilitado e em repouso, o rodapé some por completo", () => {
    renderPanel({ disabled: true });

    expect(screen.queryByRole("button", { name: /Adicionar pergunta/ })).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Nova pergunta...")).not.toBeInTheDocument();
  });
});

describe("GroupQuestionsPanel — apagar perguntas", () => {
  it("só aparece quando o painel liga a opção", () => {
    renderPanel();
    expect(screen.queryByRole("button", { name: "Apagar perguntas" })).not.toBeInTheDocument();
  });

  it("pergunta antes e, confirmado, esvazia o bloco", () => {
    const onQuestionsChange = vi.fn();
    renderPanel({ allowClearAll: true, questions: ["Um?", "Dois?"], onQuestionsChange });

    fireEvent.click(screen.getByRole("button", { name: "Apagar perguntas" }));
    expect(screen.getByText("Apagar as 2 perguntas de Ouvintes?")).toBeInTheDocument();
    expect(onQuestionsChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Apagar perguntas" }));
    expect(onQuestionsChange).toHaveBeenCalledWith([]);
  });

  it("some quando o bloco não tem perguntas", () => {
    renderPanel({ allowClearAll: true, questions: [] });
    expect(screen.queryByRole("button", { name: "Apagar perguntas" })).not.toBeInTheDocument();
  });
});

describe("GroupQuestionsPanel — excluir bloco", () => {
  it("a lixeira ao lado do lápis chama quem exclui", () => {
    const onDeleteGroup = vi.fn();
    renderPanel({ onGroupLabelChange: vi.fn(), onDeleteGroup });

    fireEvent.click(screen.getByRole("button", { name: "Excluir bloco" }));

    expect(onDeleteGroup).toHaveBeenCalledTimes(1);
  });

  it("some sem quem exclua e com o questionário travado", () => {
    renderPanel();
    expect(screen.queryByRole("button", { name: "Excluir bloco" })).not.toBeInTheDocument();

    renderPanel({ onDeleteGroup: vi.fn(), disabled: true });
    expect(screen.queryByRole("button", { name: "Excluir bloco" })).not.toBeInTheDocument();
  });
});
