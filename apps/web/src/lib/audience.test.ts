import { describe, expect, it } from "vitest";
import { audienceTone, describeAudience, isInternalAudience, isVisibleTo } from "./audience";

describe("describeAudience", () => {
  it("Interno sem clientes e sem todos", () => {
    expect(describeAudience({})).toBe("Interno");
    expect(describeAudience({ tenantIds: [] })).toBe("Interno");
  });
  it("Geral quando allClients, mesmo com lista", () => {
    expect(describeAudience({ allClients: true })).toBe("Geral");
    expect(describeAudience({ allClients: true, tenantIds: ["x"] })).toBe("Geral");
  });
  it("conta clientes", () => {
    expect(describeAudience({ tenantIds: ["a"] })).toBe("1 cliente");
    expect(describeAudience({ tenantIds: ["a", "b", "c"] })).toBe("3 clientes");
  });
});

describe("audienceTone", () => {
  it("Interno vai no neutro; Geral e lista de clientes no outline", () => {
    expect(audienceTone({})).toBe("default");
    expect(audienceTone({ tenantIds: [], allClients: false })).toBe("default");
    expect(audienceTone({ allClients: true })).toBe("outline");
    expect(audienceTone({ tenantIds: ["claro"] })).toBe("outline");
  });
});

describe("isVisibleTo", () => {
  it("sem audiência (sem linha) ninguém vê, e isso é Interno", () => {
    expect(isVisibleTo(undefined, "claro")).toBe(false);
    expect(isVisibleTo({}, "claro")).toBe(false);
    expect(isInternalAudience({})).toBe(true);
  });
  it("Geral todo cliente vê; lista só quem está nela", () => {
    expect(isVisibleTo({ allClients: true }, "claro")).toBe(true);
    expect(isVisibleTo({ tenantIds: ["claro"] }, "claro")).toBe(true);
    expect(isVisibleTo({ tenantIds: ["claro"] }, "itau")).toBe(false);
  });
});
