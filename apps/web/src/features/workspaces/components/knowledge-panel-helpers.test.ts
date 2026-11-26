import { describe, it, expect } from "vitest";
import {
  artifactToSourceType,
  documentToUploadedSource,
  extToSourceType,
  formatFileSize,
} from "./knowledge-panel-helpers";
import type { DocumentApiItem } from "../services/workspace-api-service";

describe("artifactToSourceType", () => {
  it.each([
    ["persona", "doc"],
    ["interview", "doc"],
  ])("%s vira ícone de documento", (entrada, esperado) => {
    expect(artifactToSourceType(entrada)).toBe(esperado);
  });

  it("tipo desconhecido cai no ícone genérico", () => {
    expect(artifactToSourceType("inventado")).toBe("file");
  });

  it("string vazia também cai no genérico", () => {
    expect(artifactToSourceType("")).toBe("file");
  });
});

describe("extToSourceType", () => {
  it.each([
    ["relatorio.pdf", "pdf"],
    ["ata.doc", "doc"],
    ["ata.docx", "doc"],
    ["dados.xls", "excel"],
    ["dados.xlsx", "excel"],
    ["dados.csv", "excel"],
    ["foto.png", "image"],
    ["foto.jpg", "image"],
    ["foto.jpeg", "image"],
    ["icone.svg", "image"],
    ["anim.gif", "image"],
    ["moderna.webp", "image"],
    ["notas.md", "md"],
  ])("%s vira %s", (nome, esperado) => {
    expect(extToSourceType(nome)).toBe(esperado);
  });

  it("extensão em MAIÚSCULAS é reconhecida igual", () => {
    expect(extToSourceType("RELATORIO.PDF")).toBe("pdf");
    expect(extToSourceType("Foto.JPEG")).toBe("image");
  });

  it("extensão desconhecida cai no genérico", () => {
    expect(extToSourceType("programa.exe")).toBe("file");
  });

  it("arquivo sem extensão cai no genérico", () => {
    expect(extToSourceType("LEIAME")).toBe("file");
  });

  it("nome vazio não quebra", () => {
    expect(extToSourceType("")).toBe("file");
  });

  it("usa a ÚLTIMA extensão de um nome com vários pontos", () => {
    // `arquivo.pdf.txt` é um txt, não um pdf — o `split` pega o último pedaço.
    expect(extToSourceType("arquivo.pdf.txt")).toBe("file");
    expect(extToSourceType("backup.tar.csv")).toBe("excel");
  });

  it("nome terminando em ponto cai no genérico", () => {
    expect(extToSourceType("estranho.")).toBe("file");
  });
});

describe("formatFileSize", () => {
  it("abaixo de 1 KB usa bytes inteiros", () => {
    expect(formatFileSize(512)).toBe("512 B");
  });

  it("zero é formatado, não omitido", () => {
    expect(formatFileSize(0)).toBe("0 B");
  });

  it("exatamente 1024 já vira KB", () => {
    // O limite é `< 1024`, então 1024 cruza para a faixa seguinte.
    expect(formatFileSize(1024)).toBe("1.0 KB");
  });

  it("1023 ainda é bytes", () => {
    expect(formatFileSize(1023)).toBe("1023 B");
  });

  it("faixa de KB usa uma casa decimal", () => {
    expect(formatFileSize(1536)).toBe("1.5 KB");
  });

  it("exatamente 1 MB cruza para MB", () => {
    expect(formatFileSize(1024 * 1024)).toBe("1.0 MB");
  });

  it("arquivo grande é reportado em MB", () => {
    expect(formatFileSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("arredonda para uma casa", () => {
    expect(formatFileSize(1024 * 1024 * 2.567)).toBe("2.6 MB");
  });
});

describe("documentToUploadedSource", () => {
  const doc: DocumentApiItem = {
    id: "doc-1",
    title: "Pesquisa",
    fileName: "pesquisa.pptx",
    mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    fileSize: 2048,
    indexingStatus: "FAILED",
    signedUrl: "https://s3/doc-1",
    createdAt: "2026-10-31T00:00:00.000Z",
    updatedAt: "2026-10-31T00:00:00.000Z",
    metadata: { indexError: "Não conseguimos ler este arquivo." },
  };

  it("leva a razão da falha que o api-app guardou no metadata", () => {
    expect(documentToUploadedSource(doc).indexError).toBe("Não conseguimos ler este arquivo.");
  });

  it("sem metadata, ou com razão que não é texto, fica sem razão", () => {
    expect(documentToUploadedSource({ ...doc, metadata: null }).indexError).toBeUndefined();
    expect(
      documentToUploadedSource({ ...doc, metadata: { indexError: 42 } }).indexError,
    ).toBeUndefined();
  });
});
