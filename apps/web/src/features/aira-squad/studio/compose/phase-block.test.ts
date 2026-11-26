/**
 * O BLOCO de uma fase — triagem, processamento ou síntese.
 *
 * Não é campo do dado: sai da forma da fase e de quem corre nela. É o que
 * decide o propósito da pausa (`phase-run-mode`) e o que a tela pode oferecer —
 * na triagem não há forma de interação a escolher, porque não há ninguém em
 * paralelo: é o orquestrador com você.
 */

import { describe, it, expect } from "vitest";

import { blocoDaFase, ehTriagem } from "./phase-block";
import { loadStudioCorpus } from "../lib/studio-fixture";

describe("o bloco da fase", () => {
  it("a que fecha é síntese, mesmo rodando sem assento", () => {
    expect(blocoDaFase("synthesis", false)).toBe("sintese");
    expect(blocoDaFase("converge-cluster", true)).toBe("sintese");
  });

  it("a que roda sem assento é triagem — o orquestrador com você", () => {
    expect(blocoDaFase("frame-challenge", false)).toBe("triagem");
    expect(ehTriagem("frame-challenge", false)).toBe(true);
  });

  it("frame-challenge é triagem mesmo com participante: o motor roda só o orquestrador", () => {
    expect(blocoDaFase("frame-challenge", true)).toBe("triagem");
  });

  it("as outras são processamento", () => {
    expect(blocoDaFase("parallel-inquiry", true)).toBe("processamento");
    expect(blocoDaFase("round-robin", true)).toBe("processamento");
    expect(ehTriagem("parallel-inquiry", true)).toBe(false);
  });

  it("toda receita do corpus abre numa triagem e fecha numa síntese", () => {
    const corpus = loadStudioCorpus();
    for (const recipe of corpus.recipes) {
      const fases = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal);
      const bloco = (i: number) =>
        blocoDaFase(fases[i].spec.primitive, fases[i].spec.participants.length > 0);
      expect(bloco(0)).toBe("triagem");
      expect(bloco(fases.length - 1)).toBe("sintese");
      // E a triagem é uma só: ela abre o processo, não se repete no meio.
      expect(fases.filter((_, i) => bloco(i) === "triagem")).toHaveLength(1);
    }
  });
});
