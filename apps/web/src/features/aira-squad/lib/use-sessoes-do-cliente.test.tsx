import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({
  list: vi.fn(),
  token: "tok" as string | null,
  deferred: false,
}));
vi.mock("@/lib/env", () => ({ CREW_ENGINE_ENABLED: true }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: h.token }) }));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: "tenant-de-teste" }),
  useTenantScope: () => ({ deferred: h.deferred }),
}));
vi.mock("./squad-engine", () => ({ listSquadSessions: (...a: unknown[]) => h.list(...a) }));

import { useSessoesDoCliente } from "./use-sessoes-do-cliente";

const SESSAO = { id: "s1", squad: "Squad", recipe: "r", challenge: "Desafio", status: "running", created: "" };

beforeEach(() => {
  vi.clearAllMocks();
  h.token = "tok";
  h.deferred = false;
  h.list.mockResolvedValue([SESSAO]);
});

describe("useSessoesDoCliente", () => {
  it("ativo, lê a lista do cliente com o token e o tenant", async () => {
    const { result } = renderHook(() => useSessoesDoCliente({ ativo: true }));

    expect(result.current).toEqual({ sessoes: [], pronta: false });
    await waitFor(() => expect(result.current.pronta).toBe(true));
    expect(result.current.sessoes).toEqual([SESSAO]);
    expect(h.list).toHaveBeenCalledWith("tok", "tenant-de-teste");
  });

  it("inativo, sem token ou sem cliente escolhido, não busca", () => {
    renderHook(() => useSessoesDoCliente({ ativo: false }));
    h.token = null;
    renderHook(() => useSessoesDoCliente({ ativo: true }));
    h.token = "tok";
    h.deferred = true;
    renderHook(() => useSessoesDoCliente({ ativo: true }));

    expect(h.list).not.toHaveBeenCalled();
  });

  it("falha de rede não vira erro: a leitura fica pronta e vazia", async () => {
    h.list.mockRejectedValue(new Error("offline"));
    const { result } = renderHook(() => useSessoesDoCliente({ ativo: true }));

    await waitFor(() => expect(result.current.pronta).toBe(true));
    expect(result.current.sessoes).toEqual([]);
  });

  it("resposta que não é lista (motor anterior, proxy) é lida como vazia", async () => {
    h.list.mockResolvedValue({ detail: "nada" });
    const { result } = renderHook(() => useSessoesDoCliente({ ativo: true }));

    await waitFor(() => expect(result.current.pronta).toBe(true));
    expect(result.current.sessoes).toEqual([]);
  });

  it("relê a cada intervalo enquanto ativo e para ao desligar", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = renderHook(({ ativo }) => useSessoesDoCliente({ ativo, intervalMs: 1_000 }), {
        initialProps: { ativo: true },
      });
      await vi.advanceTimersByTimeAsync(2_100);
      expect(h.list).toHaveBeenCalledTimes(3);

      rerender({ ativo: false });
      await vi.advanceTimersByTimeAsync(3_000);
      expect(h.list).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
