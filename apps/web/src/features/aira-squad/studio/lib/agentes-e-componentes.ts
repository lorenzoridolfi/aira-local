import { termos } from "../create/create-squad-ranking";
import {
  modulosDisponiveis,
  modulosEscolhidos,
  type ModulosCorpus,
  type StudioModulo,
} from "./modulos";
import type { StudioAgent, StudioRecipeRole, StudioSquad } from "./studio-types";

/**
 * O que um agente vale para ESTA mesa — as três perguntas que o seletor de
 * agente, o Trocar e a proposta fazem sobre o mesmo dado, respondidas uma vez.
 *
 * Até 23/09 o "Escalar agente" e o "Trocar agente" listavam o acervo inteiro
 * sem dizer o que cada um traz, e a única conta de afinidade morava dentro do
 * stub da proposta (`plan/propose.ts`). O usuário perguntou "ao mudar um agente,
 * como garanto que o entregável não quebra?": a resposta é a chain de herança
 * de `modulos.ts` (método gera → agente traz → squad mostra) lida do ponto de
 * vista de UM agente, e é isto que mora aqui.
 *
 * Vocabulário: em string visível a peça é **componente**; aqui e no corpus é
 * módulo.
 */

/** Quantas palavras do alvo aparecem nos campos (cada palavra conta uma vez).
    É a régua de `rankSquads` e `rankRecipes`: palavras em comum, e nada que
    finja ser mais que isso. */
export function pontuar(alvo: ReadonlySet<string>, campos: readonly string[]): number {
  const vistos = new Set<string>();
  for (const campo of campos) {
    for (const t of termos(campo)) if (alvo.has(t)) vistos.add(t);
  }
  return vistos.size;
}

/** Afinidade de um agente com um assento: o arquétipo e o foco do assento
    contra o arquétipo, o nome e a descrição do agente. Zero = nada em comum. */
export function afinidadeComAssento(role: StudioRecipeRole, agente: StudioAgent): number {
  const doAssento = new Set(termos(`${role.archetype} ${role.hint}`));
  return pontuar(doAssento, [agente.archetype, agente.name, agente.description]);
}

/** Os módulos, entre os que o squad MOSTRA, que este agente traz pelo
    repertório — na ordem em que o entregável os mostra. */
export function componentesQueTraz(
  agente: StudioAgent,
  mostrados: readonly string[],
  corpus: ModulosCorpus,
): StudioModulo[] {
  const doAgente = new Set(
    agente.methodBindings.flatMap((b) => corpus.gera[b.methodSlug] ?? []),
  );
  return mostrados
    .filter((slug) => doAgente.has(slug))
    .map((slug) => corpus.modulos[slug])
    .filter((m): m is StudioModulo => Boolean(m));
}

/** Os módulos que o squad mostra hoje: a escolha declarada ou, sem ela, a
    lista do template. É a mesma conta da revisão (`studio-validate.ts`).
    `template` é o de `templateDoSquad(squad, recipe)`: quem chama resolve,
    porque a mesa recebe o processo em pedaços (assentos, fases), nunca inteiro. */
export function componentesMostrados(
  squad: StudioSquad,
  template: string | null,
  corpus: ModulosCorpus,
): string[] {
  return modulosEscolhidos(squad, template, corpus).slugs;
}

/** Os módulos que ficam SEM NINGUÉM se `agentSlug` sair da mesa: entre os que
    o squad mostra, os que só ele traz. É o que o Trocar avisa antes de
    confirmar. */
export function componentesQueSoEleTraz(
  squad: StudioSquad,
  template: string | null,
  agents: readonly StudioAgent[],
  corpus: ModulosCorpus,
  agentSlug: string,
): StudioModulo[] {
  const mostrados = new Set(componentesMostrados(squad, template, corpus));
  return modulosDisponiveis(squad, template, agents, corpus)
    .filter(
      (d) =>
        mostrados.has(d.modulo.slug) &&
        d.trazidoPor.length === 1 &&
        d.trazidoPor[0].agentSlug === agentSlug,
    )
    .map((d) => d.modulo);
}

/** Nomes numa frase: "A", "A e B", "A, B e C". É o que a linha do seletor e o
    aviso do Trocar escrevem depois de "Traz" e "Sem fulano,". */
export function listarNomes(nomes: readonly string[]): string {
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/**
 * A ordem do seletor de agente. Quem repõe o que se perde vem primeiro; entre
 * os demais, a afinidade com o assento; empate pelo nome. Ninguém some da
 * lista: esconder o acervo de quem escolhe é o oposto do que o seletor faz, e
 * às vezes a pessoa quer justamente uma voz de fora do assento.
 */
export function ordenarParaAssento(
  agents: readonly StudioAgent[],
  role: StudioRecipeRole | null,
  repoem: ReadonlySet<string> = new Set(),
): StudioAgent[] {
  const chave = (a: StudioAgent) => ({
    repoe: repoem.has(a.slug) ? 1 : 0,
    afinidade: role ? afinidadeComAssento(role, a) : 0,
  });
  return [...agents]
    .map((agente) => ({ agente, ...chave(agente) }))
    .sort(
      (x, y) =>
        y.repoe - x.repoe ||
        y.afinidade - x.afinidade ||
        x.agente.name.localeCompare(y.agente.name, "pt-BR"),
    )
    .map((x) => x.agente);
}
