import { describe, it, expect } from "vitest";
import { gruposDasPersonas, personasDosGrupos } from "./persona-profile";
import type { PersonaGroup } from "@/features/synthetic-users/types";

const grupo = (id: string, extra: Partial<PersonaGroup> = {}): PersonaGroup => ({
  id,
  label: `Grupo ${id}`,
  description: "",
  ...extra,
});

describe("personasDosGrupos", () => {
  it("lista as pessoas uma a uma, cada uma com o grupo dela", () => {
    const personas = personasDosGrupos([
      grupo("a", { persona_ids: ["1", "2"] }),
      grupo("b", { persona_ids: ["3"] }),
    ]);
    expect(personas.map((p) => [p.group.id, p.user.id])).toEqual([
      ["a", "1"],
      ["a", "2"],
      ["b", "3"],
    ]);
  });

  it("prefere o clusterId da persona aos persona_ids do grupo", () => {
    // `mecanicos-vibra` tem as seis personas 401..406 pelo clusterId.
    const personas = personasDosGrupos([grupo("mecanicos-vibra", { persona_ids: ["1"] })]);
    expect(personas).toHaveLength(6);
    expect(personas.every((p) => p.user.clusterId === "mecanicos-vibra")).toBe(true);
  });

  /* A heurística antiga caía em TODAS as personas do mock quando o grupo não
     tinha ninguém vinculado. Numa lista de indivíduos isso repetiria o mock
     inteiro a cada grupo vazio. */
  it("grupo sem ninguém vinculado não traz ninguém", () => {
    expect(personasDosGrupos([grupo("vazio")])).toEqual([]);
  });
});

describe("gruposDasPersonas", () => {
  it("devolve cada grupo uma vez, na ordem das personas, e pula o vazio", () => {
    const personas = personasDosGrupos([
      grupo("b", { persona_ids: ["3"] }),
      grupo("vazio"),
      grupo("a", { persona_ids: ["1", "2"] }),
    ]);
    expect(gruposDasPersonas(personas).map((g) => g.id)).toEqual(["b", "a"]);
  });
});
