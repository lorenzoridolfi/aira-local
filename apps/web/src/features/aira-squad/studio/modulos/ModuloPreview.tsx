import { createElement, useMemo } from "react";
import type { DeliverableData } from "../../lib/squad-engine";
import { deepCleanRefs } from "../../lib/readout";
import { FontesProvider } from "../../components/SourceChips";
import { MODULOS } from "../../readout-modules/registro";
import type { Entrada } from "../../readout-modules/types";
import { exemploDoModulo, type ModulosCorpus } from "../lib/modulos";

/**
 * O preview REAL de um componente do entregável: o mesmo bloco React que a
 * sala de sessão desenha (`readout-modules/registro.ts`), sobre o exemplo do
 * contrato do módulo — o `contrato.json` dele mais o dos que ele `requer`
 * (`exemploDoModulo`). Nada de imagem nem de mock à parte: se o bloco muda, o
 * preview muda junto, e um módulo cujo adapter não acha o que precisa no
 * próprio contrato aparece aqui como "sem preview" antes de aparecer vazio
 * numa sessão.
 */
export function ModuloPreview({ slug, corpus }: { slug: string; corpus: ModulosCorpus }) {
  const def = MODULOS[slug];
  const props = useMemo(() => propsDoPreview(slug, corpus), [slug, corpus]);

  if (!def || props === null) {
    return (
      <p className="text-caption text-muted-foreground">
        Sem preview: o contrato deste componente não tem exemplo que o bloco consiga desenhar.
      </p>
    );
  }
  return (
    <FontesProvider fontes={undefined}>
      {/* `deliverable-readout` é a raiz de estilo da sala (`ReadoutShell`);
          o bloco desenha sem ela, mas sem a régua de tipografia da sala. */}
      <div
        className="deliverable-readout pointer-events-none select-none text-sm"
        aria-label={`Preview de ${def.rotulo}`}
      >
        {createElement(def.componente, props as object)}
      </div>
    </FontesProvider>
  );
}

/** As props do bloco sobre o exemplo do contrato; null = sem bloco no
    registro ou adapter que não acha o que precisa no exemplo. */
function propsDoPreview(slug: string, corpus: ModulosCorpus): unknown {
  const def = MODULOS[slug];
  if (!def) return null;
  const exemplo = exemploDoModulo(slug, corpus) as unknown as DeliverableData;
  const entrada: Entrada = { raw: exemplo, limpo: deepCleanRefs(exemplo) };
  return def.adapter(entrada);
}

/** Se o componente tem bloco para desenhar: é o que decide entre a
    miniatura e o fantasma no card da biblioteca (`ComponenteCard`). */
export function temPreview(slug: string, corpus: ModulosCorpus): boolean {
  return propsDoPreview(slug, corpus) !== null;
}
