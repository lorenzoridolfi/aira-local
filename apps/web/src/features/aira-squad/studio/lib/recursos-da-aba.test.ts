import { describe, expect, it } from "vitest";

import { recursosDaAba } from "./recursos-da-aba";
import { NENHUM_RECURSO, studioReducer, type StudioState } from "./studio-store";

describe("recursosDaAba", () => {
  it("a lista de squads, sem squad aberto, só lê o arquivo de squads", () => {
    expect(recursosDaAba("squads", false)).toEqual(["squadsArquivados"]);
  });

  it("participantes e grupos de persona são só da aba Agentes", () => {
    const tabs = ["squads", "workflows", "dossiers", "methods", "deliverable", "client"] as const;
    for (const tab of tabs) {
      for (const temSlug of [false, true]) {
        const recursos = recursosDaAba(tab, temSlug);
        expect(recursos).not.toContain("participantes");
        expect(recursos).not.toContain("gruposDePersona");
      }
    }
    expect(recursosDaAba("agents", false)).toEqual(
      expect.arrayContaining(["participantes", "gruposDePersona", "agentes"]),
    );
  });

  it("Dossiês e Métodos leem os agentes para o \"usado por\"", () => {
    expect(recursosDaAba("dossiers", false)).toEqual(["dossies", "agentes"]);
    expect(recursosDaAba("methods", false)).toEqual(["metodos", "agentes"]);
  });

  it("com squad aberto, toda aba lê os agentes e o arquivo de squads, sem repetir", () => {
    const recursos = recursosDaAba("squads", true);
    expect(recursos).toEqual(expect.arrayContaining(["agentes", "squadsArquivados"]));
    expect(new Set(recursos).size).toBe(recursos.length);
  });
});

describe("recursos/liberar no reducer", () => {
  const inicial = { recursosLiberados: NENHUM_RECURSO } as StudioState;

  it("liga os recursos pedidos e deixa os outros como estão", () => {
    const depois = studioReducer(inicial, { type: "recursos/liberar", recursos: ["agentes"] });
    expect(depois.recursosLiberados).toEqual({ ...NENHUM_RECURSO, agentes: true });
  });

  it("é pegajoso: liberar outra aba não desliga o que já estava ligado", () => {
    const agentes = studioReducer(inicial, { type: "recursos/liberar", recursos: ["agentes"] });
    const depois = studioReducer(agentes, { type: "recursos/liberar", recursos: ["dossies"] });
    expect(depois.recursosLiberados.agentes).toBe(true);
    expect(depois.recursosLiberados.dossies).toBe(true);
  });

  it("devolve o mesmo estado quando nada muda (sem re-render à toa)", () => {
    const agentes = studioReducer(inicial, { type: "recursos/liberar", recursos: ["agentes"] });
    expect(studioReducer(agentes, { type: "recursos/liberar", recursos: ["agentes"] })).toBe(agentes);
  });
});
