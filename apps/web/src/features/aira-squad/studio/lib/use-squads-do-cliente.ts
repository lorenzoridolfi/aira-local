/**
 * O recorte do Squad Studio pelo cliente escolhido (desde 23/09).
 *
 * Até 23/09 o Studio mostrava o acervo inteiro com qualquer cliente escolhido: era
 * "gestão da MJV" (22/09), e só a biblioteca recortava. Com a audiência e a
 * personalização por cliente, o cliente escolhido virou o filtro PERSISTENTE da
 * autoria também: com Itaú, a estante, a coluna e o seletor do header mostram os
 * squads do Itaú. "Visão geral" (nenhum cliente) segue mostrando tudo.
 *
 * A audiência tem duas fontes: a cópia em rascunho e o squad criado no painel a
 * guardam na loja (o `PUT` da API não conhece o slug deles); o squad do corpus está
 * no mapa da API. A regra do recorte é a da biblioteca (`filterSquadsByContext`).
 *
 * `soOsDele` é a aba com o nome do cliente (19/10): só os associados a ele, sem o
 * Geral, que o cliente vê e roda, mas que não foi associado a ninguém.
 */

import { useCallback, useMemo } from "react";
import {
  filterClientOwnSquads,
  filterSquadsByContext,
  sortClientSquadsFirst,
} from "../../lib/filter-squads";
import { useSquadAudienceContext } from "../../lib/use-squad-audience";
import { useStudioStore } from "./studio-store";

export function useSquadsDoCliente<T extends { slug: string }>(
  squads: readonly T[],
  { soOsDele = false }: { soOsDele?: boolean } = {},
): T[] {
  const { state } = useStudioStore();
  const ctx = useSquadAudienceContext();
  const audienceDe = useCallback(
    (slug: string) =>
      state.squads.find((s) => s.slug === slug)?.audience ?? ctx.audienceOf(slug),
    [state.squads, ctx],
  );
  /* Recorta e põe os do cliente na frente: a estante vem ordenada por nome, e o
     squad que ele veio ver ficava no meio do acervo. */
  return useMemo(() => {
    const contexto = { ...ctx, audienceOf: audienceDe };
    const slugOf = (s: T) => s.slug;
    if (soOsDele) return filterClientOwnSquads([...squads], slugOf, contexto);
    return sortClientSquadsFirst(filterSquadsByContext([...squads], slugOf, contexto), slugOf, contexto);
  }, [squads, ctx, audienceDe, soOsDele]);
}
