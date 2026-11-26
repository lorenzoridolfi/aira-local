/**
 * Identificador de bloco de atributos na tab "Dados da amostra".
 * Corresponde 1:1 com `AttributeChip.category` dos atributos canônicos.
 */
export type BlockId = "demographic" | "contextual" | "behavioral";

export const BLOCK_IDS: BlockId[] = ["demographic", "contextual", "behavioral"];

export const BLOCK_LABELS: Record<BlockId, string> = {
  demographic: "Demográficos",
  contextual:  "Contextuais",
  behavioral:  "Comportamentais",
};
