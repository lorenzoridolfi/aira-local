import { describe, it, expect } from "vitest";
import { mapChipsToAtributos } from "../map-chips-to-atributos";
import type { AttributeChip } from "../../types";

function makeChip(overrides: Partial<AttributeChip>): AttributeChip {
  return {
    id: "atributo",
    label: "Atributo",
    value: "",
    type: "list",
    category: "demographic",
    source: "ai",
    ...overrides,
  };
}

describe("mapChipsToAtributos", () => {
  it("chip behavioral → categoria comportamentais", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "valores", label: "Valores", value: "Sustentabilidade, Economia", category: "behavioral" }),
    ]);
    expect(categorias).toHaveLength(1);
    expect(categorias[0]).toMatchObject({ id: "comportamentais", nome: "Comportamentais" });
    expect(categorias[0].atributos[0]).toEqual({
      id: "valores",
      nome: "Valores",
      tags: ["Sustentabilidade", "Economia"],
    });
  });

  it("chips demographic e b2b vão ambos para a categoria demograficos", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "genero", label: "Gênero", value: "Masculino, Feminino", category: "demographic" }),
      makeChip({ id: "setor_atividade", label: "Setor de atividade", value: "Tecnologia", category: "b2b" }),
    ]);
    expect(categorias).toHaveLength(1);
    expect(categorias[0]).toMatchObject({ id: "demograficos", nome: "Demográficos" });
    expect(categorias[0].atributos.map((a) => a.id)).toEqual(["genero", "setor_atividade"]);
  });

  it("chip b2b customizado (id fora de B2B_IDS) vai para firmograficos", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "faturamento-anual", label: "Faturamento anual", value: "Até 1M, 1M-10M", category: "b2b" }),
    ]);
    expect(categorias).toHaveLength(1);
    expect(categorias[0]).toMatchObject({ id: "firmograficos", nome: "Firmográficos" });
    expect(categorias[0].atributos.map((a) => a.id)).toEqual(["faturamento-anual"]);
  });

  it("chip b2b padrão (id em B2B_IDS) permanece em demograficos", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "setor_atividade", label: "Setor de atividade", value: "Tecnologia", category: "b2b" }),
    ]);
    expect(categorias).toHaveLength(1);
    expect(categorias[0]).toMatchObject({ id: "demograficos", nome: "Demográficos" });
    expect(categorias[0].atributos.map((a) => a.id)).toEqual(["setor_atividade"]);
  });

  it("chip demographic → demograficos e chip behavioral → comportamentais", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "genero", label: "Gênero", value: "Masculino", category: "demographic" }),
      makeChip({ id: "valores", label: "Valores", value: "Economia", category: "behavioral" }),
    ]);
    expect(categorias.map((c) => c.id)).toEqual(["demograficos", "comportamentais"]);
  });

  it("legado: divide o value em tags por vírgula, com trim e sem vazios", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "faixa_etaria", label: "Faixa etária", value: " 18-25 ,  26-35 , ,35+ ", category: "demographic" }),
    ]);
    expect(categorias[0].atributos[0].tags).toEqual(["18-25", "26-35", "35+"]);
  });

  it("formato novo (' | ') preserva a vírgula dentro da tag", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "canal", value: "Investe online, mas prefere validar com assessor | App" }),
      makeChip({ id: "renda", value: "R$ 3,4 mil a R$ 8,0 mil |" }),
    ]);
    expect(categorias[0].atributos.map((a) => a.tags)).toEqual([
      ["Investe online, mas prefere validar com assessor", "App"],
      ["R$ 3,4 mil a R$ 8,0 mil"],
    ]);
  });

  it("value vazio → tags vazias", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "escolaridade", label: "Escolaridade", value: "", category: "demographic" }),
    ]);
    expect(categorias[0].atributos[0].tags).toEqual([]);
  });

  it("lista vazia → categorias vazias", () => {
    expect(mapChipsToAtributos([])).toEqual({ categorias: [] });
  });

  it("agrupa comportamentais e demograficos em categorias distintas, na ordem de aparição", () => {
    const { categorias } = mapChipsToAtributos([
      makeChip({ id: "estilo_decisao", label: "Estilo de decisão", value: "Racional", category: "behavioral" }),
      makeChip({ id: "genero", label: "Gênero", value: "Masculino", category: "demographic" }),
      makeChip({ id: "valores", label: "Valores", value: "Economia", category: "behavioral" }),
    ]);
    expect(categorias.map((c) => c.id)).toEqual(["comportamentais", "demograficos"]);
    expect(categorias[0].atributos.map((a) => a.id)).toEqual(["estilo_decisao", "valores"]);
    expect(categorias[1].atributos.map((a) => a.id)).toEqual(["genero"]);
  });
});
