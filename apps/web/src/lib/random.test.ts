import { describe, expect, it, vi } from "vitest";

import { randomToken, randomUnitFloat } from "./random";

/** Força `getRandomValues` a devolver um valor escolhido, para testar bordas. */
function stubRandomValues(fill: (view: Uint32Array | Uint8Array) => void) {
  return vi
    .spyOn(globalThis.crypto, "getRandomValues")
    .mockImplementation((array) => {
      fill(array as Uint32Array | Uint8Array);
      return array;
    });
}

describe("randomUnitFloat", () => {
  it("fica em [0, 1) ao longo de muitos sorteios reais", () => {
    for (let i = 0; i < 1000; i++) {
      const value = randomUnitFloat();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  // A borda que justifica o divisor 2**32 em vez de 2**32 - 1. Com o divisor
  // errado este caso devolveria exatamente 1.0 e estouraria o índice de quem
  // faz `arr[Math.floor(f * arr.length)]` — que é o uso real em randomFrom.
  it("nunca chega a 1 quando o CSPRNG sorteia 0xFFFFFFFF", () => {
    stubRandomValues((view) => {
      view[0] = 0xffffffff;
    });
    expect(randomUnitFloat()).toBeLessThan(1);
  });

  it("devolve 0 quando o CSPRNG sorteia 0", () => {
    stubRandomValues((view) => {
      view[0] = 0;
    });
    expect(randomUnitFloat()).toBe(0);
  });

  it("indexa dentro do array mesmo no sorteio máximo", () => {
    const palette = ["a", "b", "c"];
    stubRandomValues((view) => {
      view[0] = 0xffffffff;
    });
    expect(palette[Math.floor(randomUnitFloat() * palette.length)]).toBe("c");
  });
});

describe("randomToken", () => {
  it.each([1, 4, 5, 7, 8, 9, 32])("devolve exatamente %i caracteres", (n) => {
    expect(randomToken(n)).toHaveLength(n);
  });

  it("usa só hexadecimal minúsculo", () => {
    expect(randomToken(64)).toMatch(/^[0-9a-f]+$/);
  });

  it("não repete em 1000 sorteios", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) seen.add(randomToken(16));
    expect(seen.size).toBe(1000);
  });
});
