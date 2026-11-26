/**
 * CrisisCommitteeReadout — a forma SIMULAÇÃO DE IMPACTOS, como layout.
 *
 * Era um componente de 769 linhas; hoje é o layout `crisis`
 * (`readout-modules/layouts.ts`) sobre os módulos de
 * `readout-modules/crise.tsx`. Um só layout serve às variantes (consumidor,
 * risco, pensadores): a identidade vem do dado, nunca de `if (squadId)`.
 */

import type { CrisisCommitteeData } from "../lib/squad-engine";
import { LAYOUTS } from "../readout-modules/layouts";
import { ReadoutComposto } from "../readout-modules/ReadoutComposto";

export function CrisisCommitteeReadout({ data }: { data: CrisisCommitteeData }) {
  return <ReadoutComposto data={data} layout={LAYOUTS.crisis} />;
}
