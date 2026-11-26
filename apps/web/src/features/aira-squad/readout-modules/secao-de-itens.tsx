/**
 * SecaoDeItens — uma seção que é título e lista, em duas formas.
 *
 * Solta numa aba, é o que sempre foi: o título da seção e a lista inteira.
 * Dentro de um `AccordionList` (a aba Processo do diagnóstico), vira uma linha
 * da lista, no molde das linhas do percurso do comitê: ícone e título, a
 * contagem no canto, os dois primeiros itens à vista e o resto no clique.
 *
 * Quem decide é o lugar, e não o módulo: o mesmo módulo de lacunas serve à
 * consulta, onde é seção solta, e ao diagnóstico, onde é linha de accordion.
 */

import type { ComponentType, ReactNode } from "react";
import { ExpandableCard, useInAccordionList } from "../components/ExpandableCard";
import { SectionHeader } from "../components/readout-blocks";

/** Quantos itens a linha fechada mostra: a mesma medida do `ContextListCard`. */
const PREVIA = 2;

export function SecaoDeItens<T>({
  icon,
  titulo,
  cabecalho,
  itens,
  className,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  titulo: string;
  /** O título da seção solta, como o módulo já o desenhava. */
  cabecalho: ReactNode;
  itens: T[];
  /** Classe da lista (`ul`), a mesma nas duas formas. */
  className?: string;
  children: (item: T, indice: number) => ReactNode;
}) {
  const emLista = useInAccordionList();
  if (!emLista) {
    return (
      <section className="flex flex-col gap-4">
        {cabecalho}
        <ul className={className}>{itens.map(children)}</ul>
      </section>
    );
  }
  return (
    <ExpandableCard marker="icon" count={itens.length} header={<SectionHeader icon={icon} title={titulo} />}>
      {(open) => <ul className={className}>{(open ? itens : itens.slice(0, PREVIA)).map(children)}</ul>}
    </ExpandableCard>
  );
}
