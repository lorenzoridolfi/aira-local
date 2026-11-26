/**
 * O ELENCO como transformação pura: escalar alguém num assento novo.
 *
 * Mora fora dos componentes desde 2026-09-04, quando o card da fase ganhou o
 * botão "Adicionar assento" e passou a fazer o mesmo que a mesa faz — com um
 * passo a mais (o assento também entra na fase). Duas telas escrevendo o mesmo
 * dado precisam da mesma regra, e a regra tem casos de borda (id livre, ordinal
 * do assento, ordinal do membro) que ninguém quer reescrever de memória.
 *
 * O assento mora na RECEITA e quem senta nele mora no MANIFESTO — por isso a
 * escrita é em dois objetos, e não num só.
 */

import { slugify } from "@/lib/slugify";
import { semBuscaDe } from "./sections/busca-na-web";
import type {
  StudioAgent,
  StudioRecipe,
  StudioRecipeRole,
  StudioSquad,
} from "../lib/studio-types";

/**
 * Assento livre a partir do slug do agente: `slug`, `slug-2`, `slug-3`… O id é
 * endereço interno (as fases citam o assento por ele) e não vai à tela — só
 * precisa ser único e legível em export.
 */
export function assentoLivre(slug: string, roles: StudioRecipeRole[]): string {
  const base = slugify(slug) || "assento";
  const usados = new Set(roles.map((r) => r.roleId));
  if (!usados.has(base)) return base;
  let n = 2;
  while (usados.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** O assento que nasce para receber `agente` — sem `hint` e sem limites: o que
    o autor quiser dizer sobre ele se escreve depois, no painel. */
export function assentoNovo(agente: StudioAgent, roles: StudioRecipeRole[]): StudioRecipeRole {
  return {
    roleId: assentoLivre(agente.slug, roles),
    archetype: agente.archetype,
    hint: "",
    minCount: null,
    maxCount: null,
    ordinal: Math.max(-1, ...roles.map((r) => r.ordinal)) + 1,
  };
}

/**
 * Senta o agente num assento que já existe — no FIM da mesa.
 *
 * O ordinal é `max + 1`, e não `members.length`, pela mesma razão de
 * `assentoNovo` logo acima: `length` colide assim que alguém sai do meio da
 * lista (três membros com ordinais 0,1,2; sai o 1; o próximo nasceria com 2, que
 * já existe). Dois membros com o mesmo ordinal deixam a ordem indefinida — e
 * ordem, aqui, é a do arquivo: "`ordinal` é posição, não conteúdo"
 * (`paresDosMembros`).
 */
export function comMembro(squad: StudioSquad, roleId: string, agentSlug: string): StudioSquad {
  return {
    ...squad,
    members: [
      ...squad.members,
      {
        role: roleId,
        agentSlug,
        dossierSlug: null,
        ordinal: Math.max(-1, ...squad.members.map((m) => m.ordinal)) + 1,
      },
    ],
  };
}

/** O assento novo dentro da receita — o par de `comMembro`. */
export function comAssento(recipe: StudioRecipe, role: StudioRecipeRole): StudioRecipe {
  return { ...recipe, roles: [...recipe.roles, role] };
}

/**
 * Tira o assento do processo, e das fases tudo o que o endereçava: o `roleId` (a
 * forma antiga) e o slug de quem sentava nele (a nova, `seatAddress`), em
 * `participants`, `tasks` e na busca na web.
 *
 * É o que o Remover da mesa faz quando tira o último agente de um assento
 * (Daily de 22/10): até então o assento ficava, como uma linha "Assento vago"
 * que parecia obrigatória, e um squad de três pessoas a partir de um processo de
 * sete carregava quatro linhas em branco. Endereço órfão nas fases não roda, como
 * a tarefa órfã (`toggleSeatRow`).
 */
export function semAssento(
  recipe: StudioRecipe,
  roleId: string,
  agentSlug: string | null,
): StudioRecipe {
  const enderecos = agentSlug ? [roleId, agentSlug] : [roleId];
  return {
    ...recipe,
    roles: recipe.roles.filter((r) => r.roleId !== roleId),
    phases: recipe.phases.map((fase) => {
      const { spec } = fase;
      const tasks = { ...spec.tasks };
      for (const e of enderecos) delete tasks[e];
      const citava = enderecos.some((e) => spec.participants.includes(e) || e in (spec.tasks ?? {}));
      const limpo = citava
        ? { ...spec, participants: spec.participants.filter((p) => !enderecos.includes(p)), tasks }
        : spec;
      const final = enderecos.reduce(semBuscaDe, limpo);
      // A fase que não citava o assento continua o MESMO objeto.
      return final === spec ? fase : { ...fase, spec: final };
    }),
  };
}
