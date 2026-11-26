/**
 * O registro de módulos do entregável — os tipos.
 *
 * Um MÓDULO é a menor peça que o entregável compõe: um pedaço do JSON da
 * síntese (`secao`), o bloco React que sabe desenhá-lo (`componente`) e o
 * `adapter` que traduz o `deliverable.data` inteiro nas props desse bloco. O
 * adapter recebe o data inteiro, e não só a seção, de propósito: a matriz
 * precisa dos critérios, os riscos por oportunidade precisam dos conceitos e
 * dos recomendados, o card de conceito precisa do ranking — as arestas entre
 * seções são o que a composição artesanal dos quatro `*Readout.tsx` fazia à
 * mão, e é aqui que elas ficam declaradas, módulo a módulo.
 *
 * `adapter` devolve `null` quando o módulo não tem o que mostrar: é isso que
 * decide se a aba aparece (aba sem módulo vivo some, como `ReadoutTabs` já
 * fazia por `available`).
 *
 * O LAYOUT é a forma: quais módulos, em que ordem, em que aba. Uma forma nova
 * de entregável é um layout novo sobre módulos que já existem — não mais um
 * componente de 500 a 1.200 linhas.
 *
 * Espelho no corpus: `library/visual-artifacts/modulos/<slug>/` (contrato +
 * `modulo.yaml`) e o `layout.json` ao lado de cada `readout-*.html`. As chaves
 * deste registro são exportadas para lá por
 * `scripts/dev/exportar-registro-modulos.mjs`, e o parser do motor confere que
 * todo `componente:` do corpus existe aqui.
 */

import type { ComponentType } from "react";
import type { DeliverableData } from "../lib/squad-engine";

/** O `deliverable.data` nas duas formas que os blocos leem: `raw`, com as tags
    `[fonte:]`/`[premissa:]` intactas (é de onde o chip de procedência nasce), e
    `limpo`, com as tags removidas (`deepCleanRefs`) para nome, rótulo, célula e
    tudo que participa de join por nome. */
export interface Entrada<D extends DeliverableData = DeliverableData> {
  raw: D;
  limpo: D;
}

export interface Modulo<D extends DeliverableData = DeliverableData, P = unknown> {
  /** Nome que a autoria mostra (aba Componentes do método, seção Entregável
      do squad). Sentence case, vocabulário do glossário. */
  rotulo: string;
  /** A peça do JSON que o módulo possui — `decisao.matriz`, `riscos`, ou `-`
      quando é uma segunda leitura de dado de outro módulo (o scatter sobre o
      ranking) ou dado que o motor injeta fora do contrato (`verificacao`). */
  secao: string;
  /** A aba onde o módulo mora (o `value` da aba no layout), ou `cabecalho`. */
  aba: string;
  /** Em que SUPERFÍCIE o módulo desenha (21/09): `documento` (o padrão, a
      página do entregável) ou `slide` (um quadro de 1280x720 da apresentação).
      Só do front: o `modulo.yaml` do corpus tem lista fechada de chaves
      (`corpus/parser.py::_CHAVES_DO_MODULO`), e lá o slide é um módulo como
      outro qualquer; quem diz quais são é `apresentacao.slides` do
      `layout.json`. O discriminador existe para a biblioteca do estúdio separar
      os dois grupos e para o editor de estrutura ignorar os slides. */
  superficie?: "documento" | "slide";
  componente: ComponentType<P>;
  adapter: (entrada: Entrada<D>, opcoes?: OpcoesDoModulo) => P | null;
}

/** O que a SUPERFÍCIE pede ao módulo (21/09, tarde). Hoje só o teto de itens,
    que é o slide dizendo quanto cabe nele: o deck é a síntese da síntese e
    mostra o topo da tabela, não a tabela inteira (usuário, 21/09, com a medida
    do deck sobre sessão real: a matriz de 6 conceitos perdia as seis linhas
    dentro do quadro). O documento nunca passa opções, então o módulo sem teto
    desenha tudo, como sempre. Quem declara é `apresentacao.slides[].limites` do
    `layout.json`, por componente. */
export interface OpcoesDoModulo {
  /** Quantos itens o bloco mostra, no máximo. Ausente = todos. */
  limite?: number;
  /** O `valor` do slide que está sendo desenhado. É o que permite um bloco de
      apresentação servir a vários slides: o texto dele mora numa lista
      indexada por esse valor (`apresentacao.slides[]`), e sem ele o bloco não
      sabe qual entrada é a sua. O documento nunca passa. */
  slide?: string;
  /** Os rótulos que o LAYOUT dá a este módulo (`Layout.rotulos[slug]`): o título
      da seção, o nome da coluna. O módulo traz o seu por padrão; a forma que o
      reaproveita com outro vocabulário (a ação no lugar da oportunidade) troca
      só o texto, sem copiar o bloco. */
  rotulos?: Record<string, string>;
}

/** O topo de uma lista, quando a superfície pede teto. Uma função só, para o
    corte ser o mesmo em todo módulo: o documento já entrega em ordem de
    leitura (o ranking ordenado, a matriz na ordem do ranking, o plano na ordem
    dos passos), então o topo é o começo. */
export function topo<T>(itens: T[], limite: number | undefined): T[] {
  return limite === undefined || limite >= itens.length ? itens : itens.slice(0, limite);
}

/** Fábrica só para inferir `D` e `P` de uma vez — o registro guarda a forma
    larga (`Modulo`), o módulo é escrito na forma estreita. */
export function modulo<D extends DeliverableData, P>(def: Modulo<D, P>): Modulo<D, P> {
  return def;
}

/** Um item do painel de uma aba: um módulo, ou um GRUPO de módulos que são o
    mesmo assunto e dividem o respiro menor (`ReadoutSectionGroup`). */
export type ItemDeAba = string | string[];

export interface AbaDoLayout {
  value: string;
  label: string;
  /** Classe extra do painel (o mural de ideias é `md:flex-row`). */
  className?: string;
  /** Como um GRUPO desta aba se desenha: `lista` troca o respiro do
      `ReadoutSectionGroup` pelo `AccordionList`, uma linha por módulo, separadas
      por filete (a aba Processo). Só da tela: o `layout.json` do corpus não leva. */
  grupos?: "lista";
  modulos: ItemDeAba[];
}

export interface Layout {
  /** O módulo que desenha o cabeçalho (título, lead, meta). */
  cabecalho: string;
  abas: AbaDoLayout[];
  /** Rótulos próprios desta forma para módulos que ela reaproveita, por slug.
      Só da tela, como `grupos`: o `layout.json` do corpus não leva, e o gêmeo
      em Jinja escreve os mesmos textos direto no template. */
  rotulos?: Record<string, Record<string, string>>;
}
