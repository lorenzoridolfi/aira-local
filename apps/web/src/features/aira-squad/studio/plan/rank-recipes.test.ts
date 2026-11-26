import { describe, it, expect } from "vitest";
import { rankRecipes } from "./rank-recipes";
import type { StudioRecipe, StudioSquad } from "../lib/studio-types";

const receita = (slug: string, name: string, fases: string[]): StudioRecipe => ({
  slug,
  name,
  backbone: "",
  readoutTemplate: null,
  roles: [],
  phases: fases.map((n, i) => ({
    phaseId: `${slug}-${i}`,
    ordinal: i,
    spec: { name: n } as StudioRecipe["phases"][number]["spec"],
  })),
});
const squad = (slug: string, recipeSlug: string, description: string) =>
  ({ slug, recipeSlug, description, name: slug }) as StudioSquad;

describe("rankRecipes", () => {
  const recipes = [
    receita("crisis-committee", "Comitê de crise", ["Leitura", "Deliberação", "Síntese"]),
    receita("decision-council", "Conselho de decisão", ["Critérios", "Matriz"]),
    receita("ideation", "Oficina de ideação", ["Divergir"]),
  ];
  const squads = [
    squad("a", "crisis-committee", "resposta a incidente regulatório"),
    squad("b", "crisis-committee", "crise de reputação"),
  ];

  it("sobe quem casa com nome do processo, nome de fase ou descrição de quem o usa", () => {
    const r = rankRecipes(recipes, squads, "decidir a matriz de critérios");
    expect(r[0].recipe.slug).toBe("decision-council");
    expect(r[0].score).toBeGreaterThan(0);
  });

  it("sem pergunta, todos pontuam zero e o mais usado vem primeiro", () => {
    const r = rankRecipes(recipes, squads, "");
    expect(r[0].recipe.slug).toBe("crisis-committee");
    expect(r[0].usedBy).toBe(2);
    expect(r.every((x) => x.score === 0)).toBe(true);
  });

  it("a descrição de quem usa o processo também conta", () => {
    const r = rankRecipes(recipes, squads, "incidente regulatório");
    expect(r[0].recipe.slug).toBe("crisis-committee");
  });

  it("o nome do processo pesa mais que a fase", () => {
    const comFase = receita("outro", "Outro", ["Crise"]);
    const r = rankRecipes([...recipes, comFase], squads, "crise");
    expect(r[0].recipe.slug).toBe("crisis-committee");
  });
});
