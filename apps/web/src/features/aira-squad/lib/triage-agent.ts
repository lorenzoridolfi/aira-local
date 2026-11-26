/**
 * TriageAgent — máquina de estados pura da triagem pré-hub.
 *
 * Recebe o desafio, transita Validação → Selecionando time → Revisão → Preparando →
 * Concluído e guarda os times SUGERIDOS PELO BACKEND. Sem efeitos: a requisição de
 * sugestão, a criação da sessão e a navegação vivem no hook (use-triage-agent.ts).
 *
 * Duas mudanças de fundo em relação à versão anterior:
 *
 * 1. **A máquina não escolhe time.** Antes, `CHECKPOINT_CONFIRM` chegava com um
 *    `squadId` calculado no navegador (`selectSquad`, ranking por keywords sobre um
 *    default hardcoded). Agora o evento é só o gatilho; quem preenche `suggestions` é
 *    o `MATCH_OK` com a resposta de `POST /squad/v1/session/suggestions`.
 * 2. **Nenhuma fase avança por timer.** `matching` e `finalizing` são exatamente "uma
 *    requisição em voo": só saem do lugar com OK ou FAIL. A antiga fase `analyzing`
 *    concluía sozinha em 900ms antes de existir qualquer trabalho — virou narração
 *    instantânea (o START já entrega no checkpoint).
 */

import type { AgentStatus, TriageStage } from "../types";
import type { SquadSuggestion } from "./triage-suggest";
import type { TriageScript } from "./squad-catalog";

/** Fases que correspondem a uma requisição real — únicas que podem falhar/repetir. */
export type TriageRunningStage = Extract<TriageStage, "matching" | "finalizing">;

export interface TriageState {
  stage: TriageStage;
  /** Desafio em triagem (último prompt enviado). */
  prompt: string;
  /** Times sugeridos pelo backend, do mais para o menos aderente. A ORDEM é o ranking. */
  suggestions: SquadSuggestion[];
  /** Time selecionado na tela — o que o Executar envia. */
  selectedSquadId: string | null;
  /** Mensagem do erro que interrompeu a triagem (exibida ao usuário). */
  errorMessage: string | null;
  /** Fase que falhou — RETRY refaz a operação dela. */
  failedStage: TriageRunningStage | null;
}

export type TriageEvent =
  | { type: "START"; prompt: string }
  | { type: "CHECKPOINT_CONFIRM" }
  | { type: "MATCH_OK"; suggestions: SquadSuggestion[] }
  | { type: "MATCH_FAIL"; message: string }
  | { type: "SELECT_SUGGESTION"; squadId: string }
  | { type: "REWRITE" }
  | { type: "REVIEW_CONFIRM" }
  | { type: "FINALIZE_OK" }
  | { type: "FINALIZE_FAIL"; message: string }
  | { type: "RETRY" }
  | { type: "RESET" };

export const INITIAL_TRIAGE_STATE: TriageState = {
  stage: "idle",
  prompt: "",
  suggestions: [],
  selectedSquadId: null,
  errorMessage: null,
  failedStage: null,
};

/** Exaustividade de união discriminada: vira erro de compilação se um caso
    novo de TriageEvent/TriageStage deixar de ser tratado. */
function assertNever(value: never): never {
  throw new Error(`Caso de triagem não tratado: ${JSON.stringify(value)}`);
}

/* ── Transições, uma função por evento ──────────────────────────────────────
   O reducer abaixo só despacha. Cada guarda vive na sua própria função, o que
   mantém a máquina legível e cada regra testável de fora. O `switch` continua
   sendo o despachante (em vez de um mapa evento→handler) porque é ele que dá o
   estreitamento da união discriminada e sustenta o `assertNever` no default. */

/** Fase em voo que falhou. Reportada por uma fase que já saiu do ar é ignorada:
    a resposta atrasada de uma requisição abandonada não pode derrubar a tela. */
function stageFailed(
  state: TriageState,
  stage: TriageRunningStage,
  message: string,
): TriageState {
  if (state.stage !== stage) return state;
  return { ...state, stage: "error", failedStage: stage, errorMessage: message };
}

/** Novo prompt re-triagem do zero — válido em idle, checkpoint, review e error. */
function onStart(state: TriageState, prompt: string): TriageState {
  const canStart = ["idle", "checkpoint", "review", "error"].includes(state.stage);
  if (!canStart || !prompt.trim()) return state;
  // A análise do desafio é narração local (nenhuma chamada por trás): entrega
  // direto na validação do entendimento, sem espera fabricada.
  return { ...INITIAL_TRIAGE_STATE, stage: "checkpoint", prompt: prompt.trim() };
}

/** Sugestão vazia: o cliente selecionado não tem time associado. */
export const NO_CUSTOMER_SQUAD = "Nenhum time associado a este cliente para esse desafio.";

/** Só abre a fase; o time vem do backend no MATCH_OK. */
function onCheckpointConfirm(state: TriageState): TriageState {
  if (state.stage !== "checkpoint") return state;
  return { ...state, stage: "matching", errorMessage: null, failedStage: null };
}

function onMatchOk(state: TriageState, suggestions: SquadSuggestion[]): TriageState {
  if (state.stage !== "matching") return state;
  // Resposta sem nenhum time não é sucesso: sem time não há o que revisar nem
  // executar. O servidor só devolve `[]` quando o cliente não tem time próprio
  // publicado (os compartilhados nunca são sugeridos) — vira erro com essa causa.
  if (!suggestions.length) {
    return stageFailed(state, "matching", NO_CUSTOMER_SQUAD);
  }
  return {
    ...state,
    stage: "review",
    suggestions,
    // Pré-seleciona o 1º do ranking; o usuário troca pelos outros SUGERIDOS.
    selectedSquadId: suggestions[0].squadId,
    errorMessage: null,
  };
}

/** Troca só entre os times sugeridos: escolher um time fora do ranking seria o
    front decidindo por conta própria de novo (o antigo "Alternar time" pegava
    `alternatives[0]` do catálogo inteiro). */
function onSelectSuggestion(state: TriageState, squadId: string): TriageState {
  if (state.stage !== "review") return state;
  if (!state.suggestions.some((s) => s.squadId === squadId)) return state;
  return { ...state, selectedSquadId: squadId };
}

/** Volta à interação (promptBar) a partir das pausas de validação. */
function onRewrite(state: TriageState): TriageState {
  const atPause = state.stage === "checkpoint" || state.stage === "review";
  if (!atPause) return state;
  return { ...INITIAL_TRIAGE_STATE, prompt: state.prompt };
}

/** Sem time selecionado não há o que executar (guarda de contrato: a UI já não
    oferece o botão, mas a máquina não depende disso). */
function onReviewConfirm(state: TriageState): TriageState {
  if (state.stage !== "review" || !state.selectedSquadId) return state;
  return { ...state, stage: "finalizing", errorMessage: null, failedStage: null };
}

function onFinalizeOk(state: TriageState): TriageState {
  if (state.stage !== "finalizing") return state;
  return { ...state, stage: "done" };
}

/** Refaz a operação da fase que falhou — não recomeça a triagem. */
function onRetry(state: TriageState): TriageState {
  if (state.stage !== "error" || !state.failedStage) return state;
  return { ...state, stage: state.failedStage, failedStage: null, errorMessage: null };
}

export function triageReducer(state: TriageState, event: TriageEvent): TriageState {
  switch (event.type) {
    case "START":
      return onStart(state, event.prompt);
    case "CHECKPOINT_CONFIRM":
      return onCheckpointConfirm(state);
    case "MATCH_OK":
      return onMatchOk(state, event.suggestions);
    case "MATCH_FAIL":
      return stageFailed(state, "matching", event.message);
    case "SELECT_SUGGESTION":
      return onSelectSuggestion(state, event.squadId);
    case "REWRITE":
      return onRewrite(state);
    case "REVIEW_CONFIRM":
      return onReviewConfirm(state);
    case "FINALIZE_OK":
      return onFinalizeOk(state);
    case "FINALIZE_FAIL":
      return stageFailed(state, "finalizing", event.message);
    case "RETRY":
      return onRetry(state);
    case "RESET":
      return INITIAL_TRIAGE_STATE;
    default:
      return assertNever(event);
  }
}

export function isRunningStage(stage: TriageStage): stage is TriageRunningStage {
  return stage === "matching" || stage === "finalizing";
}

/** Sugestão selecionada — fonte do `engineSlug` que o Executar envia. */
export function selectedSuggestion(state: TriageState): SquadSuggestion | null {
  return state.suggestions.find((s) => s.squadId === state.selectedSquadId) ?? null;
}

/* ── Status do agente para o AgentStatusIndicator ── */

export function agentStatusFor(stage: TriageStage): AgentStatus {
  switch (stage) {
    case "matching":
    case "finalizing":
      return "processing";
    case "done":
      return "done";
    case "error":
      return "error";
    default:
      return "idle"; // idle, checkpoint e review aguardam o usuário
  }
}

export function statusMessageFor(stage: TriageStage): string {
  switch (stage) {
    case "idle":
      return "Aguardando o seu desafio";
    case "checkpoint":
      return "Aguardando sua validação";
    case "matching":
      return "Selecionando o squad…";
    case "review":
      return "Aguardando sua confirmação";
    case "finalizing":
      return "Preparando o squad…";
    case "done":
      return "Triagem concluída";
    case "error":
      return "Não foi possível concluir a triagem.";
    default:
      return assertNever(stage);
  }
}

/* ── Passos de raciocínio (o TEXTO vem do catálogo: triage-script) ── */

const PROMPT_PREVIEW_MAX = 80;

/** Encurta o prompt para caber numa linha de raciocínio. */
export function truncatePrompt(prompt: string, max = PROMPT_PREVIEW_MAX): string {
  const clean = prompt.trim().replaceAll(/\s+/g, " ");
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

export function buildAnalysisSteps(script: TriageScript, prompt: string): string[] {
  return script.analysis.map((step) => step.replace("{prompt}", truncatePrompt(prompt)));
}

export function buildMatchSteps(script: TriageScript, squadName: string): string[] {
  return script.match.map((step) => step.replace("{squad}", squadName));
}

export function buildFinalizeSteps(script: TriageScript): string[] {
  return [...script.finalize];
}

export function buildCheckpointQuestion(script: TriageScript, prompt: string): string {
  return script.checkpoint.replace("{prompt}", truncatePrompt(prompt, 140));
}

/* ── Regras do plano (revisão do time) ── */

/** Liga/desliga um expert na tarefa. O lead orquestra e não pode sair.
    A seleção de entregáveis por expert vive em lib/squad.ts. */
export function toggleExpertActive(
  activeIds: string[],
  expertId: string,
  leadId: string,
): string[] {
  if (expertId === leadId) return activeIds;
  return activeIds.includes(expertId)
    ? activeIds.filter((id) => id !== expertId)
    : [...activeIds, expertId];
}
