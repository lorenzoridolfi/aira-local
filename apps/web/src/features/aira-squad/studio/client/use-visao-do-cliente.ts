import { useMemo } from "react";

import { comCopiasNoLugar } from "../lib/copia-do-cliente";
import { semArquivados, useStudioStore } from "../lib/studio-store";
import type { StudioSquad } from "../lib/studio-types";
import { useSquadsDoCliente } from "../lib/use-squads-do-cliente";

/**
 * Os squads da aba do cliente: os associados a ele, sem os arquivados, com a cópia dele
 * no lugar do original (spec 2026-10-22 cópia do cliente). É a lista da seção Squads, e a
 * seção Agentes lista os agentes destes squads.
 */
export function useSquadsDaAbaDoCliente(tenantId: string): StudioSquad[] {
  const { state } = useStudioStore();
  /* O arquivado sai daqui como sai da aba Squads: arquivar marca, não tira da loja. */
  const doAcervo = useMemo(() => semArquivados(state.squads, state), [state.squads, state.arquivados, state.squadsExcluidos]);
  const associados = useSquadsDoCliente(doAcervo, { soOsDele: true });
  return useMemo(() => comCopiasNoLugar(associados, tenantId), [associados, tenantId]);
}
