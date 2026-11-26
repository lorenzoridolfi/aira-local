import { renderHook, waitFor, act } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EntrevistaDTO } from "../services/entrevistas-api";
import { useEntrevistas } from "./use-entrevistas";

let mockToken: string | null = "tkn";
let mockTenantId: string | null = null;
/** `true` = mjv-admin sem cliente escolhido (o `deferred` do `useTenantScope`). */
let mockDeferred = false;

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: mockToken }),
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: mockTenantId }),
  useTenantScope: () => ({
    deferred: mockDeferred,
    customerHeaders: mockTenantId ? { "x-customer-id": mockTenantId } : undefined,
    scopeKey: mockTenantId ?? "",
  }),
}));

const fetchEntrevistasMock = vi.fn();
vi.mock("../services/entrevistas-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/entrevistas-api")>();
  return { ...actual, fetchEntrevistas: (...a: unknown[]) => fetchEntrevistasMock(...a) };
});

const ENTRY: EntrevistaDTO = {
  id: "e1",
  nome: "Pesquisa A",
  status: "concluida",
  criado_em: "2025-01-01T00:00:00Z",
  total_personas: 3,
  processadas: 3,
};

afterEach(() => {
  vi.clearAllMocks();
  mockToken = "tkn";
  mockTenantId = null;
  mockDeferred = false;
});

describe("useEntrevistas", () => {
  it("com token → busca, mapeia e retorna QualiCardData[]", async () => {
    fetchEntrevistasMock.mockResolvedValue([ENTRY]);
    const { result } = renderHook(() => useEntrevistas());

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchEntrevistasMock).toHaveBeenCalledWith("tkn", null);
    expect(result.current.error).toBeNull();
    expect(result.current.data).toEqual([
      { id: "e1", title: "Pesquisa A", generated_at: "2025-01-01T00:00:00Z", participants: 3, tags: [] },
    ]);
  });

  it("sem token → não busca", async () => {
    mockToken = null;
    fetchEntrevistasMock.mockResolvedValue([]);
    const { result } = renderHook(() => useEntrevistas());

    // Aguarda um tick para o effect rodar
    await act(async () => {});
    expect(fetchEntrevistasMock).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
  });

  it("erro na busca → error setado, loading false, data null", async () => {
    fetchEntrevistasMock.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useEntrevistas());

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error).toBe("Não foi possível carregar as pesquisas.");
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it("dedup: não dispara busca duplicada em StrictMode (fetchedKeyRef)", async () => {
    fetchEntrevistasMock.mockResolvedValue([]);
    const { result } = renderHook(() => useEntrevistas(), {
      wrapper: ({ children }) => React.createElement(React.StrictMode, null, children),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchEntrevistasMock).toHaveBeenCalledTimes(1);
  });

  it("refetch → dispara nova busca", async () => {
    fetchEntrevistasMock.mockResolvedValue([]);
    const { result } = renderHook(() => useEntrevistas());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchEntrevistasMock).toHaveBeenCalledTimes(1);

    act(() => result.current.refetch());
    await waitFor(() => expect(fetchEntrevistasMock).toHaveBeenCalledTimes(2));
  });

  it("mjv-admin sem cliente (deferred) → não busca e não fica em spinner", async () => {
    mockDeferred = true;
    fetchEntrevistasMock.mockResolvedValue([ENTRY]);
    const { result } = renderHook(() => useEntrevistas());

    await act(async () => {});
    expect(fetchEntrevistasMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("deferred → ao escolher o cliente, busca no escopo dele", async () => {
    mockDeferred = true;
    fetchEntrevistasMock.mockResolvedValue([ENTRY]);
    const { result, rerender } = renderHook(() => useEntrevistas());

    await act(async () => {});
    expect(fetchEntrevistasMock).not.toHaveBeenCalled();

    mockDeferred = false;
    mockTenantId = "tenant-42";
    rerender();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchEntrevistasMock).toHaveBeenCalledWith("tkn", "tenant-42");
    expect(result.current.data).toHaveLength(1);
  });

  it("tenant scoping: fetchEntrevistas recebe currentTenantId", async () => {
    mockTenantId = "tenant-42";
    fetchEntrevistasMock.mockResolvedValue([]);
    const { result } = renderHook(() => useEntrevistas());
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchEntrevistasMock).toHaveBeenCalledWith("tkn", "tenant-42");
  });
});
