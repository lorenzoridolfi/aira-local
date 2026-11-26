import { describe, it, expect, afterEach, vi } from "vitest";
import { setAuthRefreshHandler, requestSingleFlightRefresh } from "./auth-session";

afterEach(() => {
  setAuthRefreshHandler(null);
});

describe("auth-session", () => {
  it("sem handler registrado, resolve null imediatamente", async () => {
    const result = await requestSingleFlightRefresh();
    expect(result).toBeNull();
  });

  it("handler registrado resolve com sucesso repassa o valor", async () => {
    setAuthRefreshHandler(async () => "novo-token");
    const result = await requestSingleFlightRefresh();
    expect(result).toBe("novo-token");
  });

  it("handler registrado resolve com null (falha) repassa null", async () => {
    setAuthRefreshHandler(async () => null);
    const result = await requestSingleFlightRefresh();
    expect(result).toBeNull();
  });

  it("coalesce chamadas concorrentes numa única execução do handler e libera o lock depois", async () => {
    let resolveInner: (value: string | null) => void;
    const inner = new Promise<string | null>((resolve) => {
      resolveInner = resolve;
    });
    const fn = vi.fn(() => inner);
    setAuthRefreshHandler(fn);

    const p1 = requestSingleFlightRefresh();
    const p2 = requestSingleFlightRefresh();
    const p3 = requestSingleFlightRefresh();

    expect(fn).toHaveBeenCalledTimes(1);

    resolveInner!("token-coalescido");
    const results = await Promise.all([p1, p2, p3]);
    expect(results).toEqual(["token-coalescido", "token-coalescido", "token-coalescido"]);

    // lock liberado: nova chamada dispara nova execução do handler
    const inner2 = Promise.resolve("token-segundo");
    fn.mockReturnValueOnce(inner2);
    const result2 = await requestSingleFlightRefresh();
    expect(fn).toHaveBeenCalledTimes(2);
    expect(result2).toBe("token-segundo");
  });
});
