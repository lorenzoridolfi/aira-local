import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { DimensionChart } from "../DimensionChart";
import type { AttributeChip } from "@/features/review/types";

function chip(partial: Partial<AttributeChip>): AttributeChip {
  return {
    id: "x",
    label: "Atributo X",
    value: "",
    type: "list",
    category: "contextual",
    source: "schema",
    ...partial,
  };
}

describe("DimensionChart", () => {
  it("renderiza freetext como card com texto", () => {
    const c = chip({ type: "freetext", value: "Alto — redes sociais, podcasts" });
    const { getByText } = render(<DimensionChart chip={c} />);
    expect(getByText("Atributo X")).toBeTruthy();
    expect(getByText(/Alto/)).toBeTruthy();
  });

  it("renderiza list simples sem throw", () => {
    const c = chip({ type: "list", value: "Maximizador, Satisfeito" });
    expect(() => render(<DimensionChart chip={c} />)).not.toThrow();
  });

  it("renderiza list com percentuais sem throw", () => {
    const c = chip({ type: "list", value: "Sim (55%), Não (45%)" });
    expect(() => render(<DimensionChart chip={c} />)).not.toThrow();
  });

  it("renderiza range sem throw", () => {
    const c = chip({ type: "range", value: "22–55 anos" });
    expect(() => render(<DimensionChart chip={c} />)).not.toThrow();
  });

  it("renderiza boolean sem throw", () => {
    const c = chip({ type: "boolean", value: "true" });
    expect(() => render(<DimensionChart chip={c} />)).not.toThrow();
  });

  it("degrada range malformado para card", () => {
    const c = chip({ type: "range", value: "em torno de 30" });
    const { getByText } = render(<DimensionChart chip={c} />);
    expect(getByText("em torno de 30")).toBeTruthy();
  });

  it("renderiza list com counts como tag-badges", () => {
    const c = chip({ type: "list", value: "Arquiteta (3), Advogado (2)" });
    const { getByText } = render(<DimensionChart chip={c} />);
    expect(getByText("Arquiteta")).toBeTruthy();
    expect(getByText("Advogado")).toBeTruthy();
    expect(getByText("3")).toBeTruthy();
    expect(getByText("2")).toBeTruthy();
  });

  it("renderiza list+% ordinal como ordinal-bar sem throw", () => {
    const c = chip({ type: "list", value: "Alto (65%), Médio (30%), Baixo (5%)" });
    expect(() => render(<DimensionChart chip={c} />)).not.toThrow();
  });
});
