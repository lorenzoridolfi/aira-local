import { describe, expect, it } from "vitest";
import { suggestionsFor } from "../attribute-suggestions";

describe("suggestionsFor", () => {
  it("usa os ids que o motor devolve", () => {
    for (const id of ["genero", "escolaridade", "estado_civil", "classe_social", "localizacao"]) {
      expect(suggestionsFor(id, []).length).toBeGreaterThan(0);
    }
  });

  it("não sugere onde o conjunto depende do briefing ou é aberto", () => {
    for (const id of ["faixa_etaria", "ocupacao", "renda_familiar", "canal_preferido"]) {
      expect(suggestionsFor(id, [])).toEqual([]);
    }
  });

  it("o valor com percentual conta como já presente", () => {
    expect(suggestionsFor("escolaridade", ["Superior completo (50%)"])).not.toContain(
      "Superior completo",
    );
  });

  it("ignora maiúsculas e acentos", () => {
    expect(suggestionsFor("estado_civil", ["VIUVO(A) (25%)"])).not.toContain("Viúvo(a)");
  });

  it("o valor que detalha a sugestão também conta como presente", () => {
    const restantes = suggestionsFor("escolaridade", [
      "Ensino médio completo (25%)",
      "Pós-graduação ou especialização (25%)",
    ]);
    expect(restantes).not.toContain("Ensino médio");
    expect(restantes).not.toContain("Pós-graduação");
    expect(restantes).toContain("Mestrado");
  });

  it("um prefixo parecido não esconde a sugestão", () => {
    expect(suggestionsFor("escolaridade", ["Superior incompleto"])).toContain("Superior completo");
  });

  it("a classe usa os estratos do motor, com ou sem o prefixo", () => {
    const restantes = suggestionsFor("classe_social", ["B1 (40%)", "Classe C1"]);
    expect(restantes).not.toContain("Classe B1");
    expect(restantes).not.toContain("Classe C1");
    expect(restantes).toContain("Classe B2");
    expect(restantes).not.toContain("Classe B");
  });
});
