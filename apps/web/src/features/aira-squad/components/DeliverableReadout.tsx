/**
 * DeliverableReadout — despachante do entregável nativo.
 *
 * O motor expõe o JSON da síntese (`data`). Desde 26/10 ele traz em `meta.forma`
 * o cabeçalho e as abas que a sessão usou, e é por elas que o documento se monta
 * (`readout-modules/forma.ts`); sem forma, `deliverableKind` escolhe por
 * `meta.recipe` (e pela chave do JSON, como legado) o LAYOUT escrito à mão. O
 * `ReadoutComposto` monta o documento a partir do registro de módulos
 * (`readout-modules/`). Sem layout nenhum → estado vazio (o canvas decide cair
 * no HTML/markdown antes de chegar aqui).
 *
 * O compositor entra por React.lazy: o registro puxa todos os blocos de
 * `readout-viz`, e com eles o recharts (treemap, scatter) — fora do bundle
 * inicial do canvas.
 */

import { Suspense, lazy } from "react";
import type { DeliverableData } from "../lib/squad-engine";
import { EmptyReadout, ReadoutShell } from "./readout-blocks";

const Composto = lazy(() =>
  Promise.all([import("../readout-modules/ReadoutComposto"), import("../readout-modules/forma")]).then(
    ([m, f]) => ({
      default: ({ data }: DeliverableReadoutProps) => {
        const layout = f.layoutDoEntregavel(data);
        if (!layout) {
          return (
            <ReadoutShell>
              <EmptyReadout />
            </ReadoutShell>
          );
        }
        return <m.ReadoutComposto data={data} layout={layout} />;
      },
    }),
  ),
);

interface DeliverableReadoutProps {
  data: DeliverableData;
}

export function DeliverableReadout(props: DeliverableReadoutProps) {
  // Fallback null: o chunk resolve em milissegundos (mesma origem) e qualquer
  // esqueleto aqui piscaria mais do que ajudaria.
  return (
    <Suspense fallback={null}>
      <Composto {...props} />
    </Suspense>
  );
}
