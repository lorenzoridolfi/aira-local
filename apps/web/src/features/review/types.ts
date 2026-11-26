// src/features/review/types.ts

export interface AttributeChip {
  id: string;
  label: string;
  value: string;
  type: "range" | "list" | "boolean" | "freetext";
  category: string;
  source: "schema" | "ai";
}

/**
 * O que a Fase 1 (POST /personas/gerar-atributos) devolve além dos atributos:
 * o resumo do grupo e do produto. Vai junto no payload da geração (Fase 2).
 */
export interface ResumoFase1 {
  nomeGrupo?: string;
  resumoGrupo?: string;
  resumoContextoProduto?: string;
}

export interface Cluster {
  id: string;
  label: string;
  count: number;
  attributes: Record<string, string>;
}

export interface ReviewLocationState {
  descricao?: string;
  objetivos?: string;
  startAt?: PersonasWizardStep;
}

export type PersonasWizardStep = "briefing" | "attributes";

export const PERSONAS_STEP_ORDER: PersonasWizardStep[] = ["briefing", "attributes"];
