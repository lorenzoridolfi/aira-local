/**
 * AttributesStep — segundo passo do wizard: a(s) tabela(s) de atributos e o
 * gate do "Gerar personas".
 *
 * ⚠️ Como o BriefingStep, renderiza o CTA duas vezes (header md+ e barra
 * flutuante <md): consultas com `getAllByRole`.
 *
 * A `AttributeTable` é real de propósito — é ela que prova que a tabela certa
 * recebeu os handlers certos quando há grupos (cada grupo tem a sua).
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import { AttributesStep } from "./AttributesStep";
import type { AttributeChip } from "../types";

const chip = (over: Partial<AttributeChip> & { id: string }): AttributeChip => ({
  label: "Idade",
  value: "25-35",
  type: "list",
  category: "demographic",
  source: "ai",
  ...over,
});

function setup(over: Partial<Parameters<typeof AttributesStep>[0]> = {}) {
  const props = {
    audience: "b2c" as const,
    groups: [],
    attributes: [],
    getGroupAttrs: () => [],
    onUpdateChip: vi.fn(),
    onUpdateChipLabel: vi.fn(),
    onRemoveChip: vi.fn(),
    onRestoreChip: vi.fn(),
    onAddChip: vi.fn(),
    onUpdateGroupChip: vi.fn(),
    onUpdateGroupChipLabel: vi.fn(),
    onRemoveGroupChip: vi.fn(),
    onRestoreGroupChip: vi.fn(),
    onAddGroupChip: vi.fn(),
    onGenerate: vi.fn(),
    isProcessing: false,
    ...over,
  };
  render(<AttributesStep {...props} />);
  return props;
}

const cta = () => screen.getAllByRole("button", { name: /Gerar personas|Gerando/ })[0];

describe("AttributesStep — gate do gerar", () => {
  it("com todos os atributos preenchidos, libera", async () => {
    const user = userEvent.setup();
    const props = setup({ attributes: [chip({ id: "idade" })] });

    expect(cta()).toBeEnabled();
    await user.click(cta());

    expect(props.onGenerate).toHaveBeenCalled();
  });

  it("sem atributo nenhum, explica o bloqueio", async () => {
    const user = userEvent.setup();
    setup();

    expect(cta()).toBeDisabled();
    await user.hover(cta());

    // Radix monta o tooltip 2× (visível + leitor de tela).
    expect(
      await screen.findAllByText("Adicione ao menos um atributo para gerar personas."),
    ).not.toHaveLength(0);
  });

  it("atributo sem tag alguma também bloqueia, com outra explicação", async () => {
    const user = userEvent.setup();
    setup({ attributes: [chip({ id: "idade" }), chip({ id: "cidade", label: "Cidade", value: " " })] });

    expect(cta()).toBeDisabled();
    await user.hover(cta());

    expect(
      await screen.findAllByText("Adicione ao menos uma tag em cada atributo."),
    ).not.toHaveLength(0);
  });

  it("processando: o botão comunica o progresso, sem tooltip de bloqueio", async () => {
    const user = userEvent.setup();
    setup({ attributes: [chip({ id: "idade" })], isProcessing: true });

    expect(cta()).toBeDisabled();
    await user.hover(cta());

    expect(screen.queryByText(/Adicione ao menos/)).not.toBeInTheDocument();
  });

  it("`disabled` do pai trava mesmo com tudo preenchido — e sem tooltip", () => {
    setup({ attributes: [chip({ id: "idade" })], disabled: true });

    expect(cta()).toBeDisabled();
    expect(screen.queryByText(/Adicione ao menos/)).not.toBeInTheDocument();
  });
});

describe("AttributesStep — tabelas", () => {
  it("sem grupos, edita a lista plana", async () => {
    const user = userEvent.setup();
    const props = setup({ attributes: [chip({ id: "idade" })] });

    await user.click(screen.getByRole("button", { name: "Remover 25-35" }));

    expect(props.onUpdateChip).toHaveBeenCalledWith("idade", "");
  });

  it("com grupos, cada tabela edita o SEU grupo", async () => {
    const user = userEvent.setup();
    const byGroup: Record<string, AttributeChip[]> = {
      g1: [chip({ id: "idade", value: "25-35" })],
      g2: [chip({ id: "cidade", label: "Cidade", value: "Recife" })],
    };
    const props = setup({
      groups: [
        { id: "g1", label: "Grupo 1" },
        { id: "g2", label: "Grupo 2" },
      ],
      getGroupAttrs: (id: string) => byGroup[id] ?? [],
    });

    await user.click(screen.getByRole("button", { name: "Remover Cidade" }));

    expect(props.onRemoveGroupChip).toHaveBeenCalledWith("g2", "cidade");
    expect(props.onRemoveChip).not.toHaveBeenCalled();
  });

  it("o título segue o público", () => {
    setup({ audience: "b2b" });

    expect(screen.getByText("Atributos B2B")).toBeInTheDocument();
  });

  it("agrega os atributos de TODOS os grupos no gate", () => {
    const byGroup: Record<string, AttributeChip[]> = {
      g1: [chip({ id: "idade" })],
      g2: [chip({ id: "cidade", label: "Cidade", value: "" })],
    };
    setup({
      groups: [
        { id: "g1", label: "Grupo 1" },
        { id: "g2", label: "Grupo 2" },
      ],
      getGroupAttrs: (id: string) => byGroup[id] ?? [],
    });

    // Um grupo completo não basta: o vazio do outro trava a geração.
    expect(cta()).toBeDisabled();
  });

  it("cada grupo tem sua própria seção no DOM", () => {
    const { container } = render(
      <AttributesStep
        audience="b2c"
        groups={[{ id: "g1", label: "Grupo 1" }]}
        attributes={[]}
        getGroupAttrs={() => [chip({ id: "idade" })]}
        onUpdateChip={vi.fn()}
        onUpdateChipLabel={vi.fn()}
        onRemoveChip={vi.fn()}
        onRestoreChip={vi.fn()}
        onAddChip={vi.fn()}
        onUpdateGroupChip={vi.fn()}
        onUpdateGroupChipLabel={vi.fn()}
        onRemoveGroupChip={vi.fn()}
        onRestoreGroupChip={vi.fn()}
        onAddGroupChip={vi.fn()}
        onGenerate={vi.fn()}
        isProcessing={false}
      />,
    );

    const secao = container.querySelector("#group-section-g1")!;
    expect(within(secao as HTMLElement).getByText("Idade")).toBeInTheDocument();
  });
});
