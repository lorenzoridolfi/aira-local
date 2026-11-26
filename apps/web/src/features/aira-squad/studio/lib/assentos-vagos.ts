import type { StudioRecipe, StudioSquad } from "./studio-types";

/**
 * Sem agente, sem assento (usuário, 26/10): um papel que ninguém ocupa não
 * existe — nem na mesa, nem nas fases, nem no banco. Vale para todo caminho que
 * pode deixar um assento vazio: a proposta do motor que traz um papel sem
 * agente, remover o último agente de um assento, escolher um processo e o
 * squad que já veio vazio do banco.
 */

/** O processo sem os papéis de `fora`, e as fases sem falar com eles
    (participação, tarefa do assento, lente). Senão a fase falaria com
    ninguém e a validação acusaria lente para assento inexistente. */
export function semPapeis(recipe: StudioRecipe, fora: ReadonlySet<string>): StudioRecipe {
  if (fora.size === 0) return recipe;
  const fica = (id: unknown) => !(typeof id === "string" && fora.has(id));
  return {
    ...recipe,
    roles: recipe.roles.filter((r) => fica(r.roleId)),
    phases: recipe.phases.map((fase) => {
      const { spec } = fase;
      const inject = spec.inject;
      return {
        ...fase,
        spec: {
          ...spec,
          participants: spec.participants.filter(fica),
          tasks: Object.fromEntries(Object.entries(spec.tasks ?? {}).filter(([k]) => fica(k))),
          inject:
            inject && Array.isArray(inject.lens)
              ? { ...inject, lens: inject.lens.filter(fica) }
              : inject,
        },
      };
    }),
  };
}

/** O processo só com os papéis que têm agente no squad. Devolve o MESMO objeto
    quando não há assento vago, para não virar escrita no rascunho. */
export function semAssentosVagos(squad: StudioSquad, recipe: StudioRecipe): StudioRecipe {
  const ocupados = new Set(squad.members.map((m) => m.role));
  return semPapeis(
    recipe,
    new Set(recipe.roles.map((r) => r.roleId).filter((id) => !ocupados.has(id))),
  );
}

/** Os papéis que tinham agente antes e ficaram sem nenhum: é o que remover o
    último agente de um assento deixa para trás. Papel que já nasceu vazio não
    entra — é o assento novo, que ganha o agente na escrita seguinte. */
export function papeisQueEsvaziaram(antes: StudioSquad, depois: StudioSquad): Set<string> {
  const ficaram = new Set(depois.members.map((m) => m.role));
  return new Set(antes.members.map((m) => m.role).filter((id) => !ficaram.has(id)));
}
