import { termos } from "../create/create-squad-ranking";
import type { StudioRecipe, StudioSquad } from "../lib/studio-types";

/**
 * Os processos do acervo ordenados pela proximidade com a decisão do squad.
 *
 * Irmão do `rankSquads` de /new, e pela mesma razão simples: com uma dúzia de
 * processos, o que a pessoa precisa é que o parecido suba. Até 2026-09-08 a
 * lista do processo em branco vinha em ordem alfabética, e o primeiro era
 * quem começasse com "c". O nome do processo vale 2; nome de fase e descrição
 * dos squads que o usam valem 1. Empate: quem mais squads rodam, depois o nome.
 */
export interface RankedRecipe {
  recipe: StudioRecipe;
  /** 0 = nenhuma palavra em comum. */
  score: number;
  usedBy: number;
}

export function rankRecipes(
  recipes: readonly StudioRecipe[],
  squads: readonly StudioSquad[],
  pergunta: string,
): RankedRecipe[] {
  const alvo = new Set(termos(pergunta));
  const nome = (r: StudioRecipe) => r.name || r.slug;
  return recipes
    .map((recipe) => {
      const usuarios = squads.filter((s) => s.recipeSlug === recipe.slug);
      const doNome = new Set(termos(nome(recipe)));
      const dasFases = new Set(recipe.phases.flatMap((p) => termos(p.spec.name)));
      const dosSquads = new Set(usuarios.flatMap((s) => termos(s.description)));
      let score = 0;
      for (const t of alvo) {
        if (doNome.has(t)) score += 2;
        else if (dasFases.has(t) || dosSquads.has(t)) score += 1;
      }
      return { recipe, score, usedBy: usuarios.length };
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.usedBy - a.usedBy ||
        nome(a.recipe).localeCompare(nome(b.recipe), "pt-BR"),
    );
}
