import { describe, it, expect } from "vitest";
import { mapAtributosToChips } from "../map-atributos-to-chips";
import { mapChipsToAtributos } from "../map-chips-to-atributos";
import type { AtributosResponse } from "@/features/synthetic-users/services/personas-api";

function makeResp(
  categorias: AtributosResponse["categorias"],
): AtributosResponse {
  return {
    tipo_publico: "B2C",
    nome_grupo: "Grupo Teste",
    resumo_grupo: "resumo",
    resumo_contexto_produto: "contexto",
    categorias,
  };
}

describe("mapAtributosToChips", () => {
  it("comportamentais → category 'behavioral' e multi-tag → type 'list'", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "comportamentais",
          nome: "Comportamentais",
          atributos: [
            { id: "estilo_decisao", nome: "Estilo de decisão", tags: ["Racional", "Impulsivo"] },
          ],
        },
      ]),
    );
    expect(chips).toHaveLength(1);
    expect(chips[0].category).toBe("behavioral");
    expect(chips[0].type).toBe("list");
  });

  it("demograficos 'genero' (multi-tag) → category 'demographic', type 'list'", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "demograficos",
          nome: "Demográficos",
          atributos: [
            { id: "genero", nome: "Gênero", tags: ["Masculino", "Feminino"] },
          ],
        },
      ]),
    );
    expect(chips[0].category).toBe("demographic");
    expect(chips[0].type).toBe("list");
  });

  it("'faixa_etaria' → type 'range'", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "demograficos",
          nome: "Demográficos",
          atributos: [
            { id: "faixa_etaria", nome: "Faixa etária", tags: ["18-25", "26-35"] },
          ],
        },
      ]),
    );
    expect(chips[0].type).toBe("range");
  });

  it("atributo de tag única → type 'freetext'", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "demograficos",
          nome: "Demográficos",
          atributos: [
            { id: "escolaridade", nome: "Escolaridade", tags: ["Superior completo"] },
          ],
        },
      ]),
    );
    expect(chips[0].type).toBe("freetext");
  });

  it("id B2B (setor_atividade) → category 'b2b'", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "demograficos",
          nome: "Demográficos",
          atributos: [
            { id: "setor_atividade", nome: "Setor de atividade", tags: ["Tecnologia", "Saúde"] },
          ],
        },
      ]),
    );
    expect(chips[0].category).toBe("b2b");
  });

  it("source é sempre 'ai' e value são as tags unidas por ' | '", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "comportamentais",
          nome: "Comportamentais",
          atributos: [
            { id: "valores", nome: "Valores", tags: ["Sustentabilidade", "Economia"] },
          ],
        },
      ]),
    );
    expect(chips[0].source).toBe("ai");
    expect(chips[0].value).toBe("Sustentabilidade | Economia");
  });

  it("vírgula dentro da tag não vira outra tag (ida e volta pelos chips)", () => {
    const chips = mapAtributosToChips(
      makeResp([
        {
          id: "comportamentais",
          nome: "Comportamentais",
          atributos: [
            { id: "canal", nome: "Canal", tags: ["Investe online, mas prefere validar com assessor", "App"] },
            { id: "renda", nome: "Renda", tags: ["R$ 3,4 mil a R$ 8,0 mil"] },
          ],
        },
      ]),
    );
    const { categorias } = mapChipsToAtributos(chips);
    expect(categorias[0].atributos.map((a) => a.tags)).toEqual([
      ["Investe online, mas prefere validar com assessor", "App"],
      ["R$ 3,4 mil a R$ 8,0 mil"],
    ]);
    expect(mapAtributosToChips(makeResp(categorias))).toEqual(chips);
  });
});
