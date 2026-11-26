/**
 * O nome do time vem do CATÁLOGO pelo slug — não de um mapa mantido à mão.
 *
 * Os testes do `displaySquadName` (engine-squads.ts) saíram junto com o mapa: cada
 * caso ali pinava um par slug/nome que agora é dado do catálogo, e o caso "nome
 * legado → nome atual" descrevia exatamente a manutenção que a troca eliminou.
 */

import { describe, expect, it } from "vitest";

import type { CatalogSquad } from "./squad-catalog";
import type { OpportunityCommitteeData, SquadDeliverable } from "./squad-engine";
import { squadNameBySlug, withSquadDisplayName } from "./squad-display-name";

const SQUADS = [
  { id: "squad-opportunity-committee", name: "Ranking de oportunidades", engineSlug: "opportunity-committee" },
  { id: "squad-crisis-risk", name: "Cenários de risco", engineSlug: "comite-de-crise-risco" },
  // Card sem time no motor (vitrine "Em breve"): não responde por slug nenhum.
  { id: "squad-fraud-defense", name: "Célula de defesa antifraude" },
] as unknown as CatalogSquad[];

describe("squadNameBySlug", () => {
  it("resolve o nome ATUAL do card pelo slug do motor", () => {
    expect(squadNameBySlug(SQUADS, "opportunity-committee")).toBe("Ranking de oportunidades");
    expect(squadNameBySlug(SQUADS, "comite-de-crise-risco")).toBe("Cenários de risco");
  });

  it("sem slug ou sem card para o slug, não inventa: undefined", () => {
    expect(squadNameBySlug(SQUADS, undefined)).toBeUndefined();
    expect(squadNameBySlug(SQUADS, "")).toBeUndefined();
    expect(squadNameBySlug(SQUADS, "time-despublicado")).toBeUndefined();
    expect(squadNameBySlug([], "opportunity-committee")).toBeUndefined();
  });
});

describe("withSquadDisplayName", () => {
  const data = {
    meta: {
      // O nome gravado pelo motor na criação — o do manifesto, não o do card.
      squad: "Comitê de Oportunidades",
      question: "Onde investir?",
      orchestrator: "Orquestrador",
      date: "29 de junho de 2026",
      members: [{ name: "Analista", lens: "p1" }],
    },
    titulo: "Crédito para PMEs",
  } as unknown as OpportunityCommitteeData;
  const deliverable: SquadDeliverable = { html: "", degraded: false, panel_ok: 1, panel_total: 1, data };

  it("troca só meta.squad e preserva o resto do entregável", () => {
    const out = withSquadDisplayName(deliverable, "Ranking de oportunidades");

    expect(out?.data?.meta.squad).toBe("Ranking de oportunidades");
    expect(out?.data?.meta.question).toBe("Onde investir?");
    expect((out?.data as OpportunityCommitteeData).titulo).toBe("Crédito para PMEs");
    expect(out?.panel_ok).toBe(1);
    // Entrada intacta: quem guarda o entregável cru (estado) não pode ver a troca.
    expect(deliverable.data?.meta.squad).toBe("Comitê de Oportunidades");
  });

  it("sem nome resolvido devolve o MESMO objeto — o nome gravado fica", () => {
    expect(withSquadDisplayName(deliverable, undefined)).toBe(deliverable);
    expect(withSquadDisplayName(deliverable, "")).toBe(deliverable);
  });

  it("nome já igual, sem data ou sem entregável: identidade preservada", () => {
    const igual = withSquadDisplayName(deliverable, "Comitê de Oportunidades");
    expect(igual).toBe(deliverable);

    const semData: SquadDeliverable = { html: "<p/>", degraded: false, panel_ok: 0, panel_total: 0, data: null };
    expect(withSquadDisplayName(semData, "Ranking de oportunidades")).toBe(semData);
    expect(withSquadDisplayName(null, "Ranking de oportunidades")).toBeNull();
    // Sem `meta` não há assinatura a corrigir — e inventar uma mudaria a forma do JSON.
    const semMeta = { ...semData, data: { titulo: "Plano" } as unknown as OpportunityCommitteeData };
    expect(withSquadDisplayName(semMeta, "Ranking de oportunidades")).toBe(semMeta);
  });
});
