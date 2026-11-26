import type { ModulosCorpus } from "../lib/modulos";
import type { ModoDaTela, SquadDaTela } from "./squad-da-tela";
import type {
  ObjectiveChain,
  StudioAgent,
  StudioPhase,
  StudioRecipe,
  StudioRecipeRole,
  StudioSquad,
} from "../lib/studio-types";

/**
 * A proposta do assistente de composição (PRD §4.5, §8.1): elenco, processo e
 * entregável INTEIROS, para serem podados no plano. Decisão de 2026-09-08: a
 * proposta é uma composição coerente entre si, não um complemento do que já
 * estava na mesa; por isso ela substitui, e o que havia fica no desfazer.
 *
 * É lista desde o começo porque o §8.1 pede duas ou três; a v1 devolve uma.
 *
 * Quem produz não sabe quem lê, e vice-versa: `ProporSquad` é a interface,
 * `proporDoAcervo` (o stub) e o motor (depois) são as implementações.
 */
export interface PropostaDeAssento {
  roleId: string;
  /** Do acervo, ou um rascunho novo quando nenhuma lente cobre o assento —
      lacuna, nunca plausibilidade (PRD P5). */
  agente: { tipo: "acervo"; slug: string } | { tipo: "novo"; draft: StudioAgent };
  motivo: string;
}

export type PropostaDeProcesso =
  | { tipo: "existente"; recipeSlug: string; motivo: string }
  /** Papéis e fases para a receita PRÓPRIA do squad; o motivo de cada fase
      vai em `spec.rationale.proposta`. */
  | { tipo: "novo"; roles: StudioRecipeRole[]; phases: StudioPhase[] }
  /** Os assentos vagos do processo voltam à mesa (AD-49, modo `completar`): o
      processo fica, cada papel entra nas fases em `fases` (por `phaseId`). Nada
      do que já estava sai. */
  | { tipo: "completar"; roles: StudioRecipeRole[]; fases: Record<string, string[]> };

export interface SquadProposal {
  /** Uma linha: o que distingue esta proposta. */
  resumo: string;
  /** "exemplo" é o stub, e a tela diz isso. */
  origem: "exemplo" | "motor";
  /** O que o motor fez com o squad da tela (AD-49). Ausente = `compor`. Em
      `completo` não há o que aplicar: a mesa já está cheia. */
  modo?: ModoDaTela;
  processo: PropostaDeProcesso;
  elenco: PropostaDeAssento[];
  /** `template` (23/09) é o caminho do template que o motor escolheu pela forma
      da decisão; ausente, o squad fica com o do processo. O stub não escolhe. */
  entregavel: { modulos: string[]; motivo: string; template?: string | null };
}

export interface EntradaDaProposta {
  objectiveChain: ObjectiveChain;
  description: string;
  context: string;
  /** Só os nomes: os anexos não sobem para lugar nenhum (ver o antigo `ProposeDraft`). */
  anexos: string[];
  /** O squad como está na tela (`squad-da-tela.ts`); ausente no rascunho em branco. */
  squad?: SquadDaTela | null;
}

export interface AcervoDaProposta {
  agents: readonly StudioAgent[];
  recipes: readonly StudioRecipe[];
  squads: readonly StudioSquad[];
  modulos: ModulosCorpus;
}

/**
 * O squad que a proposta vai modificar — e, quando ela passa pelo motor, o que é
 * GRAVADO antes de pedir o elenco.
 *
 * Terceiro parâmetro e OPCIONAL de propósito: `proporDoAcervo` (o stub) não o lê, e os
 * testes que injetam o próprio `propor` continuam valendo sem mudança — nenhum deles
 * afirma nada sobre os argumentos. Quem precisa dele é a implementação que fala com o
 * backend, porque o slug não viaja na `EntradaDaProposta`.
 */
export interface AlvoDaProposta {
  squad: StudioSquad;
  recipe: StudioRecipe;
}

export type ProporSquad = (
  entrada: EntradaDaProposta,
  acervo: AcervoDaProposta,
  alvo?: AlvoDaProposta,
) => Promise<SquadProposal[]>;
