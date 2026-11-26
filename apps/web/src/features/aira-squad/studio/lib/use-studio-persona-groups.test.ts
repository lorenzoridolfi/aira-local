import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiFetch } from "@/lib/api";

import { GRUPOS_DE_PARTICIPANTES } from "./participants-api";
import { useStudioPersonaGroups } from "./use-studio-persona-groups";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token" }),
}));

let escopo: { deferred: boolean; customerHeaders?: Record<string, string>; scopeKey: string };

vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => escopo,
}));

const SEM_CLIENTE = { deferred: true, customerHeaders: undefined, scopeKey: "" };
const comCliente = (id: string) => ({
  deferred: false,
  customerHeaders: { "x-customer-id": id },
  scopeKey: id,
});

const apiFetchMock = vi.mocked(apiFetch);
const headersDa = (i: number) => apiFetchMock.mock.calls[i][1]?.headers;

beforeEach(() => {
  apiFetchMock.mockReset();
  apiFetchMock.mockResolvedValue({
    items: [
      { id: "g1", label: "Corretores", description: null, count: 12 },
      { id: "g2", label: "Segurados", description: "recentes", count: 3 },
    ],
  });
  escopo = comCliente("cli-a");
});

describe("useStudioPersonaGroups", () => {
  it("lê os grupos do escopo e os traduz para a barra", async () => {
    const { result } = renderHook(() => useStudioPersonaGroups());

    await waitFor(() => expect(result.current.grupos).toHaveLength(2));
    expect(String(apiFetchMock.mock.calls[0][0])).toBe(GRUPOS_DE_PARTICIPANTES);
    expect(headersDa(0)).toEqual({ "x-customer-id": "cli-a" });
    expect(result.current.grupos).toEqual([
      { id: "g1", label: "Corretores", description: "", sample_count: 12 },
      { id: "g2", label: "Segurados", description: "recentes", sample_count: 3 },
    ]);
  });

  it("sem cliente, pede SEM x-customer-id (o caso 'tudo')", async () => {
    escopo = SEM_CLIENTE;
    const { result } = renderHook(() => useStudioPersonaGroups());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(headersDa(0)).toBeUndefined();
  });

  it("trocar de cliente re-busca com o header novo", async () => {
    const { rerender } = renderHook(() => useStudioPersonaGroups());
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));

    escopo = comCliente("cli-b");
    rerender();
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(2));
    expect(headersDa(1)).toEqual({ "x-customer-id": "cli-b" });
  });

  it("expõe o erro, com a lista vazia", async () => {
    apiFetchMock.mockRejectedValueOnce(new Error("500"));
    const { result } = renderHook(() => useStudioPersonaGroups());

    await waitFor(() => expect(result.current.error).toBe("500"));
    expect(result.current.grupos).toEqual([]);
  });
});

describe("useStudioPersonaGroups — ativo", () => {
  it("desligado não lê; ligado depois, lê uma vez", async () => {
    const { rerender } = renderHook(({ ativo }) => useStudioPersonaGroups(undefined, ativo), {
      initialProps: { ativo: false },
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(apiFetchMock).not.toHaveBeenCalled();

    rerender({ ativo: true });
    await waitFor(() => expect(apiFetchMock).toHaveBeenCalledTimes(1));
  });
});
