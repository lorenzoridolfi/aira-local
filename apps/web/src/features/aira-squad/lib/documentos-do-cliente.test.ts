import { describe, expect, it } from "vitest";
import type { ClientLayerDoc } from "./use-client-layer";
import { arquivosDosDocumentos } from "./documentos-do-cliente";

const doc = (id: string, nome: string): ClientLayerDoc => ({
  id,
  kind: "documento",
  nome,
  descricao: "",
  corpoMd: `corpo de ${nome}`,
  origem: "texto",
  fonte: null,
  atualizadoEm: "2026-10-20T10:00:00Z",
});

/* O nome de arquivo é o que o agente cita em `[fonte: cliente/<arquivo>.md]`, e o motor o
   tira do nome do documento (`client_layer.monta`): sem acento, minúsculo, hífen no lugar do
   resto, e `-2`, `-3` quando dois documentos dão o mesmo nome, na ordem da pasta. */
describe("arquivosDosDocumentos", () => {
  it("dá a cada documento o nome de arquivo que o motor dá", () => {
    const mapa = arquivosDosDocumentos([
      doc("1", "Briefing do gerente"),
      doc("2", "Glossário da cotação"),
      doc("3", "Briefing do gerente"),
      doc("4", "???"),
    ]);
    expect([...mapa.keys()]).toEqual([
      "briefing-do-gerente.md",
      "glossario-da-cotacao.md",
      "briefing-do-gerente-2.md",
      "documento.md",
    ]);
    expect(mapa.get("briefing-do-gerente-2.md")?.id).toBe("3");
  });
});

/* Com dossiês (spec 2026-10-20 §10.1) o motor cita `cliente/<dossie>/<documento>.md`: o
   dossiê pelo mesmo slug, com `-2` na colisão entre dossiês, e a colisão de documentos
   contada dentro de cada dossiê. O documento sem dossiê segue `cliente/<documento>.md`. */
describe("arquivosDosDocumentos com dossiês", () => {
  it("põe o documento sob o slug do dossiê dele", () => {
    const dossies = [
      { id: "a", nome: "Operação de emissão", atualizadoEm: "" },
      { id: "b", nome: "Operação  de emissão!", atualizadoEm: "" },
    ];
    const mapa = arquivosDosDocumentos(
      [
        { ...doc("1", "Ata"), dossie: "a" },
        { ...doc("2", "Ata"), dossie: "b" },
        { ...doc("3", "Ata"), dossie: "a" },
        doc("4", "Ata"),
      ],
      dossies,
    );
    expect([...mapa.keys()]).toEqual([
      "operacao-de-emissao/ata.md",
      "operacao-de-emissao-2/ata.md",
      "operacao-de-emissao/ata-2.md",
      "ata.md",
    ]);
  });
});
