/**
 * GroupHeader — cabeçalho do grupo de personas: nome editável e os dois
 * dropdowns de leitura (personas/objetivo à direita, perguntas do questionário
 * à esquerda deles).
 *
 * A edição do nome é CONTROLADA pelo pai (`editingLabel` + callbacks), então os
 * testes trocam a prop como o pai faria, em vez de esperar estado interno.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { GroupHeader } from "./GroupHeader";
import type { QuestionnaireBlock } from "@/mocks";

const BLOCKS: QuestionnaireBlock[] = [
  { id: "b1", label: "Abertura", scope: "global", questions: ["Como você decide?", "O que te trava?"] },
  { id: "b2", label: "Fechamento", scope: "grupo-1", questions: ["O que faltou?"] },
];

describe("GroupHeader — nome do grupo", () => {
  it("clicar no nome pede a edição ao pai", async () => {
    const user = userEvent.setup();
    const onEditLabelStart = vi.fn();
    render(<GroupHeader label="Grupo 1" personaCount={3} onEditLabelStart={onEditLabelStart} />);

    await user.click(screen.getByRole("button", { name: /Grupo 1/ }));

    expect(onEditLabelStart).toHaveBeenCalled();
  });

  it("em edição, Enter salva e Escape cancela", async () => {
    const user = userEvent.setup();
    const onEditLabelSave = vi.fn();
    const onEditLabelCancel = vi.fn();
    const onEditLabelChange = vi.fn();
    render(
      <GroupHeader
        label="Grupo 1"
        personaCount={3}
        editingLabel
        editLabelValue="Grupo 1"
        onEditLabelChange={onEditLabelChange}
        onEditLabelSave={onEditLabelSave}
        onEditLabelCancel={onEditLabelCancel}
      />,
    );

    const input = screen.getByPlaceholderText("Nome do grupo...");
    await user.type(input, "A");
    expect(onEditLabelChange).toHaveBeenCalledWith("Grupo 1A");

    await user.type(input, "{Enter}");
    expect(onEditLabelSave).toHaveBeenCalled();

    await user.type(input, "{Escape}");
    expect(onEditLabelCancel).toHaveBeenCalled();
  });

  it("sair do campo salva o nome", async () => {
    const user = userEvent.setup();
    const onEditLabelSave = vi.fn();
    render(
      <GroupHeader
        label="Grupo 1"
        personaCount={3}
        editingLabel
        editLabelValue="Grupo 1"
        onEditLabelSave={onEditLabelSave}
      />,
    );

    await user.click(screen.getByPlaceholderText("Nome do grupo..."));
    await user.tab();

    expect(onEditLabelSave).toHaveBeenCalled();
  });
});

describe("GroupHeader — dropdown da direita", () => {
  it("sem objetivo, mostra a contagem de personas e abre a descrição", async () => {
    const user = userEvent.setup();
    render(
      <GroupHeader label="Grupo 1" personaCount={12} initialDescription="Clientes recorrentes" />,
    );

    expect(screen.queryByText("Clientes recorrentes")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /12 personas/ }));

    expect(screen.getByText("Clientes recorrentes")).toBeInTheDocument();
  });

  it("sem descrição, abrir não mostra painel nenhum", async () => {
    const user = userEvent.setup();
    const { container } = render(<GroupHeader label="Grupo 1" personaCount={1} />);

    await user.click(screen.getByRole("button", { name: /1 personas/ }));

    expect(container.querySelectorAll(".animate-in")).toHaveLength(0);
  });

  it("com objetivo, o gatilho troca de rótulo e abre tema, objetivo e contexto", async () => {
    const user = userEvent.setup();
    render(
      <GroupHeader
        label="Grupo 1"
        personaCount={12}
        objetivo="Entender a evasão"
        templateText="Retenção"
        contextFileNames={["briefing.pdf", "nps.csv"]}
      />,
    );

    expect(screen.queryByRole("button", { name: /12 personas/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Objetivo/ }));

    expect(screen.getByText("Retenção")).toBeInTheDocument();
    expect(screen.getByText("Entender a evasão")).toBeInTheDocument();
    expect(screen.getByText("briefing.pdf")).toBeInTheDocument();
    expect(screen.getByText("nps.csv")).toBeInTheDocument();
  });

  it("objetivo em branco vira o aviso de não definido", async () => {
    const user = userEvent.setup();
    render(<GroupHeader label="Grupo 1" personaCount={0} objetivo="   " />);

    await user.click(screen.getByRole("button", { name: /Objetivo/ }));

    expect(screen.getByText("Sem objetivo definido.")).toBeInTheDocument();
    // Sem tema nem contexto, as seções opcionais não aparecem.
    expect(screen.queryByText("Tema")).not.toBeInTheDocument();
    expect(screen.queryByText("Contexto")).not.toBeInTheDocument();
  });

  it("hideCounts esconde os dois dropdowns", () => {
    render(
      <GroupHeader label="Grupo 1" personaCount={5} hideCounts questionnaireBlocks={BLOCKS} />,
    );

    expect(screen.queryByRole("button", { name: /personas/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /perguntas/ })).not.toBeInTheDocument();
  });
});

describe("GroupHeader — perguntas do questionário", () => {
  it("soma as perguntas de todos os blocos e abre o primeiro", async () => {
    const user = userEvent.setup();
    render(<GroupHeader label="Grupo 1" personaCount={2} questionnaireBlocks={BLOCKS} />);

    await user.click(screen.getByRole("button", { name: /3 perguntas/ }));

    expect(screen.getByText("Como você decide?")).toBeInTheDocument();
    // Numeração é do bloco ativo, não global.
    expect(screen.getByText("1.")).toBeInTheDocument();
  });

  it("bloco único usa o singular", async () => {
    const user = userEvent.setup();
    render(<GroupHeader label="Grupo 1" personaCount={2} questionnaireBlocks={[BLOCKS[1]]} />);

    expect(screen.getByRole("button", { name: /1 pergunta$/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /1 pergunta$/ }));
    expect(screen.getByText("O que faltou?")).toBeInTheDocument();
  });

  it("trocar de bloco troca as perguntas", async () => {
    const user = userEvent.setup();
    render(<GroupHeader label="Grupo 1" personaCount={2} questionnaireBlocks={BLOCKS} />);
    await user.click(screen.getByRole("button", { name: /3 perguntas/ }));

    await user.click(screen.getByRole("button", { name: /Fechamento/ }));

    expect(screen.getByText("O que faltou?")).toBeInTheDocument();
    expect(screen.queryByText("Como você decide?")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Fechamento/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("bloco vazio avisa em vez de listar nada", async () => {
    const user = userEvent.setup();
    render(
      <GroupHeader
        label="Grupo 1"
        personaCount={2}
        questionnaireBlocks={[{ id: "vazio", label: "Vazio", scope: "global", questions: [] }]}
      />,
    );

    await user.click(screen.getByRole("button", { name: /0 perguntas/ }));

    expect(screen.getByText("Nenhuma pergunta neste bloco.")).toBeInTheDocument();
  });

  it("sem blocos, o dropdown de perguntas nem existe", () => {
    render(<GroupHeader label="Grupo 1" personaCount={2} questionnaireBlocks={[]} />);

    expect(screen.queryByRole("button", { name: /pergunta/ })).not.toBeInTheDocument();
  });

  it("os dois painéis abrem juntos, independentes", async () => {
    const user = userEvent.setup();
    render(
      <GroupHeader
        label="Grupo 1"
        personaCount={2}
        initialDescription="Clientes recorrentes"
        questionnaireBlocks={BLOCKS}
      />,
    );

    await user.click(screen.getByRole("button", { name: /3 perguntas/ }));
    await user.click(screen.getByRole("button", { name: /2 personas/ }));

    expect(screen.getByText("Clientes recorrentes")).toBeInTheDocument();
    expect(screen.getByText("Como você decide?")).toBeInTheDocument();
  });

  it("o contador do bloco ativo aparece no badge", async () => {
    const user = userEvent.setup();
    render(<GroupHeader label="Grupo 1" personaCount={2} questionnaireBlocks={BLOCKS} />);

    await user.click(screen.getByRole("button", { name: /3 perguntas/ }));

    expect(within(screen.getByRole("button", { name: /Abertura/ })).getByText("2")).toBeInTheDocument();
  });
});
