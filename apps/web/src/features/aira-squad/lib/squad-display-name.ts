/**
 * Nome de exibição do time de uma sessão, resolvido pelo CATÁLOGO via `squad_slug`.
 *
 * Cada time tem dois nomes de fato: o do manifesto do motor, que a sessão grava em
 * `squad` na criação ("Comitê de Oportunidades"), e o do card da vitrine, que é o que
 * o hub mostra ("Ranking de oportunidades"). O que liga os dois é o slug — estável por
 * construção, nunca derivado do nome — e o nome é o de HOJE, lido do catálogo.
 *
 * Substitui o mapa manual que vivia em `engine-squads.ts` (slug e nomes legados → nome
 * do card). Aquele mapa precisava de uma entrada por renome e por time novo, e ficou
 * para trás na primeira vez que um time entrou no seed sem ninguém abrir o front.
 * Renomear um time agora é editar o card; nada aqui muda.
 *
 * Sem slug (sessão anterior à coluna `squad_slug`) ou slug fora do catálogo (time
 * despublicado), fica o nome gravado: é o nome de quando a sessão rodou — honesto —
 * e nunca vira outro time.
 */

import type { CatalogSquad } from "./squad-catalog";
import type { DeliverableData, SquadDeliverable } from "./squad-engine";

/** Nome do card cujo `engineSlug` é `slug`; `undefined` sem slug ou sem card. */
export function squadNameBySlug(
  squads: readonly CatalogSquad[],
  slug: string | undefined,
): string | undefined {
  if (!slug) return undefined;
  return squads.find((s) => s.engineSlug === slug)?.name;
}

/** O entregável com `meta.squad` trocado pelo nome de exibição.
 *
 * É o ÚNICO ponto de tradução: o readout na tela, o markdown exportado e o nome do
 * PDF leem `meta.squad` cru dali em diante — nenhum deles conhece o catálogo, e não
 * precisa. Sem nome resolvido, sem `data` ou com o nome já igual, devolve o MESMO
 * objeto: os memos de quem consome dependem da identidade. */
export function withSquadDisplayName(
  deliverable: SquadDeliverable | null,
  name: string | undefined,
): SquadDeliverable | null {
  const data = deliverable?.data;
  // Sem `meta` não há assinatura a corrigir — e inventar uma mudaria a forma do JSON
  // que desce para o despacho por receita (`deliverableKind`).
  if (!deliverable || !data?.meta || !name || data.meta.squad === name) return deliverable;
  return {
    ...deliverable,
    data: { ...data, meta: { ...data.meta, squad: name } } as DeliverableData,
  };
}
