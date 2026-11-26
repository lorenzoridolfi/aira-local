import { soDoOrquestrador } from "../lib/studio-types";

/**
 * Como a fase RODA na sessão — separado da forma de interação, que é o que ela
 * PRETENDE (2026-09-15).
 *
 * A forma escolhida na tela é a família do PRD §4.1, e o motor a usa para montar
 * o prompt (o `mode` decide se a fase pode decidir ou só registrar). Quem decide
 * a execução é outra conta, a do `runner._run_phase`:
 *
 * · `frame-challenge` e `synthesis` → só o orquestrador, com ou sem participantes;
 * · `round-robin` → em turnos, um de cada vez;
 * · o resto → cada agente sentado roda ao mesmo tempo, e o orquestrador consolida.
 *   Sem ninguém sentado, o orquestrador fecha sozinho.
 *
 * Por isso "Convergir" pode rodar com cinco agentes em paralelo (a matriz de
 * decisão do opportunity-committee) e a triagem, que é `fanout`, roda numa
 * chamada só. Dizer a execução pela família era o rótulo prometendo o que o
 * motor não faz.
 */
export type PhaseExecution = "orquestrador" | "uma-lente" | "paralelo" | "turnos";

/** `agentes` é quem o motor põe para rodar na fase: os sentados nela. */
export function execucaoDaFase(primitive: string, agentes: number): PhaseExecution {
  if (soDoOrquestrador(primitive)) return "orquestrador";
  if ((primitive || "").trim().toLowerCase() === "round-robin") return "turnos";
  if (agentes <= 0) return "orquestrador";
  return agentes === 1 ? "uma-lente" : "paralelo";
}

/** A frase de como a fase roda, para ficar debaixo da forma de interação. */
export function execucaoLabel(primitive: string, agentes: number): string {
  switch (execucaoDaFase(primitive, agentes)) {
    case "orquestrador":
      return "Na sessão, só o orquestrador trabalha nesta fase.";
    case "uma-lente":
      return "Na sessão, 1 agente trabalha nesta fase.";
    case "turnos":
      return "Na sessão, os agentes falam em turnos, um de cada vez.";
    case "paralelo":
      return `Na sessão, os ${agentes} agentes trabalham ao mesmo tempo.`;
  }
}
