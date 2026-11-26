import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PersonaListItem } from "./PersonaListItem";
import type { PersonaGroup } from "@/features/synthetic-users/types";

const cluster: PersonaGroup = {
  id: "g1",
  label: "Donos de veículos",
  description: "",
  persona_ids: [],
  sample_count: 4,
  generated_at: "2026-04-23T10:00:00.000Z",
  created_at: "2026-04-23T10:00:00.000Z",
  attributes: [],
};

describe("PersonaListItem — view-only variant", () => {
  it("renders only the Ver button when onDelete is omitted", () => {
    render(
      <PersonaListItem
        cluster={cluster}
        isSelected={false}
        onToggleSelection={vi.fn()}
        onView={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Ver personas" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apagar" })).not.toBeInTheDocument();
  });

  it("renders Ver and Apagar actions when handlers are provided", () => {
    render(
      <PersonaListItem
        cluster={cluster}
        isSelected={false}
        onToggleSelection={vi.fn()}
        onView={vi.fn()}
        onDelete={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(screen.getByRole("button", { name: "Ver personas" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apagar" })).toBeInTheDocument();
  });
});

// A seleção só leva grupos à pesquisa: sem a tool de pesquisa do usuário, o
// checkbox some e o clique na linha abre o grupo em vez de selecionar.
describe("PersonaListItem — selectable", () => {
  it("por padrão mostra o checkbox e o clique na linha seleciona", () => {
    const onToggleSelection = vi.fn();
    const onView = vi.fn();
    render(
      <PersonaListItem cluster={cluster} isSelected={false} onToggleSelection={onToggleSelection} onView={onView} />,
    );

    expect(screen.getByRole("checkbox")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Donos de veículos"));
    expect(onToggleSelection).toHaveBeenCalledWith("g1");
    expect(onView).not.toHaveBeenCalled();
  });

  it("selectable=false oculta o checkbox e o clique na linha abre o grupo", () => {
    const onToggleSelection = vi.fn();
    const onView = vi.fn();
    render(
      <PersonaListItem
        cluster={cluster}
        isSelected={false}
        onToggleSelection={onToggleSelection}
        onView={onView}
        selectable={false}
      />,
    );

    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Donos de veículos"));
    expect(onView).toHaveBeenCalledWith(cluster);
    expect(onToggleSelection).not.toHaveBeenCalled();
  });
});

describe("PersonaListItem — tag do grupo", () => {
  it("o ícone de tag aparece com quem grava e troca sem marcar a linha", async () => {
    const onChangeTags = vi.fn();
    const onToggleSelection = vi.fn();
    render(
      <PersonaListItem
        cluster={{ ...cluster, tags: ["Vibra"] }}
        isSelected={false}
        onToggleSelection={onToggleSelection}
        onView={vi.fn()}
        onChangeTags={onChangeTags}
        knownTags={["Ipiranga"]}
      />,
    );

    fireEvent.pointerDown(screen.getByRole("button", { name: "Trocar tag" }), { button: 0, ctrlKey: false });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Ipiranga" }));

    expect(onChangeTags).toHaveBeenCalledWith(expect.objectContaining({ id: "g1" }), ["Ipiranga"]);
    expect(onToggleSelection).not.toHaveBeenCalled();
  });

  it("sem quem grave, o ícone não aparece", () => {
    render(
      <PersonaListItem cluster={cluster} isSelected={false} onToggleSelection={vi.fn()} onView={vi.fn()} />,
    );
    expect(screen.queryByRole("button", { name: /tag/ })).not.toBeInTheDocument();
  });
});
