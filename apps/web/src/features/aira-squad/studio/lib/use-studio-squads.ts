/**
 * Squads da estante do Estúdio — a lista do store com os filtros da tela 1.
 *
 * A filtragem é função PURA exportada (`filterStudioSquads`): o teste exercita
 * as combinações sem montar componente, e a estante só orquestra estado de UI.
 *
 * Filtros que NÃO existem aqui, de propósito:
 *  - o eixo global × compartilhado × meu do wireframe (`scope`/`owner` não têm
 *    coluna — §3.5 do plano);
 *  - `origin` (git × painel). Chegou a existir e saiu: não é uma pergunta que
 *    alguém faz para ACHAR um squad. A origem segue legível no rodapé do card,
 *    que é onde ela serve — contexto, não recorte.
 *  - `recipes` (o dropdown "Processo"). Saiu em 2026-09-09, pelo mesmo motivo
 *    que `origin`: com a situação nas abas e a busca no cabeçalho, ele era o
 *    único controle sobrando na grade e cobrava uma linha inteira dela. O
 *    processo continua no card e na ficha, onde é contexto. Como o eixo ficou
 *    sem porta na interface, ele sai também daqui: filtro que ninguém consegue
 *    ligar é caminho que só o teste percorre.
 */

import { useMemo } from "react";

import { soDoAcervo } from "./copia-do-cliente";
import { semArquivados, useStudioStore } from "./studio-store";
import type { Lifecycle, StudioSquad } from "./studio-types";

export interface ShelfFilters {
  /** Busca em nome e descrição, sem acento-sensibilidade ingênua (lowercase). */
  query: string;
  /**
   * Situação única, ou `null` para todas.
   *
   * Era um `Set` enquanto a situação morava em dois chips multi-seleção dentro
   * da prateleira. Em 2026-09-08 ela subiu para as abas do cabeçalho (Todas ·
   * Ativas · Rascunhos), e aba é exclusiva: um conjunto aqui passaria a
   * representar estados que nenhuma aba consegue produzir.
   */
  lifecycle: Lifecycle | null;
}

export const EMPTY_SHELF_FILTERS: ShelfFilters = {
  query: "",
  lifecycle: null,
};

/**
 * Estado inicial da prateleira: o recorte inteiro, que é a aba "Todas".
 *
 * Idêntico ao `EMPTY_SHELF_FILTERS` hoje, e nomeado à parte porque é o default
 * da TELA (o que a prateleira monta), não a identidade do filtro (o que o teste
 * usa como base). Os dois já divergiram uma vez, quando o default era "as duas
 * situações marcadas".
 */
export const DEFAULT_SHELF_FILTERS: ShelfFilters = { ...EMPTY_SHELF_FILTERS };

export function filterStudioSquads(
  squads: StudioSquad[],
  filters: ShelfFilters,
): StudioSquad[] {
  const query = filters.query.trim().toLowerCase();
  return squads.filter((squad) => {
    if (query) {
      const alvo = `${squad.name} ${squad.description}`.toLowerCase();
      if (!alvo.includes(query)) return false;
    }
    if (filters.lifecycle !== null && filters.lifecycle !== squad.lifecycle) return false;
    return true;
  });
}

/** A estante: squads filtrados, ordenados por nome (ordem estável de vitrine). Os
    arquivados e os excluídos ficam de fora: moram na aba Arquivados do Squad Studio. As
    cópias de cliente também: moram na aba do cliente (`soDoAcervo`). */
export function useStudioSquads(filters: ShelfFilters = EMPTY_SHELF_FILTERS): StudioSquad[] {
  const { state } = useStudioStore();
  const { squads, arquivados, squadsExcluidos } = state;
  return useMemo(
    () =>
      [
        ...filterStudioSquads(
          soDoAcervo(semArquivados(squads, { arquivados, squadsExcluidos })),
          filters,
        ),
      ].sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [squads, arquivados, squadsExcluidos, filters],
  );
}
