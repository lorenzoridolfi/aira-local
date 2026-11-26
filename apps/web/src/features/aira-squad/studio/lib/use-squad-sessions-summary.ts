/**
 * Resumo de sessões por squad — o rodapé "12 sessões · última há 3 dias" dos
 * cards da estante (pin 2: "o custo e a contagem já estão no banco").
 *
 * Fonte REAL: `GET /squad/v1/session` (a mesma listagem da biblioteca, no v4), UMA
 * requisição para a estante inteira — nunca um fetch por card. A chave do
 * agrupamento é `squad_slug`, que é o slug do MANIFESTO (a identidade que o
 * motor abre); sessão de motor antigo sem o campo fica de fora do agrupamento,
 * como o próprio contrato de `SquadSessionSummary` documenta.
 *
 * Degrada sem rede: erro na rota → `null`, e o card mostra "—" em vez de
 * quebrar (a estante funciona offline sobre a fixture; o resumo é bônus).
 */

import useFetch from "@/hooks/use-fetch";

import type { SquadSessionSummary } from "../../lib/squad-engine";

export interface SessionsSummary {
  count: number;
  /** ISO da sessão mais recente. */
  last: string;
}

/** Agrupamento puro — exportado para o teste não precisar de rede nem de React. */
export function summarizeSessions(
  sessions: SquadSessionSummary[],
): Record<string, SessionsSummary> {
  const porSlug: Record<string, SessionsSummary> = {};
  for (const sessao of sessions) {
    if (!sessao.squad_slug) continue;
    const atual = porSlug[sessao.squad_slug];
    if (!atual) {
      porSlug[sessao.squad_slug] = { count: 1, last: sessao.created };
    } else {
      atual.count += 1;
      if (sessao.created > atual.last) atual.last = sessao.created;
    }
  }
  return porSlug;
}

/** `null` enquanto carrega OU quando a rota falhou — o consumidor degrada igual
    nos dois casos (não há retry aqui; o F5 da página é o retry). */
export function useSquadSessionsSummaries(): Record<string, SessionsSummary> | null {
  const { data, error } = useFetch<Record<string, SessionsSummary>, SquadSessionSummary[]>(
    "/squad/v1/session",
    summarizeSessions,
  );
  return error ? null : data;
}
