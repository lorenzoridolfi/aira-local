import { describe, it, expect } from "vitest";
import { orquestradorCasaComBusca } from "./OrchestratorPreview";

describe("orquestradorCasaComBusca (ORQ-02)", () => {
  it("casa sem diferenciar acento nem caixa", () => {
    expect(orquestradorCasaComBusca("Facilitador Estratégico", "facilitador estrategico")).toBe(true);
    expect(orquestradorCasaComBusca("Facilitador Estratégico", "ESTRATÉG")).toBe(true);
  });

  it("busca vazia casa; texto que não está no título não", () => {
    expect(orquestradorCasaComBusca("Facilitador Estratégico", "  ")).toBe(true);
    expect(orquestradorCasaComBusca("Facilitador Estratégico", "analista")).toBe(false);
  });
});
