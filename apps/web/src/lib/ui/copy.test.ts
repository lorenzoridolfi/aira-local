import { describe, expect, it } from "vitest";
import { COPY } from "./copy";

describe("COPY.success agreement helpers", () => {
  it("defaults to masculine singular", () => {
    expect(COPY.success.created("Grupo")).toBe("Grupo criado");
    expect(COPY.success.updated("Espaço")).toBe("Espaço atualizado");
    expect(COPY.success.removed("Arquivo")).toBe("Arquivo removido");
  });

  it("honors feminine flag", () => {
    expect(COPY.success.created("Persona", { feminine: true })).toBe(
      "Persona criada",
    );
    expect(COPY.success.removed("Conversa", { feminine: true })).toBe(
      "Conversa removida",
    );
  });

  it("honors plural flag", () => {
    expect(COPY.success.created("5 arquivos", { plural: true })).toBe(
      "5 arquivos criados",
    );
    expect(COPY.success.removed("2 itens", { plural: true })).toBe(
      "2 itens removidos",
    );
  });

  it("combines feminine + plural", () => {
    expect(
      COPY.success.created("3 personas", { feminine: true, plural: true }),
    ).toBe("3 personas criadas");
    expect(
      COPY.success.updated("2 conversas", { feminine: true, plural: true }),
    ).toBe("2 conversas atualizadas");
  });
});

describe("COPY.errors helpers", () => {
  it("required uses imperative", () => {
    expect(COPY.errors.required("Nome")).toBe("Preencha Nome.");
  });

  it("fileTooLarge includes size", () => {
    expect(COPY.errors.fileTooLarge(10)).toBe(
      "Arquivo maior que 10 MB. Escolha um menor.",
    );
  });

  it("fileType lists accepted formats", () => {
    expect(COPY.errors.fileType(".csv, .json")).toBe(
      "Formato não aceito. Use .csv, .json.",
    );
  });
});
