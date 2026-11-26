import { describe, expect, it } from "vitest";
import { repertorioAcionado } from "./repertorio-acionado";
import type { PhaseSpec, StudioAgent, StudioPhase } from "./studio-types";

function fase(ordinal: number, primitive: string, participants: string[], inject: Partial<PhaseSpec["inject"]> = {}): StudioPhase {
  return {
    phaseId: `f${ordinal}`,
    ordinal,
    spec: {
      participants,
      primitive,
      inject: { dossier: null, methods: null, record: null, direct: null, prior: [], lens: null, ...inject },
    } as unknown as PhaseSpec,
  };
}

const agente: Pick<StudioAgent, "slug" | "methodBindings" | "dossierBindings"> = {
  slug: "analista",
  methodBindings: [
    { methodSlug: "diverge", purpose: "", modes: ["divergence"], ordinal: 2 },
    { methodSlug: "inquire", purpose: "", modes: ["inquiry"], ordinal: 1 },
    { methodSlug: "livre", purpose: "", modes: [], ordinal: 3 },
  ],
  dossierBindings: [
    { dossierSlug: "mercado", files: ["a.md", "b.md"], purpose: "", ordinal: 1 },
    { dossierSlug: "regulacao", files: ["c.md"], purpose: "", ordinal: 2 },
  ],
};
const squad = {
  members: [{ agentSlug: "analista", dossierSlug: null as string | null }],
  synthesizerAgent: null as string | null,
};

describe("repertorioAcionado", () => {
  it("fica com os métodos cujo modo a primitiva serve, e os sem modo, na ordem do card", () => {
    const r = repertorioAcionado(squad, { phases: [fase(1, "parallel-inquiry", ["analista"])] }, agente);
    expect(r.metodos).toEqual(["inquire", "livre"]);
    expect(r.dossies.map((d) => d.slice)).toEqual(["a", "b", "c"]);
  });

  it("agente fora de toda fase não aciona nada; `todos` o inclui", () => {
    expect(repertorioAcionado(squad, { phases: [fase(1, "synthesis", ["outro"])] }, agente)).toEqual({
      metodos: [],
      dossies: [],
    });
    expect(repertorioAcionado(squad, { phases: [fase(1, "parallel-diverge", ["todos"])] }, agente).metodos).toEqual([
      "diverge",
      "livre",
    ]);
  });

  it("o dossiê do assento restringe as slices, e o teto da fase corta pela ordem do card", () => {
    const comAssento = { ...squad, members: [{ agentSlug: "analista", dossierSlug: "regulacao" }] };
    expect(
      repertorioAcionado(comAssento, { phases: [fase(1, "round-robin", ["analista"])] }, agente).dossies,
    ).toEqual([{ dossierSlug: "regulacao", slice: "c" }]);
    const r = repertorioAcionado(
      squad,
      { phases: [fase(1, "round-robin", ["analista"], { methods: 1, dossier: false })] },
      agente,
    );
    expect(r.metodos).toEqual(["inquire"]);
    expect(r.dossies).toEqual([]);
  });

  it("`sintetizador` aciona o agente que o squad nomeia", () => {
    const sint = { ...squad, synthesizerAgent: "analista" };
    expect(repertorioAcionado(sint, { phases: [fase(1, "synthesis", ["sintetizador"])] }, agente).metodos).toEqual([
      "livre",
    ]);
  });
});
