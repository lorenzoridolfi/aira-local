/**
 * Helpers do gate HITL: resolvem o conteúdo que o card de confirmação mostra a
 * partir das fases já recebidas no stream. Pura (sem React) para ser testável.
 */

import type { SquadGate, SquadPhase } from "./squad-engine";

/** Fase que disparou o gate (problema+critérios no framing; matriz no winner).
    undefined enquanto a fase ainda não chegou ao cliente. */
export function gatePhaseFor(gate: SquadGate, phases: SquadPhase[]): SquadPhase | undefined {
  return phases.find((p) => p.phase_id === gate.phase_id);
}

/** Título humano do gate para o cabeçalho do card, quando o motor não mandou pergunta.
    `framing` e `winner` são os dois marcos do corpus; qualquer outro nome é o próprio
    grau (a fase pausou sem `marco`), e o título fica genérico. */
export function gateTitle(gate: SquadGate): string {
  if (gate.kind === "framing") return "Valide o problema e os critérios";
  if (gate.kind === "winner") return "Confirme a ideia vencedora";
  /* `review`: a fase que o Studio marcou para pausar sem um checkpoint conhecido. */
  if (gate.kind === "review") return "Revise a fase antes de seguir";
  return "Valide a fase antes de o squad seguir";
}

/** Linha de contexto sob o título, explicando por que a sessão parou. */
export function gateHint(gate: SquadGate): string {
  if (gate.kind === "framing") {
    return "Os critérios viram as colunas da matriz de decisão mais adiante. Ajuste antes de o squad divergir.";
  }
  if (gate.kind === "winner") {
    return "O squad recomendou uma vencedora. Confirme ou escolha outra antes da etapa final.";
  }
  if (gate.kind === "review") {
    return "O squad pausou nesta fase para sua validação. Aprove ou descreva um ajuste.";
  }
  return "O squad parou para ouvir você antes da próxima fase.";
}

/** Os rótulos das opções marcadas, na ordem em que a pergunta as lista: é o registro
    que fica na timeline depois de responder. Ids que a pergunta não conhece somem. */
export function gateAnswerLabels(gate: SquadGate, optionIds: string[]): string[] {
  const escolhidos = new Set(optionIds);
  return (gate.question?.options ?? []).filter((o) => escolhidos.has(o.id)).map((o) => o.label);
}
