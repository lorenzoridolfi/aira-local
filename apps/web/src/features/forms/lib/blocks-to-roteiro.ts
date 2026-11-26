import type { QuestionnaireBlock } from "@/mocks";
import type { RoteiroEstruturado } from "@/features/quali-research/services/questionario-api";

/**
 * Converte os blocos do questionário de um grupo no roteiro estruturado esperado
 * pelo endpoint `POST /personas/entrevistas/v2/iniciar`
 * (`{ blocos: [{ titulo_bloco, perguntas }] }`).
 *
 * Inverso de `roteiroToBlocks` (features/research/services/entrevistas-api.ts).
 * Filtra pelos blocos do `scope` (grupo ativo) — alinhado à contagem que valida
 * o botão em `QualiFormsView` — mapeando `label`→`titulo_bloco` e
 * `questions`→`perguntas`, preservando a ordem.
 */
export function blocksToRoteiro(
  blocks: QuestionnaireBlock[],
  scope: string,
): RoteiroEstruturado {
  return {
    blocos: blocks
      .filter((b) => b.scope === scope)
      .map((b) => ({ titulo_bloco: b.label, perguntas: b.questions })),
  };
}
