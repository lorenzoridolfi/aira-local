import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { StudioSquad } from "../lib/studio-types";
import { SeletorDeSquadDaEstrutura, type SquadDaEstrutura } from "./SeletorDeSquadDaEstrutura";

const CRISE = "library/visual-artifacts/readout-crisis-committee.html";
const MURAL = "library/visual-artifacts/readout-ideation-workshop.html";

const squad = (slug: string, name: string, template: string | null): SquadDaEstrutura => ({
  squad: { slug, name } as StudioSquad,
  template,
});

const SQUADS = [
  squad("comite-a", "Comitê A", CRISE),
  squad("sprint", "Sprint de conceito", MURAL),
  squad("comite-b", "Comitê B", CRISE),
];

describe("SeletorDeSquadDaEstrutura", () => {
  it("com squad aberto, diz o nome dele", () => {
    render(<SeletorDeSquadDaEstrutura squads={SQUADS} squadAberto="sprint" estruturaAberta={CRISE} onTrocar={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Squad da estrutura: Sprint de conceito" })).toBeInTheDocument();
  });

  it("sem squad, diz o primeiro que usa a estrutura aberta, e quem a usa vem primeiro no menu", async () => {
    const user = userEvent.setup();
    render(<SeletorDeSquadDaEstrutura squads={SQUADS} squadAberto={null} estruturaAberta={CRISE} onTrocar={vi.fn()} />);
    await user.click(screen.getByRole("button", { name: "Squad da estrutura: Comitê A" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Comitê A",
      "Comitê B",
      "Sprint de conceito",
    ]);
    expect(within(menu).getByRole("menuitem", { name: "Comitê A" })).toHaveAttribute("aria-current", "page");
  });

  it("sem squad e sem estrutura aberta, convida a escolher", () => {
    render(<SeletorDeSquadDaEstrutura squads={SQUADS} squadAberto={null} estruturaAberta={null} onTrocar={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Escolher squad" })).toBeInTheDocument();
  });

  it("escolher um squad pede a troca pelo slug", async () => {
    const user = userEvent.setup();
    const onTrocar = vi.fn();
    render(<SeletorDeSquadDaEstrutura squads={SQUADS} squadAberto="sprint" estruturaAberta={MURAL} onTrocar={onTrocar} />);
    await user.click(screen.getByRole("button", { name: "Squad da estrutura: Sprint de conceito" }));
    await user.click(screen.getByRole("menuitem", { name: "Comitê B" }));
    expect(onTrocar).toHaveBeenCalledWith("comite-b");
  });
});
