/**
 * Capacidade do componente × o que a fase produz (PRD v2 §6.10, H14.13).
 *
 * Uma seção de entregável não é só estrutura de conteúdo: é também um limite de
 * espaço. Um componente de "três conceitos" cabe em três, e a sessão pode ter
 * produzido sete. Truncar em silêncio não é um caminho que existe (P15); o que
 * cabe aqui é avisar ENQUANTO se compõe, para quem compõe acrescentar uma fase
 * de seleção ou mudar a regra do componente antes de rodar.
 *
 * A capacidade vem da regra `cardinalidade` do contrato do módulo
 * (`StudioModulo.capacidade`, derivada no parse). A produção é estimada, nunca
 * inventada: `units` declarado na fase, vezes os participantes quando a forma
 * de interação registra por participante (fanout que abre lentes; a triagem
 * é fanout e quem escreve é o orquestrador). Fase sem `units` numérico
 * não estima, e sem estimativa não há achado.
 */

import type { StudioModulo } from "./modulos";
import type { StudioPhase } from "./studio-types";
import { registraPorParticipante } from "./studio-types";

/** Quantos itens a fase tende a produzir, ou null quando ela não declara. */
export function producaoEstimada(fase: StudioPhase, elenco: number): number | null {
  const units = fase.spec.units;
  if (typeof units !== "number" || units <= 0) return null;
  const participantes = fase.spec.participants?.length || elenco;
  return registraPorParticipante(fase.spec.primitive) ? units * participantes : units;
}

/** A recomendação de capacidade para um componente escolhido, ou null. Só a
    primeira fase que estoura ou fica aquém conta: um achado por componente. */
export function achadoDeCapacidade(
  modulo: StudioModulo,
  fases: readonly StudioPhase[],
  elenco: number,
): string | null {
  const cap = modulo.capacidade;
  if (!cap) return null;
  for (const f of fases) {
    const n = producaoEstimada(f, elenco);
    if (n === null) continue;
    const nome = f.spec.name || f.phaseId;
    if (cap.max !== null && n > cap.max) {
      return `A fase "${nome}" produz cerca de ${n} itens e o componente ${modulo.nome} comporta de ${cap.min} a ${cap.max}. · Acrescente uma fase de seleção, ou mude a regra do componente`;
    }
    if (n < cap.min) {
      return `A fase "${nome}" produz cerca de ${n} itens e o componente ${modulo.nome} pede pelo menos ${cap.min}. · Peça mais unidades na fase, ou mude a regra do componente`;
    }
  }
  return null;
}
