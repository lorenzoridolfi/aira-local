import { describe, it, expect } from "vitest";

import { buildPersonaCoreDataHtml } from "./export-research-pdf";
import type { PersonaProfile } from "@/features/users/types";

/** Índice do início do bloco "Dados firmográficos" no HTML, ou -1. */
function firmoBlockIndex(html: string): number {
  return html.indexOf("Dados firmográficos");
}

describe("buildPersonaCoreDataHtml — atributos customizados", () => {
  it("renderiza atributos demográficos customizados dentro do bloco demográfico", () => {
    const user = {
      atributosDemograficos: [{ nome: "Estado civil personalizado", valor: "Casado" }],
    } as unknown as PersonaProfile;

    const html = buildPersonaCoreDataHtml(user);

    expect(html).toContain("Estado civil personalizado");
    expect(html).toContain("Casado");

    // aparece dentro do bloco "Dados demográficos" (antes de qualquer firmográfico)
    const demoIdx = html.indexOf("Dados demográficos");
    const attrIdx = html.indexOf("Estado civil personalizado");
    expect(demoIdx).toBeGreaterThanOrEqual(0);
    expect(attrIdx).toBeGreaterThan(demoIdx);
  });

  it("renderiza bloco firmográfico a partir de atributos customizados mesmo sem b2b", () => {
    const user = {
      atributosFirmograficos: [{ nome: "Faturamento anual", valor: "R$ 10-50M" }],
    } as unknown as PersonaProfile;

    const html = buildPersonaCoreDataHtml(user);

    expect(firmoBlockIndex(html)).toBeGreaterThanOrEqual(0);
    expect(html).toContain("Faturamento anual");
  });

  it("não renderiza bloco firmográfico sem b2b nem atributos customizados", () => {
    const user = {
      idade: 30,
    } as unknown as PersonaProfile;

    const html = buildPersonaCoreDataHtml(user);

    expect(firmoBlockIndex(html)).toBe(-1);
  });
});
