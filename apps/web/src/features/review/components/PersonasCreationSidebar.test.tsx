/**
 * PersonasCreationSidebar — trilha do wizard (Briefing → Atributos).
 *
 * O resumo de cada etapa só aparece quando ela está CONCLUÍDA: passo ativo e
 * passo bloqueado não mostram nada, e é isso que os testes fixam.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PersonasCreationSidebar } from "./PersonasCreationSidebar";

/** O resumo vive num Collapsible fechado por padrão (decisão de UX: nada
    aparece sem o usuário pedir) — abrir é parte de ler o resumo. */
async function expandir(user: ReturnType<typeof userEvent.setup>, indice = 0) {
  /* O nome é fixo ("Detalhes"): aberto/fechado é o `aria-expanded` que o
     Radix põe no botão, não o texto. */
  await user.click(screen.getAllByRole("button", { name: "Detalhes" })[indice]);
}

const BRIEFING = {
  name: "Clientes do varejo",
  descricao: "compram no fim de semana",
  participantes: 8,
  audience: "b2b" as const,
};

describe("PersonasCreationSidebar", () => {
  it("etapa concluída mostra o resumo do briefing", async () => {
    const user = userEvent.setup();
    render(
      <PersonasCreationSidebar
        currentStep="attributes"
        completed={new Set(["briefing"] as const)}
        briefing={BRIEFING}
        attributesCount={4}
        onEditStep={vi.fn()}
      />,
    );

    await expandir(user);

    expect(screen.getByText("B2B")).toBeInTheDocument();
    expect(screen.getByText("Clientes do varejo")).toBeInTheDocument();
    expect(screen.getByText("compram no fim de semana")).toBeInTheDocument();
    expect(screen.getByText("8")).toBeInTheDocument();
  });

  it("a etapa ativa não mostra resumo (é onde o usuário está)", () => {
    render(
      <PersonasCreationSidebar
        currentStep="briefing"
        completed={new Set()}
        briefing={BRIEFING}
        attributesCount={4}
        onEditStep={vi.fn()}
      />,
    );

    expect(screen.queryByText("Clientes do varejo")).not.toBeInTheDocument();
    expect(screen.queryByText(/atributos definidos/)).not.toBeInTheDocument();
  });

  it("campos ausentes do briefing simplesmente não aparecem", async () => {
    const user = userEvent.setup();
    render(
      <PersonasCreationSidebar
        currentStep="attributes"
        completed={new Set(["briefing"] as const)}
        briefing={{ name: "Só o nome" }}
        onEditStep={vi.fn()}
      />,
    );

    await expandir(user);

    expect(screen.getByText("Só o nome")).toBeInTheDocument();
    expect(screen.queryByText("Audiência")).not.toBeInTheDocument();
    expect(screen.queryByText("Participantes")).not.toBeInTheDocument();
  });

  it("a contagem de atributos concorda em número", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <PersonasCreationSidebar
        currentStep="briefing"
        completed={new Set(["briefing", "attributes"] as const)}
        attributesCount={1}
        onEditStep={vi.fn()}
      />,
    );
    // Só a etapa concluída (Atributos) tem resumo — logo, só ela tem gatilho.
    await expandir(user);
    expect(screen.getByText("1 atributo definido")).toBeInTheDocument();

    rerender(
      <PersonasCreationSidebar
        currentStep="briefing"
        completed={new Set(["briefing", "attributes"] as const)}
        attributesCount={3}
        onEditStep={vi.fn()}
      />,
    );
    expect(screen.getByText("3 atributos definidos")).toBeInTheDocument();
  });

  it("editar uma etapa concluída pede a volta ao pai", async () => {
    const user = userEvent.setup();
    const onEditStep = vi.fn();
    render(
      <PersonasCreationSidebar
        currentStep="attributes"
        completed={new Set(["briefing"] as const)}
        briefing={BRIEFING}
        onEditStep={onEditStep}
      />,
    );

    await user.click(screen.getByRole("button", { name: /Briefing/ }));

    expect(onEditStep).toHaveBeenCalledWith("briefing");
  });
});
