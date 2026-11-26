import { Eye, Hand, MessagesSquare, PenLine } from "lucide-react";
import type { Participation, PhaseSpec } from "../lib/studio-types";
import { primitiveFamily } from "./primitives";
import type { FormIcon } from "./primitives";

/**
 * Se a fase para com você, e se para mesmo em Auto.
 *
 * Desde 2026-09-23 a tela faz UMA pergunta, **"A fase pausa para o usuário?"**
 * (o Studio fala do usuário na terceira pessoa: quem lê é a MJV, e "você"
 * confundia o autor com quem roda a sessão), com
 * três respostas (`PausaDaFase`): **Não para** (`none`, o padrão), **Só no
 * Manual** (`gate`) e **Sempre** (`gate` + `gateRequired`, a
 * `pausa_obrigatoria` do corpus, que vale mesmo com a sessão em Auto). No
 * mesmo dia foram dois interruptores empilhados, "Tem interação humana na
 * fase?" e "Mesmo no modo Auto", e o usuário os achou confusos: o segundo só
 * existia com o primeiro, então eram uma decisão só com três respostas.
 * Os quatro graus do PRD §4.4 saíram da tela: `observe`, `contribute` e
 * `collaborate` continuam válidos no tipo, no parser e no motor, mas os três
 * produziam só dois comportamentos (`runner.py::_pausa_da_fase` pausa nos três
 * de cima e não nos dois de baixo) e o corpus só usa `gate`. O que a pausa
 * entrega agora é a PERGUNTA do orquestrador, na sala de sessão; a autoria só
 * diz onde ela acontece.
 *
 * De 14/09 a 23/09 o cartão mostrou os quatro graus (Acompanho · Decido ·
 * Contribuo · Converso); de 04/09 a 14/09, o trio Auto · Manual · Escuta. O
 * nome do arquivo ficou daquela época.
 *
 * Na noite de 23/09, depois da reunião do time, as três respostas continuam as
 * mesmas, mas a tela as pergunta em dois passos (`HumanInteractionChoice`):
 * "A fase tem validação humana (HITL)?" (interruptor: `nunca` ou `manual`) e,
 * ligada, "A validação é obrigatória para o usuário" (checkbox: `sempre`).
 */

/** O grau que o "sim" liga. É o HITL de sempre: a fase para e pergunta a você. */
export const PARTICIPATION_ON_ENABLE: Participation = "gate";

/**
 * O grau desta fase.
 *
 * Grau declarado vence, como no motor. Sem grau, vale o `hitl` legado, que é a
 * intenção que o autor escreveu no arquivo, ainda que o motor v2 já não a leia.
 */
export function participationOf(
  spec: Pick<PhaseSpec, "participation" | "hitl">,
): Participation {
  return spec.participation ?? (spec.hitl ? "gate" : "none");
}

/** A fase para com você? Os três graus de cima, a mesma conta do motor
    (`runner.py::_pausa_da_fase`). O `observe` tem gente e não para. */
export function paraComVoce(grau: Participation): boolean {
  return grau === "gate" || grau === "contribute" || grau === "collaborate";
}

/**
 * A resposta ao "Tem interação humana na fase?". Desde 23/09 é a mesma conta de
 * `paraComVoce`: sem os graus na tela, "ter gente" é parar com você, e a fase
 * `observe` da fixture lê como não (ela nunca parou).
 */
export function temInteracaoHumana(grau: Participation): boolean {
  return paraComVoce(grau);
}

/** A resposta à "A fase para com você?": nunca, só com a sessão em Manual, ou
    sempre (mesmo em Auto). */
export type PausaDaFase = "nunca" | "manual" | "sempre";

/** Em qual das três a fase está. Os graus dormentes que pausam (`contribute`,
    `collaborate`) leem como pausa; `observe` lê como não. */
export function pausaDaFase(spec: Pick<PhaseSpec, "participation" | "hitl" | "gateRequired">): PausaDaFase {
  if (!paraComVoce(participationOf(spec))) return "nunca";
  return gateRequiredOf(spec) ? "sempre" : "manual";
}

/** Escreve a resposta: `none`, `gate`, ou `gate` com `gateRequired`. */
export function setPausa(spec: PhaseSpec, pausa: PausaDaFase): PhaseSpec {
  if (pausa === "nunca") return setParticipation(spec, "none");
  const para = paraComVoce(participationOf(spec)) ? spec : setParticipation(spec, PARTICIPATION_ON_ENABLE);
  return setGateRequired(para, pausa === "sempre");
}

/** A fase para mesmo com a sessão em Auto? Só quando o arquivo diz `true`. */
export function gateRequiredOf(spec: Pick<PhaseSpec, "gateRequired">): boolean {
  return spec.gateRequired === true;
}

/**
 * Escreve o grau. Só grava quando ele MUDA: a fase legada que diz `hitl: true`
 * já é `gate`, e escolher `gate` nela não reescreve o arquivo.
 *
 * O `hitl` acompanha para o arquivo não dizer duas coisas; o `gate` (o NOME do
 * checkpoint) fica, porque ele diz QUAL pausa é, não se pausa. Desligar a
 * pausa leva junto a obrigatória: sem pausa não há "mesmo em Auto".
 */
export function setParticipation(spec: PhaseSpec, grau: Participation): PhaseSpec {
  if (participationOf(spec) === grau) return spec;
  const proximo = { ...spec, participation: grau, hitl: paraComVoce(grau) };
  return paraComVoce(grau) ? proximo : setGateRequired(proximo, false);
}

/** Liga ou desliga a pausa obrigatória. Desligada, a chave SAI do spec: ausente
    é o default, e é assim que o YAML e o parse do Code a tratam. */
export function setGateRequired(spec: PhaseSpec, obrigatoria: boolean): PhaseSpec {
  if (gateRequiredOf(spec) === obrigatoria) return spec;
  if (obrigatoria) return { ...spec, gateRequired: true };
  const { gateRequired: _fora, ...resto } = spec;
  return resto as PhaseSpec;
}

/**
 * O que a pausa faz NESTA fase. Sai da forma da fase, e não de um campo novo
 * ("cada uma com um propósito", usuário, 2026-09-04):
 *
 * · a que fecha (família `converge`) entrega o resultado, então a pergunta é
 *   sobre o entregável;
 * · a que roda sem assento é a TRIAGEM, conduzida pelo orquestrador com você;
 * · as outras são o processamento, entre as entregas dos agentes.
 *
 * Até 23/09 a frase do `gate` na triagem dizia "Você confirma a triagem antes
 * de o squad seguir", e estava errada: as pausas do corpus são o enquadramento
 * (`framing`) e o vencedor (`winner`), nunca a escolha do squad, que é da
 * triagem da sala e do slash. As frases dos graus dormentes ficam para a fila
 * do plano ler uma fase antiga; nenhuma tela as oferece mais.
 *
 * As frases cabem em 12 palavras (o teto de helper text do guia).
 */
export function participationReason(
  primitive: string,
  temParticipante: boolean,
  grau: Participation,
): string {
  const fecha = primitiveFamily(primitive) === "converge";
  const triagem = !fecha && !temParticipante;
  switch (grau) {
    case "observe":
      return "Você acompanha ao vivo, sem interromper.";
    case "gate":
      if (fecha) return "O squad para e pergunta ao usuário antes de fechar o entregável.";
      if (triagem) return "O orquestrador para e pergunta ao usuário antes de o squad seguir.";
      return "O squad para e pergunta ao usuário antes da próxima fase.";
    case "contribute":
      if (fecha) return "O que você escreve entra no entregável, ao lado dos agentes.";
      if (triagem) return "O que você escreve entra na triagem, com o orquestrador.";
      return "O que você escreve entra na fase, ao lado dos agentes.";
    case "collaborate":
      if (fecha) return "Conversa aberta com o squad · o entregável fecha quando você decide.";
      if (triagem) return "Conversa aberta com o orquestrador · a triagem fecha quando você decide.";
      return "Conversa aberta com o squad · a fase só fecha quando você decide.";
    default:
      return "";
  }
}

/** A frase de cada grau nesta fase, por grau. Quem lê o mapa inteiro é o
    `entryPoints` do plano; o painel da fase pede só a do ativo. */
export function participationReasons(
  primitive: string,
  temParticipante: boolean,
): Record<Participation, string> {
  return Object.fromEntries(
    (["none", "observe", "gate", "contribute", "collaborate"] as Participation[]).map((grau) => [
      grau,
      participationReason(primitive, temParticipante, grau),
    ]),
  ) as Record<Participation, string>;
}

/**
 * O rótulo do grau, em primeira pessoa: o grau é sobre VOCÊ, não sobre o
 * sistema. Desde 23/09 só a fila do plano os lê, para nomear a fase que para
 * com você ("Decido") e a fase antiga que declara um grau dormente.
 *
 * O do `none` não é segmento de nada: é o nome da ausência, para a fila de
 * fases do plano e o leitor de tela.
 */
export const PARTICIPATION_LABEL: Record<Participation, string> = {
  none: "Sem interação humana",
  observe: "Acompanho",
  gate: "Decido",
  contribute: "Contribuo",
  collaborate: "Converso",
};

/**
 * O desenho do grau na fila do plano, pelo mesmo motivo do rótulo. O `none` não
 * tem: a fase sem gente fica sem marca, e a marca aparece onde você entra.
 * Nenhum repete o ícone de uma forma de interação (`primitives.ts`).
 */
export const PARTICIPATION_ICON: Record<Participation, FormIcon | null> = {
  none: null,
  observe: Eye,
  gate: Hand,
  contribute: PenLine,
  collaborate: MessagesSquare,
};
