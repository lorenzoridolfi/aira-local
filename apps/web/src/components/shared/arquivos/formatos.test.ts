import { describe, expect, it } from "vitest";
import { ACEITA_NO_ESPACO, mimeDoArquivo } from "./formatos";

describe("formatos", () => {
  it("o accept do espaço lista tudo que o api-app aceita, texto e imagem inclusive", () => {
    const aceitos = ACEITA_NO_ESPACO.split(",");
    expect(aceitos).toEqual(expect.arrayContaining([".pdf", ".md", ".csv", ".tif", ".pptx"]));
  });

  it("o tipo sai da extensão, não do que o navegador chutou", () => {
    expect(mimeDoArquivo({ name: "base.csv", type: "application/vnd.ms-excel" })).toBe("text/csv");
    expect(mimeDoArquivo({ name: "notas.md", type: "" })).toBe("text/markdown");
    expect(mimeDoArquivo({ name: "coisa.xyz", type: "application/octet-stream" })).toBe("application/octet-stream");
  });
});
