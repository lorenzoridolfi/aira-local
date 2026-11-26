import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SquadFormDialog } from "./SquadFormDialog";
import type { Expert, ExpertSquad } from "../types";

const expert = {
  id: "e1",
  name: "Expert Um",
  role: "Papel",
  description: "",
  traits: [],
  skills: [],
} as unknown as Expert;

const squad = {
  id: "s1",
  name: "Squad X",
  mission: "Missão",
  leadId: "e1",
  leadTitle: "Lead",
  members: [{ expertId: "e1", skillIds: [] }],
  keywords: [],
} as unknown as ExpertSquad;

function renderDialog(onSave = vi.fn()) {
  render(
    <SquadFormDialog
      open
      onOpenChange={() => {}}
      squad={squad}
      experts={[expert]}
      onSave={onSave}
    />,
  );
  return onSave;
}

describe("SquadFormDialog — campos do formulário", () => {
  /* Ver a nota gêmea em AgentFormDialog.test.tsx: o vínculo voltou junto com a
     seção Conhecimento (spec `biblioteca-ui-do-febraban`, R-06). */
  it("oferece o vínculo com a base de conhecimento", () => {
    renderDialog();
    expect(
      screen.getByRole("button", { name: "Vincular da biblioteca" }),
    ).toBeInTheDocument();
  });
});

describe("SquadFormDialog — payload do onSave", () => {
  it("emite os seis campos do form, com knowledgeIds", async () => {
    const user = userEvent.setup();
    const onSave = renderDialog();

    await user.click(screen.getByRole("button", { name: "Salvar alterações" }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const values = onSave.mock.calls[0][0];
    expect(Object.keys(values).sort()).toEqual([
      "knowledgeIds",
      "leadId",
      "leadTitle",
      "members",
      "mission",
      "name",
    ]);
    expect(values).toMatchObject({
      name: "Squad X",
      mission: "Missão",
      leadId: "e1",
      leadTitle: "Lead",
    });
  });
});
