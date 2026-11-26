import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExpertFormDialog } from "./ExpertFormDialog";
import type { Expert } from "../types";

const expert = {
  id: "e1",
  name: "Expert Um",
  role: "Pesquisa de mercado",
  description: "Descrição",
  traits: ["curioso", "cético"],
  skills: [],
} as unknown as Expert;

function renderDialog(onSave = vi.fn()) {
  render(
    <ExpertFormDialog
      open
      onOpenChange={() => {}}
      expert={expert}
      squads={[]}
      onSave={onSave}
    />,
  );
  return onSave;
}

describe("ExpertFormDialog — campos do formulário", () => {
  it("o campo do papel se chama 'Papel'", () => {
    renderDialog();
    expect(screen.getByLabelText("Papel")).toBeInTheDocument();
  });

  /* O vínculo com a base de conhecimento VOLTOU (spec `biblioteca-ui-do-febraban`,
     R-06): a seção Conhecimento foi reinstalada e sem este campo o "Usado por"
     dos documentos nunca sairia de vazio. Já o arquétipo segue fora — ele saiu
     na mesma troca pelo web-mock (30/07) e não faz parte desta feature. */
  it("oferece o vínculo com a base de conhecimento, mas não o arquétipo", () => {
    renderDialog();
    expect(screen.queryByText("Arquétipo")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Vincular da biblioteca" }),
    ).toBeInTheDocument();
  });
});

describe("ExpertFormDialog — payload do onSave", () => {
  it("emite os seis campos do form (com knowledgeIds), sem archetype", async () => {
    const user = userEvent.setup();
    const onSave = renderDialog();

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const values = onSave.mock.calls[0][0];
    expect(Object.keys(values).sort()).toEqual([
      "description",
      "knowledgeIds",
      "name",
      "role",
      "squadIds",
      "traits",
    ]);
    expect(values).toMatchObject({
      name: "Expert Um",
      role: "Pesquisa de mercado",
      description: "Descrição",
      traits: ["curioso", "cético"],
      squadIds: [],
    });
  });
});
