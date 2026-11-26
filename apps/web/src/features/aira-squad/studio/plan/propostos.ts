import type { StudioRecipe, StudioSquad } from "../lib/studio-types";

/**
 * O selo "proposto": os ids das peças que a proposta escreveu e ninguém tocou
 * ainda. Sinal de tela, não de manifesto; o registro que fica é o `rationale`
 * (P19: o que a pessoa decidiu e o que o assistente propôs ficam separados).
 */
export const ID_ENTREGAVEL = "entregavel";
export const idDoAssento = (roleId: string) => `assento:${roleId}`;
export const idDaFase = (phaseId: string) => `fase:${phaseId}`;

interface Par {
  squad: StudioSquad;
  recipe: StudioRecipe;
}

/**
 * As peças que mudaram entre dois pares: é o que tira o selo. Assento muda
 * quando o conjunto de quem senta nele muda; fase, quando o `spec` é outro
 * objeto (toda edição de fase cria um) ou ela some; entregável, quando a
 * escolha declarada muda.
 */
export function pecasTocadas(antes: Par, depois: Par): Set<string> {
  const out = new Set<string>();

  const ocupantes = (s: StudioSquad, roleId: string) =>
    s.members
      .filter((m) => m.role === roleId)
      .map((m) => m.agentSlug)
      .sort()
      .join(",");
  const roles = new Set([...antes.squad.members, ...depois.squad.members].map((m) => m.role));
  for (const roleId of roles) {
    if (ocupantes(antes.squad, roleId) !== ocupantes(depois.squad, roleId)) {
      out.add(idDoAssento(roleId));
    }
  }

  const fasesAntes = new Map(antes.recipe.phases.map((p) => [p.phaseId, p.spec]));
  for (const p of depois.recipe.phases) {
    if (fasesAntes.get(p.phaseId) !== p.spec) out.add(idDaFase(p.phaseId));
  }
  for (const id of fasesAntes.keys()) {
    if (!depois.recipe.phases.some((p) => p.phaseId === id)) out.add(idDaFase(id));
  }

  const escolha = (s: StudioSquad) => (s.deliverableModules ?? []).join(",");
  if (escolha(antes.squad) !== escolha(depois.squad)) out.add(ID_ENTREGAVEL);

  return out;
}
