import { Blocks, Lock, PanelTop } from "lucide-react";
import { CatalogCount, CatalogCountSeparator } from "@aira/ui/components/catalog-card";
import type { ModulosCorpus } from "../lib/modulos";

/**
 * A contagem de um template, a mesma no card da biblioteca e no tooltip do
 * nome, no detalhe. As palavras "abas" e "componentes" viram os ícones que a
 * Estrutura já usa para cada linha (`PanelTop` a aba, `Blocks` o componente),
 * e ficam só para leitor de tela. O fechado leva o cadeado e diz "Template
 * fechado" (usuário, 15/09): o cadeado saiu de perto do nome e veio para cá.
 *
 * Devolve só as peças, sem contêiner: o card põe numa linha de `text-tiny`, o
 * tooltip põe num `Chip`.
 */
export function ContagemDoTemplate({ path, corpus }: { path: string; corpus: ModulosCorpus }) {
  const layout = corpus.layouts[path];
  if (!layout) {
    return (
      <span className="inline-flex items-center gap-1">
        <Lock className="size-3 shrink-0" />
        Estrutura fechada
      </span>
    );
  }
  return (
    <>
      <CatalogCount icon={PanelTop} n={layout.abas?.length ?? 0} singular="aba" plural="abas" />
      <CatalogCountSeparator />
      <CatalogCount icon={Blocks} n={layout.modulos.length} singular="componente" plural="componentes" />
    </>
  );
}
