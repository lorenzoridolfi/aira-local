import { describe, it, expect } from "vitest";
import { resolveChartKind } from "../resolve-chart-kind";
import type { AttributeChip } from "@/features/review/types";

function chip(partial: Partial<AttributeChip>): AttributeChip {
  return {
    id: "x",
    label: "x",
    value: "",
    type: "list",
    category: "demographic",
    source: "schema",
    ...partial,
  };
}

describe("resolveChartKind", () => {
  it("freetext => card", () => {
    expect(resolveChartKind(chip({ type: "freetext", value: "qualquer texto" }))).toBe("card");
  });
  it("range => range-bar", () => {
    expect(resolveChartKind(chip({ type: "range", value: "22–55 anos" }))).toBe("range-bar");
  });
  it("list com % => percent-bar", () => {
    expect(resolveChartKind(chip({ type: "list", value: "Sim (55%), Não (45%)" }))).toBe("percent-bar");
  });
  it("list sem % => plain-list-bar", () => {
    expect(resolveChartKind(chip({ type: "list", value: "Maximizador, Satisfeito" }))).toBe("plain-list-bar");
  });
  it("boolean => bool-donut", () => {
    expect(resolveChartKind(chip({ type: "boolean", value: "true" }))).toBe("bool-donut");
  });
  it("value vazio em list => plain-list-bar (renderer trata empty)", () => {
    expect(resolveChartKind(chip({ type: "list", value: "" }))).toBe("plain-list-bar");
  });
  it("list com counts inteiros => tag-badges", () => {
    expect(resolveChartKind(chip({ type: "list", value: "Arquiteta (3), Advogado (2)" }))).toBe("tag-badges");
  });
  it("list+% com labels ordinais => ordinal-bar", () => {
    expect(resolveChartKind(chip({ type: "list", value: "Alto (65%), Médio (30%), Baixo (5%)" }))).toBe("ordinal-bar");
  });
  it("list+% com labels nao-ordinais => percent-bar", () => {
    expect(resolveChartKind(chip({ type: "list", value: "Maximizador (62%), Satisfeito (38%)" }))).toBe("percent-bar");
  });
});
