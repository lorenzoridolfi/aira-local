/**
 * QUEM escreve o documento da fase. Não há chave para isso no arquivo, e não
 * deve haver: sai de `consolidacao` e de `participantes`, que é exatamente a
 * conta que o motor faz.
 *
 * - `participantes` vazio: é fase do orquestrador (triagem, síntese), e o que
 *   ele escreve JÁ É o documento.
 * - `consolidacao` diferente de `none`: o orquestrador consolida — reescreve
 *   num registro novo (`synthesize`) ou assina só o cabeçalho (`record`,
 *   `transpose`).
 * - `consolidacao: none` com UM participante: não há chamada de modelo, e o
 *   documento é a contribuição dele, como escrita.
 *
 * Quem responde se a pessoa está na fase é o `seatInPhase`, que é a MESMA
 * regra que o `describePhase` usa para desenhar as raias: `participants`
 * endereça por `all`, por slug de agente ou por `roleId` legado, e as três
 * formas convivem no corpus. Repetir a conta aqui era garantir que um dia as
 * duas telas discordassem sobre quem participa.
 *
 * Saiu do `PhaseSection` em 28/09 (spec `studio-salvar-fases-v3`, SF-10): o
 * `Continuar` do Processo grava o resultado na coluna `writer` do
 * `ai_crew.squad_phase`, e o que se grava tem de ser o que o painel mostra.
 */

import { avatarSrcByName } from "../../lib/expert-avatar";
import type { PhaseSpec } from "../lib/studio-types";
import { seatInPhase, type ModuleFace } from "./page/phase-module";

/** O valor de `writer` quando quem escreve é o orquestrador. */
export const ESCREVE_O_ORQUESTRADOR = "orchestrator";

export interface QuemEscreve {
  /** Slug do agente, ou `orchestrator` — o que vai para o banco. */
  slug: string;
  nome: string;
  avatarSrc: string | null;
}

/** Quem da mesa senta nesta fase, com o assento de cada um. */
export function participantesDaFase(
  participants: readonly string[],
  occupants: Record<string, ModuleFace[]>,
): { roleId: string; face: ModuleFace }[] {
  return Object.entries(occupants)
    .flatMap(([roleId, faces]) => faces.map((face) => ({ roleId, face })))
    .filter(({ roleId, face }) => seatInPhase(participants, roleId, face));
}

export function quemEscreveDaFase(
  spec: Pick<PhaseSpec, "participants" | "consolidate">,
  occupants: Record<string, ModuleFace[]>,
  orchestratorTitle: string,
): QuemEscreve {
  const participando = participantesDaFase(spec.participants, occupants);
  if (spec.consolidate === "none" && participando.length === 1) {
    const { face } = participando[0];
    return { slug: face.slug, nome: face.name, avatarSrc: face.avatarSrc ?? null };
  }
  const titulo = orchestratorTitle.trim() || "Orquestrador";
  return { slug: ESCREVE_O_ORQUESTRADOR, nome: titulo, avatarSrc: avatarSrcByName(titulo) };
}
