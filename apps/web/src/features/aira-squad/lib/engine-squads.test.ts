/**
 * Só o normalizador de exibição sobrou aqui.
 *
 * Os testes do `engineSquadFor`/`DEFAULT_ENGINE_SQUAD` saíram junto com o mapa
 * hub→motor: o `engineSlug` passou a vir do catálogo no backend, e o time a executar
 * vem da sugestão da LLM ou da escolha do usuário. O caso "id desconhecido cai no
 * padrão" descrevia exatamente o comportamento que a feature removeu.
 */

import { describe, expect, it } from "vitest";
import { displaySquadName } from "./engine-squads";

describe("displaySquadName", () => {
  it("traduz os slugs atuais do motor para o nome do catálogo", () => {
    expect(displaySquadName("innovation-crew-v3")).toBe("Sprint de conceito");
    expect(displaySquadName("opportunity-committee")).toBe("Ranking de oportunidades");
    expect(displaySquadName("comite-de-crise-comportamento-do-consumidor")).toBe(
      "Cenários do cliente",
    );
    expect(displaySquadName("comite-de-crise-risco")).toBe("Cenários de risco");
    expect(displaySquadName("comite-de-crise-pensadores")).toBe("Cenários de ruptura");
    expect(displaySquadName("squad-inteligencia-estrategica-claro")).toBe(
      "Inteligência estratégica",
    );
  });

  it("traduz os nomes anteriores do catálogo para os nomes atuais", () => {
    expect(displaySquadName("Innovation Crew")).toBe("Sprint de conceito");
    expect(displaySquadName("Comitê de Oportunidades")).toBe("Ranking de oportunidades");
    expect(displaySquadName("Comitê de Crise: Comportamento do Consumidor")).toBe(
      "Cenários do cliente",
    );
    expect(displaySquadName("Comitê de Crise: Risco")).toBe("Cenários de risco");
    expect(displaySquadName("Comitê de Crise: Pensadores")).toBe("Cenários de ruptura");
    expect(displaySquadName("Squad de Inteligência Estratégica Claro")).toBe(
      "Inteligência estratégica",
    );
  });

  it("nome desconhecido passa intacto — nunca vira outro time", () => {
    expect(displaySquadName("time-que-nao-conheco")).toBe("time-que-nao-conheco");
    expect(displaySquadName(undefined)).toBeUndefined();
  });
});
