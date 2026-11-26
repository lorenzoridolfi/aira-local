import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useTokenCounter } from "./use-token-counter";

describe("useTokenCounter", () => {
  it("reports 'ok' when under warnAt ratio", () => {
    const { result } = renderHook(() =>
      useTokenCounter("a".repeat(100), { maxChars: 1000 }),
    );
    expect(result.current.chars).toBe(100);
    expect(result.current.state).toBe("ok");
    expect(result.current.ratio).toBeCloseTo(0.1);
  });

  it("transitions to 'warn' at or above warnAt", () => {
    const { result } = renderHook(() =>
      useTokenCounter("a".repeat(800), { maxChars: 1000, warnAt: 0.8 }),
    );
    expect(result.current.state).toBe("warn");
  });

  it("transitions to 'over' when ratio >= 1", () => {
    const { result } = renderHook(() =>
      useTokenCounter("a".repeat(1200), { maxChars: 1000 }),
    );
    expect(result.current.state).toBe("over");
  });

  it("approximates tokens as ceil(chars/4)", () => {
    const { result } = renderHook(() => useTokenCounter("a".repeat(17)));
    expect(result.current.approxTokens).toBe(5);
  });

  it("renders label with pt-BR locale", () => {
    const { result } = renderHook(() =>
      useTokenCounter("a".repeat(1500), { maxChars: 8000 }),
    );
    expect(result.current.label).toBe("1.500 / 8.000 caracteres");
  });

  it("defaults maxChars to 8000", () => {
    const { result } = renderHook(() => useTokenCounter(""));
    expect(result.current.maxChars).toBe(8000);
  });
});
