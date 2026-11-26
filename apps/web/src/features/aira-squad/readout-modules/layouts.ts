/**
 * LAYOUTS — a forma de cada entregável: quais módulos, em que aba, em que
 * ordem. É o que os quatro `*Readout.tsx` decidiam em JSX; agora é dado.
 *
 * `KIND_BY_RECIPE` (lib/readout.ts) continua escolhendo a FORMA pelo slug do
 * processo; ele deixou de escolher componente — escolhe um destes layouts.
 *
 * A ordem dentro de cada aba é contrato de leitura (e, no modo print, a ordem
 * dos capítulos do PDF): o veredito abre, a evidência sustenta, o método
 * fecha. Um item entre colchetes é um GRUPO — módulos que são o mesmo assunto
 * e dividem o respiro menor do `ReadoutSectionGroup`.
 *
 * Espelho no corpus: o `layout.json` ao lado de cada `readout-*.html`. As duas
 * listas dizem a mesma coisa em dois lugares de propósito — este é o que a
 * tela lê; aquele é o que o motor lê para montar o exemplo da síntese a partir
 * dos contratos por módulo. Divergirem é defeito que o teste de paridade e o
 * `validar-vault` acusam.
 */

import type { DeliverableKind } from "../lib/readout";
import type { Layout } from "./types";

const OPPORTUNITY: Layout = {
  cabecalho: "cabecalho-do-comite",
  abas: [
    // Decisão-primeiro: o veredito, o plano e os riscos por oportunidade abrem
    // o documento — recomendação sem risco à vista é suporte incompleto. As
    // ideias descartadas fecham a aba, ao pé de tudo.
    {
      value: "recomendacao",
      label: "Recomendação",
      modulos: ["veredito-do-comite", "plano-de-acao", "riscos-por-oportunidade", "ideias-descartadas"],
    },
    // A evidência: a matriz que ordena (ou os critérios em chips quando a
    // grade não é substancial), os cards com lentes e parceiro, os eliminados,
    // e o scatter fechando — a terceira leitura do mesmo campo.
    {
      value: "mapa",
      label: "Mapa de oportunidades",
      modulos: [
        "criterios-de-priorizacao",
        "matriz-de-priorizacao",
        "cartoes-de-oportunidade",
        "eliminados",
        "dispersao-impacto-esforco",
      ],
    },
    // O enquadramento e o percurso: brief (com os experts), bastidores e
    // premissas críticas.
    { value: "contexto", label: "Processo", modulos: ["enquadramento", "percurso-do-comite"] },
  ],
};

const IDEATION: Layout = {
  cabecalho: "cabecalho-da-ideacao",
  abas: [
    { value: "recomendacao", label: "Recomendação", modulos: ["recomendacao-da-ideacao"] },
    // Mural de duas colunas: o gap do painel separa ASSUNTOS na vertical, e
    // aqui os filhos são as duas COLUNAS do mesmo mural.
    {
      value: "ideias",
      label: "Ideias",
      className: "gap-5 md:flex-row md:items-start",
      modulos: ["ideias-por-lente"],
    },
    // Só o ranking é card; scatter e matriz são seções planas, e a grade cai
    // para chips de critérios quando a matriz numérica não veio.
    {
      value: "priorizacao",
      label: "Priorização",
      modulos: ["ranking-de-ideias", "matriz-de-decisao", "criterios-de-avaliacao"],
    },
    { value: "plano", label: "Plano de ação", modulos: ["plano-de-teste"] },
    {
      value: "bastidores",
      label: "Bastidores",
      modulos: [
        "enquadramento-da-ideacao",
        "critica-por-pares",
        "decisao-da-ideacao",
        "verificacao",
        "experts-da-sessao",
      ],
    },
  ],
};

const CRISIS: Layout = {
  cabecalho: "cabecalho-da-crise",
  abas: [
    { value: "recomendacao", label: "Recomendação", modulos: ["recomendacao-estrategica"] },
    // A evidência: onde/quando aperta (grade + lista, um assunto só), a leitura
    // transversal e a deliberação que produziu a leitura, com autoria.
    {
      value: "mapa",
      label: "Mapa de impactos",
      modulos: ["mapa-de-impactos", "leitura-transversal", "deliberacao-por-especialista"],
    },
    { value: "contexto", label: "Processo", modulos: ["enquadramento-da-crise", "percurso-da-crise"] },
  ],
};

const CONCEPT_SPRINT: Layout = {
  cabecalho: "cabecalho-do-sprint",
  abas: [
    { value: "recomendacao", label: "Recomendação", modulos: ["veredito-do-sprint", "ranking-de-conceitos"] },
    // As duas leituras do MESMO campo de conceitos — o mapa e a conta que o
    // produziu — são um assunto só (grupo); os cards abaixo são outro.
    {
      value: "conceitos",
      label: "Conceitos priorizados",
      modulos: [["dispersao-de-conceitos", "matriz-360", "criterios-360"], "cartoes-de-conceito"],
    },
    { value: "territorios", label: "Territórios", modulos: ["territorios"] },
    { value: "bastidores", label: "Bastidores", modulos: ["percurso-do-sprint", "experts-da-sessao"] },
  ],
};

// O caderno da consulta com fonte: as respostas abrem; o que não se respondeu
// (lacuna e escalonamento) é o segundo assunto; as fontes e as divergências
// entre elas sustentam; o juiz fecha.
const CONSULTA: Layout = {
  cabecalho: "cabecalho-da-consulta",
  abas: [
    { value: "respostas", label: "Respostas", modulos: ["respostas-com-fonte"] },
    {
      value: "escalonamento",
      label: "Lacunas e escalonamento",
      modulos: ["lacunas-de-conhecimento", "escalonamento"],
    },
    { value: "fontes", label: "Fontes", modulos: ["divergencias-entre-documentos", "fontes-consultadas"] },
    { value: "bastidores", label: "Bastidores", modulos: ["verificacao"] },
  ],
};

// O diagnóstico com proposta, na ordem do pedido: onde o problema nasce, o que
// mudar e quanto vale. A última aba é o processo, no molde da aba Processo do
// comitê: o desafio e quem o examinou, e em linhas de accordion o que sustenta as três abas
// (as premissas com o estado de cada uma, o que o usuário validou na sessão, o
// que só o cliente resolve e as fontes); o juiz fecha.
const DIAGNOSTICO: Layout = {
  cabecalho: "cabecalho-do-diagnostico",
  // Desde 13/10 o squad atende qualquer desafio da área, e o ponto de erro é
  // onde o problema nasce, não onde "o dado entra errado". Os nomes das peças
  // da proposta são os do rito de priorização do cliente (a amostra de ideação
  // dele, 14/10): a recomendação abre como Objetivo, a conta é Custos e prazos
  // e o efeito do total é lido contra o KR que a área usa para julgar. A aba
  // segue Diagnóstico, o nome do squad (o usuário desfez o "Cenário atual" no
  // mesmo dia).
  rotulos: {
    "pontos-de-erro-da-jornada": { titulo: "Onde o problema nasce" },
    "veredito-do-comite": { titulo: "Objetivo" },
    "estimativa-por-melhoria": { titulo: "Custos e prazos", efeito: "KR que a proposta move" },
  },
  abas: [
    // O tamanho do problema e os pontos em que ele nasce são um assunto só, e
    // por isso dividem o respiro menor do grupo; o mercado vem depois, como a
    // segunda leitura das mesmas causas.
    {
      value: "diagnostico",
      label: "Diagnóstico",
      modulos: [["numeros-do-problema", "pontos-de-erro-da-jornada"], "referencias-de-mercado"],
    },
    // A matriz abre a aba (a conta que ordena), os cards dizem o que cada
    // oportunidade é e o que ela ataca, a dispersão é a segunda leitura do
    // mesmo campo, e o que saiu por escopo fecha, com o motivo.
    {
      value: "oportunidades",
      label: "Oportunidades",
      modulos: ["matriz-de-impacto", "oportunidades-de-melhoria", "dispersao-impacto-esforco", "fora-do-escopo"],
    },
    // Na ordem do rito de priorização do cliente: o veredito, a leitura nos
    // critérios do comitê, quanto vale em três cenários, a conta por ideia, a
    // ficha que o rito recebe e os riscos.
    {
      value: "proposta",
      label: "Proposta",
      modulos: [
        "veredito-do-comite",
        "leitura-para-o-comite",
        "cenarios-por-ideia",
        "estimativa-por-melhoria",
        "ficha-de-ideacao",
        "riscos-por-oportunidade",
      ],
    },
    {
      value: "processo",
      label: "Processo",
      grupos: "lista",
      modulos: [
        "desafio-da-sessao",
        ["briefing-da-sessao", "premissas-da-estimativa", "validacoes-humanas", "lacunas-de-conhecimento", "fontes-consultadas"],
        "verificacao",
      ],
    },
  ],
};

// A leitura de voz com proposta: o que o cliente diz, onde a jornada quebra, o
// que mudar e quanto vale. As quatro últimas abas são as do diagnóstico, com
// os mesmos módulos; a primeira é a que a forma tem de própria.
const VOZ: Layout = {
  cabecalho: "cabecalho-da-voz",
  // O que o diagnóstico chama de oportunidade de melhoria, aqui é ação (de régua,
  // de oferta, de canal, de roteiro), e o que lá é benefício, aqui é efeito, porque
  // soma saldo recuperado com ligação e reclamação evitadas.
  rotulos: {
    "matriz-de-impacto": { linha: "Ação" },
    "oportunidades-de-melhoria": { titulo: "Ações propostas" },
    "estimativa-por-melhoria": {
      titulo: "Efeito, custo e prazo",
      item: "Ação",
      ganho: "Efeito",
      ganhoTotal: "Efeito em valor",
    },
    "riscos-por-oportunidade": { titulo: "Riscos por ação" },
  },
  abas: [
    // O tamanho da amostra e a distribuição por dimensão são um assunto só, e
    // por isso dividem o respiro menor do grupo.
    {
      value: "voz",
      label: "Voz do devedor",
      modulos: [["numeros-do-problema", "leitura-da-voz"]],
    },
    { value: "causa-raiz", label: "Causa-raiz", modulos: ["pontos-de-quebra-da-jornada"] },
    // A matriz abre a aba, os cards dizem o que cada ação é e o que ela ataca,
    // a dispersão é a segunda leitura do mesmo campo, e o que saiu por norma ou
    // por política fecha, com o motivo.
    {
      value: "acoes",
      label: "Ações",
      modulos: ["matriz-de-impacto", "oportunidades-de-melhoria", "dispersao-impacto-esforco", "fora-do-escopo"],
    },
    {
      value: "proposta",
      label: "Proposta",
      modulos: ["veredito-do-comite", "estimativa-por-melhoria", "riscos-por-oportunidade"],
    },
    {
      value: "processo",
      label: "Processo",
      grupos: "lista",
      modulos: [
        "desafio-da-sessao",
        ["premissas-da-estimativa", "validacoes-humanas", "lacunas-de-conhecimento", "fontes-consultadas"],
        "verificacao",
      ],
    },
  ],
};

// A descoberta de iniciativa: o gate 2 (Discovery) de uma iniciativa de
// inovação, antes de haver amostra. Abre pelo problema, e não pela solução,
// porque é o que o gate confere primeiro; a solução candidata entra como uma
// alternativa entre outras. Os blocos são os do diagnóstico, com o vocabulário
// da comparação de alternativas. Desde 14/10 a aba Processo abre com os
// insumos da primeira semana (o briefing), o que veio e o que ficou em branco.
const DESCOBERTA: Layout = {
  cabecalho: "cabecalho-da-descoberta",
  rotulos: {
    "pontos-de-quebra-da-jornada": { titulo: "Onde a renegociação quebra", achados: "O que a fonte pública mostra" },
    "matriz-de-impacto": { titulo: "Comparação das alternativas", linha: "Alternativa" },
    "oportunidades-de-melhoria": { titulo: "Alternativas avaliadas" },
    "estimativa-por-melhoria": {
      titulo: "Mercado potencial e modelo de negócio",
      item: "Alternativa",
      ganho: "Valor potencial",
      ganhoTotal: "Valor potencial em 12 meses",
    },
    "riscos-por-oportunidade": { titulo: "Riscos por alternativa" },
    "briefing-da-sessao": { titulo: "Insumos da primeira semana" },
  },
  abas: [
    {
      value: "oportunidade",
      label: "Mapeamento da oportunidade",
      modulos: [["numeros-do-problema", "pontos-de-quebra-da-jornada"]],
    },
    { value: "cliente", label: "Quem é o cliente", modulos: ["perfis-do-cliente"] },
    {
      value: "solucao",
      label: "Solução e parceiro",
      modulos: ["matriz-de-impacto", "oportunidades-de-melhoria", "dispersao-impacto-esforco", "fora-do-escopo"],
    },
    {
      value: "negocio",
      label: "Mercado e modelo de negócio",
      modulos: ["veredito-do-comite", "estimativa-por-melhoria", "riscos-por-oportunidade"],
    },
    {
      value: "processo",
      label: "Processo",
      grupos: "lista",
      modulos: [
        "desafio-da-sessao",
        ["briefing-da-sessao", "premissas-da-estimativa", "validacoes-humanas", "lacunas-de-conhecimento", "fontes-consultadas"],
        "verificacao",
      ],
    },
  ],
};

// O business case do experimento: o gate 3 (Business case). A ordem é a da
// pergunta do gate: o que será testado (a solução), o que se acredita (as
// hipóteses), como se prova (o experimento) e se paga (a viabilidade). Desde
// 14/10 a viabilidade é uma linha por hipótese nos três cenários (a peça do
// diagnóstico), e a estimativa passa a ser a conta no cenário base, com o
// ponto de equilíbrio; antes a linha da estimativa era o cenário.
const CASE: Layout = {
  cabecalho: "cabecalho-do-case",
  rotulos: {
    "matriz-de-impacto": { titulo: "Priorização das hipóteses", linha: "Hipótese" },
    "oportunidades-de-melhoria": { titulo: "Declaração de hipóteses e benefícios" },
    "cenarios-por-ideia": { titulo: "Cenários de viabilidade", linha: "Hipótese" },
    "estimativa-por-melhoria": {
      titulo: "A conta no cenário base",
      item: "Hipótese",
      ganho: "Benefício",
      ganhoTotal: "Benefício no cenário base",
    },
    "riscos-por-oportunidade": { titulo: "Riscos por hipótese" },
    "briefing-da-sessao": { titulo: "Insumos da primeira semana" },
  },
  abas: [
    { value: "solucao", label: "Solução detalhada", modulos: ["jornada-da-solucao"] },
    {
      value: "hipoteses",
      label: "Hipóteses e benefícios",
      modulos: ["matriz-de-impacto", "oportunidades-de-melhoria", "dispersao-impacto-esforco", "fora-do-escopo"],
    },
    { value: "experimento", label: "Indicadores de sucesso", modulos: ["plano-de-teste", "indicadores-de-sucesso"] },
    {
      value: "viabilidade",
      label: "Viabilidade financeira",
      modulos: ["veredito-do-comite", "cenarios-por-ideia", "estimativa-por-melhoria", "riscos-por-oportunidade"],
    },
    {
      value: "processo",
      label: "Processo",
      grupos: "lista",
      modulos: [
        "desafio-da-sessao",
        ["briefing-da-sessao", "premissas-da-estimativa", "validacoes-humanas", "lacunas-de-conhecimento", "fontes-consultadas"],
        "verificacao",
      ],
    },
  ],
};

// A leitura do canal e proposta (08/10): o entregável de um squad que lê, a
// cada ciclo, os sinais de um canal de distribuição com uma régua. Abre pela
// leitura (uma seção por dimensão da régua, a peça da pesquisa quali), diz onde
// o grupo ganha e perde (os achados e as divergências), prioriza as ações no
// canal e fecha com a proposta, como o diagnóstico. O que a forma tem de
// próprio é a aba Próximo ciclo: os indicadores do case, o plano do comitê
// virado em vigia do ciclo e as perguntas que só o cliente responde. É o que
// torna a recorrência visível, e por isso as lacunas saem da aba Processo.
const CANAL: Layout = {
  cabecalho: "cabecalho-do-diagnostico",
  rotulos: {
    "matriz-de-impacto": { linha: "Ação" },
    "oportunidades-de-melhoria": { titulo: "Ações no canal" },
    "estimativa-por-melhoria": {
      titulo: "Efeito, custo e prazo",
      item: "Ação",
      ganho: "Efeito",
      ganhoTotal: "Efeito em valor",
    },
    "riscos-por-oportunidade": { titulo: "Riscos por ação" },
    "indicadores-de-sucesso": { titulo: "Indicadores do ciclo" },
    "plano-de-acao": {
      titulo: "Vigia do ciclo",
      item: "Sinal",
      acao: "O que fazer",
      responsavel: "Quem vigia",
      parceiro: "De onde vem",
    },
    "lacunas-de-conhecimento": { titulo: "Perguntas ao cliente" },
  },
  abas: [
    // Os números em destaque e a leitura por dimensão são um assunto só, e por
    // isso dividem o respiro menor do grupo.
    {
      value: "leitura",
      label: "Leitura do ciclo",
      modulos: [["numeros-em-destaque", "leitura-por-tema"]],
    },
    // Em gráfico desde 09/10: o mapa por região e um cartão por achado, cada
    // um com o gráfico que prova a frase. A lista de achados em texto saiu: o
    // título de cada cartão É o achado.
    { value: "posicao", label: "Onde ganha e perde", modulos: ["mapa-por-regiao", "achados-em-graficos"] },
    {
      value: "acoes",
      label: "Ações no canal",
      modulos: ["matriz-de-impacto", "oportunidades-de-melhoria", "dispersao-impacto-esforco", "fora-do-escopo"],
    },
    {
      value: "proposta",
      label: "Proposta",
      modulos: ["veredito-do-comite", "estimativa-por-melhoria", "riscos-por-oportunidade"],
    },
    {
      value: "proximo-ciclo",
      label: "Próximo ciclo",
      modulos: ["indicadores-de-sucesso", "plano-de-acao", "lacunas-de-conhecimento"],
    },
    {
      value: "processo",
      label: "Processo",
      grupos: "lista",
      modulos: ["desafio-da-sessao", ["premissas-da-estimativa", "validacoes-humanas", "fontes-consultadas"], "verificacao"],
    },
  ],
};

// A ideação da solução (15/10): a ideia escolhida no diagnóstico vira projeto,
// na ordem do rito do cliente: o objetivo com os KRs e o BP, o cenário atual
// contra o escopo proposto com as premissas do projeto, o checklist e os
// requisitos com o fluxo funcional e o que ficou fora, a componentização e os
// custos e prazos. A aba Processo é a do diagnóstico. A jornada da solução do
// case entra como fluxo funcional, pelos rótulos.
const SOLUCAO: Layout = {
  cabecalho: "cabecalho-da-solucao",
  rotulos: {
    "jornada-da-solucao": { titulo: "Fluxo funcional", achados: "Do que o fluxo depende" },
  },
  abas: [
    { value: "objetivo", label: "Objetivo", modulos: ["objetivo-e-motivador", "krs-e-bc"] },
    { value: "escopo", label: "Cenário e escopo", modulos: ["cenario-e-escopo", "premissas-do-projeto"] },
    {
      value: "requisitos",
      label: "Requisitos",
      modulos: ["checklist-funcional", "requisitos-funcionais", "jornada-da-solucao", "fora-do-escopo"],
    },
    { value: "componentes", label: "Componentização", modulos: ["componentes-impactados"] },
    { value: "custos", label: "Custos e prazos", modulos: ["custos-e-prazos-por-area"] },
    {
      value: "processo",
      label: "Processo",
      grupos: "lista",
      modulos: [
        "desafio-da-sessao",
        ["briefing-da-sessao", "premissas-da-estimativa", "validacoes-humanas", "lacunas-de-conhecimento", "fontes-consultadas"],
        "verificacao",
      ],
    },
  ],
};

export const LAYOUTS: Record<Exclude<DeliverableKind, "unknown">, Layout> = {
  opportunity: OPPORTUNITY,
  ideation: IDEATION,
  crisis: CRISIS,
  "concept-sprint": CONCEPT_SPRINT,
  consulta: CONSULTA,
  diagnostico: DIAGNOSTICO,
  voz: VOZ,
  descoberta: DESCOBERTA,
  case: CASE,
  canal: CANAL,
  solucao: SOLUCAO,
};
