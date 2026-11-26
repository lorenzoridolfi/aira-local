/**
 * Os cabeçalhos — um módulo por forma, porque o que cada uma põe no lead é
 * decisão de leitura: o comitê NÃO repete o desafio (o título carrega o tema,
 * o chat guarda o pedido); a ideação usa o HMW e, sem ele, a pergunta da
 * sessão em itálico; a crise é manchete editorial com a frase de contexto; o
 * sprint traz a pergunta de abertura validada.
 *
 * O contrato de cada um é o par de escalares de topo do `.context.json`
 * (`titulo` + o lead), e é por isso que são quatro módulos e não um: o hint de
 * `titulo` é diferente em cada template.
 */

import { ReadoutHeader } from "../components/readout-blocks";
import { readoutTitle, text } from "../lib/readout";
import type {
  ConceptIdeationData,
  CrisisCommitteeData,
  OpportunityCommitteeData,
  ReadoutData,
} from "../lib/squad-engine";
import { modulo } from "./types";

type HeaderProps = Parameters<typeof ReadoutHeader>[0];

export const cabecalhoDoComite = modulo<OpportunityCommitteeData, HeaderProps>({
  rotulo: "Cabeçalho do comitê",
  secao: "titulo",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // Sem kicker (o nome do squad já sai na meta line) e sem lead: o desafio não
  // abre o documento.
  adapter: ({ limpo }) => ({ title: readoutTitle(limpo), meta: limpo.meta }),
});

export const cabecalhoDaIdeacao = modulo<ReadoutData, HeaderProps>({
  rotulo: "Cabeçalho da ideação",
  secao: "titulo + problem_statement_hmw",
  aba: "cabecalho",
  componente: ReadoutHeader,
  adapter: ({ raw }) => {
    // O HMW (reenquadre validado) é o lead; sem ele, a pergunta da sessão
    // assume. Nunca os dois — repetir o mesmo problema duas vezes era ruído.
    const hmw = text(raw.problem_statement_hmw);
    const question = text(raw.meta?.question);
    return {
      title: readoutTitle(raw),
      lead: hmw ?? question,
      leadItalic: !hmw && !!question,
      meta: raw.meta,
    };
  },
});

export const cabecalhoDaCrise = modulo<CrisisCommitteeData, HeaderProps>({
  rotulo: "Cabeçalho da simulação",
  secao: "titulo + contexto_uma_linha",
  aba: "cabecalho",
  componente: ReadoutHeader,
  // Manchete editorial, sem kicker — o nome do squad na meta line e a moldura
  // do produto já marcam o artefato como simulação.
  adapter: ({ raw }) => ({
    title: readoutTitle(raw),
    titleDisplay: true,
    lead: text(raw.contexto_uma_linha),
    meta: raw.meta,
  }),
});

export const cabecalhoDoSprint = modulo<ConceptIdeationData, HeaderProps>({
  rotulo: "Cabeçalho do sprint",
  secao: "titulo + pergunta_de_abertura",
  aba: "cabecalho",
  componente: ReadoutHeader,
  adapter: ({ raw }) => ({
    title: text(raw.titulo) ?? text(raw.meta?.question) ?? "Entregável da sessão",
    lead: text(raw.pergunta_de_abertura),
    leadItalic: true,
    meta: raw.meta,
  }),
});
