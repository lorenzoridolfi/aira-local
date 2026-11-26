import { primitiveFamily } from "./primitives";
import { PRIMITIVA_DA_TRIAGEM } from "../lib/studio-types";

/**
 * O BLOCO de uma fase — o que ela é dentro do processo.
 *
 * Sai da FORMA dela e de quem corre nela; não é campo do dado. A regra é curta
 * porque o corpus é regular: toda receita abre numa fase sem assento (o
 * orquestrador enquadrando com você) e fecha numa fase da família `converge`.
 *
 * **Triagem** é o nome desse primeiro bloco desde 2026-09-04 — antes a tela
 * dizia "enquadramento", e o usuário trocou. O corpus ainda chama as fases de
 * "Enquadramento do cenário" e "Setup & Enquadramento": nome de fase é dado, e
 * mexer nele é outro assunto.
 *
 * ⚠ Bloco é TIPO, não etapa. Eles se alternam: o `ideation-workshop` é
 * triagem · processamento · processamento · síntese · processamento · síntese ·
 * processamento · síntese. Por isso o bloco não serve de título da fase — ele
 * repetiria quatro vezes no mesmo processo.
 */
export type PhaseBlock = "triagem" | "processamento" | "sintese";

export function blocoDaFase(primitive: string, temParticipante: boolean): PhaseBlock {
  /* `frame-challenge` é triagem MESMO com participantes declarados (2026-09-15):
     o motor o resolve só com o orquestrador e ignora a lista
     (`runner._fase_de_orquestrador`). Pela regra de baixo, uma triagem com
     assento virava processamento e ganhava "Em paralelo, sem se ver". */
  if ((primitive || "").trim().toLowerCase() === PRIMITIVA_DA_TRIAGEM) return "triagem";
  if (primitiveFamily(primitive) === "converge") return "sintese";
  return temParticipante ? "processamento" : "triagem";
}

/**
 * A triagem não escolhe forma de interação. Não é restrição de tela: não há
 * ninguém em paralelo para escolher entre formas — é o orquestrador com você, e
 * oferecer "Em paralelo, sem se ver" ali era descrever o que não acontece.
 */
export function ehTriagem(primitive: string, temParticipante: boolean): boolean {
  return blocoDaFase(primitive, temParticipante) === "triagem";
}
