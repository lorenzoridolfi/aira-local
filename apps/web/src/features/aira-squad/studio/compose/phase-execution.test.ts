/**
 * Como a fase roda na sessão — o espelho do `runner._run_phase`, e não da
 * família. A forma é a intenção; a execução sai da primitiva e de quem senta.
 */

import { describe, it, expect } from "vitest";

import { execucaoDaFase, execucaoLabel } from "./phase-execution";
import { primitiveFamily } from "../lib/studio-types";

describe("como a fase roda", () => {
  it("triagem e síntese são só do orquestrador, mesmo com participantes declarados", () => {
    expect(execucaoDaFase("frame-challenge", 0)).toBe("orquestrador");
    expect(execucaoDaFase("frame-challenge", 4)).toBe("orquestrador");
    expect(execucaoDaFase("synthesis", 3)).toBe("orquestrador");
  });

  it("a triagem é fanout na família e não roda em paralelo", () => {
    expect(primitiveFamily("frame-challenge")).toBe("fanout");
    expect(execucaoDaFase("frame-challenge", 5)).not.toBe("paralelo");
  });

  it("convergir com vários agentes roda em paralelo, como no motor", () => {
    // A matriz de decisão do opportunity-committee: cinco lentes pontuam ao
    // mesmo tempo, e só depois o orquestrador consolida.
    expect(primitiveFamily("converge-decision-matrix")).toBe("converge");
    expect(execucaoDaFase("converge-decision-matrix", 5)).toBe("paralelo");
  });

  it("uma lente só não é paralelo; ninguém sentado cai no orquestrador", () => {
    expect(execucaoDaFase("converge-cluster", 1)).toBe("uma-lente");
    expect(execucaoDaFase("parallel-inquiry", 1)).toBe("uma-lente");
    expect(execucaoDaFase("parallel-inquiry", 0)).toBe("orquestrador");
  });

  it("round-robin é em turnos, seja quantos forem", () => {
    expect(execucaoDaFase("round-robin", 4)).toBe("turnos");
  });

  it("a frase diz quantos agentes rodam juntos", () => {
    expect(execucaoLabel("parallel-diverge", 4)).toBe(
      "Na sessão, os 4 agentes trabalham ao mesmo tempo.",
    );
    expect(execucaoLabel("synthesis", 2)).toBe(
      "Na sessão, só o orquestrador trabalha nesta fase.",
    );
  });
});
