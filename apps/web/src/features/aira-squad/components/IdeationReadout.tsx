/**
 * IdeationReadout — a forma IDEAÇÃO (brainstorm), como layout.
 *
 * Era um componente de 444 linhas; hoje é o layout `ideation`
 * (`readout-modules/layouts.ts`) sobre os módulos de
 * `readout-modules/ideacao.tsx`. O componente fica pela superfície pública.
 */

import type { ReadoutData } from "../lib/squad-engine";
import { LAYOUTS } from "../readout-modules/layouts";
import { ReadoutComposto } from "../readout-modules/ReadoutComposto";

export function IdeationReadout({ data }: { data: ReadoutData }) {
  return <ReadoutComposto data={data} layout={LAYOUTS.ideation} />;
}
