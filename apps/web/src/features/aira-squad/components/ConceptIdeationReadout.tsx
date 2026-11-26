/**
 * ConceptIdeationReadout — a forma SPRINT DE CONCEITO, como layout.
 *
 * Era um componente de 485 linhas; hoje é o layout `concept-sprint`
 * (`readout-modules/layouts.ts`) sobre os módulos de
 * `readout-modules/sprint.tsx`. Os tipos do entregável continuam
 * re-exportados daqui para preservar a superfície pública.
 */

import type {
  ConceptIdeationConceito,
  ConceptIdeationCriterio,
  ConceptIdeationData,
  ConceptIdeationDecisao,
  ConceptIdeationLente,
  ConceptIdeationMatrizLinha,
  ConceptIdeationProcesso,
  ConceptIdeationRankingItem,
  ConceptIdeationRecomendacao,
  ConceptIdeationTerritorio,
} from "../lib/squad-engine";
import { LAYOUTS } from "../readout-modules/layouts";
import { ReadoutComposto } from "../readout-modules/ReadoutComposto";

export type {
  ConceptIdeationConceito,
  ConceptIdeationCriterio,
  ConceptIdeationData,
  ConceptIdeationDecisao,
  ConceptIdeationLente,
  ConceptIdeationMatrizLinha,
  ConceptIdeationProcesso,
  ConceptIdeationRankingItem,
  ConceptIdeationRecomendacao,
  ConceptIdeationTerritorio,
};

export function ConceptIdeationReadout({ data }: { data: ConceptIdeationData }) {
  return <ReadoutComposto data={data} layout={LAYOUTS["concept-sprint"]} />;
}
