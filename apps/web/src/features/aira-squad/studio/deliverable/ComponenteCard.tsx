import { Blocks } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ModulosCorpus } from "../lib/modulos";
import { ModuloPreview, temPreview } from "../modulos/ModuloPreview";

/**
 * O card de um COMPONENTE na grade da biblioteca (2026-09-17, pedido do
 * usuário com o painel de componentes do Figma como referência): uma janela
 * retangular com a miniatura do bloco, e o nome abaixo, numa superfície só
 * no fundo da coluna de segundo nível (`bg-muted/30`). Só isso: sem ícone,
 * sem descrição, sem contagem de templates, que o `CatalogCard` das outras
 * grades carrega e aqui saíram. Anatomia própria na mesma `CatalogGrid`,
 * como o `SquadCard`.
 *
 * A miniatura é o bloco REAL (`ModuloPreview`, o mesmo da prévia), reduzido
 * por `zoom` em vez de `transform`: o zoom entra no layout, então o bloco
 * enxerga a janela três vezes mais larga (a medida de um documento) e a
 * caixa que ele ocupa já vem reduzida, o que deixa o `flex` centrar o bloco
 * baixo e o `overflow-hidden` cortar o alto pela base, com o título à vista.
 *
 * O card NÃO abre nada (usuário, 18/09: "não tem porque o card abrir ao
 * clique"): o mouse ou o foco sobre ele é o que a prévia à direita segue, e
 * é lá que estão a situação no squad e o Adicionar. Por isso é um `article`
 * focável com o nome como nome acessível, não um botão, e a janela é
 * decoração (`aria-hidden`, `inert`). `aceso` é o card que a prévia mostra.
 */

/** 1/3: numa coluna de 240 a 360px o bloco desenha em 720 a 1080px, a
    largura de um documento da sala. */
const ESCALA = "[zoom:0.3333]";

export function ComponenteCard({
  slug,
  nome,
  corpus,
  aceso = false,
  onVer,
}: {
  slug: string;
  nome: string;
  corpus: ModulosCorpus;
  /** É o componente que a prévia à direita está mostrando. */
  aceso?: boolean;
  /** O mouse entrou (ou o foco chegou): é o que a prévia à direita segue. */
  onVer?: () => void;
}) {
  return (
    <article
      data-slot="componente-card"
      tabIndex={0}
      aria-label={nome}
      aria-current={aceso ? "true" : undefined}
      onMouseEnter={onVer}
      onFocus={onVer}
      className={cn(
        "flex flex-col overflow-hidden rounded-lg border bg-muted/30 outline-none transition-colors",
        "hover:border-primary/50 hover:bg-accent/10 focus-visible:ring-2 focus-visible:ring-ring/50",
        aceso ? "border-primary/50 bg-accent/10" : "border-border",
      )}
    >
      <div aria-hidden="true" inert className="flex aspect-[4/3] items-center justify-center overflow-hidden">
        {temPreview(slug, corpus) ? (
          <div className={`${ESCALA} max-h-full w-full overflow-hidden p-8`}>
            <ModuloPreview slug={slug} corpus={corpus} />
          </div>
        ) : (
          <Blocks className="size-6 text-muted-foreground" />
        )}
      </div>
      <p className="truncate px-4 pb-3 pt-1 text-small font-medium text-foreground">{nome}</p>
    </article>
  );
}
