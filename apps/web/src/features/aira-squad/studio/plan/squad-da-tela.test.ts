/**
 * squad-da-tela — o squad do rascunho no formato do `Sugerir squad` (AD-49). O que se
 * pina: o rascunho em branco não manda nada, o vago vem do processo de origem, e o
 * processo autorado do zero não inventa vago.
 */

import { describe, expect, it } from "vitest";

import type { StudioPhase, StudioRecipe, StudioRecipeRole, StudioSquad } from "../lib/studio-types";
import { SPEC_BASE } from "./propose";
import { corpoDoSquad, modoDaTela, squadDaTela } from "./squad-da-tela";

const papel = (roleId: string, ordinal: number): StudioRecipeRole => ({
  roleId,
  archetype: "expert",
  hint: `foco de ${roleId}`,
  minCount: 1,
  maxCount: 1,
  ordinal,
});
const fase = (phaseId: string, ordinal: number, participants: string[], primitive = "parallel-inquiry"): StudioPhase => ({
  phaseId,
  ordinal,
  spec: { ...SPEC_BASE, name: phaseId, primitive, participants, rationale: {} },
});

const ORIGEM: StudioRecipe = {
  slug: "comite",
  name: "Comitê",
  backbone: "",
  readoutTemplate: null,
  roles: [papel("mercado", 0), papel("risco", 1), papel("cliente", 2)],
  phases: [
    fase("leitura", 0, ["mercado", "risco", "cliente"]),
    fase("debate", 1, ["risco"]),
    fase("sintese", 2, [], "synthesis"),
  ],
};
const COPIA: StudioRecipe = {
  ...ORIGEM,
  slug: "meu-squad-receita",
  origem: "comite",
  roles: [papel("mercado", 0)],
  phases: [fase("leitura", 0, ["mercado"]), fase("debate", 1, []), fase("sintese", 2, [], "synthesis")],
};
const SQUAD = {
  slug: "meu-squad",
  members: [{ role: "mercado", agentSlug: "analista", dossierSlug: null, ordinal: 0 }],
} as unknown as StudioSquad;

describe("squadDaTela", () => {
  it("rascunho em branco: nada a mandar", () => {
    const vazio = { ...COPIA, roles: [], phases: [], origem: null };
    expect(squadDaTela({ ...SQUAD, members: [] }, vazio, [ORIGEM], "meu-squad-receita")).toBeNull();
  });

  it("o vago é o papel do processo de origem que a mesa não ocupa, nas fases em que entrava", () => {
    const tela = squadDaTela(SQUAD, COPIA, [ORIGEM, COPIA], "meu-squad-receita")!;
    expect(tela.assentos).toEqual([
      { agente: "analista", foco: "foco de mercado", arquetipo: "expert" },
      { agente: null, foco: "foco de risco", arquetipo: "expert" },
      { agente: null, foco: "foco de cliente", arquetipo: "expert" },
    ]);
    expect(tela.fases.map((f) => [f.slug, f.participantes])).toEqual([
      ["leitura", [0, 1, 2]],
      ["debate", [1]],
      ["sintese", []],
    ]);
    expect(tela.vagos.map((v) => [v.indice, v.papel.roleId, v.fases])).toEqual([
      [1, "risco", ["leitura", "debate"]],
      [2, "cliente", ["leitura"]],
    ]);
    expect(modoDaTela(tela)).toBe("completar");
    expect(corpoDoSquad(tela)).not.toHaveProperty("vagos");
  });

  it("processo autorado do zero não tem origem nem vago", () => {
    const proprio = { ...COPIA, origem: null };
    const tela = squadDaTela(SQUAD, proprio, [ORIGEM, proprio], "meu-squad-receita")!;
    expect(tela.vagos).toEqual([]);
    expect(modoDaTela(tela)).toBe("completo");
  });

  it("sem fases é compor, mesmo com gente na mesa", () => {
    const semFases = { ...COPIA, phases: [], origem: null };
    const tela = squadDaTela(SQUAD, semFases, [], "meu-squad-receita");
    expect(tela?.assentos.map((a) => a.agente)).toEqual(["analista"]);
    expect(modoDaTela(tela)).toBe("compor");
  });
});
