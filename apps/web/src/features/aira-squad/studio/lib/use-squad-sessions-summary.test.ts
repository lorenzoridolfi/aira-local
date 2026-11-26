/**
 * summarizeSessions — o agrupamento do rodapé de sessões, puro.
 * O contrato de degradação (rota falhou → null) é do hook e está coberto no
 * teste da estante, que mocka o useFetch na fronteira.
 */

import { describe, it, expect } from "vitest";

import { summarizeSessions } from "./use-squad-sessions-summary";
import type { SquadSessionSummary } from "../../lib/squad-engine";

function sessao(parcial: Partial<SquadSessionSummary>): SquadSessionSummary {
  return {
    id: "s1",
    squad: "Comitê",
    squad_slug: "opportunity-committee",
    recipe: "opportunity-committee",
    challenge: "x",
    status: "done",
    created: "2026-08-01T10:00:00Z",
    ...parcial,
  };
}

describe("summarizeSessions", () => {
  it("conta por squad_slug e guarda a criação mais recente", () => {
    const resumo = summarizeSessions([
      sessao({ id: "1", created: "2026-08-01T10:00:00Z" }),
      sessao({ id: "2", created: "2026-08-29T09:00:00Z" }),
      sessao({ id: "3", squad_slug: "crisis-committee", created: "2026-08-15T08:00:00Z" }),
    ]);
    expect(resumo["opportunity-committee"]).toEqual({
      count: 2,
      last: "2026-08-29T09:00:00Z",
    });
    expect(resumo["crisis-committee"].count).toBe(1);
  });

  it("sessão de motor antigo (sem squad_slug) fica fora do agrupamento", () => {
    const resumo = summarizeSessions([sessao({ squad_slug: undefined })]);
    expect(Object.keys(resumo)).toHaveLength(0);
  });

  it("lista vazia → mapa vazio (a estante mostra 'Nunca rodou')", () => {
    expect(summarizeSessions([])).toEqual({});
  });
});
