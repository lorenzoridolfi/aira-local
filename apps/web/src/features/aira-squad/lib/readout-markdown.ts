/**
 * readoutToMarkdown — download adaptado do entregável.
 *
 * Gera um .md estruturado a partir do MESMO ReadoutData que alimenta a tela, com
 * a linguagem de cada seção (não um dump do HTML). Só entram campos com conteúdo
 * real — o "não disponível" do motor nunca vai pro arquivo. É o que dá ao usuário
 * um arquivo legível e editável, em vez de markup cru.
 */

import type {
  CanalData,
  GraficoDoAchado,
  RegiaoDoBrasil,
  CommitteeConceito,
  CommitteeCriterioSucesso,
  CommitteeLentes,
  CommitteePlanoAcao,
  CommitteePrimeiraAcao,
  CommitteeRisco,
  ConceptIdeationConceito,
  ConceptIdeationData,
  ConceptIdeationLente,
  ConceptIdeationRankingItem,
  ConceptIdeationTerritorio,
  ConsultaData,
  ConsultaDivergencia,
  ConsultaEscalonamento,
  ConsultaLacuna,
  ConsultaResposta,
  CrisisCommitteeData,
  DeliverableData,
  DiagnosticoDetalhe,
  DiagnosticoEstimativa,
  DiagnosticoEstimativaItem,
  DiagnosticoOportunidade,
  DiagnosticoPontoDeErro,
  DiagnosticoPremissa,
  DiagnosticoPropostaData,
  DiagnosticoValidacao,
  IdeacaoDaSolucaoData,
  OpportunityCommitteeData,
  PesquisaQualiCitacao,
  PesquisaQualiTema,
  ReadoutCriterio,
  ReadoutData,
  ReadoutDecisao,
  ReadoutMatrizRow,
  ReadoutRankingItem,
  ReadoutResponsavel,
} from "./squad-engine";
import type {
  CaseData,
  DescobertaData,
  EtapaDaSolucao,
  IndicadorDeSucesso,
  PerfilDoCliente,
  PublicoDoCliente,
} from "../readout-modules/descoberta";
import type { VozCategoria, VozDaCobrancaData, VozDimensao } from "../readout-modules/voz";
import { CONFIANCA as CONFIANCA_DA_RESPOSTA, NATUREZA } from "../readout-modules/consulta";
import {
  cleanList,
  COMMITTEE_LENS_ORDER,
  conceptKey,
  deepCleanRefs,
  has,
  isCanalData,
  isCaseData,
  isConceptIdeationData,
  isConsultaData,
  isCrisisData,
  isDescobertaData,
  isDiagnosticoData,
  isIdeationData,
  isOpportunityData,
  isSolucaoData,
  isVozData,
  list,
  num,
  orderCommitteeMatrix,
  plural,
  readoutTitle,
  text,
} from "./readout";

/* ── primitivas de montagem de markdown ───────────────────────────────────────
   As receitas montam sempre as mesmas formas: título + seções, listas, blocos
   condicionais. Cada primitiva devolve as linhas prontas (ou nenhuma) em vez de
   empurrar dentro de um `if`. É isso que tira o aninhamento — e a complexidade
   cognitiva — de dentro dos geradores. */

type Lines = string[];

/** Uma linha de texto cru (com prefixo opcional), só quando tem conteúdo real. */
function textLines(value: unknown, prefix = ""): Lines {
  return has(value) ? [`${prefix}${value.trim()}`] : [];
}

/** `**valor**` numa linha própria; nada quando não tem conteúdo real. */
function boldLines(value: unknown, suffix = ""): Lines {
  return has(value) ? [`**${value.trim()}**${suffix}`] : [];
}

/** `**Rótulo:** valor`, com prefixo/sufixo opcionais; nada sem conteúdo real. */
function labeled(label: string, value: unknown, prefix = "", suffix = ""): Lines {
  return has(value) ? [`${prefix}**${label}:** ${value.trim()}${suffix}`] : [];
}

/** Citação em bloco (`> …`) seguida de linha em branco. */
function quoteLines(value: unknown): Lines {
  return has(value) ? [`> ${value.trim()}`, ""] : [];
}

/** `### Título` + corpo em prosa; nada quando o corpo não tem conteúdo real. */
function sectionLines(title: string, body: unknown): Lines {
  return has(body) ? [`### ${title}`, body.trim(), ""] : [];
}

/** `### Título` + linhas já formatadas; nada quando não sobrou linha nenhuma. */
function listSection(title: string, lines: Lines): Lines {
  return lines.length ? [`### ${title}`, ...lines, ""] : [];
}

/** `### Título` + um `- item` por entrada. */
function bulletSection(title: string, items: string[]): Lines {
  return listSection(title, items.map((i) => `- ${i}`));
}

/** `### Título` + lista numerada. */
function numberedSection(title: string, items: string[]): Lines {
  return listSection(title, items.map((item, i) => `${i + 1}. ${item}`));
}

/** `## Título` + os blocos da seção, quando a seção tem o que mostrar. */
function groupSection(when: unknown, title: string, ...blocks: Lines[]): Lines {
  return when ? [`## ${title}`, "", ...blocks.flat()] : [];
}

/** `## Título` colado na lista — sem a linha em branco que o `groupSection`
    insere. É a forma que o sprint de conceitos usa no ranking. */
function tightGroup(title: string, lines: Lines): Lines {
  return lines.length ? [`## ${title}`, ...lines, ""] : [];
}

/** Tabela markdown pronta: cabeçalho, separador e linhas. */
function tableLines(head: string[], rows: string[][]): Lines {
  return [
    `| ${head.join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((cells) => `| ${cells.join(" | ")} |`),
  ];
}

/** `- item` para cada entrada de uma lista atribuída a um autor. */
function namedBulletBlocks(entries: { nome: string; itens: string[] }[]): Lines {
  return entries.flatMap((e) => [`### ${e.nome}`, ...e.itens.map((i) => `- ${i}`), ""]);
}

/** `**Experts na sessão:** …` — rodapé de autoria das receitas com membros. */
function expertsLines(members: { name: string }[]): Lines {
  return members.length ? [`**Experts na sessão:** ${members.map((m) => m.name).join(", ")}`, ""] : [];
}

/** Fecha o arquivo: colapsa linhas em branco repetidas e garante o \n final. */
function finish(out: Lines): string {
  return out.join("\n").replaceAll(/\n{3,}/g, "\n\n").trim() + "\n";
}

/** Fecha o arquivo preservando o espaçamento cru — só apara as pontas. Receitas
    que nasceram sem o colapso mantêm o respiro que já entregavam. */
function finishRaw(out: Lines): string {
  return `${out.join("\n").trim()}\n`;
}

/* ── blocos compartilhados entre as receitas ──────────────────────────────── */

/** `### Título[: nome]` + descrição + rótulos extras. Nada quando não há nem
    nome nem descrição — o resto do bloco pende desses dois. */
function recommendationBlock(title: string, name: unknown, description: unknown, extras: Lines): Lines {
  if (!has(name) && !has(description)) return [];
  const nameSuffix = has(name) ? `: ${name.trim()}` : "";
  return [`### ${title}${nameSuffix}`, ...textLines(description), ...extras, ""];
}

/** Sufixo ` (nota: N)` do ranking; vazio quando a nota não veio. */
function scoreSuffix(value: unknown): string {
  const score = num(value);
  return score !== null ? ` (nota: ${score})` : "";
}

/** `### Título` + ranking numerado, com nota e marcação do vencedor. */
function rankingSection(title: string, ranking: ReadoutRankingItem[], winnerSuffix: string): Lines {
  return listSection(
    title,
    ranking.map((r, i) => `${i + 1}. ${text(r.ideia)}${scoreSuffix(r.score)}${r.vencedora ? winnerSuffix : ""}`),
  );
}

/** Cabeçalho de coluna da matriz: nome do critério + peso, quando há peso. */
function criterionHead(c: ReadoutCriterio): string {
  const peso = num(c.peso);
  const pesoSuffix = peso !== null ? ` (peso ${peso})` : "";
  return `${text(c.nome)}${pesoSuffix}`;
}

/** Uma célula de tabela markdown. O "|" do conteúdo abriria uma coluna
 *  fantasma e a quebra de linha encerraria a linha da tabela no meio — as duas
 *  desalinham TODAS as linhas seguintes, e o texto do motor é prosa livre
 *  (descrição de impacto, ação/dependência), não campo curto controlado. */
function cell(value: unknown): string {
  const v = text(value);
  if (!v) return "—";
  return v.replaceAll("|", "\\|").replaceAll(/\s*\n+\s*/g, " ").trim();
}

/** Célula numérica da matriz; "·" quando a nota não veio. */
function cellValue(value: unknown): string {
  const n = num(value);
  return n !== null ? String(n) : "·";
}

/** `### Título` + matriz critérios × ideias. Sem critérios não há tabela. */
function matrixSection(
  title: string,
  firstColumn: string,
  criterios: ReadoutCriterio[],
  matriz: ReadoutMatrizRow[],
): Lines {
  if (!matriz.length || !criterios.length) return [];
  const head = [firstColumn, ...criterios.map(criterionHead), "Total"];
  const rows = matriz.map((row) => [
    text(row.ideia) + (row.vencedora ? " ⭐" : ""),
    ...criterios.map((_, ci) => cellValue(list(row.celulas)[ci])),
    cellValue(row.total),
  ]);
  return [`### ${title}`, ...tableLines(head, rows), ""];
}

/** Rótulos do bloco de priorização — a única coisa que muda entre as receitas. */
interface PriorityLabels {
  ranking: string;
  winner: string;
  matrix: string;
  column: string;
}

/** Ranking + matriz de decisão: o mesmo bloco na ideação e no comitê, só com
    rótulos diferentes. Devolve as listas filtradas junto porque quem chama
    precisa delas para decidir se a seção inteira aparece. */
function priorityBlocks(decisao: ReadoutDecisao, labels: PriorityLabels) {
  const ranking = list(decisao.ranking).filter((r) => has(r.ideia));
  const criterios = list(decisao.criterios).filter((c) => has(c.nome));
  const matriz = list(decisao.matriz).filter((m) => has(m.ideia));
  return {
    ranking,
    matriz,
    lines: [
      ...rankingSection(labels.ranking, ranking, labels.winner),
      ...matrixSection(labels.matrix, labels.column, criterios, matriz),
    ],
  };
}

/** `- **quem:** o que` do plano de ação; sem autor, some o negrito. */
function ownerLine(r: ReadoutResponsavel): string {
  const quem = text(r.quem);
  const quemPrefix = quem ? `**${quem}:** ` : "";
  return `- ${quemPrefix}${text(r.o_que) ?? ""}`.trimEnd();
}

/** O plano de teste: a hipótese, o formato, com quem, o que medir, quem toca o
    quê, os recursos e os riscos de adoção. É o plano de ação da ideação e o
    plano de teste do case. Nada quando o plano não traz conteúdo. */
function planoDeTesteLines(plano: ReadoutData["plano"] | undefined): Lines {
  const p = plano ?? ({} as ReadoutData["plano"]);
  const responsaveis = list(p.responsaveis).filter((r) => has(r.quem) || has(r.o_que));
  const recursos = cleanList(p.recursos);
  const riscos = cleanList(p.riscos_adocao);
  const vivo =
    has(p.hipotese_central) ||
    has(p.formato_teste) ||
    has(p.com_quem) ||
    has(p.o_que_medir) ||
    responsaveis.length ||
    recursos.length ||
    riscos.length;
  if (!vivo) return [];
  return [
    ...labeled("Hipótese central", p.hipotese_central, "", "\n"),
    ...labeled("Formato do teste", p.formato_teste),
    ...labeled("Com quem testar", p.com_quem),
    ...labeled("O que medir", p.o_que_medir),
    "",
    ...listSection("Quem toca o quê", responsaveis.map(ownerLine)),
    ...bulletSection("Recursos necessários", recursos),
    ...bulletSection("Riscos de adoção", riscos),
  ];
}

/** Nota "Pergunta original" do cabeçalho: só quando difere do HMW. */
function originalQuestionNote(hmw?: string, question?: string): string | undefined {
  return question && question !== hmw ? `Pergunta original: ${question}` : undefined;
}

export function readoutToMarkdown(data: ReadoutData): string {
  const s = data.sintese ?? ({} as ReadoutData["sintese"]);
  const decisao = data.decisao ?? ({} as ReadoutData["decisao"]);
  const bastidores = data.bastidores ?? ({} as ReadoutData["bastidores"]);
  const plano = planoDeTesteLines(data.plano);

  const hmw = text(data.problem_statement_hmw);
  const question = text(data.meta?.question);

  const inventario = list(bastidores.ideias_por_participante)
    .map((p) => ({ nome: text(p.nome) ?? "Participante", itens: cleanList(p.ideias) }))
    .filter((p) => p.itens.length > 0);

  const prio = priorityBlocks(decisao, {
    ranking: "Ranking das ideias",
    winner: " (vencedora)",
    matrix: "Matriz de decisão",
    column: "Ideia",
  });

  const criticaPorAutor = list(bastidores.critica_por_participante).filter(
    (c) => has(c.nome) && has(c.critica),
  );
  const members = list(data.meta?.members).filter((m) => has(m.name));

  const sinteseBody =
    has(s.nome_da_recomendacao) ||
    has(s.descricao_recomendacao) ||
    has(s.racional) ||
    has(s.primeira_acao) ||
    has(s.concordancias) ||
    has(s.divergencias) ||
    has(s.pontos_cegos) ||
    has(s.criterios_sucesso);

  const bastBody =
    has(bastidores.resumo_problem_definition) ||
    has(bastidores.critica_resumida) ||
    criticaPorAutor.length > 0 ||
    has(bastidores.resumo_decisao) ||
    members.length;

  return finish([
    ...headerLines(data, hmw, originalQuestionNote(hmw, question)),

    ...groupSection(
      sinteseBody,
      "Síntese",
      recommendationBlock("Conceito recomendado", s.nome_da_recomendacao, s.descricao_recomendacao, [
        ...labeled("Por que venceu", s.racional, "\n"),
        ...labeled("Primeira ação", s.primeira_acao, "\n"),
      ]),
      sectionLines("Onde a equipe converge", s.concordancias),
      sectionLines("Onde ainda diverge", s.divergencias),
      sectionLines("Pontos cegos que apareceram", s.pontos_cegos),
      sectionLines("Como saber se deu certo", s.criterios_sucesso),
    ),

    ...groupSection(inventario.length, "Ideias levantadas", namedBulletBlocks(inventario)),

    /* A "nota sobre as pontuações" (`nota_discrepancias`) saiu em 2026-08-11:
       era o motor perguntando ao leitor o que ele mesmo já tinha respondido. */
    ...groupSection(prio.ranking.length || prio.matriz.length, "Priorização", prio.lines),

    ...groupSection(plano.length, "Plano de ação", plano),

    ...groupSection(
      bastBody,
      "Bastidores",
      sectionLines("Como o problema foi enquadrado", bastidores.resumo_problem_definition),
      sectionLines("Crítica cega por pares", bastidores.critica_resumida),
      listSection(
        "A crítica de cada lente",
        criticaPorAutor.map((c) => `- **${text(c.nome)}:** ${text(c.critica)}`),
      ),
      sectionLines("Como o time decidiu", bastidores.resumo_decisao),
      expertsLines(members),
    ),
  ]);
}

/* ── helpers compartilhados pelas outras receitas ─────────────────────────── */

/** Cabeçalho comum: título, manchete (`> …`), nota de contexto e assinatura. */
function headerLines(data: DeliverableData, lead?: string, leadNote?: string): Lines {
  const metaParts = [text(data.meta?.squad), text(data.meta?.date)].filter(Boolean);
  return [
    `# ${readoutTitle(data)}`,
    "",
    ...(lead ? [`> ${lead}`] : []),
    ...(leadNote ? [leadNote] : []),
    ...(metaParts.length ? ["", `_${metaParts.join(" · ")}_`] : []),
    "",
  ];
}

/** A faixa de números em destaque: `- **valor** rótulo`, uma linha cada, e a
    linha em branco que a fecha. Nada quando nenhum número veio. */
function numerosLines(numeros: { valor?: string; rotulo?: string }[] | undefined): Lines {
  const comValor = list(numeros).filter((n) => has(n.valor));
  return comValor.length ? [...comValor.map((n) => `- **${text(n.valor)}** ${text(n.rotulo) ?? ""}`.trimEnd()), ""] : [];
}

/** Nota "Pergunta: …" do cabeçalho das receitas que abrem pela pergunta. */
function questionNote(data: DeliverableData): string | undefined {
  const question = text(data.meta?.question);
  return question ? `Pergunta: ${question}` : undefined;
}

/* ── opportunity-committee ────────────────────────────────────────────────── */

/** Ficha de um conceito do mapa: título com rank, síntese, meta, lentes e passo.
 *
 * `conceito` e não `descricao`: o motor SEMPRE emitiu `conceito` — a síntese
 * unificada da oportunidade, "o que o banco efetivamente construiria" — e o
 * campo `descricao` que o export lia antes nunca existiu no schema, então esta
 * linha saía sempre vazia. */
function committeeConceptLines(c: CommitteeConceito): Lines {
  const rank = num(c.rank);
  const impacto = num(c.impacto);
  const esforco = num(c.esforco);
  const meta = [
    has(c.maturidade) ? `Maturidade: ${c.maturidade.trim()}` : null,
    has(c.sizing) ? `Sizing: ${c.sizing.trim()}` : null,
    impacto !== null ? `Impacto: ${impacto}` : null,
    esforco !== null ? `Esforço: ${esforco}` : null,
  ].filter(Boolean);
  return [
    `### ${text(c.nome)}${rank !== null ? ` (#${rank})` : ""}`,
    ...textLines(c.conceito),
    ...labeled("Por que", c.justificativa, "\n"),
    ...(meta.length ? [`\n_${meta.join(" · ")}_`] : []),
    ...conceptLensLines(c.lentes),
    ...labeled("Parceiro sugerido", c.parceiro_sugerido, "\n"),
    ...labeled("Próximo passo", c.proximo_passo, "\n"),
    "",
  ];
}

/** As lentes de um conceito na ordem de leitura ÚNICA com a tela
    (`COMMITTEE_LENS_ORDER`). Divergir da tela aqui seria defeito de leitura. */
function conceptLensLines(lentes: CommitteeLentes | undefined): Lines {
  if (!lentes) return [];
  const notas = COMMITTEE_LENS_ORDER.map(([k, label]) => {
    const v = num(lentes[k]);
    return v !== null ? `${label} ${v}` : null;
  }).filter(Boolean);
  return notas.length ? [`\n**Lentes:** ${notas.join(" · ")}`] : [];
}

/** Os riscos de UM conceito, como itens rotulados sob o nome dele. */
function riskItemLines(r: CommitteeRisco): Lines {
  return [
    ...textLines(r.nivel, "- Nível: "),
    ...textLines(r.regulatorio, "- Regulatório: "),
    ...textLines(r.mercado, "- Mercado: "),
    ...textLines(r.tecnico, "- Técnico/operacional: "),
    ...textLines(r.mitigacao, "- Mitigação: "),
  ];
}

/** Riscos ANINHADOS por oportunidade, na ordem dos conceitos do mapa.
 *
 * O join é tolerante (`conceptKey`): os dois blocos nomeiam o mesmo conceito
 * com variações — prefixo de cluster, acento, caixa. O risco cujo conceito não
 * casa com nenhum não some: o validator pode ter eliminado o conceito antes da
 * matriz, e a restrição que o eliminou é justamente o que o leitor precisa ver.
 * Ela sai num bloco próprio, no fim. */
function risksByConceptLines(conceitos: CommitteeConceito[], linhas: CommitteeRisco[]): Lines {
  if (!linhas.length) return [];
  const chaves = conceitos.map((c) => conceptKey(c.nome));
  const casa = (k: string) =>
    chaves.findIndex((c) => c !== "" && (c === k || c.includes(k) || k.includes(c)));

  const porConceito = conceitos.flatMap((c, i) => {
    const doConceito = linhas.filter((r) => casa(conceptKey(r.conceito)) === i);
    if (!doConceito.length) return [];
    return [`**${text(c.nome)}**`, ...doConceito.flatMap(riskItemLines), ""];
  });

  const orfaos = linhas.filter((r) => casa(conceptKey(r.conceito)) === -1);
  const orfaoLines = orfaos.length
    ? [
        "**Riscos de conceitos descartados antes da priorização**",
        ...orfaos.map((r) => `- ${text(r.conceito)}${has(r.regulatorio) ? ` — ${text(r.regulatorio)}` : ""}`),
        "",
      ]
    : [];

  return ["### Riscos e restrições regulatórias por oportunidade", "", ...porConceito, ...orfaoLines];
}

/** `- conceito: complemento` — o complemento some quando não tem conteúdo. */
function pairBullet(head: unknown, tail: unknown): string {
  const tailSuffix = has(tail) ? `: ${tail.trim()}` : "";
  return `- ${text(head)}${tailSuffix}`;
}

/** A ÚNICA ação que destrava o conceito vencedor. O plano de ação abaixo são os
    passos subsequentes; esta é a "próxima ação concreta, uma só, em destaque"
    da estrutura canônica de readout. */
function firstActionLines(pa: CommitteePrimeiraAcao | undefined): Lines {
  if (!pa || !has(pa.acao)) return [];
  return [
    "### Primeira ação",
    text(pa.acao) as string,
    ...textLines(pa.responsavel, "- Responsável: "),
    ...textLines(pa.recursos, "- Recursos: "),
    "",
  ];
}

/** Critério qualitativo: a comparação e a direção, nunca número, limiar, prazo
    ou investimento — a sessão não produz base para meta. */
function successCriterionLines(cs: CommitteeCriterioSucesso | undefined): Lines {
  if (!cs || !has(cs.hipotese)) return [];
  return [
    "### Critério de sucesso",
    text(cs.hipotese) as string,
    ...textLines(cs.o_que_medir, "- O que medir: "),
    ...textLines(cs.comparado_a, "- Comparado a: "),
    ...textLines(cs.direcao, "- Direção: "),
    "",
  ];
}

const PLANO_HEAD = ["Oportunidade", "Ação", "Responsável", "Parceiro"];

/** "não aplicável" é o preenchimento do motor para plano sem terceiro — é
    ausência declarada, não conteúdo, então vira "—" como qualquer campo vazio. */
function parceiroCell(value: unknown): string {
  const v = text(value);
  return v && v.toLowerCase() !== "não aplicável" ? cell(v) : "—";
}

/** Tabela do briefing. `prazo` e `investimento` seguem no schema (sessões
    antigas persistidas) e o export os IGNORA — saíram em 2026-08-05 porque a
    sessão não produz base para nenhum dos dois, e o valor era opinião com
    aparência de estimativa. */
function actionPlanLines(plano: CommitteePlanoAcao[]): Lines {
  if (!plano.length) return [];
  const rows = plano.map((p) => [
    cell(p.oportunidade),
    cell(p.acao),
    cell(p.responsavel),
    parceiroCell(p.parceiro),
  ]);
  return ["### Oportunidade de parceria", ...tableLines(PLANO_HEAD, rows), ""];
}

/** Os cards de contexto da tela como blocos rotulados. Não h4: a profundidade
    extra atrapalharia o sumário do documento. */
function reframingLines(
  brief: OpportunityCommitteeData["brief"],
  desafioQ?: string,
  question?: string,
): Lines {
  const criterios = cleanList(brief.criterios_sucesso);
  const restricoes = cleanList(brief.restricoes_criticas);
  const temContexto =
    !!desafioQ ||
    !!question ||
    has(brief.como_podemos) ||
    has(brief.contexto_de_mercado) ||
    criterios.length > 0 ||
    restricoes.length > 0;
  if (!temContexto) return [];
  return [
    "### Reenquadramento do desafio",
    "",
    ...labeledBlock("Desafio qualificado", desafioQ),
    // O "Como podemos" vem logo após o desafio: é o reenquadramento dele.
    ...labeledBlock("Como podemos", brief.como_podemos),
    ...(question && question !== desafioQ ? ["**Desafio original**", question, ""] : []),
    ...labeledBlock("Contexto de mercado", brief.contexto_de_mercado),
    ...(criterios.length ? ["**Critérios de sucesso**", ...criterios.map((c) => `- ${c}`), ""] : []),
    ...(restricoes.length ? ["**Restrições críticas**", ...restricoes.map((r) => `- ${r}`), ""] : []),
  ];
}

/** `**Rótulo**` em linha própria + o corpo abaixo. */
function labeledBlock(label: string, body: unknown): Lines {
  return has(body) ? [`**${label}**`, body.trim(), ""] : [];
}

export function opportunityCommitteeToMarkdown(raw: OpportunityCommitteeData): string {
  /* Higiene de proveniência na ENTRADA, como na tela: `[fonte: …]` sai e
     `[premissa: X]` vira "(premissa: X)". O dado persistido fica intacto — a
     limpeza é de apresentação. */
  const data = deepCleanRefs(raw);

  const brief = data.brief ?? ({} as OpportunityCommitteeData["brief"]);
  const decisao = data.decisao ?? ({} as OpportunityCommitteeData["decisao"]);
  const riscos = data.riscos ?? ({} as OpportunityCommitteeData["riscos"]);
  const rec = data.recomendacao ?? ({} as OpportunityCommitteeData["recomendacao"]);
  const bast = data.bastidores ?? ({} as OpportunityCommitteeData["bastidores"]);

  const question = text(data.meta?.question);
  const desafioQ = text(brief.desafio_qualificado);

  const conceitos = list(data.conceitos).filter((c) => has(c.nome));
  const linhas = list(riscos.por_conceito).filter((r) => has(r.conceito));
  const recomendados = list(rec.recomendados).filter((r) => has(r.conceito));
  const descartados = list(rec.descartados).filter((r) => has(r.conceito));
  const plano = list(rec.plano_de_acao).filter((p) => has(p.oportunidade) || has(p.acao));
  const premissas = cleanList(riscos.premissas_criticas);
  const members = list(data.meta?.members).filter((m) => has(m.name));

  /* A grade sai na ordem de leitura das lentes (`COMMITTEE_LENS_ORDER`), a
     mesma da tela e dos chips por conceito. A receita pede a matriz na ordem
     canônica dela (Setorial na frente) e a célula é POSICIONAL — por isso o
     reordenamento move a nota junto com o critério. */
  const grade = orderCommitteeMatrix(
    list(decisao.criterios).filter((c) => has(c.nome)),
    list(decisao.matriz).filter((m) => has(m.ideia)),
  );
  const ranking = list(decisao.ranking).filter((r) => has(r.ideia));
  const eliminados = list(decisao.eliminados).filter((e) => has(e.conceito));

  const temPrimeiraAcao = !!rec.primeira_acao && has(rec.primeira_acao.acao);
  const temCriterio = !!rec.criterio_de_sucesso && has(rec.criterio_de_sucesso.hipotese);

  const temRecomendacao =
    has(rec.principal) ||
    has(rec.racional) ||
    temPrimeiraAcao ||
    temCriterio ||
    recomendados.length > 0 ||
    descartados.length > 0 ||
    plano.length > 0 ||
    linhas.length > 0;

  const temMapa =
    conceitos.length > 0 ||
    ranking.length > 0 ||
    eliminados.length > 0 ||
    (grade.matriz.length > 0 && grade.criterios.length > 0);

  const temBastidores =
    has(bast.leitura_setorial) ||
    has(bast.voz_cliente) ||
    has(bast.inventario_conceitos) ||
    has(bast.pressao) ||
    has(bast.viabilidade) ||
    has(bast.parcerias);

  const reenquadramento = reframingLines(brief, desafioQ, question);

  /* A ordem das seções espelha a das 3 abas do readout: 1. Recomendação
     (veredito + plano + riscos por oportunidade) → 2. Mapa de oportunidades
     (matriz + evidência) → 3. Processo (enquadramento + percurso). No modo
     print cada aba já vira um capítulo nessa ordem; o markdown exportado conta
     a mesma história.
     Sem lead no cabeçalho: o desafio mora no "Processo" — mesma hierarquia da
     tela, que tirou o problema do topo para não repeti-lo antes do veredito. */
  return finish([
    ...headerLines(data),

    ...groupSection(
      temRecomendacao,
      "Recomendação estratégica",
      boldLines(rec.principal, "\n"),
      textLines(rec.racional),
      [""],
      firstActionLines(rec.primeira_acao),
      successCriterionLines(rec.criterio_de_sucesso),
      listSection("Conceitos para avançar", recomendados.map((r) => pairBullet(r.conceito, r.condicao))),
      listSection("Conceitos descartados", descartados.map((r) => pairBullet(r.conceito, r.motivo))),
      actionPlanLines(plano),
      risksByConceptLines(conceitos, linhas),
    ),

    ...groupSection(
      temMapa,
      "Mapa de oportunidades",
      /* A memória de cálculo ABRE a seção, como o ranking de conceito abre a
         aba na tela: a ordem está nas linhas da tabela e no `(#n)` do título de
         cada conceito, a nota está na coluna Total e o prioritário no ⭐ — o
         ranking numerado repetia os quatro e saiu junto com as barras. */
      matrixSection("Ranking de conceito", "Conceito", grade.criterios, grade.matriz),
      conceitos.flatMap(committeeConceptLines),
      listSection(
        "Descartados por restrição regulatória (fora do mapa)",
        eliminados.map((e) => `- ${text(e.conceito)}${has(e.motivo) ? ` — ${text(e.motivo)}` : ""}`),
      ),
    ),

    /* "Processo" e não "Contexto e método": a seção não descreve método nenhum
       — o nome responde à pergunta que traz o leitor até aqui, "por que eu devo
       acreditar nisto". ⚠ DÍVIDA: o rótulo está literal aqui e nos dois
       readouts, em vez de sair de uma constante compartilhada; por isso trocá-lo
       custa três arquivos, e por isso ele já divergiu antes. */
    ...groupSection(
      reenquadramento.length > 0 || temBastidores || premissas.length > 0 || members.length > 0,
      "Processo",
      reenquadramento,
      sectionLines("Leitura setorial e contexto competitivo", bast.leitura_setorial),
      sectionLines("Voz do cliente: grupos e dores", bast.voz_cliente),
      sectionLines("Inventário de conceitos gerados", bast.inventario_conceitos),
      sectionLines("Crítica e pressão (anonimizada)", bast.pressao),
      sectionLines("Análise de viabilidade: sizing e modelos", bast.viabilidade),
      sectionLines("Mapeamento de parcerias e ecossistema", bast.parcerias),
      expertsLines(members),
      listSection("Premissas críticas declaradas", premissas.map((p) => `- ${p}`)),
    ),
  ]);
}

/* ── despachante ──────────────────────────────────────────────────────────── */

/** Markdown adaptado de qualquer receita (escolhe pelo formato do data). */
/** A direção executiva da sessão — a peça que o decisor lê primeiro. */
function crisisStrategyLines(
  estrategia: CrisisCommitteeData["recomendacao_estrategica"],
): Lines {
  const acoes = list(estrategia?.acoes_prioritarias).filter((a) => has(a.acao));
  const temAlgo =
    has(estrategia?.postura) ||
    has(estrategia?.sintese_executiva) ||
    has(estrategia?.custo_de_inacao) ||
    acoes.length > 0;
  if (!temAlgo) return [];
  const acoesLines = acoes.length
    ? [
        "### Ações prioritárias",
        "",
        ...tableLines(
          ["Ação", "Responsável", "Prazo", "Esforço"],
          acoes.map((a) => [cell(a.acao), cell(a.responsavel), cell(a.prazo), cell(a.esforco)]),
        ),
        "",
      ]
    : [];
  return [
    "## Recomendação estratégica",
    "",
    ...labeled("Postura recomendada", estrategia?.postura, "", "\n"),
    ...textLines(estrategia?.sintese_executiva, ""),
    ...(has(estrategia?.sintese_executiva) ? [""] : []),
    ...acoesLines,
    ...sectionLines("Custo de inação", estrategia?.custo_de_inacao),
    ...(has(estrategia?.confianca)
      ? [`_Confiança da simulação: ${text(estrategia?.confianca)}_`, ""]
      : []),
  ];
}

/** O mapa de impactos em markdown. Em texto a grade horizonte × severidade não
 *  sobrevive, então vai como tabela — os mesmos seis campos, uma linha por
 *  impacto, na ordem em que a síntese os priorizou. */
function crisisImpactMapLines(mapa: CrisisCommitteeData["mapa_impactos"]): Lines {
  const impactos = list(mapa).filter((i) => has(i.area) || has(i.descricao));
  if (!impactos.length) return [];
  return [
    "## Mapa de impactos",
    "",
    ...tableLines(
      ["Área", "Horizonte", "Severidade", "Probabilidade", "Impacto", "Ação ou dependência"],
      impactos.map((i) => [
        cell(i.area),
        cell(i.horizonte),
        cell(i.severidade),
        cell(i.probabilidade),
        cell(i.descricao),
        cell(i.acao_dependencia),
      ]),
    ),
    "",
  ];
}

export function crisisCommitteeToMarkdown(data: CrisisCommitteeData): string {
  const out: string[] = [];
  const push = (line = "") => out.push(line);
  const section = (title: string, body?: string) => {
    if (!has(body)) return;
    push(`### ${title}`);
    push((body as string).trim());
    push();
  };

  const cenario = data.cenario ?? ({} as CrisisCommitteeData["cenario"]);
  const processo = data.processo ?? ({} as CrisisCommitteeData["processo"]);

  // Manchete de impacto
  push(`# ${readoutTitle(data)}`);
  push();
  if (has(data.contexto_uma_linha)) push(`> ${text(data.contexto_uma_linha)}`);
  const metaParts = [text(data.meta?.squad), text(data.meta?.date)].filter(Boolean);
  if (metaParts.length) {
    push();
    push(`_${metaParts.join(" · ")}_`);
  }
  push();

  /* A direção executiva e o mapa ABREM o documento, como na tela: quem recebe o
     .md por e-mail lê a decisão antes da deliberação que a produziu. */
  out.push(...crisisStrategyLines(data.recomendacao_estrategica));
  out.push(...crisisImpactMapLines(data.mapa_impactos));

  // Matriz de impacto — autoria preservada: uma seção por especialista
  const matriz = list(data.matriz_impacto).filter((l) => has(l.especialista));
  if (matriz.length) {
    push(`## Matriz de impacto`);
    push();
    for (const linha of matriz) {
      const lente = text(linha.lente);
      const lenteSuffix = lente ? ` (${lente})` : "";
      push(`### ${text(linha.especialista)}${lenteSuffix}`);
      const bloco = (label: string, itens: string[]) => {
        if (!itens.length) return;
        push(`**${label}**`);
        for (const item of itens) push(`- ${item}`);
        push();
      };
      bloco("Impacto", cleanList(linha.impactos));
      bloco("Efeito", cleanList(linha.efeitos));
      bloco("Recomendação", cleanList(linha.recomendacoes));
    }
  }

  // Leitura transversal
  const leitura = cleanList(data.leitura_transversal);
  if (leitura.length) {
    push(`## Leitura transversal`);
    for (const item of leitura) push(`- ${item}`);
    push();
  }

  // Cenário
  if (has(cenario.cenario_original) || has(cenario.preocupacao_central) || has(cenario.reenquadramento)) {
    push(`## Cenário`);
    push();
    section("Cenário original", cenario.cenario_original);
    section("Preocupação central", cenario.preocupacao_central);
    section("Reenquadramento", cenario.reenquadramento);
  }

  // Bastidores
  if (has(processo.resumo_enquadramento) || has(processo.dinamica_do_painel)) {
    push(`## Bastidores`);
    push();
    section("Como o cenário foi enquadrado", processo.resumo_enquadramento);
    section("Dinâmica do painel", processo.dinamica_do_painel);
  }

  return `${out.join("\n").trim()}\n`;
}

/** `- ideia — score N **(vencedor)**` do ranking do sprint de conceitos. */
function conceptRankLine(r: ConceptIdeationRankingItem): string {
  const score = num(r.score);
  const scoreSuffix = score !== null ? ` — score ${score}` : "";
  return `- ${text(r.ideia)}${scoreSuffix}${r.vencedora ? " **(vencedor)**" : ""}`;
}

/** Concept card: nome — território, proposta de valor e os três rótulos. */
function conceptCardLines(c: ConceptIdeationConceito): Lines {
  const territorio = text(c.territorio);
  const territorioSuffix = territorio ? ` — ${territorio}` : "";
  return [
    `### ${text(c.nome)}${territorioSuffix}`,
    ...textLines(c.proposta_de_valor),
    ...labeled("Tecnologia habilitadora", c.tecnologia_habilitadora, "\n"),
    ...labeled("Lógica financeira", c.logica_financeira, "\n"),
    ...labeled("Primeiro passo", c.primeiro_passo, "\n"),
    "",
  ];
}

/** Território de solução: nome, descrição e as ideias que caíram nele. */
function territoryLines(t: ConceptIdeationTerritorio): Lines {
  return [
    `### ${text(t.nome)}`,
    ...textLines(t.descricao),
    ...cleanList(t.ideias).map((ideia) => `- ${ideia}`),
    "",
  ];
}

/** `- **Lente**: contribuição` — a contribuição some quando não veio. */
function lensLine(l: ConceptIdeationLente): string {
  const contribSuffix = has(l.contribuicao) ? `: ${text(l.contribuicao)}` : "";
  return `- **${text(l.nome)}**${contribSuffix}`;
}

export function conceptIdeationToMarkdown(data: ConceptIdeationData): string {
  const decisao = data.decisao ?? ({} as ConceptIdeationData["decisao"]);
  const rec = data.recomendacao ?? ({} as ConceptIdeationData["recomendacao"]);
  const processo = data.processo ?? ({} as ConceptIdeationData["processo"]);

  const passos = cleanList(rec.proximos_passos);
  const ranking = list(decisao.ranking).filter((r) => has(r.ideia));
  const conceitos = list(data.conceitos).filter((c) => has(c.nome));
  const territorios = list(data.territorios).filter((t) => has(t.nome));
  const lentes = list(processo.divergencia_por_lente).filter((l) => has(l.nome));

  // O espaçamento cru é parte do formato desta receita: `finishRaw` não colapsa.
  return finishRaw([
    ...headerLines(data, text(data.pergunta_de_abertura)),

    ...groupSection(
      has(rec.principal) || has(rec.racional) || passos.length,
      "Recomendação do sprint",
      textLines(rec.principal),
      labeled("Racional", rec.racional, "\n"),
      [""],
      numberedSection("Próximos passos", passos),
    ),

    ...tightGroup("Ranking dos conceitos", ranking.map(conceptRankLine)),

    ...groupSection(conceitos.length, "Conceitos", conceitos.flatMap(conceptCardLines)),

    ...groupSection(
      territorios.length,
      "Territórios de solução",
      territorios.flatMap(territoryLines),
    ),

    ...groupSection(
      has(processo.resumo_reenquadramento) || lentes.length || has(processo.criterio_de_clustering),
      "Bastidores",
      sectionLines("Do desafio bruto à pergunta de abertura", processo.resumo_reenquadramento),
      listSection("Divergência por lente", lentes.map(lensLine)),
      sectionLines("Critério de agrupamento", processo.criterio_de_clustering),
    ),
  ]);
}

/* ── readout-diagnostico-e-proposta ───────────────────────────────────────── */

/** Um ponto de erro da jornada: onde o dado entra, o que acontece e o tamanho. */
function errorPointLines(p: DiagnosticoPontoDeErro): Lines {
  const participacao =
    p.participacao != null && p.participacao !== "" ? `${p.participacao}% do problema` : "";
  const peso = [text(p.peso), participacao].filter(Boolean).join(" · ");
  /* Um item por campo: linhas soltas viram um parágrafo só no markdown. */
  return [
    `### ${text(p.id)} · ${text(p.dado)}`,
    ...(has(p.passo) ? [`_${p.passo.trim()}_`, ""] : []),
    ...labeled("O que acontece", p.o_que_acontece, "- "),
    ...labeled("Causa", p.causa, "- "),
    ...labeled("Consequência", p.consequencia, "- "),
    ...(peso ? [`- **Tamanho:** ${peso}`] : []),
    "",
  ];
}

/** `| # | Melhoria | Score | Impacto | Esforço | Ataca |` do ranking. */
function opportunityRows(ops: DiagnosticoOportunidade[]): string[][] {
  return ops.map((o) => [
    cellValue(o.rank),
    cell(o.nome),
    cellValue(o.score),
    cellValue(o.impacto),
    cellValue(o.esforco),
    cell(list(o.ataca).join(", ")),
  ]);
}

/** A ficha de uma oportunidade: o conceito, por que vale e o próximo passo. */
function opportunityLines(o: DiagnosticoOportunidade): Lines {
  return [
    `### ${o.rank ? `${o.rank}. ` : ""}${text(o.nome)}`,
    ...textLines(o.conceito),
    ...(has(o.conceito) ? [""] : []),
    ...labeled("Por que vale", o.justificativa, "- "),
    ...labeled("Próximo passo", o.proximo_passo, "- "),
    "",
  ];
}

/** Uma melhoria da estimativa: a conta, o risco e os três números. */
function estimateItemLines(i: DiagnosticoEstimativaItem): Lines {
  return [
    `### ${i.ordem ? `${i.ordem}. ` : ""}${text(i.melhoria)}`,
    ...labeled("Benefício", i.beneficio, "- "),
    ...labeled("Custo", i.custo, "- "),
    ...labeled("Prazo", i.prazo, "- "),
    ...labeled("Como se chega", i.como_se_chega, "- "),
    ...labeled("Risco", i.risco, "- "),
    "",
  ];
}

const PREMISSA_HEAD = ["Id", "Premissa", "Valor", "Origem", "Estado"];
const ESTADO_DA_PREMISSA: Record<string, string> = {
  confirmada: "confirmada pela área",
  ajustada: "ajustada pela área",
  a_confirmar: "a confirmar",
};

function premissaRows(ps: DiagnosticoPremissa[]): string[][] {
  return ps.map((p) => [
    cell(p.id),
    cell(p.premissa),
    cell(p.valor),
    cell(p.origem),
    cell(ESTADO_DA_PREMISSA[text(p.estado) ?? ""] ?? p.estado),
  ]);
}

/** A validação humana de uma fase: pergunta, resposta e o que mudou. */
function validationLines(v: DiagnosticoValidacao): Lines {
  return [
    `### ${text(v.fase)}`,
    ...labeled("Pergunta", v.pergunta, "- "),
    ...labeled("Resposta", v.resposta, "- "),
    ...labeled("Efeito", v.efeito, "- "),
    "",
  ];
}

/** Os títulos que mudam entre o diagnóstico e as formas derivadas dele: o
    vocabulário de cada aba, o mesmo de `readout-modules/layouts.ts`. */
interface RotulosDoDiagnostico {
  diagnostico: string;
  sintese: string;
  achados: string;
  oportunidades: string;
  item: string;
  proposta: string;
  riscos: string;
  /** O efeito do total no indicador que o cliente usa para julgar. */
  efeito: string;
  /** O título que abre a recomendação; sem ele, a frase principal abre sozinha. */
  objetivo?: string;
}

// Os nomes do rito de priorização do cliente (a amostra de ideação, 14/10):
// Objetivo, Custos e prazos, KR. Os mesmos de `layouts.ts`; a aba segue
// Diagnóstico, o nome do squad.
const ROTULOS_DO_DIAGNOSTICO: RotulosDoDiagnostico = {
  diagnostico: "Diagnóstico",
  sintese: "Onde o problema nasce",
  achados: "O que os dados mostram",
  oportunidades: "Oportunidades",
  item: "Melhoria",
  proposta: "Proposta",
  riscos: "Riscos por oportunidade",
  efeito: "KR que a proposta move",
  objetivo: "Objetivo",
};

/** A descoberta abre pelo problema e compara alternativas, não melhorias. */
const ROTULOS_DA_DESCOBERTA: RotulosDoDiagnostico = {
  diagnostico: "Mapeamento da oportunidade",
  sintese: "Onde a renegociação quebra",
  achados: "O que a fonte pública mostra",
  oportunidades: "Solução e parceiro",
  item: "Alternativa",
  proposta: "Mercado e modelo de negócio",
  riscos: "Riscos por alternativa",
  efeito: "Efeito",
};

/** O que uma forma derivada encaixa entre as seções do diagnóstico. */
interface ExtrasDoDiagnostico {
  contagens: string[];
  /** A aba Voz do devedor da leitura da voz, antes da causa-raiz. */
  antesDoDiagnostico?: Lines;
  /** A aba Cliente da descoberta, entre o problema e a solução; a leitura do
      ciclo e os achados da leitura do canal, no mesmo lugar; a solução
      detalhada do case. */
  depoisDoDiagnostico?: Lines;
  /** A aba Indicadores de sucesso do case, entre as hipóteses e a viabilidade. */
  depoisDasOportunidades?: Lines;
  /** A aba Próximo ciclo da leitura do canal, entre a proposta e o processo. */
  depoisDaProposta?: Lines;
  /** `false` quando as lacunas já saíram em outra seção (a leitura do canal as
      põe no Próximo ciclo, como perguntas ao cliente). */
  lacunasNoProcesso?: boolean;
}

/**
 * O .md do diagnóstico com proposta (`readout-diagnostico-e-proposta`, 02/10),
 * na ordem das abas da tela: diagnóstico, oportunidades, proposta, processo.
 * Até 07/10 a forma caía no genérico e o arquivo saía só com o título.
 */
export function diagnosticoPropostaToMarkdown(raw: DiagnosticoPropostaData): string {
  const data = deepCleanRefs(raw);
  const resumo = data.resumo ?? {};
  return finish(
    diagnosticoLines(data, ROTULOS_DO_DIAGNOSTICO, {
      contagens: [
        resumo.pontos_de_erro != null ? `${resumo.pontos_de_erro} pontos de erro` : "",
        resumo.oportunidades != null ? `${resumo.oportunidades} oportunidades avaliadas` : "",
        resumo.recomendadas != null ? `${resumo.recomendadas} recomendadas` : "",
      ].filter(Boolean),
    }),
  );
}

const CONFIANCA: Record<string, string> = { alta: "alta", media: "média", baixa: "baixa" };

/** Um perfil do público: como fala, onde aparece e quanto se confia no retrato. */
function perfilLine(p: PerfilDoCliente): string {
  const partes = [
    has(p.como_fala) ? `diz "${p.como_fala.trim()}"` : "",
    has(p.onde_aparece) ? `aparece ${p.onde_aparece.trim()}` : "",
    has(p.confianca) ? `confiança ${CONFIANCA[p.confianca.trim()] ?? p.confianca.trim()}` : "",
  ].filter(Boolean);
  return `- **${text(p.nome)}**${partes.length ? `: ${partes.join(" · ")}` : ""}`;
}

function publicoLines(p: PublicoDoCliente): Lines {
  return [
    `### ${has(p.id) ? `${p.id.trim()} · ` : ""}${text(p.nome)}`,
    ...(has(p.pergunta) ? [`_${p.pergunta.trim()}_`, ""] : []),
    ...list(p.perfis).filter((x) => has(x.nome)).map(perfilLine),
    "",
    ...labeled("O que limita o retrato", p.nota),
    "",
  ];
}

/** A aba Cliente da descoberta: quem deve, quem cobra, quem decide. */
function clienteLines(c: DescobertaData["cliente"] | undefined): Lines {
  const publicos = list(c?.publicos).filter((p) => has(p.nome));
  return groupSection(
    publicos.length || has(c?.sintese),
    "Quem é o cliente",
    textLines(c?.sintese),
    has(c?.sintese) ? [""] : [],
    labeled("Base do retrato", c?.base),
    has(c?.base) ? [""] : [],
    publicos.flatMap(publicoLines),
    sectionLines("O que falta saber", c?.lacuna),
  );
}

/**
 * O .md da descoberta de iniciativa (`readout-descoberta-de-iniciativa`, 06/10):
 * o diagnóstico com o vocabulário das alternativas, mais a aba Quem é o
 * cliente, na ordem das abas da tela. O protótipo saiu do squad em 08/10.
 */
export function descobertaToMarkdown(raw: DescobertaData): string {
  const data = deepCleanRefs(raw);
  const resumo = data.resumo ?? {};
  return finish(
    diagnosticoLines(data, ROTULOS_DA_DESCOBERTA, {
      contagens: [
        resumo.hipoteses != null ? `${resumo.hipoteses} hipóteses de quebra` : "",
        resumo.alternativas != null ? `${resumo.alternativas} alternativas avaliadas` : "",
        resumo.a_confirmar != null ? `${resumo.a_confirmar} premissas a confirmar` : "",
      ].filter(Boolean),
      depoisDoDiagnostico: clienteLines(data.cliente),
    }),
  );
}

/** As seções do diagnóstico com proposta, já limpas, com os títulos da forma. */
function diagnosticoLines(
  data: DiagnosticoPropostaData,
  rotulos: RotulosDoDiagnostico,
  extras: ExtrasDoDiagnostico,
): Lines {
  const diagnostico = data.diagnostico ?? ({ pontos: [] } as DiagnosticoPropostaData["diagnostico"]);
  const numeros = numerosLines(diagnostico.numeros);
  const pontos = list(diagnostico.pontos).filter((p) => has(p.dado));
  const oportunidades = [...list(data.conceitos).filter((o) => has(o.nome))].sort(
    (a, b) => (num(a.rank) ?? 99) - (num(b.rank) ?? 99),
  );
  const recomendadas = list(data.recomendacao?.recomendados).filter((r) => has(r.conceito));
  const eliminados = list(data.decisao?.eliminados).filter((e) => has(e.conceito));
  const estimativa = data.estimativa ?? ({ itens: [] } as DiagnosticoEstimativa);
  const itens = list(estimativa.itens).filter((i) => has(i.melhoria));
  const total = estimativa.total ?? {};
  const riscos = list(data.riscos?.por_conceito).filter((r) => has(r.conceito));
  const resumo = data.resumo ?? {};
  const { contagens } = extras;
  // As seções que o squad genérico de diagnóstico ganhou em 13/10; a forma que
  // não as traz não as escreve.
  const referencias = list(data.mercado?.referencias).filter((r) => has(r.referencia));
  const comite = data.comite;
  const criteriosDoComite = list(comite?.criterios).filter(has);
  const linhasDoComite = list(comite?.linhas).filter((l) => has(l.ideia));
  const cenarios = list(data.cenarios?.linhas).filter((l) => has(l.ideia));
  const linhasDoCenario = [...cenarios, ...(data.cenarios?.total ? [{ ...data.cenarios.total, ideia: "Total" }] : [])];
  // Custo e prazo saíram do contrato dos cenários em 14/10 (a estimativa já os
  // traz); a sessão gravada antes ainda pode trazê-los, e a coluna só sai se vier.
  const comCusto = linhasDoCenario.some((l) => has(l.custo) || has(l.prazo));
  const kr = data.estimativa?.kr;
  const fichas = list(data.detalhamento).filter((f) => has(f.ideia));

  return [
    ...headerLines(data, text(resumo.lead), contagens.length ? contagens.join(" · ") : undefined),
    ...expertsLines(list(data.meta?.members)),

    ...(extras.antesDoDiagnostico ?? []),

    ...groupSection(
      numeros.length || pontos.length || has(diagnostico.sintese),
      rotulos.diagnostico,
      numeros,
      sectionLines(rotulos.sintese, diagnostico.sintese),
      pontos.flatMap(errorPointLines),
      bulletSection(rotulos.achados, cleanList(diagnostico.achados)),
      listSection(
        "O que o mercado faz",
        referencias.map((r) =>
          pairBullet(
            [text(r.id), text(r.referencia)].filter(Boolean).join(" · "),
            [text(r.o_que_faz), has(r.o_que_diz) ? `(${text(r.o_que_diz)})` : ""].filter(Boolean).join(" "),
          ),
        ),
      ),
      sectionLines("Lacuna de oferta", data.mercado?.lacuna_de_oferta),
    ),

    ...(extras.depoisDoDiagnostico ?? []),

    ...groupSection(
      oportunidades.length,
      rotulos.oportunidades,
      [...tableLines(["#", rotulos.item, "Score", "Impacto", "Esforço", "Ataca"], opportunityRows(oportunidades)), ""],
      oportunidades.flatMap(opportunityLines),
      listSection(
        "Fora do escopo",
        eliminados.map((e) => pairBullet(e.conceito, e.motivo)),
      ),
    ),

    ...(extras.depoisDasOportunidades ?? []),

    ...groupSection(
      has(data.recomendacao?.principal) || itens.length,
      rotulos.proposta,
      rotulos.objetivo && has(data.recomendacao?.principal) ? [`### ${rotulos.objetivo}`, ""] : [],
      textLines(data.recomendacao?.principal),
      labeled("Racional", data.recomendacao?.racional, "\n"),
      [""],
      listSection(
        "Entram primeiro",
        recomendadas.map((r) => pairBullet(r.conceito, r.condicao)),
      ),
      firstActionLines(data.recomendacao?.primeira_acao),
      successCriterionLines(data.recomendacao?.criterio_de_sucesso),
      criteriosDoComite.length && linhasDoComite.length
        ? [
            "### Leitura para o comitê",
            ...tableLines(
              ["Ideia", ...criteriosDoComite],
              linhasDoComite.map((l) => [cell(l.ideia), ...criteriosDoComite.map((_, j) => cell(list(l.valores)[j]))]),
            ),
            "",
          ]
        : [],
      cenarios.length
        ? [
            "### Cenários por ideia",
            ...tableLines(
              ["Ideia", "Conservador", "Base", "Otimista", ...(comCusto ? ["Custo", "Prazo"] : [])],
              linhasDoCenario.map((l) => [
                cell(l.ideia),
                cell(l.conservador),
                cell(l.base),
                cell(l.otimista),
                ...(comCusto ? [cell(l.custo), cell(l.prazo)] : []),
              ]),
            ),
            ...labeled("Conservador", data.cenarios?.condicoes?.conservador, "- "),
            ...labeled("Base", data.cenarios?.condicoes?.base, "- "),
            ...labeled("Otimista", data.cenarios?.condicoes?.otimista, "- "),
            "",
          ]
        : [],
      sectionLines("Horizonte da estimativa", estimativa.horizonte),
      itens.flatMap(estimateItemLines),
      listSection("Total", [
        ...labeled("Benefício", total.beneficio, "- "),
        ...labeled("Custo", total.custo, "- "),
        ...labeled("Retorno", total.retorno, "- "),
        // O KR em números (14/10): indicador, de onde sai, aonde vai e a meta,
        // com a frase do efeito como leitura do que os números não dizem.
        ...(kr && has(kr.indicador) && has(kr.para)
          ? labeled(
              rotulos.efeito,
              [
                `${text(kr.indicador)}, ${[has(kr.de) ? `de ${text(kr.de)}` : undefined, `para ${text(kr.para)}`].filter(has).join(" ")}` +
                  (has(kr.meta) ? ` (meta ${text(kr.meta)})` : ""),
                text(total.efeito),
              ]
                .filter(has)
                .join(". "),
              "- ",
            )
          : labeled(rotulos.efeito, total.efeito, "- ")),
      ]),
      sectionLines("Cenário conservador", estimativa.cenario_conservador),
      fichas.length ? ["### Ficha de ideação", "", ...fichas.flatMap(fichaLines)] : [],
      riscos.length
        ? [`### ${rotulos.riscos}`, "", ...riscos.flatMap((r) => [`**${text(r.conceito)}**`, ...riskItemLines(r), ""])]
        : [],
    ),

    ...(extras.depoisDaProposta ?? []),

    ...processoLines(data, extras.lacunasNoProcesso),
  ];
}

/** A aba Processo, a mesma em toda forma derivada do diagnóstico e na ideação
    da solução: o briefing da área, as premissas da conta, o que o usuário
    validou, o que só o cliente resolve e as fontes. */
function processoLines(
  data: Pick<DiagnosticoPropostaData, "briefing" | "premissas" | "validacoes" | "lacunas" | "fontes_consultadas">,
  lacunasNoProcesso?: boolean,
): Lines {
  const briefing = list(data.briefing).filter((b) => has(b.pergunta));
  const premissas = list(data.premissas).filter((p) => has(p.premissa));
  const validacoes = list(data.validacoes).filter((v) => has(v.pergunta));
  const lacunas = list(data.lacunas).filter((l) => has(l.o_que_falta));
  const fontes = list(data.fontes_consultadas).filter((f) => has(f.recorte) || has(f.documento));
  return groupSection(
    premissas.length || validacoes.length || lacunas.length || fontes.length || briefing.length,
    "Processo",
    listSection(
      "Briefing da área",
      briefing.map((b) => `- ${b.respondida === false ? "[ ]" : "[x]"} **${text(b.pergunta)}**${has(b.o_que_veio) ? `: ${text(b.o_que_veio)}` : ""}`),
    ),
    premissas.length ? ["### Premissas da estimativa", ...tableLines(PREMISSA_HEAD, premissaRows(premissas)), ""] : [],
    validacoes.length ? ["### Validações humanas", "", ...validacoes.flatMap(validationLines)] : [],
    lacunasNoProcesso === false ? [] : listSection("Lacunas de conhecimento", lacunas.map(lacunaLine)),
    listSection(
      "Fontes consultadas",
      fontes.map((f) => pairBullet(f.documento ?? f.recorte, [text(f.recorte), text(f.versao)].filter(Boolean).join(" · "))),
    ),
  );
}

/** A ficha de ideação de uma ideia escolhida: regras, escopo, requisitos, as
    premissas (o campo `dependencias`, com o nome que o cliente dá). */
function fichaLines(f: DiagnosticoDetalhe): Lines {
  const regras = list(f.regras_de_negocio).filter(has);
  const requisitos = list(f.requisitos_funcionais).filter(has);
  return [
    `#### ${text(f.ideia)}`,
    ...labeled("Escopo", f.escopo, "- "),
    ...labeled("Fora do escopo", f.fora_desta_ideia, "- "),
    ...(regras.length ? ["- **Regras de negócio:**", ...regras.map((r) => `  - ${r.trim()}`)] : []),
    ...(requisitos.length ? ["- **Requisitos funcionais:**", ...requisitos.map((r) => `  - ${r.trim()}`)] : []),
    ...labeled("Premissas", f.dependencias, "- "),
    ...labeled("Implantação", f.implantacao, "- "),
    ...labeled("Como medir", f.como_medir, "- "),
    "",
  ];
}

/** Uma lacuna, em linha de lista: o id, o que falta e onde deveria estar. */
function lacunaLine(l: ConsultaLacuna): string {
  return `- ${has(l.pergunta_id) ? `${text(l.pergunta_id)}: ` : ""}${text(l.o_que_falta)}${has(l.onde_deveria_estar) ? ` (onde deveria estar: ${text(l.onde_deveria_estar)})` : ""}`;
}

/* ── leitura do canal e proposta ──────────────────────────────────────────── */

/** A leitura do canal fala de ações no canal e de efeito; a leitura do ciclo e
    os achados ocupam o lugar do diagnóstico, e o resto é o do diagnóstico. */
const ROTULOS_DO_CANAL: RotulosDoDiagnostico = {
  diagnostico: "Leitura do ciclo",
  sintese: "O que os sinais do ciclo mostram",
  achados: "Onde ganha e perde",
  oportunidades: "Ações no canal",
  item: "Ação",
  proposta: "Proposta",
  riscos: "Riscos por ação",
  efeito: "Efeito",
};

/** A frente da leitura do canal: os números em destaque, uma seção por
    dimensão da régua e, depois, os achados de onde o grupo ganha e perde com
    as divergências entre o que o grupo declara e o que o dado mostra. */
function leituraDoCanalLines(data: CanalData): Lines {
  const sintese = data.sintese_geral ?? {};
  const numeros = numerosLines(sintese.numeros);
  const temas = list(data.temas).filter((t) => has(t.titulo) && has(t.texto));
  const achados = list(sintese.achados).filter((a) => has(a.texto));
  const divergencias = cleanList(sintese.divergencias);
  return [
    ...groupSection(
      numeros.length || temas.length,
      "Leitura do ciclo",
      numeros,
      temas.flatMap((t) => [
        `### ${t.titulo.trim()}`,
        ...(has(t.subtitulo) ? [`_${t.subtitulo.trim()}_`] : []),
        "",
        ...textLines(t.texto),
        "",
      ]),
    ),
    ...(emGrafico(data)
      ? ondeGanhaEPerdeEmGraficoLines(data)
      : groupSection(
          achados.length || divergencias.length,
          "Onde ganha e perde",
          achados.map((a) => `- ${a.texto.trim()}${has(a.tema) ? ` (${a.tema.trim()})` : ""}`),
          achados.length ? [""] : [],
          bulletSection("Divergências", divergencias),
        )),
  ];
}

/* Onde ganha e perde em gráfico (09/10): quando o entregável traz o mapa ou os
   achados em gráfico, o .md os escreve no lugar da lista de achados, como a
   tela. O mapa vira tabela por região; cada gráfico, linhas com os números. */

const NOMES_DAS_REGIOES: [RegiaoDoBrasil, string][] = [
  ["SE", "Sudeste"],
  ["S", "Sul"],
  ["NE", "Nordeste"],
  ["CO", "Centro-Oeste"],
  ["N", "Norte"],
];

function emGrafico(data: CanalData): boolean {
  return list(data.achados_em_graficos).length > 0 || list(data.mapa_por_regiao?.metricas).length > 0;
}

function pct(v: number): string {
  return `${v.toLocaleString("pt-BR")}%`;
}

function graficoLines(g: GraficoDoAchado): Lines {
  const titulo = has(g.rotulo) ? [`_${g.rotulo.trim()}_`] : [];
  switch (g.tipo) {
    case "partes":
      return [...titulo, ...list(g.partes).map((p) => `- ${p.rotulo}: ${pct(p.valor)}`)];
    case "halteres":
      return [
        ...titulo,
        ...list(g.linhas).map((l) => `- ${l.rotulo}: de ${pct(l.de)} em ${g.de} para ${pct(l.para)} em ${g.para}${has(l.diferenca) ? ` (${l.diferenca})` : ""}`),
      ];
    case "variacao":
      return [
        ...titulo,
        ...list(g.linhas).map((l) => `- ${l.rotulo}: ${l.valor > 0 ? "+" : ""}${pct(l.valor)}${l.premissa ? " (premissa)" : ""}`),
      ];
    case "faixa":
      return [
        ...titulo,
        ...list(g.linhas).map((l) => `- ${l.rotulo}: ${pct(l.valor)} (faixa de ${pct(g.faixa[0])} a ${pct(g.faixa[1])})`),
      ];
    case "barras":
      return [
        ...titulo,
        ...(g.referencia && has(g.referencia.rotulo) ? [`- Referência: ${g.referencia.rotulo}`] : []),
        ...list(g.linhas).map((l) => `- ${l.rotulo}${has(l.posicao) ? ` (${l.posicao})` : ""}: ${l.texto ?? `${l.valor.toLocaleString("pt-BR")}${g.unidade ?? "%"}`}`),
      ];
    case "pares":
      return [
        ...titulo,
        ...list(g.linhas).map((l) => `- ${l.rotulo}: ${g.colunas[0]} ${l.textos[0]} · ${g.colunas[1]} ${l.textos[1]}`),
      ];
    default:
      return [];
  }
}

function ondeGanhaEPerdeEmGraficoLines(data: CanalData): Lines {
  const mapa = data.mapa_por_regiao;
  const metricas = list(mapa?.metricas).filter((m) => has(m.rotulo));
  const achados = list(data.achados_em_graficos).filter((a) => has(a.titulo));
  const valor = (v: number | undefined) => (v === undefined || v === null ? "" : v.toLocaleString("pt-BR"));
  return groupSection(
    true,
    "Onde ganha e perde",
    mapa && metricas.length
      ? [
          `### ${text(mapa.titulo) ?? mapa.bolha.rotulo}`,
          ...tableLines(
            ["Região", mapa.bolha.rotulo, ...metricas.map((m) => m.rotulo)],
            NOMES_DAS_REGIOES.map(([sigla, nome]) => [
              nome,
              valor(mapa.bolha.valores?.[sigla]),
              ...metricas.map((m) => valor(m.valores?.[sigla])),
            ]),
          ),
          ...(has(mapa.fonte) ? ["", `Fonte: ${mapa.fonte.trim()}`] : []),
          "",
        ]
      : [],
    achados.flatMap((a) => [
      `### ${a.titulo.trim()}`,
      `_${a.divergencia ? "Divergência" : (text(a.tema) ?? "")}${has(a.subtitulo) ? ` · ${a.subtitulo.trim()}` : ""}_`,
      "",
      ...list(a.graficos).flatMap((g) => [...graficoLines(g), ""]),
      ...(has(a.nota) ? [a.nota.trim(), ""] : []),
      ...(has(a.fonte) ? [`Fonte: ${a.fonte.trim()}`, ""] : []),
    ]),
  );
}

/** A tabela dos indicadores, com linha de base e meta: os do ciclo, na leitura
    do canal, e os do experimento, no case. */
function indicadoresLines(titulo: string, indicadores: IndicadorDeSucesso[] | undefined): Lines {
  const comNome = list(indicadores).filter((i) => has(i.nome));
  if (!comNome.length) return [];
  return [
    `### ${titulo}`,
    ...tableLines(
      ["Indicador", "Tipo", "Linha de base", "Meta", "Como medir"],
      comNome.map((i) => [
        text(i.nome) ?? "",
        text(i.tipo) ?? "",
        text(i.linha_de_base) ?? "",
        text(i.meta) ?? "",
        text(i.como_medir) ?? "",
      ]),
    ),
    "",
  ];
}

/** O pé da leitura do canal: os indicadores com linha de base e meta, a vigia
    do ciclo (o plano de ação do comitê com outro vocabulário) e as perguntas
    que só o cliente responde. */
function proximoCicloLines(data: CanalData): Lines {
  const indicadores = indicadoresLines("Indicadores do ciclo", data.indicadores);
  const vigia = list(data.recomendacao?.plano_de_acao).filter((p) => has(p.oportunidade) || has(p.acao));
  const lacunas = list(data.lacunas).filter((l) => has(l.o_que_falta));
  return groupSection(
    indicadores.length || vigia.length || lacunas.length,
    "Próximo ciclo",
    indicadores,
    vigia.length
      ? [
          "### Vigia do ciclo",
          ...tableLines(
            ["Sinal", "O que fazer", "Quem vigia", "De onde vem"],
            vigia.map((p) => [text(p.oportunidade) ?? "", text(p.acao) ?? "", text(p.responsavel) ?? "", parceiroCell(p.parceiro)]),
          ),
          "",
        ]
      : [],
    listSection("Perguntas ao cliente", lacunas.map(lacunaLine)),
  );
}

/**
 * O .md da leitura do canal e proposta (`readout-leitura-do-canal`, 08/10), na
 * ordem das abas da tela: a leitura do ciclo e onde o grupo ganha e perde no
 * lugar do diagnóstico, as ações, a proposta, o próximo ciclo e o processo. As
 * lacunas são as perguntas ao cliente do próximo ciclo e não se repetem.
 */
export function canalToMarkdown(raw: CanalData): string {
  const data = deepCleanRefs(raw);
  const resumo = data.resumo ?? {};
  // A forma não tem pontos de erro: o grupo do diagnóstico fica vazio e some.
  const comoDiagnostico = { ...data, diagnostico: { pontos: [] } } as unknown as DiagnosticoPropostaData;
  return finish(
    diagnosticoLines(comoDiagnostico, ROTULOS_DO_CANAL, {
      contagens: [
        resumo.sinais_lidos != null ? `${resumo.sinais_lidos} sinais lidos` : "",
        resumo.acoes != null ? `${resumo.acoes} ações avaliadas` : "",
        resumo.recomendadas != null ? `${resumo.recomendadas} recomendadas` : "",
      ].filter(Boolean),
      depoisDoDiagnostico: leituraDoCanalLines(data),
      depoisDaProposta: proximoCicloLines(data),
      lacunasNoProcesso: false,
    }),
  );
}

/* ── ideação da solução (15/10) ───────────────────────────────────────────── */

const ESTADO_DA_PREMISSA_DO_PROJETO: Record<string, string> = {
  a_abrir: "a abrir",
  em_andamento: "em andamento",
  cumprida: "cumprida",
};

const RESPOSTA_DO_CHECKLIST: Record<string, string> = {
  muda: "Muda",
  sem_alteracao: "Sem alteração",
  nao_se_aplica: "N/A",
};

/** A tríade do rito (características, impacto, oportunidades) de um lado do
    cenário, como uma seção com três listas. */
function triadeLines(titulo: string, t: IdeacaoDaSolucaoData["cenario"]["atual"]): Lines {
  const caracteristicas = cleanList(t?.caracteristicas);
  const impacto = cleanList(t?.impacto);
  const oportunidades = cleanList(t?.oportunidades);
  return groupSection(
    caracteristicas.length || impacto.length || oportunidades.length,
    titulo,
    bulletSection("Características do produto", caracteristicas),
    bulletSection("Impacto pro negócio", impacto),
    bulletSection("Oportunidades e necessidade de evoluções", oportunidades),
  );
}

/** Uma etapa do fluxo funcional: quem atua, o que acontece, quem decide e o
    que pode falhar. */
function etapaLines(e: EtapaDaSolucao): Lines {
  return [
    `### ${[text(e.id), text(e.etapa)].filter(Boolean).join(" · ")}`,
    ...(has(e.quem) ? [`_${e.quem.trim()}_`, ""] : []),
    ...labeled("O que acontece", e.o_que_acontece, "- "),
    ...labeled("Quem decide", e.quem_decide, "- "),
    ...labeled("O que pode falhar", e.o_que_pode_falhar, "- "),
    "",
  ];
}

/** A jornada da solução, do dado de entrada à decisão que muda: o fluxo
    funcional da ideação da solução e a solução detalhada do case. */
function jornadaDaSolucaoLines(
  titulo: string,
  solucao: { sintese?: string; etapas?: EtapaDaSolucao[]; produto_minimo?: string; dependencias?: string[] } | undefined,
  rotuloDependencias: string,
): Lines {
  const etapas = list(solucao?.etapas).filter((e) => has(e.etapa));
  return groupSection(
    etapas.length || has(solucao?.sintese),
    titulo,
    textLines(solucao?.sintese),
    has(solucao?.sintese) ? [""] : [],
    etapas.flatMap(etapaLines),
    sectionLines("O que vai ao teste primeiro", solucao?.produto_minimo),
    bulletSection(rotuloDependencias, cleanList(solucao?.dependencias)),
  );
}

/**
 * O .md da ideação da solução (`readout-ideacao-da-solucao`, 15/10), na ordem
 * do documento que o rito do cliente recebe: objetivo e motivador, OKRs e BC,
 * cenário atual e escopo proposto, premissas do projeto, itens funcionais,
 * requisitos, fluxo funcional, fora do escopo, componentização, custos e
 * prazos, e o processo.
 */
export function solucaoToMarkdown(raw: IdeacaoDaSolucaoData): string {
  const data = deepCleanRefs(raw);
  const resumo = data.resumo ?? {};
  const objetivo = data.objetivo ?? ({} as IdeacaoDaSolucaoData["objetivo"]);
  const krs = list(data.krs?.itens).filter((k) => has(k.kr));
  const bp = data.krs?.bp;
  const temBp = !!bp && (has(bp.volume) || has(bp.horizonte));
  const premissasDoProjeto = list(data.premissas_do_projeto).filter((p) => has(p.premissa));
  const checklist = list(data.checklist?.grupos)
    .map((g) => ({ grupo: text(g.grupo) ?? "", itens: list(g.itens).filter((i) => has(i.item)) }))
    .filter((g) => g.itens.length > 0);
  const requisitos = list(data.requisitos?.grupos)
    .map((g) => ({ grupo: text(g.grupo) ?? "", itens: list(g.itens).filter((r) => has(r.requisito)) }))
    .filter((g) => g.itens.length > 0);
  const eliminados = list(data.decisao?.eliminados).filter((e) => has(e.conceito));
  const componentes = list(data.componentes).filter((c) => has(c.componente));
  const custos = data.custos ?? ({ capex: [] } as IdeacaoDaSolucaoData["custos"]);
  const capex = list(custos.capex).filter((c) => has(c.area));
  const frentes = list(custos.prazo_por_frente).filter((f) => has(f.frente));
  const opex = list(custos.opex).filter((o) => has(o.item));
  const contagens = [
    resumo.itens_funcionais != null ? `${resumo.itens_funcionais} itens funcionais` : "",
    resumo.requisitos != null ? `${resumo.requisitos} requisitos` : "",
    resumo.componentes_tocados != null ? `${resumo.componentes_tocados} componentes tocados` : "",
  ].filter(Boolean);

  return finish([
    ...headerLines(data, text(resumo.lead), contagens.length ? contagens.join(" · ") : undefined),
    ...expertsLines(list(data.meta?.members)),

    ...groupSection(
      has(objetivo.frase) || has(objetivo.motivador),
      "Objetivo",
      boldLines(objetivo.frase, "\n"),
      labeled("Motivador", objetivo.motivador),
      labeled("Origem da ideia", objetivo.origem_da_ideia),
      [""],
    ),

    ...groupSection(
      krs.length || temBp,
      "OKRs e BC",
      krs.length ? [...tableLines(["KR", "Hoje", "Efeito"], krs.map((k) => [cell(k.kr), cell(k.hoje), cell(k.efeito)])), ""] : [],
      listSection(
        "Como se chega",
        krs.filter((k) => has(k.como_se_chega)).map((k) => `- **${text(k.kr)}:** ${text(k.como_se_chega)}`),
      ),
      temBp
        ? listSection("BP", [
            ...labeled("Volume", bp?.volume, "- "),
            ...labeled("Horizonte", bp?.horizonte, "- "),
            ...labeled("Como se chega", bp?.como_se_chega, "- "),
          ])
        : [],
    ),

    ...triadeLines("Cenário atual", data.cenario?.atual),
    ...triadeLines("Escopo proposto", data.cenario?.proposto),

    ...groupSection(
      premissasDoProjeto.length,
      "Premissas do projeto",
      tableLines(
        ["Id", "Premissa", "Quem aprova", "Estado", "Prazo"],
        premissasDoProjeto.map((p) => [
          cell(p.id),
          cell(p.premissa),
          cell(p.quem_aprova),
          cell(ESTADO_DA_PREMISSA_DO_PROJETO[text(p.estado) ?? ""] ?? p.estado),
          cell(p.prazo),
        ]),
      ),
      [""],
      listSection(
        "Se falhar",
        premissasDoProjeto.filter((p) => has(p.se_falhar)).map((p) => `- **${text(p.id) ?? text(p.premissa)}:** ${text(p.se_falhar)}`),
      ),
    ),

    ...groupSection(
      checklist.length,
      "Itens funcionais",
      checklist.flatMap((g) => [
        `### ${g.grupo}`,
        ...tableLines(
          ["Item", "Resposta", "O que muda ou razão", "Quem assina"],
          g.itens.map((i) => [cell(i.item), cell(RESPOSTA_DO_CHECKLIST[text(i.resposta) ?? ""] ?? i.resposta), cell(i.o_que_muda), cell(i.dono)]),
        ),
        "",
      ]),
    ),

    ...groupSection(
      requisitos.length,
      "Requisitos funcionais",
      requisitos.flatMap((g) => [
        `### ${g.grupo}`,
        ...g.itens.map(
          (r) => `- ${has(r.id) ? `**${r.id.trim()}** ` : ""}${text(r.requisito)}${has(r.verificacao) ? ` (como conferir: ${text(r.verificacao)})` : ""}`,
        ),
        "",
      ]),
    ),

    ...jornadaDaSolucaoLines("Fluxo funcional", data.solucao, "Do que o fluxo depende"),

    ...groupSection(
      eliminados.length,
      "Fora do escopo",
      eliminados.map((e) => pairBullet(e.conceito, e.motivo)),
      [""],
    ),

    ...groupSection(
      componentes.length,
      "Componentização",
      componentes.flatMap((c) => [
        `### ${text(c.componente)}${c.muda === false ? " · N/A" : ""}`,
        ...labeled("Hoje", c.o_que_faz, "- "),
        ...labeled(c.muda === false ? "Razão" : "O que muda", c.o_que_muda, "- "),
        ...labeled("Quem assina", c.dono, "- "),
        "",
      ]),
    ),

    ...groupSection(
      capex.length || has(custos.total_capex) || has(custos.prazo),
      "Custos e prazos",
      capex.length
        ? [
            ...tableLines(["Sigla / área", "Custo"], [
              ...capex.map((c) => [cell(c.area), cell(c.custo)]),
              ...(has(custos.total_capex) ? [["**Total**", cell(custos.total_capex)]] : []),
            ]),
            "",
          ]
        : [],
      listSection(
        "Como se chega",
        capex.filter((c) => has(c.como_se_chega)).map((c) => `- **${text(c.area)}:** ${text(c.como_se_chega)}`),
      ),
      labeled("Capex total", custos.total_capex, "- "),
      labeled("Prazo", custos.prazo, "- "),
      labeled("Opex mensal", custos.total_opex_mensal, "- "),
      labeled("Contra o BP", custos.contra_o_bp, "- "),
      [""],
      frentes.length
        ? [
            "### Prazo por frente",
            ...tableLines(["Frente", "Prazo", "O que atrasa"], frentes.map((f) => [cell(f.frente), cell(f.prazo), cell(f.o_que_atrasa)])),
            "",
          ]
        : [],
      opex.length
        ? [
            "### Opex",
            ...tableLines(["Item", "Custo mensal"], [
              ...opex.map((o) => [cell(o.item), cell(o.custo_mensal)]),
              ...(has(custos.total_opex_mensal) ? [["**Total**", cell(custos.total_opex_mensal)]] : []),
            ]),
            "",
          ]
        : [],
    ),

    ...processoLines(data),
  ]);
}

/* ── leitura da voz com proposta ──────────────────────────────────────────── */

/** A voz fala de ação e de efeito, como a leitura do canal, e a causa-raiz
    ocupa o lugar do diagnóstico, com os títulos dele dentro. */
const ROTULOS_DA_VOZ: RotulosDoDiagnostico = {
  ...ROTULOS_DO_CANAL,
  diagnostico: "Causa-raiz",
  sintese: ROTULOS_DO_DIAGNOSTICO.sintese,
  achados: ROTULOS_DO_DIAGNOSTICO.achados,
  oportunidades: "Ações",
};

/** Uma categoria da régua: a conta e a parcela na linha, onde ela pesa mais
    com a confiança da leitura, e a fala em citação. A citação fecha o item
    porque a linha que viesse depois dela seria engolida por ela no markdown. */
function categoriaLines(c: VozCategoria): Lines {
  const parcela = num(c.participacao);
  const conta = [has(c.registros) ? `${c.registros.trim()} registros` : "", parcela !== null ? `${parcela}%` : ""]
    .filter(Boolean)
    .join(" · ");
  const confianca = CONFIANCA_DA_RESPOSTA[text(c.confianca) ?? ""]?.rotulo;
  const rodape = [has(c.concentra) ? `Pesa mais em: ${c.concentra.trim()}` : "", confianca ?? ""].filter(Boolean).join(" · ");
  return [
    `- **${text(c.nome)}**${conta ? `: ${conta}` : ""}`,
    ...(rodape ? [`  _${rodape}_`] : []),
    ...(has(c.verbatim) ? [`  > ${c.verbatim.trim()}`] : []),
  ];
}

/** Uma dimensão da régua de leitura: a pergunta que ela responde, as
    categorias e o que limita a leitura. */
function dimensaoLines(d: VozDimensao): Lines {
  return [
    `### ${[text(d.id), text(d.nome)].filter(Boolean).join(" · ")}`,
    ...(has(d.pergunta) ? [`_${d.pergunta.trim()}_`, ""] : []),
    ...list(d.categorias).filter((c) => has(c.nome)).flatMap(categoriaLines),
    "",
    ...labeled("O que limita a leitura", d.nota),
    "",
  ];
}

/** A aba Voz do devedor: os números do problema e a leitura por dimensão. */
function vozDoDevedorLines(data: VozDaCobrancaData): Lines {
  const leitura = data.leitura;
  const numeros = numerosLines(data.diagnostico?.numeros);
  const dimensoes = list(leitura?.dimensoes).filter((d) => has(d.nome));
  return groupSection(
    numeros.length || dimensoes.length || has(leitura?.sintese),
    "Voz do devedor",
    numeros,
    textLines(leitura?.sintese),
    has(leitura?.sintese) ? [""] : [],
    labeled("Base", leitura?.base),
    has(leitura?.base) ? [""] : [],
    dimensoes.flatMap(dimensaoLines),
    labeled("Sem classificação", leitura?.sem_classificacao),
    [""],
  );
}

/**
 * O .md da leitura da voz com proposta (`readout-voz-da-cobranca`), na ordem
 * das abas da tela: a voz do devedor, a causa-raiz, as ações, a proposta e o
 * processo. Até 26/10 a forma caía no genérico e o arquivo saía só com o título.
 */
export function vozToMarkdown(raw: VozDaCobrancaData): string {
  const data = deepCleanRefs(raw);
  const resumo = data.resumo ?? {};
  // Os números do problema abrem a Voz do devedor e não se repetem na causa-raiz.
  const semNumeros = { ...data, diagnostico: { ...data.diagnostico, numeros: [] } };
  return finish(
    diagnosticoLines(semNumeros, ROTULOS_DA_VOZ, {
      contagens: [
        typeof resumo.registros_lidos === "number" ? plural(resumo.registros_lidos, "registro lido", "registros lidos") : "",
        typeof resumo.pontos_de_quebra === "number" ? plural(resumo.pontos_de_quebra, "ponto de quebra", "pontos de quebra") : "",
        typeof resumo.acoes === "number" ? plural(resumo.acoes, "ação avaliada", "ações avaliadas") : "",
        typeof resumo.recomendadas === "number" ? plural(resumo.recomendadas, "recomendada", "recomendadas") : "",
      ].filter(Boolean),
      antesDoDiagnostico: vozDoDevedorLines(data),
    }),
  );
}

/* ── business case do experimento ─────────────────────────────────────────── */

/** O case compara hipóteses e fecha na viabilidade financeira. */
const ROTULOS_DO_CASE: RotulosDoDiagnostico = {
  ...ROTULOS_DO_CANAL,
  oportunidades: "Hipóteses e benefícios",
  item: "Hipótese",
  proposta: "Viabilidade financeira",
  riscos: "Riscos por hipótese",
};

/**
 * O .md do business case do experimento (`readout-case-do-experimento`), na
 * ordem das abas da tela: a solução detalhada, as hipóteses, os indicadores de
 * sucesso, a viabilidade financeira e o processo. Até 26/10 a forma caía no
 * genérico e o arquivo saía só com o título.
 */
export function caseToMarkdown(raw: CaseData): string {
  const data = deepCleanRefs(raw);
  const resumo = data.resumo ?? {};
  const plano = planoDeTesteLines((data as unknown as Pick<ReadoutData, "plano">).plano);
  const indicadores = indicadoresLines("Definição dos indicadores de sucesso (KPIs)", data.indicadores);
  // A forma não tem pontos de erro: o grupo do diagnóstico fica vazio e some.
  const comoDiagnostico = { ...data, diagnostico: { pontos: [] } } as unknown as DiagnosticoPropostaData;
  return finish(
    diagnosticoLines(comoDiagnostico, ROTULOS_DO_CASE, {
      contagens: [
        typeof resumo.hipoteses === "number" ? plural(resumo.hipoteses, "hipótese escolhida", "hipóteses escolhidas") : "",
        typeof resumo.indicadores === "number" ? plural(resumo.indicadores, "indicador", "indicadores") : "",
        typeof resumo.a_confirmar === "number" ? plural(resumo.a_confirmar, "premissa a confirmar", "premissas a confirmar") : "",
      ].filter(Boolean),
      depoisDoDiagnostico: jornadaDaSolucaoLines("Solução detalhada", data.solucao, "Do que a solução depende"),
      depoisDasOportunidades: groupSection(
        plano.length || indicadores.length,
        "Indicadores de sucesso",
        plano.length ? ["### Plano de teste", ...plano, ""] : [],
        indicadores,
      ),
    }),
  );
}

/* ── consulta com fonte ───────────────────────────────────────────────────── */

/** Uma resposta do caderno: a pergunta, a natureza e a confiança (ou a marca de
    escalada), a resposta curta, os passos, as fontes e o que falta. */
function respostaLines(r: ConsultaResposta): Lines {
  const marcas = [
    NATUREZA[text(r.natureza) ?? ""],
    r.escalar ? "Escalada" : CONFIANCA_DA_RESPOSTA[text(r.confianca) ?? ""]?.rotulo,
  ].filter(Boolean);
  const passos = cleanList(r.passos);
  return [
    `### ${[text(r.id), text(r.pergunta)].filter(Boolean).join(" · ")}`,
    ...(marcas.length ? [`_${marcas.join(" · ")}_`, ""] : []),
    ...textLines(r.resposta_curta),
    "",
    ...passos.map((p, i) => `${i + 1}. ${p}`),
    ...(passos.length ? [""] : []),
    ...labeled("Fontes", cleanList(r.fontes).join(" · "), "- "),
    ...labeled("Não está nos documentos", r.lacuna, "- "),
    "",
  ];
}

/** Uma divergência entre documentos: o assunto, quais documentos, o que diverge
    e qual vale. */
function divergenciaLines(d: ConsultaDivergencia): Lines {
  const documentos = cleanList(d.documentos);
  const vale = text(d.qual_vale);
  const porQue = text(d.por_que);
  return [
    `#### ${text(d.assunto)}${d.escalar ? " (escalada)" : ""}`,
    ...(documentos.length ? [`_${documentos.join(" × ")}_`, ""] : []),
    ...textLines(d.o_que_diverge),
    ...labeled("Vale", vale && porQue ? `${vale.replace(/[.;:]$/, "")}. ${porQue}` : vale, "- "),
    "",
  ];
}

/** Para quem escalar uma pergunta: o motivo, o que já se sabe e o que falta. */
function escalonamentoLines(e: ConsultaEscalonamento): Lines {
  return [
    `#### ${[text(e.pergunta_id), text(e.para_quem)].filter(Boolean).join(" · ")}`,
    ...textLines(e.motivo),
    ...labeled("O que já se sabe", e.o_que_ja_se_sabe, "- "),
    ...labeled("O que falta", e.o_que_falta, "- "),
    "",
  ];
}

/**
 * O .md do caderno de consulta (`readout-consulta`), na ordem das abas da tela:
 * as respostas, as lacunas e o escalonamento, e as fontes. Até 26/10 a forma
 * caía no genérico e o arquivo saía só com o título.
 */
export function consultaToMarkdown(raw: ConsultaData): string {
  const data = deepCleanRefs(raw);
  const c = data.consulta ?? {};
  const respostas = list(data.respostas).filter((r) => has(r.pergunta) && has(r.resposta_curta));
  const lacunas = list(data.lacunas).filter((l) => has(l.o_que_falta));
  const escalonamento = list(data.escalonamento).filter((e) => has(e.para_quem) && has(e.motivo));
  const divergencias = list(data.divergencias_documentais).filter((d) => has(d.assunto) && has(d.o_que_diverge));
  const fontes = list(data.fontes_consultadas).filter((f) => has(f.recorte));
  const contagens = [
    typeof c.perguntas === "number" ? plural(c.perguntas, "pergunta", "perguntas") : "",
    typeof c.respondidas_com_fonte === "number" ? `${c.respondidas_com_fonte} com fonte` : "",
    typeof c.escaladas === "number" ? plural(c.escaladas, "escalada", "escaladas") : "",
  ].filter(Boolean);
  return finish([
    ...headerLines(data, text(c.lead), contagens.length ? contagens.join(" · ") : undefined),
    ...expertsLines(list(data.meta?.members)),
    ...groupSection(respostas.length, "Respostas", respostas.flatMap(respostaLines)),
    ...groupSection(
      lacunas.length || escalonamento.length,
      "Lacunas e escalonamento",
      listSection("O que não está nos documentos", lacunas.map(lacunaLine)),
      escalonamento.length ? ["### Para quem escalar", "", ...escalonamento.flatMap(escalonamentoLines)] : [],
    ),
    ...groupSection(
      divergencias.length || fontes.length,
      "Fontes",
      divergencias.length ? ["### Onde os documentos divergem", "", ...divergencias.flatMap(divergenciaLines)] : [],
      listSection(
        "Documentos consultados",
        fontes.map((f) => pairBullet(f.recorte, [text(f.documento), text(f.versao), text(f.localizador)].filter(Boolean).join(" · "))),
      ),
    ),
  ]);
}

/* ── pesquisa qualitativa ─────────────────────────────────────────────────── */

/** Uma fala em citação, com quem disse e a linha que situa quem disse. */
function citacaoLines(c: PesquisaQualiCitacao | undefined): Lines {
  if (!c || !has(c.texto)) return [];
  const quem = [text(c.autor), text(c.descricao)].filter(Boolean).join(", ");
  return [`> ${c.texto.trim()}`, ...(quem ? ["", `_${quem}_`] : []), ""];
}

/** A leitura de um tema, com as falas que a sustentam. */
function temaLines(t: PesquisaQualiTema): Lines {
  return [
    `### ${t.titulo.trim()}`,
    ...(has(t.subtitulo) ? [`_${t.subtitulo.trim()}_`] : []),
    "",
    ...textLines(t.texto),
    "",
    ...list(t.citacoes).flatMap(citacaoLines),
  ];
}

export function deliverableToMarkdown(data: DeliverableData): string {
  if (isOpportunityData(data)) return opportunityCommitteeToMarkdown(data);
  if (isIdeationData(data)) return readoutToMarkdown(data);
  if (isCrisisData(data)) return crisisCommitteeToMarkdown(data);
  if (isConceptIdeationData(data)) return conceptIdeationToMarkdown(data);
  // A ideação da solução antes de todas as formas do diagnóstico: carrega a
  // solução do case e a decisão do comitê, e só ela tem o trio do rito.
  if (isSolucaoData(data)) return solucaoToMarkdown(data);
  // A leitura do canal e a descoberta antes do diagnóstico: as duas são o
  // diagnóstico com outra frente.
  if (isCanalData(data)) return canalToMarkdown(data);
  if (isDescobertaData(data)) return descobertaToMarkdown(data);
  if (isDiagnosticoData(data)) return diagnosticoPropostaToMarkdown(data);
  if (isVozData(data)) return vozToMarkdown(data);
  if (isCaseData(data)) return caseToMarkdown(data);
  if (isConsultaData(data)) return consultaToMarkdown(data);
  return `# ${readoutTitle(data)}\n`;
}
