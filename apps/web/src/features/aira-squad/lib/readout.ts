/**
 * Helpers do entregável estruturado (ReadoutData).
 *
 * O motor normaliza campos sem fonte como a string "não disponível" (nunca
 * inventa). Numéricos podem vir como número OU essa string. Estes helpers
 * isolam essa convenção — o componente e o gerador de markdown filtram o que
 * não tem conteúdo de verdade, em vez de imprimir "não disponível" na cara do
 * usuário.
 */

import type {
  CanalData,
  CommitteeLentes,
  ConceptIdeationData,
  ConsultaData,
  CrisisCommitteeData,
  DeliverableData,
  DiagnosticoPropostaData,
  IdeacaoDaSolucaoData,
  OpportunityCommitteeData,
  ReadoutCriterio,
  ReadoutData,
  ReadoutMatrizRow,
} from "./squad-engine";
import type { CaseData, DescobertaData } from "../readout-modules/descoberta";
import type { VozDaCobrancaData } from "../readout-modules/voz";

export const MISSING = "não disponível";

/** Texto com conteúdo real (não vazio, não "não disponível"). */
export function has(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "" && v.trim().toLowerCase() !== MISSING;
}

/** Devolve o texto limpo se tiver conteúdo, senão `undefined`. */
export function text(v: unknown): string | undefined {
  return has(v) ? (v as string).trim() : undefined;
}

/** Número finito, ou null quando veio como "não disponível"/inválido. */
export function num(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string") {
    const n = Number(v.replace(",", "."));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const NUM_FMT = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

/** Número formatado em pt-BR (vírgula decimal) para exibição de notas/scores. */
export function fmtNum(v: number): string {
  return NUM_FMT.format(v);
}

/** Concordância de número: `plural(2, "expert", "experts")` → "2 experts". */
export function plural(n: number, singular: string, plurals: string): string {
  return `${NUM_FMT.format(n)} ${n === 1 ? singular : plurals}`;
}

/** Lista garantida (nunca undefined). */
export function list<T>(v: T[] | undefined | null): T[] {
  return Array.isArray(v) ? v : [];
}

/** Itens de texto com conteúdo real (descarta "não disponível"/vazios). */
export function cleanList(v: unknown): string[] {
  return list(v as string[]).filter(has).map((s) => s.trim());
}

/* ── Higiene de proveniência (render-level) ───────────────────────────────────
   A síntese preserva as tags [fonte: …]/[premissa: …] no deliverable_data — é a
   trilha de grounding do quality-gate. Para o leitor, porém, "[fonte:
   setor-financeiro/x.md]" é caminho interno com cara de debug. A limpeza é SÓ
   de apresentação (espelha o filtro Jinja `clean_refs` do motor): o dado
   persistido fica intacto. */

const FONTE_TAG = /\s*\[fonte:[^\]]*\]/g;
const PREMISSA_TAG = /\[premissa:\s*([^\]]*)\]/g;
const ESPACO_ORFAO = /\s+([,.;:])/g;

/** Remove [fonte: …] e resolve [premissa: X] conforme a superfície:
    - "parentese" (default): vira "(premissa: X)" inline — é a forma que
      sobrevive ao papel e ao export .md, onde não há popover.
    - "chip": a tag sai inteira do texto, porque a premissa vai virar
      PremissaChip ao lado da frase (mesma gramática do SourceChips). */
export function cleanRefs(s: string, premissas: "parentese" | "chip" = "parentese"): string {
  return s
    .replace(FONTE_TAG, "")
    .replace(PREMISSA_TAG, (_, p: string) =>
      premissas === "chip" ? "" : `(premissa: ${p.trim()})`,
    )
    .replace(ESPACO_ORFAO, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** As premissas declaradas DENTRO de um texto, na ordem em que aparecem, sem
    repetir. Par do `refsDoTexto`: fonte aponta documento consultável, premissa
    é o que o time ASSUMIU sem lastro no acervo — o chip de cada uma diz isso. */
export function premissasDoTexto(s: unknown): string[] {
  if (typeof s !== "string") return [];
  const out: string[] = [];
  for (const [, conteudo] of s.matchAll(/\[premissa:\s*([^\]]*)\]/g)) {
    const p = conteudo.trim();
    if (p && !out.includes(p)) out.push(p);
  }
  return out;
}

/** As referências de dossiê citadas DENTRO de um texto, na ordem em que
    aparecem, sem repetir. Uma tag pode carregar várias, separadas por `;` — e a
    segunda em diante repete o prefixo `fonte:`, que sai aqui.

    Só entra o que É documento (tem `/` e termina em `.md`). Citação de registro
    da sessão — "Priorização, Eliminados pela lente Regulatória", ou um conceito
    seguido do papel de quem o escreveu — não vira chip: não há documento para
    abrir, e enfileirá-las era o que enchia a lista de fim de página com o que o
    Edu leu, com razão, como alucinação. Elas seguem no `deliverable_data`, que
    é a trilha do gate; o que muda é só o que a TELA promete ser consultável. */
export function refsDoTexto(s: unknown): string[] {
  if (typeof s !== "string") return [];
  const out: string[] = [];
  for (const [, conteudo] of s.matchAll(/\[fonte:([^\]]*)\]/g)) {
    for (const parte of conteudo.split(";")) {
      const ref = parte.replace(/^\s*fonte\s*:\s*/i, "").trim().replace(/^`|`$/g, "");
      if (/^[^\s/]+\/[^\s/]+\.md$/i.test(ref) && !out.includes(ref)) out.push(ref);
    }
  }
  return out;
}

/** `cleanRefs` em toda folha string da árvore; números/booleans intactos. */
export function deepCleanRefs<T>(obj: T): T {
  if (typeof obj === "string") return cleanRefs(obj) as T;
  if (Array.isArray(obj)) return obj.map(deepCleanRefs) as T;
  if (obj !== null && typeof obj === "object") {
    return Object.fromEntries(
      Object.entries(obj as Record<string, unknown>).map(([k, v]) => [k, deepCleanRefs(v)]),
    ) as T;
  }
  return obj;
}

/** Chave de join tolerante entre blocos que nomeiam o mesmo conceito com
    variações: minúsculas, sem acento e sem o prefixo de cluster ("G1, ") que a
    recomendação de sessões antigas carrega (o motor normaliza nas novas). */
export function conceptKey(s: unknown): string {
  if (typeof s !== "string") return "";
  return s
    .trim()
    .replace(/^G\d+\s*[,.:;–—-]\s*/i, "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* ── Comitê de Oportunidades: ordem de exibição das lentes ────────────────────
   As 5 lentes do briefing do domínio primeiro, Setorial (a extensão declarada
   da receita) por último. Uma fonte só para a tela (LensChips) e o export .md —
   as duas superfícies divergirem na ordem seria defeito de leitura. */

export const COMMITTEE_LENS_ORDER = [
  ["cliente", "Cliente"],
  ["crescimento", "Crescimento"],
  ["viabilidade", "Viabilidade"],
  ["parceria", "Parceria"],
  ["regulatoria", "Regulatória"],
  ["setorial", "Setorial"],
] as const satisfies ReadonlyArray<readonly [keyof CommitteeLentes, string]>;

/** Posição de leitura de um critério da matriz pelo NOME. O motor identifica a
    lente por nome ("Cliente", "Regulatória"), não pela chave do JSON, então o
    casamento é por radical normalizado — sem acento, minúsculo, sem a última
    letra da chave — e "Regulatório" cai na mesma lente que "Regulatória". Nome
    fora do catálogo vai para o fim. */
function lensRank(nome: unknown): number {
  const chave =
    typeof nome === "string"
      ? nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
      : "";
  const i = COMMITTEE_LENS_ORDER.findIndex(([k]) => chave.includes(k.slice(0, -1)));
  return i === -1 ? COMMITTEE_LENS_ORDER.length : i;
}

/** A matriz de priorização na MESMA ordem das lentes dos cards de conceito
    (COMMITTEE_LENS_ORDER). A receita pede a matriz na ordem canônica dela
    (Setorial na frente) e a célula é POSICIONAL — por isso o índice original
    viaja junto com o critério, senão a nota troca de coluna. Critério fora do
    catálogo mantém a posição relativa, no fim (`sort` é estável). Célula que
    falta vira MISSING, o "·" da grade — nunca 0, que seria nota inventada. */
export function orderCommitteeMatrix(
  criterios: ReadoutCriterio[],
  matriz: ReadoutMatrizRow[],
): { criterios: ReadoutCriterio[]; matriz: ReadoutMatrizRow[] } {
  const ordem = criterios
    .map((_, i) => i)
    .sort((a, b) => lensRank(criterios[a]?.nome) - lensRank(criterios[b]?.nome));
  if (ordem.every((from, to) => from === to)) return { criterios, matriz };
  return {
    criterios: ordem.map((i) => criterios[i]),
    matriz: matriz.map((row) => ({
      ...row,
      celulas: ordem.map((i) => list(row.celulas)[i] ?? MISSING),
    })),
  };
}

/* ── Quebra de texto corrido em parágrafos ────────────────────────────────────
   O motor devolve os resumos de fase (bastidores) num bloco único — 15+ frases
   sem uma quebra sequer, que na tela viram uma parede impossível de escanear.
   Como não dá para pedir ao modelo que formate (o schema é texto puro), a quebra
   é nossa e é determinística. */

/** Abreviações pt-BR que terminam em ponto sem terminar a frase — sem esta
    guarda, "ex. Assim" e "etc. Também" viravam duas frases. */
const ABBREV = /\b(?:ex|etc|cf|vs|art|inc|dr|dra|sr|sra|profa?|fig|tab|aprox|máx|mín|séc|pág|p)\.$/i;

/** Linha de markdown estruturado (lista, título, citação, tabela): texto assim
    não pode ser picotado por frase — a estrutura É o conteúdo. A indentação é
    `[ \t]*` e não `\s*` de propósito: com /m, `\s` engoliria as quebras de linha
    e o casamento viraria super-linear por backtracking. */
const MARKDOWN_LINE = /^[ \t]*(?:[-*+]\s|\d+[.)]\s|#{1,6}\s|>\s|\|)/m;

/** Fim de frase: pontuação final + espaço + início de frase (maiúscula, aspas,
    parêntese ou dígito). Não casa "1.5" nem "arquivo.md]" — o que vem depois do
    ponto ali é minúsculo ou colado. */
const SENTENCE_BREAK = /(?<=[.!?…])\s+(?=[A-ZÀ-ÖØ-Þ"“«(\d])/u;

function splitSentences(raw: string): string[] {
  const out: string[] = [];
  for (const part of raw.split(SENTENCE_BREAK)) {
    const prev = out[out.length - 1];
    // A quebra caiu numa abreviação: recola no período anterior.
    if (prev !== undefined && ABBREV.test(prev)) out[out.length - 1] = `${prev} ${part}`;
    else out.push(part);
  }
  return out.map((s) => s.trim()).filter(Boolean);
}

/** Quebra um bloco corrido em parágrafos legíveis.
 *
 * Precedência: quebras que o motor já mandou vencem; markdown estruturado passa
 * inteiro; o resto é agrupado de `perParagraph` frases — 3 é o tamanho que deixa
 * o parágrafo escaneável sem picotar o raciocínio no meio.
 * Texto curto (≤ perParagraph frases) volta como um parágrafo só.
 */
export function toParagraphs(input: string | undefined | null, perParagraph = 3): string[] {
  const raw = (input ?? "").trim();
  if (!raw) return [];
  if (/\n\s*\n/.test(raw)) {
    return raw.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  }
  if (MARKDOWN_LINE.test(raw)) return [raw];

  const sentences = splitSentences(raw);
  if (sentences.length <= perParagraph) return [raw];
  const out: string[] = [];
  for (let i = 0; i < sentences.length; i += perParagraph) {
    out.push(sentences.slice(i, i + perParagraph).join(" "));
  }
  return out;
}

/** Título do entregável: usa `titulo` quando real, senão a pergunta da sessão. */
export function readoutTitle(data: DeliverableData): string {
  return text(data.titulo) ?? text(data.meta?.question) ?? "Entregável da sessão";
}

/* ── Despacho por receita ─────────────────────────────────────────────────────
   O motor grava `meta.recipe` (slug da receita) no JSON da síntese, e é por ele
   que o entregável é despachado. A discriminação pela FORMA (chaves
   características de cada schema) fica como legado: sessões gravadas antes de o
   motor emitir o campo, e receitas sem componente nativo. Cada receita tem seu
   componente nativo. */

export type DeliverableKind =
  | "ideation"
  | "opportunity"
  | "crisis"
  | "concept-sprint"
  | "consulta"
  | "diagnostico"
  | "voz"
  | "descoberta"
  | "case"
  | "canal"
  | "solucao"
  | "unknown";

/** Receita do motor (`crew_data/engine/session-recipes/<slug>.md`) → componente
    nativo. Receita fora daqui cai na discriminação por forma. */
const KIND_BY_RECIPE: Record<string, DeliverableKind> = {
  "opportunity-committee": "opportunity",
  "ideation-workshop": "ideation",
  "ideation-workshop-v2": "ideation",
  "ideation-workshop-v3": "ideation",
  "crisis-committee": "crisis",
  "concept-ideation-sprint": "concept-sprint",
};

/** Legado: discriminação pela forma do JSON, para `data` sem `meta.recipe`.
    `riscos` + `decisao` NÃO são exclusivos do comitê de oportunidades — `riscos`
    é bloco genérico de método —, e é por isso que a ordem aqui importa e que a
    forma perdeu a primazia para a receita declarada. */
function kindByShape(d: DeliverableData): DeliverableKind {
  // O diagnóstico com proposta (02/10) carrega `riscos` e `decisao`, como o
  // comitê, e por isso vem ANTES dele: o que o distingue é o par que só ele
  // tem, os pontos de erro e a estimativa.
  // A leitura de voz com proposta é o diagnóstico com uma aba na frente: carrega
  // tudo o que ele carrega e mais a leitura por dimensão, e por isso vem ANTES.
  // A descoberta e o case de uma iniciativa (06/10) são o diagnóstico com outra
  // frente. O case não tem pontos de erro: tem a jornada da solução e os
  // indicadores. A descoberta tem os perfis do cliente, que só ela carrega.
  // A leitura do canal (08/10) não tem pontos de erro nem solução: tem a
  // leitura por dimensão da régua (`temas`, a peça da pesquisa quali) e os
  // indicadores do ciclo, e por isso vem antes do case e da pesquisa.
  // A ideação da solução (15/10) carrega `solucao` como o case, `cenario` como
  // a crise e `decisao` como o comitê, e por isso vem ANTES de todas: o que só
  // ela tem é o trio do rito do cliente, checklist, componentes e custos.
  if ("checklist" in d && "componentes" in d && "custos" in d) return "solucao";
  if ("temas" in d && "indicadores" in d && "estimativa" in d) return "canal";
  if ("solucao" in d && "indicadores" in d && "estimativa" in d) return "case";
  if ("cliente" in d && "diagnostico" in d && "estimativa" in d) return "descoberta";
  if ("leitura" in d && "diagnostico" in d && "estimativa" in d) return "voz";
  if ("diagnostico" in d && "estimativa" in d) return "diagnostico";
  if ("riscos" in d && "decisao" in d) return "opportunity";
  if ("sintese" in d && "decisao" in d && "plano" in d) return "ideation";
  if ("matriz_impacto" in d && "cenario" in d) return "crisis";
  if ("territorios" in d && "decisao" in d) return "concept-sprint";
  // O caderno de respostas do squad de consulta (28/09): o N1 grava a receita
  // vazia, então a forma é o caminho, como na pesquisa quali.
  if ("respostas" in d && "consulta" in d) return "consulta";
  return "unknown";
}

export function deliverableKind(d: DeliverableData | null | undefined): DeliverableKind {
  if (!d) return "unknown";
  const recipe = d.meta?.recipe;
  return (recipe && KIND_BY_RECIPE[recipe]) || kindByShape(d);
}

export function isOpportunityData(d: DeliverableData): d is OpportunityCommitteeData {
  return deliverableKind(d) === "opportunity";
}

export function isIdeationData(d: DeliverableData): d is ReadoutData {
  return deliverableKind(d) === "ideation";
}

export function isCrisisData(d: DeliverableData): d is CrisisCommitteeData {
  return deliverableKind(d) === "crisis";
}

export function isConceptIdeationData(d: DeliverableData): d is ConceptIdeationData {
  return deliverableKind(d) === "concept-sprint";
}

export function isDiagnosticoData(d: DeliverableData): d is DiagnosticoPropostaData {
  return deliverableKind(d) === "diagnostico";
}

/** A descoberta de iniciativa é o diagnóstico com os perfis do cliente e o
    protótipo; o tipo mora no módulo dela, e só o tipo entra aqui. */
export function isDescobertaData(d: DeliverableData): d is DescobertaData {
  return deliverableKind(d) === "descoberta";
}

/** A ideação da solução (15/10): a ideia escolhida escrita como projeto, na
    forma do rito do cliente. */
export function isSolucaoData(d: DeliverableData): d is IdeacaoDaSolucaoData {
  return deliverableKind(d) === "solucao";
}

/** A leitura do canal e proposta: a leitura por dimensão na frente, a proposta
    do diagnóstico no meio e a vigia do ciclo no pé. */
export function isCanalData(d: DeliverableData): d is CanalData {
  return deliverableKind(d) === "canal";
}

/** A leitura da voz com proposta: o diagnóstico com a leitura por dimensão na
    frente. */
export function isVozData(d: DeliverableData): d is VozDaCobrancaData {
  return deliverableKind(d) === "voz";
}

/** O business case do experimento: o diagnóstico com a jornada da solução no
    lugar dos pontos de erro e os indicadores. */
export function isCaseData(d: DeliverableData): d is CaseData {
  return deliverableKind(d) === "case";
}

/** O caderno de respostas do squad de consulta. */
export function isConsultaData(d: DeliverableData): d is ConsultaData {
  return deliverableKind(d) === "consulta";
}

/** Iniciais de um nome para o avatar-fallback (sem foto no motor real). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "·";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
