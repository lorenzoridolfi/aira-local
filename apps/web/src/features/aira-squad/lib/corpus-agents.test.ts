import { describe, expect, it } from "vitest";

import { withSeedPresentation } from "./corpus-agents";
import type { Expert } from "../types";

const perfil = (nome: string, avatarUrl?: string) => ({ id: nome, name: nome, avatarUrl }) as Expert;

describe("withSeedPresentation — avatar", () => {
  it("sem avatar na vitrine, acha a arte pelo nome, como a ficha do squad", () => {
    // Com linha na vitrine e sem `avatar_url`, o agente caía no DiceBear na aba Agentes.
    expect(withSeedPresentation(perfil("Cliente / Usuário"), undefined).avatarUrl).toBe(
      "/assets/experts-aira-squad/webp/avatars/m-026-avatar.webp",
    );
    expect(withSeedPresentation(perfil("Diretor Financeiro (CFO)"), perfil("Diretor Financeiro (CFO)")).avatarUrl).toBe(
      "/assets/experts-aira-squad/webp/avatars/h-008-avatar.webp",
    );
  });

  it("o avatar do perfil e o do seed continuam vencendo o nome", () => {
    expect(withSeedPresentation(perfil("Regulador / Compliance", "/meu.webp"), undefined).avatarUrl).toBe("/meu.webp");
    expect(
      withSeedPresentation(perfil("Regulador / Compliance"), perfil("x", "/do-seed.webp")).avatarUrl,
    ).toBe("/do-seed.webp");
  });

  it("nome sem arte segue sem avatar (o DiceBear decide adiante)", () => {
    const p = perfil("Agente Inventado");
    expect(withSeedPresentation(p, undefined)).toBe(p);
  });
});
