import { describe, it, expect, afterEach } from "vitest";
import { mockDelayMs, mockErrorRate } from "./mock-config";

afterEach(() => {
  window.localStorage.clear();
});

describe("mock-config", () => {
  it("delay: default 200, lê de localStorage, clampa em >= 0", () => {
    expect(mockDelayMs()).toBe(200);
    window.localStorage.setItem("aira_mock_delay", "1500");
    expect(mockDelayMs()).toBe(1500);
    window.localStorage.setItem("aira_mock_delay", "-50");
    expect(mockDelayMs()).toBe(0);
  });

  it("errorRate: default 0, clampa em 0..1", () => {
    expect(mockErrorRate()).toBe(0);
    window.localStorage.setItem("aira_mock_error", "0.3");
    expect(mockErrorRate()).toBe(0.3);
    window.localStorage.setItem("aira_mock_error", "2");
    expect(mockErrorRate()).toBe(1);
  });

  it("valor inválido cai no default", () => {
    window.localStorage.setItem("aira_mock_delay", "abc");
    expect(mockDelayMs()).toBe(200);
  });
});
