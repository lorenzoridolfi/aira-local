/**
 * OpportunityCommitteeReadout — a forma COMITÊ DE OPORTUNIDADES, como layout.
 *
 * Era um componente de 1.215 linhas decidindo em JSX qual bloco, alimentado
 * por qual chave do JSON, em qual aba. Hoje a forma é o layout `opportunity`
 * (`readout-modules/layouts.ts`) sobre o registro de módulos
 * (`readout-modules/comite.tsx` tem os blocos próprios do comitê). O
 * componente fica pela superfície pública — testes e preview importam por
 * este nome — e pela doc: a anatomia decisão-primeiro está no cabeçalho do
 * arquivo de módulos.
 */

import type { OpportunityCommitteeData } from "../lib/squad-engine";
import { LAYOUTS } from "../readout-modules/layouts";
import { ReadoutComposto } from "../readout-modules/ReadoutComposto";

export function OpportunityCommitteeReadout({ data }: { data: OpportunityCommitteeData }) {
  return <ReadoutComposto data={data} layout={LAYOUTS.opportunity} />;
}
