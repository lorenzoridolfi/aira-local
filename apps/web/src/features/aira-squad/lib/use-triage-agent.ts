/**
 * useTriageAgent — liga a máquina pura (triage-agent.ts) às DUAS requisições reais da
 * triagem: a sugestão de times (`POST /squad/v1/session/suggestions`) e a criação da sessão.
 *
 * O que saiu daqui: `selectSquad` (ranking por keywords no navegador), o `setTimeout`
 * que fazia as fases avançarem em 900ms e o `mockErrorRate()` que injetava falha
 * fabricada. Cada fase agora dura exatamente o que a sua requisição dura.
 *
 * Escolha manual pelo menu "/" continua vencendo: é decisão explícita do usuário, e
 * nesse caso a sugestão do backend nem é pedida.
 */

import { useCallback, useMemo, useReducer, useRef } from "react";

import {
  INITIAL_TRIAGE_STATE,
  buildAnalysisSteps,
  buildFinalizeSteps,
  buildMatchSteps,
  selectedSuggestion,
  triageReducer,
} from "./triage-agent";
import {
  SUGGEST_LIMIT,
  suggestErrorMessage,
  suggestSquads,
  type SquadSuggestion,
} from "./triage-suggest";
import type { CatalogSquad, TriageScript } from "./squad-catalog";
import type { TriageStage } from "../types";

export interface TriagePhaseSteps {
  /** Passos da fase (já interpolados). */
  steps: string[];
  /** Índice do passo ativo — null quando a fase não está em voo. */
  activeIndex: number | null;
  /** Fase visível no chat (entrou no flow). */
  visible: boolean;
}

const STAGE_ORDER: TriageStage[] = [
  "idle", "checkpoint", "matching", "review", "finalizing", "done",
];

/** A fase `target` já foi alcançada no flow corrente? */
function reached(current: TriageStage, target: TriageStage, failedFrom?: TriageStage | null): boolean {
  if (current === "error") {
    // No erro, mostra o histórico até a fase que falhou.
    return failedFrom ? STAGE_ORDER.indexOf(target) <= STAGE_ORDER.indexOf(failedFrom) : false;
  }
  return STAGE_ORDER.indexOf(current) >= STAGE_ORDER.indexOf(target);
}

export function useTriageAgent(
  /** Times do catálogo — usados SÓ para resolver a escolha manual do menu "/".
      Nenhum ranqueamento acontece aqui: quem sugere é o backend. */
  squads: CatalogSquad[],
  triageScript: TriageScript | null,
  token: string | null = null,
  /** Cliente selecionado (`x-customer-id`): só os times dele são sugeridos. */
  customerId: string | null = null,
  /** Ids dos anexos da home já no RAG (ANX-06): a sugestão considera o resumo deles. */
  attachmentIds?: string[],
) {
  const [state, dispatch] = useReducer(triageReducer, INITIAL_TRIAGE_STATE);

  /* Guarda de obsolescência: um novo desafio invalida a sugestão do anterior que
     ainda esteja em voo (senão a resposta antiga selecionaria um time para um
     desafio que o usuário já reescreveu). */
  const requestIdRef = useRef(0);

  /* Operação da fase `finalizing` (criação da sessão), guardada para o RETRY poder
     refazê-la sem a view ter de reconstruir o pedido. */
  const finalizeRunRef = useRef<(() => Promise<void>) | null>(null);

  const selected = useMemo(() => selectedSuggestion(state), [state]);

  /* Passos por fase — o TEXTO vem do script do catálogo (real). Sem script
     (carregando), as fases ficam vazias. */
  const analysisSteps = useMemo(
    () => (triageScript ? buildAnalysisSteps(triageScript, state.prompt) : []),
    [triageScript, state.prompt],
  );
  const matchSteps = useMemo(
    () => (triageScript ? buildMatchSteps(triageScript, selected?.name ?? "…") : []),
    [triageScript, selected],
  );
  const finalizeSteps = useMemo(
    () => (triageScript ? buildFinalizeSteps(triageScript) : []),
    [triageScript],
  );

  /* ── Requisição de sugestão ── */

  const runMatch = useCallback(
    (prompt: string) => {
      const id = ++requestIdRef.current;
      suggestSquads(prompt, token, SUGGEST_LIMIT, customerId, attachmentIds)
        .then((suggestions) => {
          if (id !== requestIdRef.current) return; // resposta obsoleta
          dispatch({ type: "MATCH_OK", suggestions });
        })
        .catch((e) => {
          if (id !== requestIdRef.current) return;
          dispatch({ type: "MATCH_FAIL", message: suggestErrorMessage(e) });
        });
    },
    [token, customerId, attachmentIds],
  );

  const runFinalize = useCallback((run: () => Promise<void>) => {
    run().then(
      () => dispatch({ type: "FINALIZE_OK" }),
      (e) => dispatch({ type: "FINALIZE_FAIL", message: suggestErrorMessage(e) }),
    );
  }, []);

  /* ── Ações ── */

  const start = useCallback((prompt: string) => {
    // Invalida qualquer sugestão em voo do desafio anterior.
    requestIdRef.current++;
    dispatch({ type: "START", prompt });
  }, []);

  const confirmCheckpoint = useCallback(
    (preferredSquadId?: string | null) => {
      dispatch({ type: "CHECKPOINT_CONFIRM" });

      // Escolha manual do menu "/" vence e dispensa o backend — o usuário já decidiu.
      const picked = preferredSquadId
        ? squads.find((s) => s.id === preferredSquadId)
        : undefined;
      if (picked) {
        requestIdRef.current++; // qualquer sugestão em voo perde a validade
        if (!picked.engineSlug) {
          // Sem receita no motor não há como executar — e não existe default para
          // assumir no lugar dele.
          dispatch({
            type: "MATCH_FAIL",
            message: `O time "${picked.name}" ainda não está plugado no motor.`,
          });
          return;
        }
        const manual: SquadSuggestion = {
          squadId: picked.id,
          engineSlug: picked.engineSlug,
          name: picked.name,
          rationale: "Time escolhido por você.",
        };
        dispatch({ type: "MATCH_OK", suggestions: [manual] });
        return;
      }

      runMatch(state.prompt);
    },
    [squads, state.prompt, runMatch],
  );

  const selectSuggestion = useCallback((squadId: string) => {
    dispatch({ type: "SELECT_SUGGESTION", squadId });
  }, []);

  const rewrite = useCallback(() => dispatch({ type: "REWRITE" }), []);

  /** Confirma a revisão e executa `run` (criação da sessão) COMO a fase `finalizing`:
      ela só conclui quando a promise resolve, e o erro dela vira o erro da fase. */
  const confirmReview = useCallback(
    (run: () => Promise<void>) => {
      if (!state.selectedSquadId) return;
      finalizeRunRef.current = run;
      dispatch({ type: "REVIEW_CONFIRM" });
      runFinalize(run);
    },
    [state.selectedSquadId, runFinalize],
  );

  const retry = useCallback(() => {
    const failed = state.failedStage;
    if (!failed) return;
    dispatch({ type: "RETRY" });
    if (failed === "matching") {
      runMatch(state.prompt);
      return;
    }
    const run = finalizeRunRef.current;
    if (run) runFinalize(run);
  }, [state.failedStage, state.prompt, runMatch, runFinalize]);

  const reset = useCallback(() => {
    requestIdRef.current++;
    finalizeRunRef.current = null;
    dispatch({ type: "RESET" });
  }, []);

  /* ── Visões por fase para a timeline do chat ── */

  const phase = useCallback(
    (target: "analysis" | "matching" | "finalizing"): TriagePhaseSteps => {
      if (target === "analysis") {
        // Narração local: não há requisição por trás, então nunca fica "em andamento".
        return { steps: analysisSteps, activeIndex: null, visible: state.stage !== "idle" };
      }
      const steps = target === "matching" ? matchSteps : finalizeSteps;
      // Em voo: último passo pulsando. Não há progresso parcial a reportar — a fase
      // termina quando a resposta chega.
      const running = state.stage === target;
      return {
        steps,
        activeIndex: running && steps.length ? steps.length - 1 : null,
        visible: reached(state.stage, target, state.failedStage),
      };
    },
    [state.stage, state.failedStage, analysisSteps, matchSteps, finalizeSteps],
  );

  return {
    state,
    /** Times sugeridos pelo backend (ordem = ranking). */
    suggestions: state.suggestions,
    /** Sugestão selecionada — dona do `engineSlug` que o Executar envia. */
    selected,
    errorMessage: state.errorMessage,
    analysis: phase("analysis"),
    match: phase("matching"),
    finalize: phase("finalizing"),
    start,
    confirmCheckpoint,
    selectSuggestion,
    rewrite,
    confirmReview,
    retry,
    reset,
  };
}
