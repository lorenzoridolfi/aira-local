import { describe, it, expect } from "vitest";
import { blocoAnchorId } from "./bloco-anchor";

describe("blocoAnchorId", () => {
  it("gera slug com prefixo para título simples", () => {
    expect(blocoAnchorId("Empatização")).toBe("bloco-empatizacao");
  });

  it("remove acentos e normaliza separadores", () => {
    expect(blocoAnchorId("Transformação digital")).toBe("bloco-transformacao-digital");
    expect(blocoAnchorId("Relação com a música")).toBe("bloco-relacao-com-a-musica");
  });

  it("colapsa pontuação e caracteres especiais", () => {
    expect(blocoAnchorId("Mundo Livre FM — ouvintes")).toBe("bloco-mundo-livre-fm-ouvintes");
    expect(blocoAnchorId("Problem-Solution Fit")).toBe("bloco-problem-solution-fit");
    expect(blocoAnchorId("Jogo de palavras?!")).toBe("bloco-jogo-de-palavras");
  });

  it("é estável para o mesmo input", () => {
    expect(blocoAnchorId("Empatização")).toBe(blocoAnchorId("Empatização"));
  });

  it("título vazio vira bloco-item", () => {
    expect(blocoAnchorId("")).toBe("bloco-item");
    expect(blocoAnchorId("   ")).toBe("bloco-item");
    expect(blocoAnchorId("!!!")).toBe("bloco-item");
  });
});
