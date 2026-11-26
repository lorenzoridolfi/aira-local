import { describe, it, expect } from "vitest";
import { validatePassword } from "./password-strength";

describe("validatePassword", () => {
  it("string vazia falha em todos os critérios", () => {
    const r = validatePassword("");
    expect(r.valid).toBe(false);
    expect(r.strength).toBe("weak");
    expect(r.errors).toEqual(["too_short", "no_uppercase", "no_number"]);
  });

  it("só minúsculas com 8+ chars falha em maiúscula e número", () => {
    const r = validatePassword("abcdefgh");
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(["no_uppercase", "no_number"]);
  });

  it("falta apenas número", () => {
    const r = validatePassword("Abcdefgh");
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(["no_number"]);
  });

  it("falta apenas maiúscula", () => {
    const r = validatePassword("abcdefg1");
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(["no_uppercase"]);
  });

  it("curta com mistura completa ainda falha por tamanho", () => {
    const r = validatePassword("Ab1");
    expect(r.valid).toBe(false);
    expect(r.errors).toEqual(["too_short"]);
  });

  it("mínimo aceitável → medium", () => {
    const r = validatePassword("Abcdefg1");
    expect(r.valid).toBe(true);
    expect(r.strength).toBe("medium");
    expect(r.errors).toEqual([]);
  });

  it("12+ chars com mínimo → strong", () => {
    const r = validatePassword("Abcdefghijk12");
    expect(r.valid).toBe(true);
    expect(r.strength).toBe("strong");
    expect(r.errors).toEqual([]);
  });

  it("9 chars com símbolo → strong", () => {
    const r = validatePassword("Abcdefg1!");
    expect(r.valid).toBe(true);
    expect(r.strength).toBe("strong");
    expect(r.errors).toEqual([]);
  });
});
