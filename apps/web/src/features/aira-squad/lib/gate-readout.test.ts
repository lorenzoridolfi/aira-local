import { describe, expect, it } from "vitest";
import { gateHint, gatePhaseFor, gateTitle } from "./gate-readout";
import type { SquadPhase } from "./squad-engine";

const phase = (phase_id: string, name: string): SquadPhase => ({
  phase_id,
  name,
  primitive: "parallel-inquiry",
  text: "conteúdo",
  contributors: [],
});

describe("gatePhaseFor", () => {
  it("acha a fase do gate por phase_id", () => {
    const phases = [phase("0", "Enquadramento"), phase("1", "Explorar")];
    expect(gatePhaseFor({ kind: "framing", phase_id: "1" }, phases)?.name).toBe("Explorar");
  });

  it("retorna undefined quando a fase ainda não chegou", () => {
    expect(gatePhaseFor({ kind: "winner", phase_id: "5" }, [phase("1", "Explorar")])).toBeUndefined();
  });
});

describe("gateTitle / gateHint", () => {
  it("mantém os textos de framing e winner", () => {
    expect(gateTitle({ kind: "framing", phase_id: "0" })).toBe("Valide o problema e os critérios");
    expect(gateTitle({ kind: "winner", phase_id: "5" })).toBe("Confirme a ideia vencedora");
  });

  it("fase marcada no Studio sem checkpoint conhecido pede revisão genérica", () => {
    const gate = { kind: "review", phase_id: "3" } as const;
    expect(gateTitle(gate)).toBe("Revise a fase antes de seguir");
    expect(gateHint(gate)).toBe(
      "O squad pausou nesta fase para sua validação. Aprove ou descreva um ajuste.",
    );
  });
});
