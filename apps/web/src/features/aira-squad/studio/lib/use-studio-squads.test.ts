/**
 * filterStudioSquads — as combinações de filtro da estante, como função pura.
 * A composição é E entre os eixos que sobraram: situação E busca.
 *
 * Situação deixou de ser conjunto em 2026-09-08: virou a aba do cabeçalho, e
 * aba é exclusiva. `null` = "Todas". Receita saiu inteira em 2026-09-09, junto
 * com o dropdown "Processo" que era a única porta dela.
 */

import { describe, it, expect } from "vitest";

import { EMPTY_SHELF_FILTERS, filterStudioSquads, type ShelfFilters } from "./use-studio-squads";
import type { StudioSquad } from "./studio-types";

function squad(parcial: Partial<StudioSquad> & Pick<StudioSquad, "slug">): StudioSquad {
  return {
    name: parcial.slug,
    recipeSlug: "receita-a",
    description: "",
    language: "pt-BR",
    orchestratorTitle: "Orquestrador",
    lifecycle: "published",
    origin: "git",
    synthesizerAgent: null,
    qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
    context: "",
    posture: [],
    rationale: {},
    members: [],
    ...parcial,
  };
}

const SQUADS: StudioSquad[] = [
  squad({ slug: "a", name: "Comitê de oportunidades", description: "prioriza oportunidades" }),
  squad({ slug: "b", name: "Comitê de crise", lifecycle: "draft", recipeSlug: "receita-b" }),
  squad({ slug: "c", name: "Simulação de impactos", origin: "panel", lifecycle: "draft" }),
];

function filtros(parcial: Partial<ShelfFilters>): ShelfFilters {
  return { ...EMPTY_SHELF_FILTERS, ...parcial };
}

describe("filterStudioSquads", () => {
  it("sem filtro devolve todos", () => {
    expect(filterStudioSquads(SQUADS, EMPTY_SHELF_FILTERS)).toHaveLength(3);
  });

  it("busca cobre nome E descrição, sem caso", () => {
    expect(filterStudioSquads(SQUADS, filtros({ query: "CRISE" }))).toEqual([SQUADS[1]]);
    expect(filterStudioSquads(SQUADS, filtros({ query: "prioriza" }))).toEqual([SQUADS[0]]);
  });

  it("situação recorta por lifecycle; null é a aba Todas", () => {
    expect(filterStudioSquads(SQUADS, filtros({ lifecycle: "draft" }))).toHaveLength(2);
    expect(filterStudioSquads(SQUADS, filtros({ lifecycle: "published" }))).toEqual([SQUADS[0]]);
    expect(filterStudioSquads(SQUADS, filtros({ lifecycle: null }))).toHaveLength(3);
  });

  it("eixos compõem por E: o rascunho que casa a busca exclui o outro rascunho", () => {
    const resultado = filterStudioSquads(
      SQUADS,
      filtros({ lifecycle: "draft", query: "crise" }),
    );
    expect(resultado).toEqual([SQUADS[1]]);
  });
});
