/**
 * MODULOS — o registro: chave do módulo → { componente, adapter, aba, rotulo }.
 *
 * A chave é o slug do módulo, o MESMO que nomeia a pasta
 * `library/visual-artifacts/modulos/<slug>/` no corpus e que o `modulo.yaml`
 * de lá declara em `componente:`. É por esse nome que o parser do motor
 * (`corpus/graph.py`) confere que todo módulo do corpus tem quem o desenhe —
 * contra o JSON que `scripts/dev/exportar-registro-modulos.mjs` gera daqui.
 * Renomear uma chave aqui é renomear a pasta lá, no mesmo commit.
 *
 * Por que a maioria é específica de uma forma (`ranking-de-ideias`,
 * `ranking-de-conceitos`) e não um `ranking` genérico: o bloco React é o
 * mesmo (`RankingBars`), mas o contrato — o pedaço do `.context.json` que o
 * motor manda ao modelo — não é: `ideation` pede `viabilidade`, o comitê pede
 * `esforco`, o sprint semeia `score: 0`. O módulo é contrato + componente; o
 * bloco é só a metade de render. Só os módulos do sistema (verificação,
 * experts), com contrato vazio, são compartilhados.
 *
 * Quais abas existem, com que rótulo e em que ordem, é do layout de cada forma
 * (`layouts.ts`); o módulo só diz em qual delas mora.
 */

import type { Modulo } from "./types";
import * as cabecalhos from "./cabecalhos";
import * as comite from "./comite";
import * as compartilhados from "./compartilhados";
import * as consulta from "./consulta";
import * as crise from "./crise";
import * as descoberta from "./descoberta";
import * as diagnostico from "./diagnostico";
import * as graficos from "./graficos";
import * as ideacao from "./ideacao";
import * as pesquisa from "./pesquisa";
import * as solucao from "./solucao";
import * as sprint from "./sprint";
import * as voz from "./voz";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- o registro guarda a forma larga; cada módulo é escrito na estreita
type Qualquer = Modulo<any, any>;

export const MODULOS: Record<string, Qualquer> = {
  // ── cabeçalhos ──
  "cabecalho-do-comite": cabecalhos.cabecalhoDoComite,
  "cabecalho-da-ideacao": cabecalhos.cabecalhoDaIdeacao,
  "cabecalho-da-crise": cabecalhos.cabecalhoDaCrise,
  "cabecalho-do-sprint": cabecalhos.cabecalhoDoSprint,

  // ── sistema (contrato vazio; o motor injeta ou o meta traz) ──
  verificacao: compartilhados.verificacao,
  "experts-da-sessao": compartilhados.expertsDaSessao,
  "desafio-da-sessao": compartilhados.desafioDaSessao,

  // ── comitê de oportunidades ──
  "veredito-do-comite": comite.vereditoDoComite,
  "plano-de-acao": comite.planoDeAcao,
  "riscos-por-oportunidade": comite.riscosPorOportunidade,
  "ideias-descartadas": comite.ideiasDescartadas,
  "matriz-de-priorizacao": comite.matrizDePriorizacao,
  "criterios-de-priorizacao": comite.criteriosDePriorizacao,
  "cartoes-de-oportunidade": comite.cartoesDeOportunidade,
  eliminados: comite.eliminados,
  "dispersao-impacto-esforco": comite.dispersaoImpactoEsforco,
  enquadramento: comite.enquadramento,
  "percurso-do-comite": comite.percursoDoComite,

  // ── ideação ──
  "recomendacao-da-ideacao": ideacao.recomendacaoDaIdeacao,
  "ideias-por-lente": ideacao.ideiasPorLente,
  "ranking-de-ideias": ideacao.rankingDeIdeias,
  "matriz-de-decisao": ideacao.matrizDeDecisao,
  "criterios-de-avaliacao": ideacao.criteriosDeAvaliacao,
  "plano-de-teste": ideacao.planoDeTeste,
  "enquadramento-da-ideacao": ideacao.enquadramentoDaIdeacao,
  "critica-por-pares": ideacao.criticaPorPares,
  "decisao-da-ideacao": ideacao.decisaoDaIdeacao,

  // ── simulação de impactos ──
  "recomendacao-estrategica": crise.recomendacaoEstrategica,
  "mapa-de-impactos": crise.mapaDeImpactos,
  "leitura-transversal": crise.leituraTransversal,
  "deliberacao-por-especialista": crise.deliberacaoPorEspecialista,
  "enquadramento-da-crise": crise.enquadramentoDaCrise,
  "percurso-da-crise": crise.percursoDaCrise,

  // ── sprint de conceito ──
  "veredito-do-sprint": sprint.vereditoDoSprint,
  "ranking-de-conceitos": sprint.rankingDeConceitos,
  "dispersao-de-conceitos": sprint.dispersaoDeConceitos,
  "matriz-360": sprint.matriz360,
  "criterios-360": sprint.criterios360,
  "cartoes-de-conceito": sprint.cartoesDeConceito,
  territorios: sprint.territorios,
  "percurso-do-sprint": sprint.percursoDoSprint,

  // ── pesquisa quali (25/09): a síntese da pesquisa em componentes. Nenhum
  //    squad os preenche; a tela da pesquisa preenche, e as peças servem a
  //    outros entregáveis, por isso o nome diz a função e não a origem ──
  "cabecalho-da-pesquisa": pesquisa.cabecalhoDaPesquisa,
  "objetivo-da-pesquisa": pesquisa.objetivoDaPesquisa,
  "personas-ouvidas": pesquisa.personasOuvidas,
  "perfil-da-amostra": pesquisa.perfilDaAmostra,
  "resposta-ao-objetivo": pesquisa.respostaAoObjetivo,
  "achados-principais": pesquisa.achadosPrincipais,
  "numeros-em-destaque": pesquisa.numerosEmDestaque,
  "citacao-em-destaque": pesquisa.citacaoEmDestaque,
  divergencias: pesquisa.divergencias,
  "leitura-por-tema": pesquisa.leituraPorTema,

  // ── onde ganha e perde, em gráfico (09/10): o mapa por região e o achado com
  //    o gráfico que o prova. Nasceram na leitura do canal; o nome diz a forma ──
  "mapa-por-regiao": graficos.mapaPorRegiao,
  "achados-em-graficos": graficos.achadosEmGraficos,

  // ── consulta com fonte (28/09): o caderno de respostas de um squad que
  //    responde só com o dossiê; cada resposta com fonte, confiança, lacuna e
  //    escalonamento ──
  "cabecalho-da-consulta": consulta.cabecalhoDaConsulta,
  "respostas-com-fonte": consulta.respostasComFonte,
  "divergencias-entre-documentos": consulta.divergenciasEntreDocumentos,
  "lacunas-de-conhecimento": consulta.lacunasDeConhecimento,
  escalonamento: consulta.escalonamento,
  "fontes-consultadas": consulta.fontesConsultadas,

  // ── diagnóstico com proposta (02/10): onde o problema nasce, o que mudar e
  //    quanto vale. O veredito, o risco por oportunidade e a dispersão são os
  //    do comitê; as lacunas e as fontes, os da consulta ──
  "cabecalho-do-diagnostico": diagnostico.cabecalhoDoDiagnostico,
  "numeros-do-problema": diagnostico.numerosDoProblema,
  "pontos-de-erro-da-jornada": diagnostico.pontosDeErroDaJornada,
  "matriz-de-impacto": diagnostico.matrizDeImpacto,
  "oportunidades-de-melhoria": diagnostico.oportunidadesDeMelhoria,
  "fora-do-escopo": diagnostico.foraDoEscopo,
  "estimativa-por-melhoria": diagnostico.estimativaPorMelhoria,
  "premissas-da-estimativa": diagnostico.premissasDaEstimativa,
  "validacoes-humanas": diagnostico.validacoesHumanas,
  // 13/10: o que o squad genérico de diagnóstico passou a entregar ao rito de
  // priorização do cliente: o mercado, a leitura nos critérios do comitê, os
  // três cenários, a ficha de ideação e o briefing pergunta a pergunta.
  "referencias-de-mercado": diagnostico.referenciasDeMercado,
  "leitura-para-o-comite": diagnostico.leituraParaOComite,
  "cenarios-por-ideia": diagnostico.cenariosPorIdeia,
  "ficha-de-ideacao": diagnostico.fichaDeIdeacao,
  "briefing-da-sessao": diagnostico.briefingDaSessao,

  // ── leitura de voz com proposta: o diagnóstico com uma aba na frente. Só o
  //    cabeçalho, a leitura por dimensão e o título dos pontos de quebra são
  //    próprios; o resto é o do diagnóstico ──
  "cabecalho-da-voz": voz.cabecalhoDaVoz,
  "leitura-da-voz": voz.leituraDaVoz,
  "pontos-de-quebra-da-jornada": voz.pontosDeQuebraDaJornada,

  // ── descoberta de iniciativa e business case do experimento: o diagnóstico
  //    com outra frente. Os perfis reusam o desenho da leitura da voz e a
  //    jornada reusa o card do ponto de erro; só os indicadores têm bloco
  //    próprio ──
  "cabecalho-da-descoberta": descoberta.cabecalhoDaDescoberta,
  "perfis-do-cliente": descoberta.perfisDoCliente,
  "prototipo-de-baixa-resolucao": descoberta.prototipoDeBaixaResolucao,
  "cabecalho-do-case": descoberta.cabecalhoDoCase,
  "jornada-da-solucao": descoberta.jornadaDaSolucao,
  "indicadores-de-sucesso": descoberta.indicadoresDeSucesso,

  // ── ideação da solução (15/10): a ideia escolhida no diagnóstico escrita
  //    como projeto, na forma do rito do cliente. A jornada da solução é a do
  //    case (como fluxo funcional), o fora do escopo e a aba Processo são os
  //    do diagnóstico; o resto é próprio ──
  "cabecalho-da-solucao": solucao.cabecalhoDaSolucao,
  "objetivo-e-motivador": solucao.objetivoEMotivador,
  "krs-e-bc": solucao.krsEBc,
  "cenario-e-escopo": solucao.cenarioEEscopo,
  "premissas-do-projeto": solucao.premissasDoProjeto,
  "checklist-funcional": solucao.checklistFuncional,
  "requisitos-funcionais": solucao.requisitosFuncionais,
  "componentes-impactados": solucao.componentesImpactados,
  "custos-e-prazos-por-area": solucao.custosEPrazosPorArea,
};
