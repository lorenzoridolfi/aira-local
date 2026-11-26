import { describe, it, expect } from "vitest";
import {
  exibirValores,
  juntarValores,
  lerDigitados,
  lerValores,
  semRepetidos,
} from "../chip-values";

describe("chip-values", () => {
  it("vírgula dentro da tag não parte a tag", () => {
    const value = juntarValores(["Investe online, mas prefere validar com assessor", "Usa app"]);
    expect(lerValores(value)).toEqual(["Investe online, mas prefere validar com assessor", "Usa app"]);
  });

  it("tag única com vírgula sobrevive à leitura (não cai na leitura legada)", () => {
    const value = juntarValores(["R$ 3,4 mil a R$ 8,0 mil"]);
    expect(lerValores(value)).toEqual(["R$ 3,4 mil a R$ 8,0 mil"]);
    expect(exibirValores(value)).toBe("R$ 3,4 mil a R$ 8,0 mil");
  });

  it("tag única sem vírgula fica como está", () => {
    expect(juntarValores(["São Paulo"])).toBe("São Paulo");
  });

  it("legado (sem o separador novo) continua partido na vírgula", () => {
    expect(lerValores(" 18-25 ,  26-35 , ,35+ ")).toEqual(["18-25", "26-35", "35+"]);
    expect(lerValores("Masculino, Feminino")).toEqual(["Masculino", "Feminino"]);
  });

  it("legado: vírgula entre dígitos é decimal e não parte a tag", () => {
    expect(lerValores("R$ 3,5 mil a R$ 7,9 mil (19%), Acima de R$ 25 mil (6%)")).toEqual([
      "R$ 3,5 mil a R$ 7,9 mil (19%)",
      "Acima de R$ 25 mil (6%)",
    ]);
    expect(lerValores("Classe B (12,5%), Classe C (87,5%)")).toEqual(["Classe B (12,5%)", "Classe C (87,5%)"]);
  });

  it("legado: pedaço que começa com minúscula é continuação da tag anterior", () => {
    expect(lerValores("Fiel à marca, Compra pela marca, mas troca se faltar")).toEqual([
      "Fiel à marca",
      "Compra pela marca, mas troca se faltar",
    ]);
    expect(
      lerValores("Lê o rótulo, mas decide pelo preço, e às vezes desiste, Indiferente"),
    ).toEqual(["Lê o rótulo, mas decide pelo preço, e às vezes desiste", "Indiferente"]);
  });

  it("legado: a primeira tag em minúscula fica como está", () => {
    expect(lerValores("app, WhatsApp")).toEqual(["app", "WhatsApp"]);
  });

  it("legado: tag seguinte que começa com dígito parte normalmente", () => {
    expect(lerValores("25-34, 35-44, 45-54")).toEqual(["25-34", "35-44", "45-54"]);
  });

  it("valor vazio ou ausente → nenhuma tag", () => {
    expect(lerValores("")).toEqual([]);
    expect(lerValores(undefined)).toEqual([]);
    expect(juntarValores([])).toBe("");
    expect(juntarValores(["  ", ""])).toBe("");
  });

  it("'|' digitado numa tag vira '/' para não ser lido como separador", () => {
    expect(lerValores(juntarValores(["A|B", "C"]))).toEqual(["A/B", "C"]);
  });

  it("ida e volta preserva as tags", () => {
    const tags = ["Racional, mas cauteloso", "Impulsivo", "R$ 3,4 mil"];
    expect(lerValores(juntarValores(tags))).toEqual(tags);
  });

  it("exibir junta com ', ' e mostra o legado como foi gravado", () => {
    expect(exibirValores(juntarValores(["A", "B, C"]))).toBe("A, B, C");
    expect(exibirValores("R$ 3,4 mil")).toBe("R$ 3,4 mil");
    expect(exibirValores("")).toBe("");
  });
});

describe("lerDigitados", () => {
  it("cada vírgula digitada abre uma tag, sem colar a minúscula na anterior", () => {
    expect(lerDigitados("novo, outro,1")).toEqual(["novo", "outro", "1"]);
  });

  it("a vírgula decimal fica na tag", () => {
    expect(lerDigitados("R$ 3,5 mil, classe B")).toEqual(["R$ 3,5 mil", "classe B"]);
  });

  it("o que foi digitado volta intacto depois de juntado", () => {
    const tags = ["Tests", ...lerDigitados("novo")];
    expect(lerValores(juntarValores(tags))).toEqual(["Tests", "novo"]);
  });
});

describe("semRepetidos", () => {
  it("tira repetida sem olhar a caixa e fica com a primeira", () => {
    expect(semRepetidos(["Teste", "Outro", "teste"])).toEqual(["Teste", "Outro"]);
  });
});
