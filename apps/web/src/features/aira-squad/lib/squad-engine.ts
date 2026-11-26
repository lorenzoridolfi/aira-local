/**
 * Cliente do motor de squad (protótipo em prototypes/crew-engine).
 *
 * createSquadSession dispara uma sessão (assíncrona no servidor); streamSquadSession
 * acompanha o progresso por SSE: "plan" com o roteiro, "progress" a cada transição de
 * fase, "phase" com o texto completo de cada fase concluída e "ended" no fim. Usado
 * pelo CanvasView quando CREW_ENGINE_ENABLED.
 *
 * ⚠ O evento "token" (um fragmento de texto do LLM por vez) NÃO existe mais. Ele
 * produzia texto picado na tela — fora de ordem quando as lentes rodam em paralelo,
 * sem markdown e sem dizer quanto falta. O texto continua chegando inteiro no "phase".
 */

import { apiFetch, ApiError } from "@/lib/api";
import { API_BASE, CREW_ENGINE_URL } from "@/lib/env";
import { cleanDash } from "@/lib/ui/copy";
// Só o tipo: a jornada da solução do case mora no módulo dela, e a ideação da
// solução (15/10) a reaproveita como está.
import type { CaseData } from "../readout-modules/descoberta";
import type { AnexoDoMotor } from "./anexos-da-sessao";

/**
 * A sessão no api-ai-squad-v4: criar, emitir o ticket do SSE, abrir o stream e cancelar
 * (specs `api-ai-squad-v4-session-run` e `api-ai-squad-v4-session-stream-cancel`) e, desde a
 * onda 2 do motor graph (spec `api-ai-squad-v4-motor-langgraph-entregavel`, RT-06), também
 * conversar (`/chat`), renomear (`PATCH`), excluir (`DELETE`) e retomar (`/rerun`). O id da
 * sessão passa a ser o UUID do run do v4.
 *
 * Desde a pausa HITL da fase (spec `api-ai-squad-v4-hitl-pausa-da-fase`) também aprovar o
 * gate (`/approve`). A pausa é decidida pela fase do squad, não pelo modo Auto/Manual da
 * sessão: o `PATCH /hitl` da v1 saiu.
 *
 * ⚠ Fora daqui só fica o log (`logs.md`, em `CREW_ENGINE_URL`) — o v4 não o serve.
 */
const SESSIONS_PATH = "/squad/v1/session";

/** As fontes citadas no entregável (os chips de procedência), no v4. */
const KNOWLEDGE_PATH = "/squad/v1/knowledge";

export interface SquadPhase {
  phase_id: string;
  name: string;
  primitive: string;
  text: string;
  contributors: string[];
  /** Versão do documento da fase (motor graph): 1 na primeira; cada "Refazer" pelo card de
      contexto novo guarda a anterior e soma 1 (spec versao-da-fase-refeita, VER-02). */
  version?: number;
}

/** Uma versão do documento de uma fase (`GET …/phases/{id}/versions`, VER-03). */
export interface SquadPhaseVersion {
  version: number;
  text: string;
  /** A versão que o motor usa (a mais nova). */
  atual: boolean;
  created_at: string;
  superseded_at: string | null;
}

/** Uma fase refeita: a sala mostra o seletor de versão, e o chat não repete o texto. */
export const faseRefeita = (p: Pick<SquadPhase, "version">): boolean => (p.version ?? 1) > 1;

/** Uma fase no ROTEIRO da sessão. `status` é o estado dela quando o roteiro foi
    emitido: numa retomada, o que já rodou nasce "done". */
export interface SquadPlanPhase {
  phase_id: string;
  name: string;
  index: number;
  status: "pending" | "running" | "done";
}

/** O roteiro da sessão, emitido UMA vez (e de novo a cada retomada). Inclui a cauda
    sintética — verificação independente e entregável —, que não está na receita mas
    custa ~6 chamadas de LLM: sem ela, a barra bateria 100% com a sessão rodando. */
export interface SquadPlan {
  session_id: string;
  total: number;
  phases: SquadPlanPhase[];
}

/** Transição de fase. Substituiu o evento `token`, que mandava um fragmento de texto
    por vez e produzia texto picado na tela. `activity: "generating"` é o heartbeat: o
    backend reemite a fase corrente enquanto o modelo gera, sem conteúdo nenhum. */
export interface SquadProgress {
  phase_id: string;
  name: string;
  index: number;
  total: number;
  status: "running" | "done";
  activity?: "generating";
  elapsed_s?: number;
}

/** Remove a cerca de código que embrulha o DOCUMENTO INTEIRO (```markdown … ```).
    Alguns modelos devolvem a fase embrulhada assim e o preview viraria um único
    code block monoespaçado sem quebra de linha (conteúdo "cortado" na janela).
    Cercas internas de trechos de código legítimos ficam intactas. */
export function stripDocFence(text: string): string {
  const m = /^```[\w-]*[ \t]*\r?\n([\s\S]*?)\r?\n?```$/.exec((text ?? "").trim());
  return m ? m[1] : text;
}

/** Sanitiza o texto que vem do motor antes de renderizar: desembrulha a cerca de
    documento e tira travessão do meio de frases (tom de voz Flint). O backend já
    limpa na fonte; isto cobre sessões persistidas antes do fix. */
const cleanText = (s: string): string => cleanDash(stripDocFence(s));
const cleanPhase = (p: SquadPhase): SquadPhase => ({ ...p, text: cleanText(p.text) });

/** Uma opção da pergunta do gate: `id` é o que a resposta devolve, `label` o que a
    pessoa lê, `description` o que muda se ela for escolhida. */
export interface GateOption {
  id: string;
  label: string;
  description: string;
}

/** A pergunta que o orquestrador faz quando a fase pausa (23/09): de 2 a 4 opções, a
    primeira a recomendada; `multi` diz se a pessoa marca várias. "Outro" não vem daqui:
    texto livre entra pelo próprio chat. */
export interface GateQuestion {
  prompt: string;
  options: GateOption[];
  multi: boolean;
}

/** Gate HITL pendente: a sessão pausou esperando o usuário validar o que a fase
    `phase_id` produziu. `framing` = problema + critérios; `winner` = vencedora; os
    demais nomes são o próprio grau, quando a fase não declara `marco`. `question` é
    a pergunta do orquestrador; sem ela o card só aprova e continua. */
export interface SquadGate {
  kind: "framing" | "winner" | string;
  phase_id: string;
  question?: GateQuestion | null;
}

/** A resposta ao gate (`POST /squad/v2/sessions/{id}/resume`): ids marcados e/ou o
    texto do chat. O motor resolve os ids nos rótulos e grava tudo como ajuste da fase
    pausada, que a fase seguinte recebe como bloco autoritativo. */
export interface GateAnswer {
  option_ids: string[];
  text: string;
}

/** Frame `queue` do SSE: a run espera a vez no tenant (fila por tenant, FILA-10..13).
    `queued` traz `position` = quantas estão à frente (contando a em andamento); ao
    sair da fila chega UMA vez `{status: "running", position: 0}` e, depois, o `plan` e
    os `progress` de sempre. Motor anterior à fila nunca manda este evento. */
export interface SquadQueue {
  status: "queued" | "running";
  position: number;
}

/** Frame `pause` do SSE (spec `api-ai-squad-v4-pausar-sessao`, PAU-05/11): `pausing` logo
    depois do Pausar, enquanto o motor termina a chamada em voo; `paused` quando ele parou
    de fato; `running` UMA vez ao retomar. O stream segue aberto durante a pausa. A troca
    `pausing` → `paused` pode levar alguns segundos (o stream relê a sessão a cada ~5 s). */
export interface SquadPause {
  status: "pausing" | "paused" | "running";
  /** `false` quando a pausada deixou de guardar a vez do cliente (a tolerância venceu com
      alguém esperando). Ausente no motor que não manda o campo. */
  holds_slot?: boolean;
}

/** Frame `rewind` do stream: a sessão refaz desde a fase `desde_fase` (1-based); `fase` é
    a chave dela (`__deliverable__` quando só o entregável é refeito). */
export interface SquadRewind {
  desde_fase: number;
  fase: string;
}

export interface SquadEnded {
  /** `interrupted` é o Cancelar (`/cancel`): o worker marca a sessão quando
      alcança o próximo ponto de checagem, e o stream fecha com este status. Sem
      entregável; as fases já fechadas ficam no histórico. É final: não há retomada. */
  status: "done" | "error" | "interrupted";
  readout?: string;
  /** "html" = entregável renderizado em template; "modulos" = o squad declarou as
      abas e não tem template: o entregável é só o `data`, desenhado por `meta.forma`, e
      o `readout` é a síntese em markdown; "artefatos" = sem template, as fases em ordem
      (formato artefatos, PRD v2 §6.10); "markdown" = o mesmo, nas sessões gravadas
      antes de 09/09. */
  readout_format?: ReadoutFormat;
  /** Degradação: painel parcial (membros que caíram) ou falha de estruturação. */
  degraded?: boolean;
  panel_ok?: number;
  panel_total?: number;
  /** JSON estruturado da síntese — alimenta o entregável nativo (ver DeliverableData). */
  data?: DeliverableData | null;
  error?: string;
}

/* ── Entregável estruturado (schema da síntese do motor) ──────────────────────
   Espelha o `.context.json` da receita ideation-workshop. Campos sem fonte vêm
   normalizados como "não disponível" (string) — nunca inventados. Numéricos
   podem vir como número OU "não disponível"; o componente trata com helpers. */

export interface ReadoutMeta {
  squad: string;
  question: string;
  orchestrator: string;
  date: string;
  timestamp?: string;
  members: { name: string; lens: string }[];
  /** Slug da receita que produziu o entregável (`opportunity-committee`,
      `crisis-committee`…). É o discriminador de `deliverableKind`. Opcional
      porque sessões gravadas antes de o motor emitir o campo não o têm — aí o
      despacho cai na forma do JSON. */
  recipe?: string;
  /** A forma que ESTA sessão usou (26/10): o cabeçalho e as abas, as do squad
      (`entregavel.abas`) ou as do `layout.json` do template, copiadas no momento
      da sessão. É por ela que a sala desenha (`readout-modules/forma.ts`); sem
      ela (sessão anterior a 26/10), o despacho segue por `recipe` e pela forma
      do JSON. */
  forma?: FormaDoEntregavel;
}

/** A forma do entregável como o motor a grava em `meta.forma`: as chaves do
    `squad.yaml` (`valor`, `rotulo`, `modulos`; item que é lista é grupo). */
export interface FormaDoEntregavel {
  /** O template de onde a forma veio (`library/visual-artifacts/readout-*.html`). */
  template?: string | null;
  /** O módulo que desenha título, lead e meta. */
  cabecalho: string;
  abas: { valor: string; rotulo: string; modulos: (string | string[])[] }[];
  /** `squad` quando o squad declarou as abas; `template` quando vieram do layout. */
  origem?: "squad" | "template";
}

export interface ReadoutSintese {
  concordancias: string;
  divergencias: string;
  pontos_cegos: string;
  nome_da_recomendacao: string;
  descricao_recomendacao: string;
  racional: string;
  criterios_sucesso: string;
  primeira_acao: string;
}

export interface ReadoutCriterio {
  nome: string;
  peso: number | string;
}

export interface ReadoutRankingItem {
  ideia: string;
  score: number | string;
  vencedora: boolean;
  /** Posição na matriz impacto×viabilidade (0–100). Ausente/"não disponível"
      quando os registros não trazem as notas — o scatter degrada graciosamente. */
  impacto?: number | string;
  viabilidade?: number | string;
  /** Eixo do opportunity-committee: esforço 0–100 (o scatter plota invertido —
      menos esforço à direita). Ausente nas demais receitas. */
  esforco?: number | string;
}

export interface ReadoutMatrizRow {
  ideia: string;
  vencedora: boolean;
  celulas: (number | string)[];
  total: number | string;
}

/** Conceito cortado pelo validator ANTES da matriz (violação regulatória
    crítica sem mitigação): não entra em matriz nem ranking, mas pode carregar
    linha própria em riscos.por_conceito. Só o opportunity-committee emite. */
export interface ReadoutEliminado {
  conceito: string;
  motivo: string;
}

export interface ReadoutDecisao {
  criterios: ReadoutCriterio[];
  ranking: ReadoutRankingItem[];
  matriz: ReadoutMatrizRow[];
  eliminados?: ReadoutEliminado[];
}

export interface ReadoutParticipanteIdeias {
  nome: string;
  ideias: string[];
}

/** Crítica mais afiada de UMA lente, atribuída por nome. Garante que cada lente —
    em especial o avaliador crítico — apareça como autora de uma crítica própria,
    não diluída no resumo. Opcional: sessões antigas não têm o campo. */
export interface ReadoutCriticaParticipante {
  nome: string;
  critica: string;
}

export interface ReadoutBastidores {
  resumo_problem_definition: string;
  ideias_por_participante: ReadoutParticipanteIdeias[];
  critica_resumida: string;
  /** Crítica por autor (revelada na síntese; cega durante a rodada). Ausente em
      sessões antigas — o componente e o markdown degradam sem ela. */
  critica_por_participante?: ReadoutCriticaParticipante[];
  resumo_decisao: string;
}

export interface ReadoutResponsavel {
  quem: string;
  o_que: string;
}

export interface ReadoutPlano {
  hipotese_central: string;
  formato_teste: string;
  com_quem: string;
  o_que_medir: string;
  responsaveis: ReadoutResponsavel[];
  recursos: string[];
  riscos_adocao: string[];
}

/** Uma dimensão da rubrica avaliada pelo verificador independente. */
export interface ReadoutVerificacaoDimensao {
  dimensao: string;
  /** "ok" | "ressalva" | "falha" | "não avaliado". */
  status: string;
  observacao: string;
}

/** Item apontado pelo verificador, por severidade ("alta" | "media" | "baixa"). */
export interface ReadoutVerificacaoItem {
  severidade: string;
  item: string;
}

/** Veredito da verificação independente do entregável (quality-gate, crew_v1.4).
    Injetado pelo motor em `data.verificacao` quando o time liga o gate. `ok=false`
    = a verificação não rodou/parseou (a UI omite a seção, fail-soft). */
export interface ReadoutVerificacao {
  /** "pass" | "pass-com-ressalvas" | "fail". */
  veredito: string;
  dimensoes: ReadoutVerificacaoDimensao[];
  itens: ReadoutVerificacaoItem[];
  ok: boolean;
}

/** Entregável estruturado da receita ideation-workshop (brainstorm). */
export interface ReadoutData {
  meta: ReadoutMeta;
  titulo: string;
  problem_statement_hmw: string;
  sintese: ReadoutSintese;
  decisao: ReadoutDecisao;
  bastidores: ReadoutBastidores;
  plano: ReadoutPlano;
  /** Verificação independente do entregável (quality-gate). Ausente quando o time
      não liga o gate (Inovação/Inovação v2); presente na Inovação v3. */
  verificacao?: ReadoutVerificacao;
}

/* ── opportunity-committee (Comitê de Oportunidades) ─────────────────────── */

export interface CommitteeBrief {
  desafio_qualificado: string;
  /** Frase "Como podemos…" que a leitura setorial produziu: o reenquadramento do
      desafio à luz do que as lentes revelaram. Opcional — sessão antiga não tem. */
  como_podemos?: string;
  contexto_de_mercado: string;
  criterios_sucesso: string[];
  restricoes_criticas: string[];
}

/** Notas 1-5 por lente de avaliação. As 5 do briefing do domínio (cliente,
    crescimento, viabilidade, parceria, regulatória) + Setorial, a extensão
    declarada da receita — mesmo peso, score = round(100 × Σ / 30). */
export interface CommitteeLentes {
  setorial?: number | string;
  cliente?: number | string;
  crescimento?: number | string;
  viabilidade?: number | string;
  parceria?: number | string;
  regulatoria?: number | string;
}

export interface CommitteeConceito {
  nome: string;
  /** A síntese unificada da oportunidade — "o que o banco efetivamente
      construiria". O motor SEMPRE emitiu `conceito`; o campo `descricao` que o
      front lia antes nunca existiu no schema e o texto nunca renderizava. */
  conceito: string;
  justificativa: string;
  maturidade: string;
  sizing: string;
  proximo_passo: string;
  score: number | string;
  rank: number | string;
  /** Impacto/esforço 0-100 do market-analyst (fase 5) — herdados do ranking
      pela reconciliação do motor. Opcionais: sessão antiga pode não ter. */
  impacto?: number | string;
  esforco?: number | string;
  lentes?: CommitteeLentes;
  /** Parceiro e modelo de parceria sugeridos pelo partnership-specialist, ou
      "nenhum parceiro necessário" quando o conceito não depende de parceria. */
  parceiro_sugerido?: string;
}

/** Linha do mapa de riscos por conceito. `nivel`: "alto" | "medio" | "baixo". */
export interface CommitteeRisco {
  conceito: string;
  regulatorio: string;
  mercado: string;
  tecnico: string;
  nivel: string;
  mitigacao: string;
}

export interface CommitteeRiscos {
  por_conceito: CommitteeRisco[];
  premissas_criticas: string[];
}

export interface CommitteeRecomendado {
  conceito: string;
  /** Opcional por contrato: `_opcionais` da receita lista
      `recomendacao.recomendados.condicao`. */
  condicao?: string;
}

export interface CommitteeDescartado {
  conceito: string;
  motivo: string;
}

/** Linha do plano de ação — Oportunidade | Ação | Responsável sugerido | Parceiro.
    Prazo e nível de investimento saíram em 2026-08-05: a sessão não produz base
    para nenhum dos dois, e o valor era opinião com aparência de estimativa.
    Opcionais no tipo porque sessão antiga ainda os traz no JSON persistido. */
export interface CommitteePlanoAcao {
  oportunidade: string;
  acao: string;
  responsavel: string;
  /** Opcional por contrato (`_opcionais` da receita); quando vem sem parceiro
      envolvido, o motor manda a string "não aplicável". */
  parceiro?: string;
  prazo?: string;
  investimento?: string;
}

/** A ÚNICA ação que destrava o conceito vencedor (fase 6, decisão do designer
    2026-08-06) — a "próxima ação concreta, uma só, em destaque" da estrutura
    canônica de readout. `recursos` são os que o banco JÁ tem, nunca orçamento. */
export interface CommitteePrimeiraAcao {
  acao: string;
  responsavel: string;
  recursos: string;
}

/** Critério de sucesso qualitativo: a comparação e a direção, nunca número,
    limiar, prazo ou investimento — a sessão não produz base para meta. */
export interface CommitteeCriterioSucesso {
  hipotese: string;
  o_que_medir: string;
  comparado_a: string;
  direcao: string;
}

export interface CommitteeRecomendacao {
  principal: string;
  racional: string;
  /** Opcionais: sessão persistida antes de 2026-08-06 não traz os dois. */
  primeira_acao?: CommitteePrimeiraAcao;
  criterio_de_sucesso?: CommitteeCriterioSucesso;
  recomendados: CommitteeRecomendado[];
  descartados: CommitteeDescartado[];
  plano_de_acao: CommitteePlanoAcao[];
}

export interface CommitteeBastidores {
  leitura_setorial: string;
  voz_cliente: string;
  inventario_conceitos: string;
  pressao: string;
  viabilidade: string;
  parcerias: string;
}

/** Uma fonte citada no entregável, pronta para virar chip navegável.

    Derivada pelo motor (`_inventario_de_fontes`) a partir das tags
    `[fonte: dossie/arquivo.md]` que a síntese preserva. O render tira a tag da
    prosa — é caminho interno, tem cara de debug — e esta lista é o que o leitor
    ganha no lugar. Ausente em sessões anteriores a 2026-08-07. */
export interface ReadoutFonte {
  id: string;
  /** Nome humano: o `# Título` do próprio arquivo, encurtado para caber num
      chip. Cai no nome do arquivo quando a fonte não existe em disco. */
  rotulo: string;
  /** A citação como o modelo a escreveu: `setor-financeiro/arquivo.md`. */
  ref: string;
  /** Vazios quando a citação não é documento (`tipo: "registro"`): sem eles não
      há rota a chamar, e o chip não linka. */
  dossie: string;
  arquivo: string;
  tipo: "dossie" | "registro";
  /** Artefato da sessão que cita a mesma fonte, quando há. */
  ancora: string | null;
}

/** Entregável estruturado da receita opportunity-committee. Reusa `decisao` (a
    mesma matriz/ranking da ideação) e `verificacao` (quality-gate). */
export interface OpportunityCommitteeData {
  meta: ReadoutMeta;
  titulo: string;
  brief: CommitteeBrief;
  conceitos: CommitteeConceito[];
  decisao: ReadoutDecisao;
  riscos: CommitteeRiscos;
  recomendacao: CommitteeRecomendacao;
  bastidores: CommitteeBastidores;
  verificacao?: ReadoutVerificacao;
  fontes?: ReadoutFonte[];
}

/* ── crisis-committee (Comitês de Crise: cenários de futuro) ─────────────── */

export interface CrisisCenario {
  /** O cenário fictício exatamente como o usuário o trouxe. */
  cenario_original: string;
  /** Resposta do 2º turno do enquadramento ("o que mais te preocupa?"). */
  preocupacao_central: string;
  /** Recorte específico autorado pelo coordenador (≤100 palavras). */
  reenquadramento: string;
}

/** Linha da matriz de impacto: a deliberação de UM especialista, com autoria
    preservada (a síntese não funde as lentes nem escolhe vencedor). */
export interface CrisisMatrizLinha {
  especialista: string;
  lente: string;
  impactos: string[];
  efeitos: string[];
  recomendacoes: string[];
}

export interface CrisisProcesso {
  resumo_enquadramento: string;
  dinamica_do_painel: string;
}

/** Um impacto priorizado da síntese (5–8 por sessão). Os três enums são o que
    permite a grade: `horizonte` dá a coluna, `severidade` a linha, e
    `probabilidade` é a confiança da simulação naquele impacto. O motor valida
    os três deterministicamente (`_mapa_integrity_defect`) e degrada a sessão
    quando algum sai do enum — mas o valor cru chega aqui como veio, então o
    render classifica por prefixo e mostra o que não classifica. */
export interface CrisisMapaImpacto {
  /** Área/dimensão atingida (ex.: "Margem líquida / Capital próprio"). */
  area: string;
  descricao: string;
  /** imediato (0–30d) | curto prazo (1–6m) | medio-longo prazo (6–12+m). */
  horizonte: string;
  /** alta | media | baixa. */
  severidade: string;
  /** alta | media | baixa — confiança da simulação, não gravidade. */
  probabilidade: string;
  /** O que precisa acontecer a seguir e de qual área depende. */
  acao_dependencia: string;
}

/** Uma das 3 a 5 ações prioritárias da recomendação. */
export interface CrisisAcaoPrioritaria {
  acao: string;
  responsavel: string;
  prazo: string;
  esforco: string;
}

/** A direção executiva da sessão — a peça que o decisor lê primeiro. Entra no
    grounding do quality-gate (postura + síntese + custo de inação). */
export interface CrisisRecomendacaoEstrategica {
  /** Enum fechado: Proativa | Defensiva-Preventiva | Monitoramento. */
  postura: string;
  sintese_executiva: string;
  acoes_prioritarias: CrisisAcaoPrioritaria[];
  /** O que acontece se nada for feito — quantificado quando a deliberação dá
      base. É o número que o cliente cita. */
  custo_de_inacao: string;
  /** Alta | Média | Baixa. */
  confianca: string;
}

/* As análises da simulação: o que cada especialista produziu ao aplicar um
   método do próprio repertório na deliberação. Cada item guarda a autoria em
   `especialista`, como a matriz de impacto. Os enums chegam como o motor os
   escreveu, e o bloco classifica o que reconhece. */

/** Um modo de falha pontuado pela matriz de risco. */
export interface CrisisRiscoDoCenario {
  risco: string;
  categoria?: string;
  /** alta | media | baixa. */
  probabilidade?: string;
  /** critico | alto | medio | baixo. */
  impacto?: string;
  /** evitar | transferir | mitigar | aceitar. */
  resposta?: string;
  acao?: string;
  responsavel?: string;
  especialista?: string;
}

/** Uma norma que o cenário aciona, pelo mapeamento regulatório. */
export interface CrisisNormaDoPanorama {
  norma: string;
  regulador?: string;
  /** restricao | obrigacao | habilitador. */
  tipo?: string;
  o_que_exige?: string;
  /** alto | medio | baixo. */
  impacto?: string;
  prazo?: string;
  recomendacao?: string;
  especialista?: string;
}

export interface CrisisCenarioAlternativo {
  nome: string;
  narrativa?: string;
  sinais?: string[];
  implicacao?: string;
}

/** A matriz de cenários de UM especialista: duas incertezas, até quatro futuros. */
export interface CrisisConjuntoDeCenarios {
  especialista?: string;
  foco?: string;
  incertezas?: string[];
  cenarios?: CrisisCenarioAlternativo[];
  apostas_robustas?: string[];
}

/** Uma cadeia da roda de futuros, do gatilho à terceira ordem. */
export interface CrisisEfeitoEmCadeia {
  gatilho: string;
  primeira_ordem?: string;
  segunda_ordem?: string;
  terceira_ordem?: string;
  /** positivo | negativo | ambiguo. */
  polaridade?: string;
  especialista?: string;
}

/** O cenário lido em profundidade pelo modelo do iceberg. */
export interface CrisisCamadaDoCenario {
  evento: string;
  padrao?: string;
  estrutura?: string;
  modelo_mental?: string;
  alavanca?: string;
  especialista?: string;
}

/** Uma força externa do ambiente, por dimensão. */
export interface CrisisForcaDoAmbiente {
  /** social | tecnologica | economica | ambiental | politica | legal. */
  dimensao?: string;
  forca: string;
  /** alto | medio | baixo. */
  impacto?: string;
  /** oportunidade | ameaca | ambigua. */
  direcao?: string;
  horizonte?: string;
  evidencia?: string;
  especialista?: string;
}

/** Um ator que o cenário alcança, com as ligações dele. */
export interface CrisisAtorDoMapa {
  ator: string;
  papel?: string;
  ligado_a?: string[];
  como_e_afetado?: string;
  reacao_provavel?: string;
  /** alta | media | baixa. */
  influencia?: string;
  especialista?: string;
}

/** Entregável estruturado da receita crisis-committee: manchete de impacto,
    direção executiva, mapa priorizado e matriz por especialista. Espelha
    readout-crisis-committee.context.json. */
export interface CrisisCommitteeData {
  meta: ReadoutMeta;
  /** Manchete de impacto — a conclusão de maior valor da sessão. */
  titulo: string;
  contexto_uma_linha: string;
  cenario: CrisisCenario;
  matriz_impacto: CrisisMatrizLinha[];
  leitura_transversal: string[];
  /** Fase 2 (V1.8). Sessão anterior a isso não traz — os blocos somem. */
  mapa_impactos?: CrisisMapaImpacto[];
  recomendacao_estrategica?: CrisisRecomendacaoEstrategica;
  /** As análises por método: só vêm quando o squad escolheu o componente e
      alguém do elenco aplicou o método na deliberação. */
  riscos_do_cenario?: CrisisRiscoDoCenario[];
  panorama_regulatorio?: CrisisNormaDoPanorama[];
  cenarios_alternativos?: CrisisConjuntoDeCenarios[];
  efeitos_em_cadeia?: CrisisEfeitoEmCadeia[];
  camadas_do_cenario?: CrisisCamadaDoCenario[];
  forcas_do_ambiente?: CrisisForcaDoAmbiente[];
  mapa_de_atores?: CrisisAtorDoMapa[];
  processo: CrisisProcesso;
  fontes?: ReadoutFonte[];
}

/* ── concept-ideation-sprint (Squad de Inteligência Estratégica Claro) ────── */

export interface ConceptIdeationTerritorio {
  nome: string;
  descricao: string;
  ideias: string[];
}

export interface ConceptIdeationConceito {
  nome: string;
  territorio: string;
  proposta_de_valor: string;
  tecnologia_habilitadora: string;
  logica_financeira: string;
  primeiro_passo: string;
}

export interface ConceptIdeationCriterio {
  nome: string;
  peso: number | string;
}

export interface ConceptIdeationRankingItem {
  ideia: string;
  score: number | string;
  vencedora: boolean;
  impacto?: number | string;
  viabilidade?: number | string;
}

export interface ConceptIdeationMatrizLinha {
  ideia: string;
  vencedora: boolean;
  celulas: (number | string)[];
  total: number | string;
}

export interface ConceptIdeationDecisao {
  criterios: ConceptIdeationCriterio[];
  ranking: ConceptIdeationRankingItem[];
  matriz: ConceptIdeationMatrizLinha[];
}

export interface ConceptIdeationRecomendacao {
  principal: string;
  racional: string;
  proximos_passos: string[];
}

export interface ConceptIdeationLente {
  nome: string;
  contribuicao: string;
}

export interface ConceptIdeationProcesso {
  resumo_reenquadramento: string;
  divergencia_por_lente: ConceptIdeationLente[];
  criterio_de_clustering: string;
}

/** Entregável estruturado da receita concept-ideation-sprint. Espelha
    readout-concept-ideation-sprint.context.json (motor normaliza campo sem
    fonte como "não disponível", inclusive numéricos). */
export interface ConceptIdeationData {
  meta: ReadoutMeta;
  titulo: string;
  pergunta_de_abertura: string;
  territorios: ConceptIdeationTerritorio[];
  conceitos: ConceptIdeationConceito[];
  decisao: ConceptIdeationDecisao;
  recomendacao: ConceptIdeationRecomendacao;
  processo: ConceptIdeationProcesso;
}

/* ── pesquisa-quali (a síntese de uma pesquisa qualitativa) ──────────────── */

/** Um achado da síntese: a frase e o tema de onde ela veio. */
export interface PesquisaQualiAchado {
  texto: string;
  tema?: string;
}

/** Um número derivado das respostas: o valor como texto ("3h/dia", "18 de 20")
    e o rótulo que o lê. O `icone` é um nome fechado que o bloco traduz. */
export interface PesquisaQualiNumero {
  valor: string;
  rotulo: string;
  icone?: string;
}

/** Uma fala: o texto, quem disse e a linha que situa quem disse. Gênero e
    idade são o que desenha o rosto de quem disse, o mesmo da lista de personas
    (`generateAvatar`, determinístico por nome, gênero e idade). */
export interface PesquisaQualiCitacao {
  texto: string;
  autor?: string;
  descricao?: string;
  genero?: string;
  idade?: number;
}

/** A leitura de um tema do questionário, com as falas que a sustentam. */
export interface PesquisaQualiTema {
  titulo: string;
  subtitulo?: string;
  texto: string;
  /** O texto refinado para o slide (25/09): a leitura em 2 a 3 frases, que o
      segundo prompt escreve a partir do `texto`. Sem ele o slide cai no
      primeiro parágrafo do `texto`. */
  resumo?: string;
  citacoes?: PesquisaQualiCitacao[];
}

/** Quem foi ouvido: uma persona da amostra, como a lista da pesquisa a mostra. */
export interface PesquisaQualiPersona {
  nome: string;
  ocupacao?: string;
  idade?: number;
  genero?: string;
}

/** Uma distribuição da amostra, com o gráfico que o dashboard da pesquisa
    usa para ela: `rosca` (o gênero), `barras` horizontais (a faixa etária, as
    contagens), `colunas` (a escolaridade, as listas ordinais), `percentual`
    (a lista com percentuais, em barras de progresso), `lista` (presença, sem
    número) ou `escala` (o intervalo, régua com os extremos). */
export interface PesquisaQualiDistribuicao {
  titulo: string;
  tipo: "rosca" | "barras" | "colunas" | "percentual" | "lista" | "escala";
  itens: { rotulo: string; n: number }[];
  extremos?: { min: string; max: string };
}

/** Um grupo de distribuições da amostra: Demográficos, Contextuais,
    Comportamentais, os mesmos blocos do dashboard da pesquisa. */
export interface PesquisaQualiGrupoDaAmostra {
  titulo: string;
  distribuicoes: PesquisaQualiDistribuicao[];
}

export interface PesquisaQualiSintese {
  resposta_objetivo: string;
  achados: PesquisaQualiAchado[];
  numeros?: PesquisaQualiNumero[];
  citacao_destaque?: PesquisaQualiCitacao;
  divergencias?: string[];
}

/** Entregável de uma pesquisa qualitativa: a mesma síntese que a Pesquisa
    Quali mostra em `/quali/:id/research`, na forma que o registro de módulos
    lê. Espelha `readout-qualitative-research.context.json`. Nenhum squad a
    produz hoje: quem a preenche é a tela da pesquisa
    (`features/research/lib/apresentacao-da-pesquisa.ts`), e o template existe
    para os componentes servirem a outros entregáveis. */
export interface PesquisaQualiData {
  meta: ReadoutMeta;
  titulo: string;
  pesquisa: {
    objetivo?: string;
    publico?: string;
    amostra?: string;
    personas?: PesquisaQualiPersona[];
  };
  sintese_geral: PesquisaQualiSintese;
  temas: PesquisaQualiTema[];
  amostra?: { grupos: PesquisaQualiGrupoDaAmostra[] };
}

/* ── Consulta com fonte (28/09) ────────────────────────────────────────────
   O caderno de respostas de um squad de consulta: cada dúvida respondida só com
   o dossiê, com a fonte de cada afirmação, a confiança, a lacuna e o
   escalonamento. Espelho de `readout-consulta.context.json` no corpus. */

export type ConsultaNatureza = "negocio" | "tecnica" | "ambas" | "fora_de_escopo";
export type ConsultaConfianca = "alta" | "media" | "baixa";

export interface ConsultaResposta {
  id: string;
  pergunta: string;
  natureza?: ConsultaNatureza | string;
  resposta_curta: string;
  passos?: string[];
  fontes?: string[];
  confianca?: ConsultaConfianca | string;
  lacuna?: string;
  escalar?: boolean;
}

export interface ConsultaDivergencia {
  assunto: string;
  documentos?: string[];
  o_que_diverge: string;
  qual_vale?: string;
  por_que?: string;
  escalar?: boolean;
}

export interface ConsultaLacuna {
  pergunta_id?: string;
  o_que_falta: string;
  onde_deveria_estar?: string;
}

export interface ConsultaEscalonamento {
  pergunta_id?: string;
  para_quem: string;
  motivo: string;
  o_que_ja_se_sabe?: string;
  o_que_falta?: string;
}

export interface ConsultaFonte {
  recorte: string;
  documento?: string;
  versao?: string;
  localizador?: string;
}

export interface ConsultaData {
  meta: ReadoutMeta;
  titulo: string;
  consulta: {
    lead?: string;
    perguntas?: number;
    respondidas_com_fonte?: number;
    escaladas?: number;
  };
  respostas: ConsultaResposta[];
  divergencias_documentais?: ConsultaDivergencia[];
  lacunas?: ConsultaLacuna[];
  escalonamento?: ConsultaEscalonamento[];
  fontes_consultadas?: ConsultaFonte[];
  verificacao?: ReadoutData["verificacao"];
}

/* ── Diagnóstico e proposta (02/10) ────────────────────────────────────────
   O entregável de um squad que parte de um problema medido, volta ao passo em
   que ele nasce, prioriza o que mudar e fecha com a estimativa de cada
   mudança. Reusa `decisao`, `riscos` e `recomendacao` do comitê de
   oportunidades (a matriz, o risco por oportunidade e o veredito são os
   mesmos) e as lacunas e fontes da consulta. Espelho de
   `readout-diagnostico-e-proposta.context.json` no corpus. */

export interface DiagnosticoNumero {
  valor: string;
  rotulo: string;
  icone?: string;
}

export interface DiagnosticoPontoDeErro {
  id: string;
  /** A etapa da jornada em que o dado entra. */
  passo: string;
  dado: string;
  o_que_acontece: string;
  causa: string;
  consequencia: string;
  /** O tamanho do ponto, como texto curto ("1.750 pendências por mês"). */
  peso?: string;
  /** A fatia do problema que o ponto explica, de 0 a 100. */
  participacao?: number | string;
}

export interface DiagnosticoOportunidade {
  nome: string;
  conceito: string;
  justificativa?: string;
  /** Os ids dos pontos de erro que a oportunidade ataca. */
  ataca?: string[];
  score: number | string;
  rank: number | string;
  impacto?: number | string;
  esforco?: number | string;
  proximo_passo?: string;
}

export interface DiagnosticoEstimativaItem {
  ordem?: number | string;
  melhoria: string;
  beneficio: string;
  custo: string;
  prazo: string;
  /** A conta que leva ao benefício, com a fonte de cada número. */
  como_se_chega?: string;
  risco?: string;
}

/** O KR que a proposta move (14/10), em números separados: o indicador com o
    nome que o cliente usa, onde está, aonde o cenário base o leva e a meta.
    Opcional: a forma que não lê contra um KR segue só com o `efeito` em prosa. */
export interface DiagnosticoKr {
  indicador: string;
  de?: string;
  para: string;
  meta?: string;
}

export interface DiagnosticoEstimativa {
  horizonte?: string;
  itens: DiagnosticoEstimativaItem[];
  total?: { beneficio?: string; custo?: string; retorno?: string; efeito?: string };
  kr?: DiagnosticoKr;
  cenario_conservador?: string;
}

export type DiagnosticoEstadoDaPremissa = "confirmada" | "ajustada" | "a_confirmar";

export interface DiagnosticoPremissa {
  id?: string;
  premissa: string;
  valor?: string;
  origem?: string;
  estado?: DiagnosticoEstadoDaPremissa | string;
}

export interface DiagnosticoValidacao {
  fase: string;
  pergunta: string;
  resposta: string;
  efeito?: string;
}

/** Uma referência da pesquisa de mercado (13/10): quem faz, o que faz e o que
    isso diz da hipótese de causa que ela confirma, enfraquece ou contorna. */
export interface DiagnosticoReferencia {
  id?: string;
  referencia: string;
  o_que_faz: string;
  o_que_diz?: string;
}

/** A leitura para o comitê (13/10): a ideia nos critérios do rito de
    priorização do cliente, traduzidos das notas da matriz, nunca nota nova. */
export interface DiagnosticoComite {
  criterios: string[];
  linhas: { ideia: string; valores: string[] }[];
}

/** A ficha de ideação de uma ideia escolhida (13/10): o que o rito de
    priorização recebe (regras de negócio, escopo, requisitos). */
export interface DiagnosticoDetalhe {
  ideia: string;
  regras_de_negocio?: string[];
  escopo?: string;
  fora_desta_ideia?: string;
  requisitos_funcionais?: string[];
  dependencias?: string;
  implantacao?: string;
  como_medir?: string;
}

/** Os três cenários da simulação (13/10): a condição de cada um e, por ideia,
    o benefício em cada cenário com custo e prazo. */
export interface DiagnosticoCenarioLinha {
  ideia: string;
  conservador?: string;
  base?: string;
  otimista?: string;
  custo?: string;
  prazo?: string;
}

export interface DiagnosticoCenarios {
  condicoes?: { conservador?: string; base?: string; otimista?: string };
  linhas: DiagnosticoCenarioLinha[];
  total?: DiagnosticoCenarioLinha;
}

/** Uma pergunta do briefing da área (13/10): respondida ou em branco, e o que veio. */
export interface DiagnosticoBriefingItem {
  pergunta: string;
  respondida?: boolean;
  o_que_veio?: string;
}

export interface DiagnosticoPropostaData {
  meta: ReadoutMeta;
  titulo: string;
  resumo: {
    lead?: string;
    pontos_de_erro?: number;
    oportunidades?: number;
    recomendadas?: number;
  };
  diagnostico: {
    sintese?: string;
    numeros?: DiagnosticoNumero[];
    pontos: DiagnosticoPontoDeErro[];
    achados?: string[];
  };
  mercado?: { lacuna_de_oferta?: string; referencias: DiagnosticoReferencia[] };
  conceitos: DiagnosticoOportunidade[];
  decisao: ReadoutDecisao;
  riscos?: CommitteeRiscos;
  recomendacao: Pick<
    CommitteeRecomendacao,
    "principal" | "racional" | "primeira_acao" | "criterio_de_sucesso" | "recomendados"
  >;
  comite?: DiagnosticoComite;
  estimativa: DiagnosticoEstimativa;
  cenarios?: DiagnosticoCenarios;
  detalhamento?: DiagnosticoDetalhe[];
  briefing?: DiagnosticoBriefingItem[];
  premissas?: DiagnosticoPremissa[];
  validacoes?: DiagnosticoValidacao[];
  lacunas?: ConsultaLacuna[];
  fontes_consultadas?: ConsultaFonte[];
  verificacao?: ReadoutData["verificacao"];
  fontes?: ReadoutFonte[];
}

/* ── Ideação da solução (15/10) ────────────────────────────────────────────
   O entregável do squad que pega a ideia escolhida no diagnóstico e a escreve
   como projeto, na forma do rito do cliente: objetivo e motivador, os KRs que
   o projeto move e o BP, o cenário atual contra o escopo proposto, as
   premissas do projeto, o checklist de itens funcionais, os requisitos, a
   componentização e os custos e prazos por área. Reusa a jornada da solução
   do case (`solucao`), o fora do escopo (`decisao.eliminados`) e a aba
   Processo do diagnóstico. Espelho de `readout-ideacao-da-solucao.context.json`
   no corpus. */

/** O objetivo na forma do rito: implementar o quê, por qual meio, movendo
    qual indicador; o motivador e de onde a ideia veio. */
export interface SolucaoObjetivo {
  frase: string;
  motivador?: string;
  origem_da_ideia?: string;
}

/** Um KR que o projeto move: onde está e o efeito esperado, com a conta. */
export interface SolucaoKr {
  kr: string;
  hoje?: string;
  efeito?: string;
  como_se_chega?: string;
}

/** O BP: o volume previsto no ano 1, o horizonte e a conta. */
export interface SolucaoBp {
  volume?: string;
  horizonte?: string;
  como_se_chega?: string;
}

/** A tríade do rito do cliente: características do produto, impacto pro
    negócio, oportunidades e necessidade de evoluções. */
export interface SolucaoTriade {
  caracteristicas?: string[];
  impacto?: string[];
  oportunidades?: string[];
}

export interface SolucaoCenario {
  atual?: SolucaoTriade;
  proposto?: SolucaoTriade;
}

export type SolucaoEstadoDaPremissa = "a_abrir" | "em_andamento" | "cumprida";

/** Uma condição para o projeto andar (aprovação, teste, parecer, equipe,
    integração): quem aprova, o estado, o prazo e o que trava se falhar. */
export interface SolucaoPremissaDoProjeto {
  id?: string;
  premissa: string;
  quem_aprova?: string;
  estado?: SolucaoEstadoDaPremissa | string;
  prazo?: string;
  se_falhar?: string;
}

export type SolucaoRespostaDoChecklist = "muda" | "sem_alteracao" | "nao_se_aplica";

/** Um item do checklist da área: o que muda, ou a razão de não mudar, e
    quem assina. */
export interface SolucaoChecklistItem {
  item: string;
  resposta?: SolucaoRespostaDoChecklist | string;
  o_que_muda?: string;
  dono?: string;
}

export interface SolucaoChecklistGrupo {
  grupo: string;
  itens: SolucaoChecklistItem[];
}

/** Um requisito verificável, com a forma de conferir. */
export interface SolucaoRequisito {
  id?: string;
  requisito: string;
  verificacao?: string;
}

export interface SolucaoRequisitoGrupo {
  grupo: string;
  itens: SolucaoRequisito[];
}

/** Um componente da plataforma: o que faz hoje, se muda e o que muda nele
    (ou N/A com a razão), e quem assina. */
export interface SolucaoComponente {
  componente: string;
  o_que_faz?: string;
  muda?: boolean;
  o_que_muda?: string;
  dono?: string;
}

export interface SolucaoCustoCapex {
  area: string;
  custo: string;
  como_se_chega?: string;
}

export interface SolucaoPrazoPorFrente {
  frente: string;
  prazo: string;
  o_que_atrasa?: string;
}

export interface SolucaoCustoOpex {
  item: string;
  custo_mensal: string;
}

/** O Capex por área com a conta de cada linha, o total e o prazo, o Opex
    mensal e o custo contra o BP. */
export interface SolucaoCustos {
  capex: SolucaoCustoCapex[];
  total_capex?: string;
  prazo?: string;
  prazo_por_frente?: SolucaoPrazoPorFrente[];
  opex?: SolucaoCustoOpex[];
  total_opex_mensal?: string;
  contra_o_bp?: string;
}

export interface IdeacaoDaSolucaoData {
  meta: ReadoutMeta;
  titulo: string;
  resumo: {
    lead?: string;
    itens_funcionais?: number;
    requisitos?: number;
    componentes_tocados?: number;
  };
  objetivo: SolucaoObjetivo;
  krs: { itens: SolucaoKr[]; bp?: SolucaoBp };
  cenario: SolucaoCenario;
  premissas_do_projeto: SolucaoPremissaDoProjeto[];
  checklist: { grupos: SolucaoChecklistGrupo[] };
  requisitos: { grupos: SolucaoRequisitoGrupo[] };
  /** O fluxo funcional, na forma que a jornada da solução do case já lê: é o
      mesmo módulo que o desenha. */
  solucao: CaseData["solucao"];
  decisao?: { eliminados?: ReadoutEliminado[] };
  componentes: SolucaoComponente[];
  custos: SolucaoCustos;
  briefing?: DiagnosticoBriefingItem[];
  premissas?: DiagnosticoPremissa[];
  validacoes?: DiagnosticoValidacao[];
  lacunas?: ConsultaLacuna[];
  fontes_consultadas?: ConsultaFonte[];
  verificacao?: ReadoutData["verificacao"];
  fontes?: ReadoutFonte[];
}

/** Um indicador do ciclo, na forma do `indicadores-de-sucesso` do case: o
    tipo, a linha de base, a meta e como medir. */
export interface CanalIndicador {
  nome: string;
  tipo?: string;
  linha_de_base?: string;
  meta?: string;
  como_medir?: string;
}

/** Uma das cinco regiões do país, pela sigla do IBGE. */
export type RegiaoDoBrasil = "N" | "NE" | "CO" | "SE" | "S";

/** O mapa por região (09/10): o círculo conta uma coisa por região (os
    corretores ativos) e a cor da região lê uma métrica, escolhida entre as que
    o entregável trouxe. `melhor` diz o sentido: a cor escurece para o pior. */
export interface MapaPorRegiao {
  titulo?: string;
  bolha: { rotulo: string; valores: Partial<Record<RegiaoDoBrasil, number>> };
  metricas: {
    rotulo: string;
    formato?: "variacao" | "percentual";
    melhor?: "maior" | "menor";
    valores: Partial<Record<RegiaoDoBrasil, number>>;
  }[];
  /** Linhas a mais na ficha da região, em texto pronto, quando a base abre. */
  detalhes?: { rotulo: string; valores: Partial<Record<RegiaoDoBrasil, string>> }[];
  fonte?: string;
}

/** A cor de uma série num gráfico do entregável. A mesma coisa leva a mesma
    cor no documento inteiro; `neutro` é contexto. */
export type CorDoGrafico = "azul" | "teal" | "violeta" | "ambar" | "neutro";

/** Os gráficos que um achado pode trazer. Cada tipo é uma forma de leitura:
    `partes` é a composição de um todo, `halteres` a mudança entre dois
    momentos, `variacao` o sinal em torno do zero, `faixa` a posição dentro de
    uma faixa de referência, `barras` a comparação entre itens (com uma linha de
    referência opcional) e `pares` duas medidas de escala diferente lado a lado. */
export type GraficoDoAchado =
  | { tipo: "partes"; rotulo?: string; partes: { rotulo: string; valor: number; cor?: CorDoGrafico }[] }
  | {
      tipo: "halteres";
      rotulo?: string;
      de: string;
      para: string;
      minimo: number;
      maximo: number;
      linhas: { rotulo: string; de: number; para: number; diferenca?: string; cor?: CorDoGrafico }[];
    }
  | {
      tipo: "variacao";
      rotulo?: string;
      minimo: number;
      maximo: number;
      linhas: { rotulo: string; valor: number; cor?: CorDoGrafico; premissa?: boolean }[];
    }
  | {
      tipo: "faixa";
      rotulo?: string;
      minimo: number;
      maximo: number;
      faixa: [number, number];
      linhas: { rotulo: string; valor: number; cor?: CorDoGrafico }[];
    }
  | {
      tipo: "barras";
      rotulo?: string;
      maximo: number;
      unidade?: string;
      referencia?: { valor: number; rotulo: string };
      linhas: { rotulo: string; valor: number; texto?: string; posicao?: string; cor?: CorDoGrafico }[];
    }
  | {
      tipo: "pares";
      rotulo?: string;
      colunas: [string, string];
      linhas: { rotulo: string; valores: [number, number]; textos: [string, string]; cor?: CorDoGrafico }[];
    };

/** Um achado contado em gráfico: o tema, a frase que afirma, o recorte e os
    gráficos que provam, com a nota e a fonte no pé. */
export interface AchadoEmGrafico {
  tema?: string;
  divergencia?: boolean;
  titulo: string;
  subtitulo?: string;
  graficos: GraficoDoAchado[];
  nota?: string;
  fonte?: string;
}

/** A leitura do canal e proposta (08/10): o entregável de um squad que lê, a
    cada ciclo, os sinais de um canal de distribuição com uma régua. É o
    diagnóstico com proposta sem os pontos de erro: na frente, a leitura por
    dimensão da régua e os achados, nas peças da pesquisa quali; no pé, os
    indicadores do case e o plano do comitê virado em vigia do ciclo. Espelha
    `readout-leitura-do-canal.context.json` no corpus. */
export interface CanalData {
  meta: ReadoutMeta;
  titulo: string;
  resumo: {
    lead?: string;
    sinais_lidos?: number;
    acoes?: number;
    recomendadas?: number;
  };
  sintese_geral: Partial<Pick<PesquisaQualiSintese, "numeros" | "achados" | "divergencias">>;
  /** Onde ganha e perde, em gráfico (09/10): o mapa e um cartão por achado. */
  mapa_por_regiao?: MapaPorRegiao;
  achados_em_graficos?: AchadoEmGrafico[];
  temas: PesquisaQualiTema[];
  conceitos: DiagnosticoOportunidade[];
  decisao: ReadoutDecisao;
  riscos?: CommitteeRiscos;
  recomendacao: Pick<
    CommitteeRecomendacao,
    "principal" | "racional" | "primeira_acao" | "criterio_de_sucesso" | "recomendados" | "plano_de_acao"
  >;
  estimativa: DiagnosticoEstimativa;
  indicadores: CanalIndicador[];
  premissas?: DiagnosticoPremissa[];
  validacoes?: DiagnosticoValidacao[];
  lacunas?: ConsultaLacuna[];
  fontes_consultadas?: ConsultaFonte[];
  verificacao?: ReadoutData["verificacao"];
  fontes?: ReadoutFonte[];
}

/** Qualquer entregável estruturado do motor. O componente nativo despacha por
    forma (ver deliverableKind em lib/readout). */
export type DeliverableData =
  | ReadoutData
  | OpportunityCommitteeData
  | CrisisCommitteeData
  | ConceptIdeationData
  | PesquisaQualiData
  | ConsultaData
  | DiagnosticoPropostaData
  | CanalData
  | IdeacaoDaSolucaoData;

export interface SquadSessionHandle {
  close: () => void;
}

/* ── Dedupe de criação ───────────────────────────────────────────────────────
   Um reload no meio do fluxo (HMR/full-reload em dev, refresh no totem) fazia
   o MESMO desafio criar outra sessão no motor a cada "Executar" — as duplicatas
   ficavam running, saturavam o Ollama e o teto de concorrência, e o motor
   passava a responder 429. Guardamos a última criação por (squad, desafio) em
   sessionStorage e, se a sessão ainda estiver viva no motor, reatachamos nela
   em vez de criar outra. */
const LAST_CREATE_KEY = "aira-squad:last-create";
const LAST_CREATE_TTL_MS = 10 * 60_000;

interface LastCreate {
  key: string;
  sid: string;
  at: number;
}

function readLastCreate(key: string): LastCreate | null {
  try {
    const raw = sessionStorage.getItem(LAST_CREATE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as LastCreate;
    return p.key === key && Date.now() - p.at < LAST_CREATE_TTL_MS ? p : null;
  } catch {
    return null;
  }
}

function writeLastCreate(key: string, sid: string): void {
  try {
    sessionStorage.setItem(
      LAST_CREATE_KEY,
      JSON.stringify({ key, sid, at: Date.now() } satisfies LastCreate),
    );
  } catch {
    // sessionStorage indisponível (SSR/teste): sem dedupe, comportamento antigo.
  }
}

/**
 * Header `x-customer-id` quando há customer atual — cópia do helper de
 * `features/research/services/entrevistas-api.ts:73-78`, de propósito: as duas telas passam
 * a ter a MESMA semântica de tenant, e divergir aqui é como um usuário MJV veria um cliente
 * nas pesquisas Quali e outro no AI Squad.
 *
 * ⚠ Por que o header é necessário, e não redundante com o JWT: o gateway deriva
 * `x-tenant-id` do claim `tenant_id` do token e **ignora** o `x-customer-id`
 * (`tenant-context.ts:34` não o lê nem o apaga), então ele atravessa até o serviço. Sem ele,
 * um `mjv-admin` que troca de cliente no seletor continuaria vendo as sessões do próprio
 * tenant MJV — o backend resolveria certo, para o customer errado.
 *
 * Ausente (e não vazio) quando não há customer: um `x-customer-id: ""` faria o serviço
 * entrar no ramo "customer selecionado" com um valor que não resolve.
 */
export function tenantHeaders(
  customerId?: string | null,
): Record<string, string> | undefined {
  return customerId ? { "x-customer-id": customerId } : undefined;
}

/** A sessão ainda está viva (rodando ou aguardando gate) no motor? */
async function sessionAlive(
  sid: string,
  token: string | null,
  customerId?: string | null,
): Promise<boolean> {
  try {
    const s = await apiFetch<{ status?: string }>(squadSessionPath(sid), {
      token,
      headers: tenantHeaders(customerId),
    });
    // `queued` também está viva: a run espera a vez no tenant e vai rodar sozinha. A
    // `paused` também: parada pelo usuário, volta de onde parou ao retomar.
    return (
      s?.status === "running" ||
      s?.status === "awaiting" ||
      s?.status === "queued" ||
      s?.status === "paused"
    );
  } catch {
    return false;
  }
}

/** O motor recusou por teto de sessões simultâneas (429) — a fila precisa
    liberar; tentar de novo em instantes, sem cair no fluxo mock. */
export function isEngineBusy(e: unknown): boolean {
  // apiFetch lança ApiError(status); o texto de fallback cobre erros antigos.
  return (e instanceof ApiError && e.status === 429) || String(e).includes("429");
}

/** O motor recusou o START porque o squad não está na audiência do cliente da
    sessão (403 `squad_indisponivel_para_o_cliente`, spec 2026-09-21 §4.3). Só
    acontece por URL colada ou estado antigo: a triagem já não oferece o squad. */
export function isSquadUnavailable(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    e.status === 403 &&
    String(e.message).includes("squad_indisponivel_para_o_cliente")
  );
}

/** A sessão (ou a triagem) citou um anexo que ainda não está `READY` no RAG (409
    `ATTACHMENT_NOT_READY`, ANX-06/12). É defesa do servidor: a home só envia depois que
    todos os anexos ficaram prontos, então chegar aqui é corrida ou estado antigo. */
export function isAttachmentNotReady(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    e.status === 409 &&
    String(e.message).includes("ATTACHMENT_NOT_READY")
  );
}

/** `attachment_ids` para o corpo, ou nada: sem anexos o corpo fica igual ao de antes. */
export function attachmentIdsBody(
  attachmentIds?: readonly string[],
): { attachment_ids?: string[] } {
  return attachmentIds?.length ? { attachment_ids: [...attachmentIds] } : {};
}

/**
 * ⚠ `squad` é OBRIGATÓRIO. Era `= "innovation-crew-v3"`, e o default foi REMOVIDO pelo
 * mesmo motivo que já tinha derrubado o mapa hub→motor em `engine-squads.ts`: um id que
 * ninguém escolheu entrando na execução em silêncio. O `innovation-crew-v3` deixou de ser
 * executável — o manifesto dele declara `lifecycle: draft` e o catálogo o publica como
 * `preview` —, então o default tinha virado 404 na criação da sessão,
 * disparado só quando um chamador esquecesse o argumento.
 *
 * Os três chamadores sempre passaram o time (a sugestão da triagem, o slug do canvas, o
 * `squad` gravado na sessão). Exigir o argumento não muda comportamento nenhum: tira a
 * armadilha.
 */
export async function createSquadSession(
  challenge: string,
  squad: string,
  opts?: {
    hitl?: boolean;
    /** Ids dos anexos já prontos no RAG (`POST /squad/v1/rag/attachments`, ANX-06). O
        squad compõe o desafio com o resumo deles; o arquivo não passa mais por aqui. */
    attachmentIds?: string[];
    /** Id do envio feito na home (FILA-19). Entra na chave do dedupe: outro envio do
        mesmo desafio para o mesmo squad cria OUTRA sessão (que entra na fila do
        cliente), e o reload repete o id e reaproveita. Sem ele, a chave antiga. */
    submissionId?: string;
  },
  token: string | null = null,
  customerId?: string | null,
): Promise<string> {
  const attachmentIds = opts?.attachmentIds ?? [];
  // Os ids entram ORDENADOS: a mesma seleção em outra ordem é o mesmo envio, e outros
  // anexos são outro envio. Sem anexos, a chave antiga.
  const key = [
    squad,
    challenge.trim(),
    ...(opts?.submissionId ? [opts.submissionId] : []),
    ...(attachmentIds.length ? [`att=${[...attachmentIds].sort().join(",")}`] : []),
  ].join("::");
  const existing = readLastCreate(key);
  if (existing && (await sessionAlive(existing.sid, token, customerId))) {
    return existing.sid;
  }

  // `SESSIONS_PATH`: a sessão nasce como run no api-ai-squad-v4.
  const data = await apiFetch<{ session_id: string }>(SESSIONS_PATH, {
    method: "POST",
    token,
    headers: tenantHeaders(customerId),
    // ⚠ `hitl` NÃO é enviado. No v4 quem decide pausa humana é o workflow do squad, não o
    // cliente, e o contrato rejeita campo desconhecido com 422 (como o da v2 rejeitava):
    // mandar o campo não "seria ignorado", derrubaria a criação.
    // O parâmetro `opts.hitl` continua na assinatura porque o chamador (CanvasView) o
    // passa a partir de `HITL_ENABLED`; ele deixa de ter efeito aqui, e é isto que este
    // comentário existe para não deixar virar bug silencioso de leitura.
    // client_key: idempotência no SERVIDOR — cobre o caso em que o reload
    // cancela este fetch com o POST já em processamento (a sessão nasce no
    // motor, a resposta não chega e o sessionStorage fica vazio).
    // 409 `ATTACHMENT_NOT_READY` sobe como ApiError: ver `isAttachmentNotReady`.
    body: JSON.stringify({
      challenge,
      squad,
      client_key: key,
      ...attachmentIdsBody(attachmentIds),
    }),
  });
  writeLastCreate(key, data.session_id);
  return data.session_id;
}

/**
 * Retoma uma sessão que parou sem entregável (`POST /squad/v1/session/{id}/rerun`, no v4).
 *
 * ⚠ NÃO cria sessão nova: o entregável nasce em cima da MESMA sessão, no mesmo id. O
 * motor recebe as fases já concluídas, pula essas fases e roda só a cauda que falta —
 * antes daqui saía um `createSquadSession`, que refazia tudo do zero e abria um segundo
 * card para o mesmo desafio.
 *
 * O time NÃO vai no corpo: quem o resolve é o motor, a partir do `squad_slug` gravado na
 * própria sessão. Mandar daqui seria repetir um dado que o servidor já tem — e foi
 * exatamente essa duplicação que produziu o `404 time '<nome>' não encontrado`.
 *
 * Vale só para `error`. Sessão cancelada (`interrupted`) é FINAL desde 16/11 (CAN-02): o
 * motor responde 409 — o gesto reversível é Pausar (`pauseSquadSession`). 409 também em
 * `done` (sobrescreveria um entregável pronto), 404 fora do tenant.
 */
export async function rerunSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<{ session_id: string; status: string; resumed_from_phases: number }> {
  return apiFetch<{ session_id: string; status: string; resumed_from_phases: number }>(
    `${SESSIONS_PATH}/${sessionId}/rerun`,
    {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
    },
  );
}

/**
 * Interrompe uma sessão em execução (`POST /squad/v1/session/{id}/cancel`, no v4).
 *
 * ⚠ Rota da sessão do v4 — por isso `SESSIONS_PATH`. É o erro fácil aqui: `approve` e
 * `hitl` ainda moram na v1 (`/squad/sessions`), então copiar a vizinha copia o prefixo errado
 * — e a v1 não tem cancelamento nenhum (nem `cancel.py` nem checkpoints no runner), então
 * o sintoma seria 404, não erro de build.
 *
 * ⚠ O motor NÃO mata a thread, e esta chamada NÃO interrompe nada por si: ela só marca.
 * Quem grava `interrupted` é o worker, quando o runner alcança o próximo ponto de
 * checagem — entre fases, ou antes do próximo membro. O checkpoint por membro vem DEPOIS
 * da chamada de LLM em voo, então a espera é da ordem de dezenas de segundos. Um 200 aqui
 * significa "pedido aceito", não "sessão parada": quem chama tem de observar o status até
 * ele sair de `running` (é o que a aba Atividades faz) em vez de anunciar o desfecho no
 * retorno. As fases já concluídas ficam no histórico; não há entregável.
 *
 * 409 quando a sessão não está mais `running`; 404 quando é de outro tenant.
 */
export async function cancelSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<void> {
  await comTrava(
    apiFetch<{ session_id: string; status: string }>(`${SESSIONS_PATH}/${sessionId}/cancel`, {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
    }),
  );
}

/** Resposta do Pausar: `pausing` enquanto o motor termina a chamada em voo, `paused` se ele
    já tinha parado (pausar uma pausada não muda nada). */
export interface SquadPauseResult {
  session_id: string;
  status: "pausing" | "paused";
}

/**
 * Pausa a sessão em execução (`POST /squad/v1/session/{id}/pause`, PAU-02). Reversível:
 * a sessão segura a vaga do cliente (as outras dele ficam na fila) e volta de onde parou
 * em `unpauseSquadSession`. Como o cancelar, só MARCA: o motor para no próximo ponto
 * seguro, e quem confirma é o frame `pause` `paused` do stream.
 *
 * 409 quando a sessão não está `running` (na fila, num gate ou já terminada); 404 fora do
 * tenant.
 */
export async function pauseSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadPauseResult> {
  return comTrava(
    apiFetch<SquadPauseResult>(`${SESSIONS_PATH}/${sessionId}/pause`, {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
    }),
  );
}

/** Resposta do Retomar: `running` (segue na hora) ou `queued` com a posição na fila. */
export interface SquadUnpauseResult {
  session_id: string;
  status: "running" | "queued";
  queue_position: number;
}

/**
 * Retoma a sessão pausada de onde parou (`DELETE /squad/v1/session/{id}/pause`, PAU-11).
 * Não é o `/rerun` (sessão com erro) nem o `/approve` (gate). 409 quando ela não está
 * pausada; 404 fora do tenant.
 */
export async function unpauseSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadUnpauseResult> {
  return comTrava(
    apiFetch<SquadUnpauseResult>(`${SESSIONS_PATH}/${sessionId}/pause`, {
      method: "DELETE",
      token,
      headers: tenantHeaders(customerId),
    }),
  );
}

/** Aprova um gate HITL e retoma a sessão da fase seguinte (`POST
    /squad/v1/session/{id}/approve`, no v4). `adjustment` = ajuste de texto (ex.:
    critérios editados); `winner` = vencedora confirmada no gate de decisão. Sessão que
    não está aguardando → 409. */
export async function approveSquadGate(
  sessionId: string,
  body: { adjustment?: string; winner?: string },
  token: string | null = null,
  customerId?: string | null,
): Promise<void> {
  await comTrava(
    apiFetch<{ session_id: string }>(`${SESSIONS_PATH}/${sessionId}/approve`, {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
      body: JSON.stringify(body),
    }),
  );
}

/** Ticket de curta duração para abrir o SSE via EventSource nativo. */
export interface SquadStreamTicket {
  ticket: string;
  expires_in: number;
}

/** Passo 1 do SSE autenticado: minta o ticket por POST (Bearer). O gateway isenta
    de JWT só o `/stream` puro; o `/stream/ticket` continua exigindo o token. */
export function fetchStreamTicket(
  sessionId: string,
  token: string | null,
  customerId?: string | null,
): Promise<SquadStreamTicket> {
  return apiFetch<SquadStreamTicket>(`${SESSIONS_PATH}/${sessionId}/stream/ticket`, {
    method: "POST",
    token,
    headers: tenantHeaders(customerId),
  });
}

export function streamSquadSession(
  sessionId: string,
  handlers: {
    onPhase?: (phase: SquadPhase) => void;
    onEnded?: (ended: SquadEnded) => void;
    /** Conexão caiu antes do "ended" (motor fora do ar ou stream interrompido).
        Dispara no máximo uma vez; o chamador destrava a UI e mostra o estado. */
    onError?: (message: string) => void;
    /** Roteiro da sessão: chega uma vez, antes da primeira fase. */
    onPlan?: (plan: SquadPlan) => void;
    /** Transição de fase (e heartbeat da fase corrente). Sem texto. */
    onProgress?: (progress: SquadProgress) => void;
    /** Gate HITL: a sessão pausou esperando a confirmação do usuário. O stream
        segue aberto; após approveSquadGate as próximas fases chegam por aqui. */
    onGate?: (gate: SquadGate) => void;
    /** Fila por tenant: posição enquanto espera a vez; `running` uma vez ao sair da
        fila, antes do `plan`. Motor sem fila nunca dispara. */
    onQueue?: (queue: SquadQueue) => void;
    /** Pausa pedida pelo usuário: `pausing` → `paused`, e `running` ao retomar. O stream
        segue aberto. Motor anterior à pausa nunca dispara. */
    onPause?: (pause: SquadPause) => void;
    /** Contexto novo aceito com "refazer" (pausar-sessao, AD-21): as fases desde
        `desde_fase` voltam a pendentes. Chega depois do `plan` (já mascarado) e antes dos
        `progress` da fase refeita. Motor anterior nunca dispara. */
    onRewind?: (rewind: SquadRewind) => void;
  },
  token: string | null = null,
  customerId?: string | null,
): SquadSessionHandle {
  let es: EventSource | null = null;
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    es?.close();
  };

  // O EventSource nativo é GET-only e não envia Authorization: mintamos um ticket
  // de curta duração (POST autenticado) e abrimos o stream com `?ticket=`. O handle
  // é devolvido de imediato (contrato síncrono preservado); o ES nasce quando o
  // ticket resolve, e um close() durante o mint impede a abertura. O ticket leva o
  // MESMO tenant da criação: sem o `x-customer-id`, o motor resolve o tenant padrão
  // do usuário, não acha a sessão do cliente e responde 404 — e o stream nunca abre.
  void fetchStreamTicket(sessionId, token, customerId)
    .then(({ ticket }) => {
      if (closed) return;
      es = new EventSource(
        `${API_BASE}${SESSIONS_PATH}/${sessionId}/stream?ticket=${encodeURIComponent(ticket)}`,
      );

      es.addEventListener("phase", (ev) => {
        handlers.onPhase?.(cleanPhase(JSON.parse((ev as MessageEvent).data) as SquadPhase));
      });
      es.addEventListener("plan", (ev) => {
        handlers.onPlan?.(JSON.parse((ev as MessageEvent).data) as SquadPlan);
      });
      es.addEventListener("progress", (ev) => {
        handlers.onProgress?.(JSON.parse((ev as MessageEvent).data) as SquadProgress);
      });
      es.addEventListener("gate", (ev) => {
        handlers.onGate?.(JSON.parse((ev as MessageEvent).data) as SquadGate);
      });
      es.addEventListener("queue", (ev) => {
        handlers.onQueue?.(JSON.parse((ev as MessageEvent).data) as SquadQueue);
      });
      es.addEventListener("pause", (ev) => {
        handlers.onPause?.(JSON.parse((ev as MessageEvent).data) as SquadPause);
      });
      es.addEventListener("rewind", (ev) => {
        handlers.onRewind?.(JSON.parse((ev as MessageEvent).data) as SquadRewind);
      });
      es.addEventListener("ended", (ev) => {
        const ended = JSON.parse((ev as MessageEvent).data) as SquadEnded;
        // HTML já vem sanitizado do backend; a limpeza vale só pro fallback markdown.
        const readout =
          ended.readout && ended.readout_format !== "html"
            ? cleanText(ended.readout)
            : ended.readout;
        handlers.onEnded?.({ ...ended, readout });
        close();
      });
      // Queda de conexão: a sessão segue no servidor, mas o lab não reconecta.
      // Fecha e avisa o chamador. Sem isto, um stream que cai deixa a UI presa num
      // spinner com o prompt travado. Não dispara depois do "ended" (já fechado).
      es.onerror = () => {
        if (closed) return;
        close();
        handlers.onError?.("A conexão com o motor de squad caiu.");
      };
    })
    .catch(() => {
      // Falha ao mintar o ticket (401/rede): não abre o stream; destrava a UI.
      if (closed) return;
      handlers.onError?.("Não consegui autenticar o stream do motor de squad.");
    });

  return { close };
}

/** O destino que o motor deu à mensagem do chat (`chat-da-sessao-v4`, CHT-02). */
export type SquadChatDestino =
  | "pergunta"
  | "contexto_novo"
  | "ajuste_forma"
  | "ajuste_conteudo"
  | "ajuste_premissa"
  | "acao"
  | "fora_do_escopo";

/** O momento em que a mensagem chegou; `null` quando nada podia entrar na sessão.
    `pausada` = a sessão estava pausada pelo usuário (pausar-sessao, CTX-11). */
export type SquadChatMomento = "rodando" | "pausada" | "gate" | "entregue" | null;

/** O momento lido do corpo; qualquer outro valor vira `null`. */
function momentoDe(valor: unknown): SquadChatMomento {
  return valor === "rodando" || valor === "pausada" || valor === "gate" || valor === "entregue" ? valor : null;
}

/** O que o chat fez com a mensagem: a resposta, o destino, o momento e o efeito na
    sessão (`null` sem efeito). */
export interface SquadChatReply {
  answer: string;
  destino: SquadChatDestino;
  momento: SquadChatMomento;
  efeito: Record<string, unknown> | null;
}

const DESTINOS: readonly SquadChatDestino[] = [
  "pergunta",
  "contexto_novo",
  "ajuste_forma",
  "ajuste_conteudo",
  "ajuste_premissa",
  "acao",
  "fora_do_escopo",
];

/** Manda uma mensagem do chat da sessão e lê o que o motor fez com ela.
    `POST /squad/v1/session/{id}/chat` no v4: `{question}` → `{answer, destino, momento,
    efeito}`. Tolerante ao motor que só devolve `{answer}`: vira uma pergunta sem efeito. */
export async function askSquadSession(
  sessionId: string,
  question: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadChatReply> {
  const body = await comTrava(
    apiFetch<Record<string, unknown>>(`${SESSIONS_PATH}/${sessionId}/chat`, {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
      body: JSON.stringify({ question }),
    }),
  );
  return respostaDoChat(body);
}

/** A resposta do chat a partir do corpo JSON do `POST …/chat` (o mesmo corpo do evento
    `done` do stream). Tolerante: destino desconhecido vira `pergunta`, efeito que não é
    objeto vira `null`. */
function respostaDoChat(body: Record<string, unknown>): SquadChatReply {
  return {
    answer: cleanDash(typeof body.answer === "string" ? body.answer : ""),
    destino: DESTINOS.find((d) => d === body.destino) ?? "pergunta",
    momento: momentoDe(body.momento),
    efeito: body.efeito && typeof body.efeito === "object" ? (body.efeito as Record<string, unknown>) : null,
  };
}

/** O que o chat conta enquanto responde (CHT-17): o destino assim que a classificação
    termina, e o texto acumulado a cada pedaço. */
export interface SquadChatStreamHandlers {
  onClassified?: (info: { destino: SquadChatDestino; momento: SquadChatMomento }) => void;
  /** O texto da resposta até aqui (já limpo), a cada pedaço. */
  onText?: (text: string) => void;
}

/** Um evento SSE já separado: o nome e o corpo em JSON (ou `null` sem corpo legível). */
export interface EventoSse {
  event: string;
  data: unknown;
}

/** Separa os eventos SSE de um texto parcial. Devolve os eventos inteiros e o resto que
    ainda não fechou (um bloco fecha na linha em branco). */
export function separarEventosSse(buffer: string): { eventos: EventoSse[]; resto: string } {
  const normalizado = buffer.replace(/\r\n/g, "\n");
  const blocos = normalizado.split("\n\n");
  const resto = blocos.pop() ?? "";
  const eventos: EventoSse[] = [];
  for (const bloco of blocos) {
    let event = "message";
    const dados: string[] = [];
    for (const linha of bloco.split("\n")) {
      if (linha.startsWith("event:")) event = linha.slice("event:".length).trim();
      else if (linha.startsWith("data:")) dados.push(linha.slice("data:".length).trimStart());
    }
    if (dados.length === 0) continue;
    const texto = dados.join("\n");
    let data: unknown = null;
    try {
      data = JSON.parse(texto);
    } catch {
      data = null;
    }
    eventos.push({ event, data });
  }
  return { eventos, resto };
}

/** Manda a mensagem pedindo a resposta em eventos (CHT-17) e conta o que chega pelos
    `handlers`; resolve com a resposta inteira, como `askSquadSession`. Motor que responde
    JSON (o v4 de hoje): usa esse corpo, sem reenviar. Erro HTTP (401 ou outro) ou falha de
    rede: cai no `askSquadSession`, que renova o token e levanta o erro do jeito de sempre. */
export async function askSquadSessionStream(
  sessionId: string,
  question: string,
  token: string | null = null,
  customerId: string | null | undefined,
  handlers: SquadChatStreamHandlers = {},
): Promise<SquadChatReply> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${squadChatPath(sessionId)}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(tenantHeaders(customerId) ?? {}),
      },
      body: JSON.stringify({ question }),
    });
  } catch {
    return askSquadSession(sessionId, question, token, customerId);
  }
  const tipo = res.headers.get("content-type") ?? "";
  /* Erro HTTP (401 para renovar o token, 4xx/5xx com o problema): o `askSquadSession`
     refaz pelo `apiFetch`, que renova e levanta do jeito de sempre. */
  if (!res.ok) return askSquadSession(sessionId, question, token, customerId);
  /* O motor respondeu JSON (o `POST /chat` do v4 hoje é só JSON): a mensagem JÁ foi
     gravada, então a resposta é este corpo. Reenviar pelo `askSquadSession` gravava a
     mensagem duas vezes (pausar-sessao, nota do C6). */
  if (!tipo.startsWith("text/event-stream") || !res.body) {
    const corpo = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!corpo || typeof corpo !== "object") throw new Error("o chat respondeu sem corpo legível");
    return respostaDoChat(corpo);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let texto = "";
  let pronta: SquadChatReply | null = null;
  const trata = (evento: EventoSse) => {
    const data = (evento.data ?? {}) as Record<string, unknown>;
    if (evento.event === "classified") {
      handlers.onClassified?.({
        destino: DESTINOS.find((d) => d === data.destino) ?? "pergunta",
        momento: momentoDe(data.momento),
      });
    } else if (evento.event === "delta") {
      texto += typeof data.text === "string" ? data.text : "";
      handlers.onText?.(cleanDash(texto));
    } else if (evento.event === "done") {
      pronta = respostaDoChat({ ...data, answer: typeof data.answer === "string" ? data.answer : texto });
    } else if (evento.event === "error") {
      throw new Error(typeof data.message === "string" ? data.message : "assistente indisponível agora");
    }
  };
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      const { eventos, resto } = separarEventosSse(done ? `${buffer}\n\n` : buffer);
      buffer = resto;
      for (const evento of eventos) trata(evento);
      if (done) break;
    }
  } catch (erro) {
    /* O evento `error` (ou uma leitura que falha) solta a conexão já, sem esperar o
       servidor fechá-la. */
    await reader.cancel().catch(() => {});
    throw erro;
  }
  if (!pronta) throw new Error("o chat terminou sem a resposta");
  return pronta;
}

/** Uma fala gravada do chat da sessão, na ordem em que aconteceu; nas respostas do motor,
    o momento, o destino e o efeito que o chat deu à mensagem (CHT-18). */
export interface SquadChatMessage {
  role: "user" | "assistant";
  text: string;
  momento?: SquadChatMomento;
  destino?: SquadChatDestino | null;
  efeito?: Record<string, unknown> | null;
}

/** A proposta de refazer que o chat devolve depois da entrega (CHT-04): `desde_fase` é
    1-based; em `sintese` é a última fase (a síntese) e o entregável. */
export interface SquadChatProposta {
  id: string;
  tipo: "sintese" | "fase";
  desde_fase: number;
  instrucao: string;
  resumo: string;
}

/** A proposta dentro do efeito de uma resposta, se houver uma bem formada. */
export function propostaDoEfeito(efeito: Record<string, unknown> | null | undefined): SquadChatProposta | null {
  const raw = efeito?.proposta;
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || (p.tipo !== "sintese" && p.tipo !== "fase")) return null;
  if (typeof p.desde_fase !== "number") return null;
  return {
    id: p.id,
    tipo: p.tipo,
    desde_fase: p.desde_fase,
    instrucao: typeof p.instrucao === "string" ? p.instrucao : "",
    resumo: typeof p.resumo === "string" ? p.resumo : "",
  };
}

/** Uma fase citada no card de contexto: `n` é 1-based, `chave` o id da fase no plano. */
export interface SquadFaseRef {
  n: number;
  chave: string;
  nome: string;
}

/** As duas opções da escolha: `adiante` (só dali em diante) ou `refazer` desde uma fase. */
export type SquadOpcaoContexto = "adiante" | "refazer";

/** O card de escolha que o chat devolve quando a mensagem é um contexto novo com a sessão
    em curso (pausar-sessao, CTX-04..07). `sugerida` só vem quando a fase afetada é
    anterior à atual; `fases_anteriores` é vazio na fase 1 (sem a opção 3). `estado` e
    `escolha` são lidos ao vivo no `GET …/chat`. */
export interface SquadChatEscolhaContexto {
  id: string;
  resumo: string;
  fase_atual: SquadFaseRef;
  sugerida: (SquadFaseRef & { motivo: string }) | null;
  fases_anteriores: SquadFaseRef[];
  total_fases: number;
  estado: "pendente" | "escolhido" | "expirado";
  escolha: { opcao: SquadOpcaoContexto; desde_fase: number | null } | null;
}

function faseRefDe(raw: unknown): SquadFaseRef | null {
  if (!raw || typeof raw !== "object") return null;
  const f = raw as Record<string, unknown>;
  if (typeof f.n !== "number" || typeof f.chave !== "string") return null;
  return { n: f.n, chave: f.chave, nome: typeof f.nome === "string" ? f.nome : f.chave };
}

/** O card de escolha dentro do efeito de uma resposta, se houver um bem formado. Malformado
    (sem id ou sem fase atual) → `null`: a resposta fica só no texto. */
export function escolhaContextoDoEfeito(
  efeito: Record<string, unknown> | null | undefined,
): SquadChatEscolhaContexto | null {
  const raw = efeito?.escolha_contexto;
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const faseAtual = faseRefDe(c.fase_atual);
  if (typeof c.id !== "string" || !faseAtual) return null;
  const sugeridaRef = faseRefDe(c.sugerida);
  const motivo = (c.sugerida as Record<string, unknown> | null)?.motivo;
  const anteriores = Array.isArray(c.fases_anteriores)
    ? c.fases_anteriores.map(faseRefDe).filter((f): f is SquadFaseRef => f !== null && f.n < faseAtual.n)
    : [];
  const escolhaRaw = c.escolha && typeof c.escolha === "object" ? (c.escolha as Record<string, unknown>) : null;
  const escolha =
    escolhaRaw && (escolhaRaw.opcao === "adiante" || escolhaRaw.opcao === "refazer")
      ? {
          opcao: escolhaRaw.opcao as SquadOpcaoContexto,
          desde_fase: typeof escolhaRaw.desde_fase === "number" ? escolhaRaw.desde_fase : null,
        }
      : null;
  const estado = c.estado === "escolhido" || c.estado === "expirado" ? c.estado : "pendente";
  return {
    id: c.id,
    resumo: typeof c.resumo === "string" ? c.resumo : "",
    fase_atual: faseAtual,
    // A sugestão só vale para uma fase anterior que o card oferece (CTX-05).
    sugerida:
      sugeridaRef && anteriores.some((f) => f.n === sugeridaRef.n)
        ? { ...sugeridaRef, motivo: typeof motivo === "string" ? motivo : "" }
        : null,
    fases_anteriores: anteriores,
    total_fases: typeof c.total_fases === "number" ? c.total_fases : faseAtual.n,
    estado,
    escolha,
  };
}

/** O que a rota da escolha devolve: `desde_fase`/`fase` `null` = só o entregável;
    `mensagem` é a confirmação que o chat grava (CTX-12). */
export interface SquadEscolhaContextoResult {
  session_id: string;
  status: string;
  opcao: SquadOpcaoContexto;
  desde_fase: number | null;
  fase: string | null;
  mensagem: string;
}

export const squadContextChoicePath = (sessionId: string, contextId: string): string =>
  `${SESSIONS_PATH}/${sessionId}/context/${encodeURIComponent(contextId)}/choice`;

/** Aplica a escolha do card de contexto (pausar-sessao, AD-16). `desde_fase` (1-based) é
    obrigatório em `refazer` e não vai em `adiante` (a rota recusa campo extra). 409 quando
    a sessão saiu de curso, entrou no gate ou o card já foi decidido/expirou (CTX-14). */
export async function chooseSquadSessionContext(
  sessionId: string,
  contextId: string,
  escolha: { opcao: SquadOpcaoContexto; desde_fase?: number },
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadEscolhaContextoResult> {
  const body =
    escolha.opcao === "refazer" ? { opcao: "refazer", desde_fase: escolha.desde_fase } : { opcao: "adiante" };
  const r = await comTrava(
    apiFetch<SquadEscolhaContextoResult>(squadContextChoicePath(sessionId, contextId), {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
      body: JSON.stringify(body),
    }),
  );
  return { ...r, mensagem: cleanDash(r.mensagem ?? "") };
}

export const squadPhaseVersionsPath = (sessionId: string, phaseId: string): string =>
  `${SESSIONS_PATH}/${sessionId}/phases/${encodeURIComponent(phaseId)}/versions`;

/** As versões do documento de uma fase, da mais nova (a atual) para a mais antiga (VER-03). */
export async function listSquadPhaseVersions(
  sessionId: string,
  phaseId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadPhaseVersion[]> {
  const r = await apiFetch<{ phase_id: string; versions: SquadPhaseVersion[] }>(
    squadPhaseVersionsPath(sessionId, phaseId),
    { token, headers: tenantHeaders(customerId) },
  );
  return r.versions.map((v) => ({ ...v, text: cleanText(v.text) }));
}

/** O que `POST …/chat/confirm` devolve: a sessão da versão nova, na fila como qualquer uma. */
export interface SquadVersaoIniciada {
  session_id: string;
  versao: number;
  status: string;
  queue_position: number;
}

export const squadChatConfirmPath = (sessionId: string): string => `${SESSIONS_PATH}/${sessionId}/chat/confirm`;

/** Confirma a proposta do chat (CHT-08): cria a versão nova e devolve a sessão dela. */
export async function confirmSquadChatProposal(
  sessionId: string,
  propostaId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadVersaoIniciada> {
  return comTrava(
    apiFetch<SquadVersaoIniciada>(squadChatConfirmPath(sessionId), {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
      body: JSON.stringify({ proposta_id: propostaId }),
    }),
  );
}

/** Uma versão do entregável: um run da linhagem (CHT-13). */
export interface SquadSessionVersion {
  session_id: string;
  versao: number;
  status: SquadStatus;
  criada_em: string;
  derivacao: { tipo: "sintese" | "fase"; desde_fase: number; instrucao: string } | null;
}

export const squadSessionVersionsPath = (sessionId: string): string => `${SESSIONS_PATH}/${sessionId}/versions`;

/** As versões da linhagem da sessão, da raiz à mais nova; vazio no motor sem a rota. */
export async function listSquadSessionVersions(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadSessionVersion[]> {
  const body = await apiFetch<unknown>(squadSessionVersionsPath(sessionId), {
    token,
    headers: tenantHeaders(customerId),
  });
  return Array.isArray(body) ? (body as SquadSessionVersion[]) : [];
}

/** O histórico do chat de uma sessão (`GET …/chat`), com o momento, o destino e o efeito
    de cada resposta (CHT-18); de um run derivado, começa pelo da linhagem. */
export async function getSquadChatHistory(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadChatMessage[]> {
  return mapSquadChat(
    await apiFetch<unknown>(squadChatPath(sessionId), { token, headers: tenantHeaders(customerId) }),
  );
}

/** Path do histórico do chat de uma sessão (o mesmo do `askSquadSession`). Exportado
    porque o `CanvasView` o passa ao `useFetch`, como faz com o detalhe: a URL é a chave
    de deduplicação lá. */
export const squadChatPath = (sessionId: string): string => `${SESSIONS_PATH}/${sessionId}/chat`;

/** O que o `useFetch` aplica ao histórico (`GET` no path acima): a mesma limpeza de
    travessão que a resposta ao vivo recebe em `askSquadSession`. Tolerante ao corpo que
    não é lista (motor antigo, resposta de erro embrulhada): devolve vazio em vez de
    quebrar a sala. */
export function mapSquadChat(body: unknown): SquadChatMessage[] {
  if (!Array.isArray(body)) return [];
  return body
    .filter(
      (m): m is SquadChatMessage =>
        !!m && typeof m === "object" && (m.role === "user" || m.role === "assistant") && typeof m.text === "string",
    )
    .map((m) => ({
      ...m,
      role: m.role,
      text: m.role === "assistant" ? cleanDash(m.text) : m.text,
    }));
}

// "interrupted" = sessão abandonada quando outra foi acionada por cima (ex.: aceitar
// a sugestão do orquestrador com uma sessão ainda em andamento). O motor ainda não
// emite esse estado; o card já sabe exibi-lo quando ele existir.
// "queued" = a run espera a vez no tenant (fila por tenant, FILA-10): conta como ativa
// e começa sozinha quando a da frente termina; a posição vem em `queue_position`.
// "paused" = o usuário pausou (spec `api-ai-squad-v4-pausar-sessao`): segura a vaga do
// cliente e volta de onde parou ao retomar. "interrupted" passou a ser a CANCELADA, final.
export type SquadStatus =
  | "queued"
  | "running"
  | "awaiting"
  | "paused"
  | "done"
  | "error"
  | "interrupted";

/** Item do histórico (GET /sessions) — resumo de uma sessão persistida. */
export interface SquadSessionSummary {
  id: string;
  /** NOME DE EXIBIÇÃO do time ("Comitê de Oportunidades"). É o que o motor grava na
      criação (`squad.name` do YAML). Serve para mostrar e filtrar — e só. */
  squad: string;
  /** Slug do time (`opportunity-committee`). É o identificador: o que `POST /sessions`
      aceita e o que o motor abre como arquivo de manifesto. Mandar `squad` no lugar dele
      dá `404 time '<nome>' não encontrado`, e nada no caminho acusa antes — os dois são
      `string`.

      Opcional porque a listagem só passou a devolvê-lo em 18/08/2026: um front novo
      falando com um motor anterior recebe `undefined`, e o "rodar novamente" tem de
      recusar em vez de mandar lixo. */
  squad_slug?: string;
  recipe: string;
  challenge: string;
  status: SquadStatus;
  /** Quantas runs estão à frente na fila do tenant (FILA-11). 0/ausente fora da fila
      ou em motor anterior à fila. */
  queue_position?: number;
  /** O nome de quem criou a sessão. Ausente no motor que ainda não o devolve: a tela usa
      a versão do texto sem nome. */
  created_by_name?: string | null;
  /** A pausada ainda guarda a vez do cliente. Ausente = o motor não diz, e a tela lê pela
      lista (outra sessão do cliente em andamento = a vez passou). */
  holds_slot?: boolean;
  /** Quando a sessão foi pausada (ISO). */
  paused_at?: string | null;
  created: string;
  /** A versão do entregável e a raiz da linhagem (CHT-14); ausentes no motor anterior. */
  versao?: number;
  root_session_id?: string;
  /** Quem está com a sessão aberta na tela, SE a trava ainda vale (29/10, um usuário
      por vez). O motor só a devolve enquanto vale, então a tela não olha o relógio.
      Opcional: um motor anterior à trava não manda o campo, e a lista segue livre. */
  lock?: SessionLock | null;
}

/** A trava da sessão: `owner_sub` é o `x-user-sub` de quem a tomou (o `id` do usuário
    logado), `owner_name` o nome que a sala mandou, `until` o ISO de quando vence. */
export interface SessionLock {
  owner_sub: string;
  owner_name: string;
  until: string;
}

/** A sessão está aberta por outra pessoa: o `POST .../lock` respondeu 423, e a trava
    diz quem é. É o erro que a sala traduz em "Em edição por <nome>". */
export class SessaoEmEdicao extends Error {
  constructor(public readonly lock: SessionLock) {
    super(`Em edição por ${lock.owner_name || "outra pessoa"}`);
    this.name = "SessaoEmEdicao";
  }
}

/** A trava que veio no corpo do 423: no v4 é a extensão `lock` do `problem+json`
    (`code: session_locked`). Sem corpo legível, uma trava sem nome: a tela diz
    "outra pessoa" em vez de deixar passar. */
function travaDoErro(e: ApiError): SessionLock {
  try {
    const lock = JSON.parse(e.message)?.lock;
    if (lock && typeof lock.owner_sub === "string") return lock as SessionLock;
  } catch {
    /* corpo que não é JSON: cai no vazio abaixo */
  }
  return { owner_sub: "", owner_name: "", until: "" };
}

/** Toma ou renova a trava da sessão para quem chama (`POST /squad/v1/session/{id}/lock`). A
    sala chama ao abrir e a cada 30 s. Lança `SessaoEmEdicao` quando outra pessoa está
    com ela; qualquer outro erro sobe como veio. */
export async function lockSquadSession(
  sessionId: string,
  name: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SessionLock> {
  const r = await comTrava(
    apiFetch<{ lock: SessionLock }>(`${SESSIONS_PATH}/${sessionId}/lock`, {
      method: "POST",
      token,
      headers: tenantHeaders(customerId),
      body: JSON.stringify({ name }),
    }),
  );
  return r.lock;
}

/** O 423 de qualquer ação sobre a sessão (o lock, e o chat, o aprovar, o pausar, o encerrar,
    o renomear e o excluir quando o motor passar a conferir a trava) vira `SessaoEmEdicao`,
    com quem está nela: a sala troca a sessão pelo aviso, sem toast de erro genérico. */
async function comTrava<T>(chamada: Promise<T>): Promise<T> {
  try {
    return await chamada;
  } catch (e) {
    if (e instanceof ApiError && e.status === 423) throw new SessaoEmEdicao(travaDoErro(e));
    throw e;
  }
}

/** Solta a trava, se é de quem chama. O motor responde 204 sempre; a sala chama ao sair. */
export async function unlockSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<void> {
  await apiFetch<void>(`${SESSIONS_PATH}/${sessionId}/lock`, {
    method: "DELETE",
    token,
    headers: tenantHeaders(customerId),
  });
}

/** Estado consolidado de uma sessão (GET /sessions/{id}). As `artifacts`
    têm o mesmo formato das fases do stream (phase_id/name/primitive/...). */
/** Os formatos de saída (glossário 09/09, PRD v2 §4.2): o mesmo `data` em
    mais de uma roupa. `tela` é o documento em React, `documento` o HTML do
    motor, `impressao` os capítulos A4, `markdown` o download. */
export type FormatoDeSaida = "tela" | "documento" | "impressao" | "markdown";

export type ReadoutFormat = "html" | "modulos" | "markdown" | "artefatos";

/** O fim da sessão traz entregável: o HTML do template, ou só o dado dos componentes
    que o squad declarou (`modulos`, sem template). */
export function temEntregavel(format: ReadoutFormat | undefined): boolean {
  return format === "html" || format === "modulos";
}

export interface SquadDeliverable {
  html: string;
  degraded: boolean;
  panel_ok: number;
  panel_total: number;
  /** JSON estruturado da síntese — quando presente, a UI monta o entregável
      nativo navegável (formato tela); o HTML do motor é o formato documento. */
  data?: DeliverableData | null;
  /** Formatos em que este entregável existe. Sessões gravadas antes de 09/09
      não trazem o campo: a sala deriva de `data`/`html`. */
  formatos?: FormatoDeSaida[];
  /** Com qual a sessão abre: `entregavel.formato` do squad. */
  formato_inicial?: FormatoDeSaida;
}

export interface SquadSessionDetail {
  /** As abas e os componentes do entregável que o autor escolheu no Studio (22/10, v4
      `deliverable_layout`). Ausente = o desenho do template. */
  deliverable_layout?: { cabecalho: string; abas: { value: string; label: string; modulos: (string | string[])[] }[] } | null;
  session_id: string;
  squad: string;
  /** Slug do time — a identidade, ao lado do nome gravado em `squad` (mesmo par do
      `SquadSessionSummary`). É por ele que o CanvasView resolve o nome atual do
      catálogo para o entregável. Opcional: motor anterior a 28/08/2026 não o devolve. */
  squad_slug?: string;
  recipe: string;
  challenge: string;
  status: SquadStatus;
  /** Quantas runs estão à frente na fila do tenant quando `status === "queued"`
      (FILA-11). 0/ausente nas demais situações. */
  queue_position?: number;
  /** Os mesmos opcionais do item da lista (`SquadSessionSummary`). */
  created_by_name?: string | null;
  holds_slot?: boolean;
  paused_at?: string | null;
  error: string | null;
  /** Gate pendente quando status === "awaiting" (reabrir do histórico no meio de
      um checkpoint). null/ausente nas demais situações. */
  paused_gate?: SquadGate | null;
  /** `status === "paused"` com o motor ainda terminando a chamada em voo (PAU-15).
      Ausente no motor anterior à pausa. */
  pausing?: boolean;
  artifacts: SquadPhase[];
  readout: string;
  readout_format?: ReadoutFormat;
  deliverable?: SquadDeliverable | null;
  /** Os anexos que chegaram à sessão (contrato provisório, spec 2026-10-20-anexos §6).
      Ausente no motor que ainda não os aceita. */
  anexos?: AnexoDoMotor[];
  /** O resumo dos anexos que o motor recebe junto com o desafio (SDC-01): cópia fixa
      gravada na criação, não muda com o rename. null/ausente = sessão sem anexo ou
      motor anterior ao campo. */
  challenge_context?: string | null;
  /** A versão do entregável que esta sessão é, e a raiz da linhagem (CHT-14). */
  versao?: number;
  root_session_id?: string;
}

/** Renomeia o desafio de uma sessão (edição pelo card de atividade, e o `titulo` do
    entregável adotado pelo canvas). `PATCH /squad/v1/session/{id}` no v4. */
export async function renameSquadSession(
  sessionId: string,
  challenge: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<void> {
  await comTrava(
    apiFetch<{ session_id: string; challenge: string }>(squadSessionPath(sessionId), {
      method: "PATCH",
      token,
      headers: tenantHeaders(customerId),
      body: JSON.stringify({ challenge }),
    }),
  );
}

/** Exclui uma sessão e seus artefatos (exclusão pelo card de atividade).
    `DELETE /squad/v1/session/{id}` no v4. */
export async function deleteSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<void> {
  await comTrava(
    apiFetch<{ deleted: string }>(squadSessionPath(sessionId), {
      method: "DELETE",
      token,
      headers: tenantHeaders(customerId),
    }),
  );
}

/**
 * Log de auditoria de uma sessão, em markdown.
 *
 * Fora do `apiFetch` porque ele sempre faz `res.json()` e a resposta aqui é
 * texto — mas o token entra do mesmo jeito, pela mesma base (`CREW_ENGINE_URL`
 * = gateway): o front nunca fala com o serviço direto.
 *
 * ⚠️ A rota NÃO existe no api-ai-squad (`src/routes/sessions.py` tem sessions,
 * stream, chat, approve e hitl — não `logs.md`). Quem chama isto hoje é o item
 * de menu atrás de `AUDIT_EXPORT`, que está desligado por padrão exatamente por
 * isso. Ver a nota em `lib/env.ts`.
 */
export async function getSessionLog(
  sessionId: string,
  token: string | null = null,
): Promise<string> {
  const res = await fetch(`${CREW_ENGINE_URL}/sessions/${sessionId}/logs.md`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError(res.status, `squad-engine respondeu ${res.status}`);
  return res.text();
}

/** O relatório de uso da LLM de uma sessão, pronto para baixar. */
export interface SessionLlmReport {
  /** Nome do arquivo: o do `Content-Disposition`, ou `relatorio-llm-<id>.md`. */
  filename: string;
  /** O relatório em markdown, como o backend o devolveu. */
  markdown: string;
}

/** O `filename` de um `Content-Disposition` (`attachment; filename="x.md"`); `null` sem ele. */
export function filenameFromContentDisposition(header: string | null): string | null {
  const valor = header ?? "";
  const nome = /filename="([^"]+)"/i.exec(valor)?.[1] ?? /filename=([^;\s"]+)/i.exec(valor)?.[1];
  return nome?.trim() || null;
}

/**
 * Relatório de uso da LLM da sessão (`GET /squad/v1/session/{id}/llm-report`, no v4), só para
 * `mjv-admin` — o pai esconde o item para os outros papéis, e o backend devolve 403 de qualquer
 * jeito. Sem modelo nem deployment no conteúdo: a exportação HTTP é a versão "para cliente".
 *
 * Fora do `apiFetch` pelo mesmo motivo do `getSessionLog`: ele sempre faz `res.json()` e a
 * resposta aqui é `text/markdown`. Token e `x-customer-id` entram do mesmo jeito que nas outras
 * rotas da sessão; a falha vira `ApiError(status, corpo cru)`, como no `apiFetch`, para quem
 * chama ler o `detail` do problem+json com `problemDetail`.
 *
 * ⚠ O nome do arquivo sai do `Content-Disposition`, mas o api-gateway não o lista em
 * `Access-Control-Expose-Headers`: com front e API em origens diferentes o navegador esconde o
 * cabeçalho e vale o fallback `relatorio-llm-<id>.md`.
 *
 * ⚠ Sem o retry de 401 com refresh do `apiFetch` — token vencido aqui vira erro e toast.
 */
export async function getSessionLlmReport(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SessionLlmReport> {
  const res = await fetch(`${API_BASE}${squadSessionPath(sessionId)}/llm-report`, {
    headers: {
      ...tenantHeaders(customerId),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    const corpo = await res.text().catch(() => "");
    throw new ApiError(res.status, corpo || res.statusText);
  }
  return {
    filename:
      filenameFromContentDisposition(res.headers.get("content-disposition")) ??
      `relatorio-llm-${sessionId}.md`,
    markdown: await res.text(),
  };
}

/** O `detail` (string) de um erro problem+json — o `ApiError` carrega o corpo cru no `message`.
    Com `status`, só vale para aquele código. `null` quando o erro não é `ApiError`, o código
    não bate ou o corpo não traz `detail` em texto. */
export function problemDetail(e: unknown, status?: number): string | null {
  if (!(e instanceof ApiError)) return null;
  if (status !== undefined && e.status !== status) return null;
  try {
    const corpo: unknown = JSON.parse(e.message);
    const detail = (corpo as { detail?: unknown } | null)?.detail;
    return typeof detail === "string" && detail.trim() ? detail : null;
  } catch {
    return null;
  }
}

/** Lista as sessões reais persistidas (mais recentes primeiro). */
export async function listSquadSessions(
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadSessionSummary[]> {
  return apiFetch<SquadSessionSummary[]>(`/squad/v1/session`, {
    token,
    headers: tenantHeaders(customerId),
  });
}

/** Path do estado consolidado de uma sessão. Exportado porque o `CanvasView` o
    passa ao `useFetch` — é a URL que serve de chave de deduplicação lá. */
/** O detalhe da sessão no v4 (`GET /squad/v1/session/{id}`): o canvas só abre o stream depois
    dele, então ele precisa estar no mesmo serviço que criou a sessão. */
export const squadSessionPath = (sessionId: string): string => `${SESSIONS_PATH}/${sessionId}`;

/** Sanitização do detail na borda: é a `mapperFn` do `useFetch` no `CanvasView`, e
    o miolo do `getSquadSession` (que segue para quem busca de forma imperativa). */
export function mapSquadSessionDetail(detail: SquadSessionDetail): SquadSessionDetail {
  return {
    ...detail,
    artifacts: detail.artifacts.map(cleanPhase),
    // HTML já sanitizado no backend; a limpeza vale só pro fallback markdown.
    readout: detail.readout_format === "html" ? detail.readout : cleanText(detail.readout),
  };
}

/** Uma slice de dossiê como o v4 a devolve. */
export interface KnowledgeSlice {
  ref: string;
  titulo: string;
  markdown: string;
  dossie: string;
  arquivo: string;
}

/** O conteúdo de uma slice de dossiê, para o popover do chip de procedência.
 *
 * Inteira, sem o cap de prompt: quem clicou no chip quer o documento, não a
 * fatia que coube na janela do modelo.
 *
 * `GET /squad/v1/knowledge/{dossie}/{arquivo}` no v4, com JWT: sem token o gateway
 * responde 401 e o chip mostraria "fonte não encontrada" para toda fonte. O tenant vai
 * junto porque o v4 lê a slice no acervo do tenant do principal (usuário MJV escolhe o
 * cliente pelo `x-customer-id`, como nas outras rotas da sessão).
 * Ver `.specs/features/readout-do-febraban/` (R-13).
 */
export function getKnowledgeSlice(
  dossie: string,
  arquivo: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<KnowledgeSlice> {
  return apiFetch<KnowledgeSlice>(
    `${KNOWLEDGE_PATH}/${encodeURIComponent(dossie)}/${encodeURIComponent(arquivo)}`,
    { token, headers: tenantHeaders(customerId) },
  );
}

/** Carrega o estado consolidado de uma sessão (sem re-rodar nada). */
export async function getSquadSession(
  sessionId: string,
  token: string | null = null,
  customerId?: string | null,
): Promise<SquadSessionDetail> {
  return mapSquadSessionDetail(
    await apiFetch<SquadSessionDetail>(squadSessionPath(sessionId), {
      token,
      headers: tenantHeaders(customerId),
    }),
  );
}

/**
 * A falha de uma sessão em texto de produto (22/10). O v4 responde `application/problem+json`
 * (`{type, title, status, detail, code}`), e a sala mostrava esse JSON cru: "A sessão
 * falhou: {"type":"urn:aira:problem:not_found",…}". Texto que não é JSON passa como veio.
 */
export function mensagemDeFalhaDaSessao(bruto: string): string {
  let problema: { status?: unknown; detail?: unknown } | null = null;
  try {
    const lido: unknown = JSON.parse(bruto);
    if (lido && typeof lido === "object") problema = lido as { status?: unknown; detail?: unknown };
  } catch {
    return bruto;
  }
  if (!problema) return bruto;
  if (problema.status === 404) return "esta sessão não existe ou não está disponível para você.";
  if (problema.status === 401 || problema.status === 403) return "você não tem acesso a esta sessão.";
  if (typeof problema.detail === "string" && problema.detail.trim()) return problema.detail;
  return "o servidor não conseguiu responder. Tente de novo em instantes.";
}
