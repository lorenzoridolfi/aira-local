import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { generateAvatar } from "@/lib/avatar";
import { AvatarGroup, formatShortDate } from "./persona-card-helpers";

/**
 * Espelho de `AVATAR_SEEDS` (privado ao módulo). A ordem é parte do contrato
 * fixado aqui: o avatar de fallback é determinístico por `id`.
 */
const SEEDS = [
  { seed: "ana", sexo: "Feminino", idade: 32 },
  { seed: "carlos", sexo: "Masculino", idade: 45 },
  { seed: "julia", sexo: "Feminino", idade: 27 },
  { seed: "marcos", sexo: "Masculino", idade: 55 },
  { seed: "beatriz", sexo: "Feminino", idade: 40 },
] as const;

/** Os 3 `src` esperados para um `id`, dado o offset que o componente deriva. */
function expectedSrcs(id: string, offset: number): string[] {
  return [0, 1, 2].map((i) => {
    const s = SEEDS[(offset + i) % SEEDS.length];
    return generateAvatar({ seed: `${s.seed}-${id}-${i}`, sexo: s.sexo, idade: s.idade });
  });
}

describe("formatShortDate", () => {
  it("formata uma data ISO válida em pt-BR (dia/mês/ano com 2 dígitos)", () => {
    expect(formatShortDate("2026-04-23T10:00:00.000Z")).toBe("23/04/26");
  });

  it("aceita um Date já construído", () => {
    expect(formatShortDate(new Date("2026-04-23T10:00:00.000Z"))).toBe("23/04/26");
  });

  it("devolve string vazia para ausente ou data inválida", () => {
    expect(formatShortDate(undefined)).toBe("");
    expect(formatShortDate("")).toBe("");
    expect(formatShortDate("não é data")).toBe("");
    expect(formatShortDate(new Date(Number.NaN))).toBe("");
  });
});

describe("AvatarGroup — fallback determinístico", () => {
  it("o offset do id ASCII seleciona as sementes (valor fixado: 1276)", () => {
    const id = "grupo-vibra-01";
    render(<AvatarGroup id={id} />);

    const srcs = screen.getAllByRole("presentation").map((img) => img.getAttribute("src"));
    expect(srcs).toEqual(expectedSrcs(id, 1276));
  });

  it("ids diferentes rendem conjuntos de avatares diferentes", () => {
    const { unmount } = render(<AvatarGroup id="aaa" />);
    const first = screen.getAllByRole("presentation").map((i) => i.getAttribute("src"));
    unmount();

    render(<AvatarGroup id="bbb" />);
    const second = screen.getAllByRole("presentation").map((i) => i.getAttribute("src"));
    expect(second).not.toEqual(first);
  });
});
