import { describe, expect, it } from "vitest";
import { docFromFile } from "./knowledge-upload";

// Fixa o contrato de TEXT_TYPES: só md/txt têm o conteúdo lido no upload.
// Serve de rede pra troca da estrutura da lista (array → Set).
describe("docFromFile · leitura de conteúdo por tipo", () => {
  it.each([
    ["notas.md", "md"],
    ["notas.txt", "txt"],
  ])("%s tem o conteúdo lido no upload", async (name, type) => {
    const doc = await docFromFile(new File(["conteúdo"], name), "pasta-1");
    expect(doc.type).toBe(type);
    expect(doc.content).toBe("conteúdo");
  });

  it.each(["relatorio.pdf", "planilha.xlsx", "contrato.docx"])(
    "%s não tem o conteúdo lido",
    async (name) => {
      const doc = await docFromFile(new File(["binário"], name), "pasta-1");
      expect(doc.content).toBeUndefined();
    },
  );

  it("extensão desconhecida cai em txt e é lida como texto", async () => {
    const doc = await docFromFile(new File(["oi"], "sem-extensao"), "pasta-1");
    expect(doc.type).toBe("txt");
    expect(doc.content).toBe("oi");
  });
});
