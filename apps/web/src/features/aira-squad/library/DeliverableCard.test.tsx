import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DeliverableCard } from "./LibrarySessions";
import type { Expert, ExpertSquad, HubDelivery } from "../types";

/* Mocks mínimos: uma entrega resolvível para 1 expert (com 1 skill) + 1 squad. */
const delivery: HubDelivery = {
  id: "d1",
  name: "Plano de validação",
  expertId: "ex1",
  skillId: "sk1",
  squadId: "sq1",
  date: "2026-06-25",
  artifacts: ["Plano.md"],
};

const experts: Expert[] = [
  {
    id: "ex1",
    name: "Estrategista de produto",
    role: "Estrategista",
    description: "—",
    traits: [],
    sexo: "Feminino",
    idade: 34,
    tone: "violet",
    skills: [
      {
        id: "sk1",
        name: "Validação de hipótese",
        description: "Estrutura um teste falsificável da hipótese central.",
        icon: "validation",
        files: [],
        folders: [],
      },
    ],
  },
];

const squads: ExpertSquad[] = [
  {
    id: "sq1",
    name: "Inovação",
    mission: "—",
    leadId: "ex1",
    leadTitle: "Lead",
    members: [{ expertId: "ex1", skillIds: ["sk1"] }],
    keywords: [],
  },
];

function renderCard(overrides: Partial<Parameters<typeof DeliverableCard>[0]> = {}) {
  const props = {
    delivery,
    squads,
    experts,
    onOpen: vi.fn(),
    onPreview: vi.fn(),
    onArchive: vi.fn(),
    onDelete: vi.fn(),
    ...overrides,
  };
  render(<DeliverableCard {...props} />);
  return props;
}

describe("DeliverableCard", () => {
  it("renderiza o nome do entregável", () => {
    renderCard();
    expect(screen.getByText("Plano de validação")).toBeInTheDocument();
  });

  it("mostra o badge com o nome da squad acionada", () => {
    renderCard();
    expect(screen.getByText("Inovação")).toBeInTheDocument();
  });

  it("expõe o gatilho de mais opções (⋮)", () => {
    renderCard();
    expect(screen.getByRole("button", { name: "Mais opções" })).toBeInTheDocument();
  });

  it("chama onOpen ao clicar no card", () => {
    const { onOpen } = renderCard();
    fireEvent.click(screen.getByText("Plano de validação"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("mostra a descrição do modelo de entregável como subtítulo", () => {
    renderCard();
    expect(
      screen.getByText("Estrutura um teste falsificável da hipótese central."),
    ).toBeInTheDocument();
  });

  it("sem modelo resolvível, o card renderiza só o nome", () => {
    renderCard({ experts: [] });
    expect(screen.getByText("Plano de validação")).toBeInTheDocument();
    expect(
      screen.queryByText("Estrutura um teste falsificável da hipótese central."),
    ).not.toBeInTheDocument();
  });
});
