import { describe, it, expect } from "vitest";
import {
  hasPercent,
  parsePercentList,
  parseRange,
  parsePlainList,
  hasCount,
  parseCountList,
  findOrdinalSet,
} from "../chip-parsers";

describe("hasPercent", () => {
  it("detecta percentuais entre parenteses", () => {
    expect(hasPercent("Sim (55%), Não (45%)")).toBe(true);
  });
  it("false quando nao tem %", () => {
    expect(hasPercent("Maximizador, Satisfeito")).toBe(false);
  });
  it("false em string vazia", () => {
    expect(hasPercent("")).toBe(false);
  });
});

describe("parsePercentList", () => {
  it("extrai pares label/%", () => {
    expect(parsePercentList("Sim (55%), Não (45%)")).toEqual([
      { label: "Sim", value: 55 },
      { label: "Não", value: 45 },
    ]);
  });
  it("retorna [] quando nao ha %", () => {
    expect(parsePercentList("Maximizador, Satisfeito")).toEqual([]);
  });
  it("ignora itens malformados", () => {
    expect(parsePercentList("Sim (55%), Talvez, Não (45%)")).toEqual([
      { label: "Sim", value: 55 },
      { label: "Não", value: 45 },
    ]);
  });
  it("retorna [] em string vazia", () => {
    expect(parsePercentList("")).toEqual([]);
  });
});

describe("parseRange", () => {
  it("parseia range com en-dash", () => {
    expect(parseRange("22–55 anos")).toEqual({ min: "22", max: "55 anos" });
  });
  it("separador ' a ' não é suportado (cai no fallback card)", () => {
    expect(parseRange("R$ 3.600 a R$ 28.000")).toBeNull();
  });
  it("parseia range com hífen simples", () => {
    expect(parseRange("10-20")).toEqual({ min: "10", max: "20" });
  });
  it("retorna null em freetext sem separador", () => {
    expect(parseRange("em torno de 30")).toBeNull();
  });
  it("retorna null em string vazia", () => {
    expect(parseRange("")).toBeNull();
  });
});

describe("parsePlainList", () => {
  it("split por virgula + trim", () => {
    expect(parsePlainList("Maximizador, Satisfeito")).toEqual([
      "Maximizador",
      "Satisfeito",
    ]);
  });
  it("filtra vazios", () => {
    expect(parsePlainList("A, , B")).toEqual(["A", "B"]);
  });
  it("retorna [] em string vazia", () => {
    expect(parsePlainList("")).toEqual([]);
  });
  it("lista de 1 item funciona", () => {
    expect(parsePlainList("Racional")).toEqual(["Racional"]);
  });
});

describe("hasCount", () => {
  it("true quando todos os itens tem count inteiro", () => {
    expect(hasCount("Arquiteta (3), Advogado (2)")).toBe(true);
  });
  it("false quando algum item nao tem count", () => {
    expect(hasCount("Arquiteta (3), Advogado")).toBe(false);
  });
  it("false quando tem percentual (percent-bar ganha)", () => {
    expect(hasCount("Sim (55%), Não (45%)")).toBe(false);
  });
  it("false em string vazia", () => {
    expect(hasCount("")).toBe(false);
  });
});

describe("parseCountList", () => {
  it("extrai pares label/count", () => {
    expect(parseCountList("Arquiteta (3), Advogado (2)")).toEqual([
      { label: "Arquiteta", count: 3 },
      { label: "Advogado", count: 2 },
    ]);
  });
  it("ignora itens sem count", () => {
    expect(parseCountList("Arquiteta (3), Advogado")).toEqual([
      { label: "Arquiteta", count: 3 },
    ]);
  });
  it("retorna [] em string vazia", () => {
    expect(parseCountList("")).toEqual([]);
  });
});

describe("findOrdinalSet", () => {
  it("retorna o set Alto/Medio/Baixo", () => {
    const set = findOrdinalSet(["Alto", "Médio", "Baixo"]);
    expect(set).toEqual(["Alto", "Médio", "Baixo"]);
  });
  it("aceita subset (Alto + Baixo)", () => {
    const set = findOrdinalSet(["Alto", "Baixo"]);
    expect(set).toEqual(["Alto", "Médio", "Baixo"]);
  });
  it("retorna o set feminino quando labels casam", () => {
    const set = findOrdinalSet(["Alta", "Média", "Baixa"]);
    expect(set).toEqual(["Alta", "Média", "Baixa"]);
  });
  it("null quando labels nao sao ordinais", () => {
    expect(findOrdinalSet(["Maximizador", "Satisfeito"])).toBeNull();
  });
  it("null com menos de 2 labels", () => {
    expect(findOrdinalSet(["Alto"])).toBeNull();
  });
});
