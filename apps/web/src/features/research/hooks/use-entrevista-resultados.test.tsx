import { renderHook, waitFor, act } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ResultadosApi } from "../services/entrevistas-api";
import { useEntrevistaResultados } from "./use-entrevista-resultados";

let mockTenantId: string | null = null;
/** `true` = mjv-admin sem cliente escolhido (o `deferred` do `useTenantScope`). */
let mockDeferred = false;

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tkn" }) }));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: mockTenantId }),
  useTenantScope: () => ({
    deferred: mockDeferred,
    customerHeaders: mockTenantId ? { "x-customer-id": mockTenantId } : undefined,
    scopeKey: mockTenantId ?? "",
  }),
}));

const fetchResultadosMock = vi.fn();
vi.mock("../services/entrevistas-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../services/entrevistas-api")>();
  return { ...actual, fetchResultados: (...a: unknown[]) => fetchResultadosMock(...a) };
});

const API: ResultadosApi = {
  nome: "Pesquisa X",
  stats: { personas: 1, blocos: 1, perguntas: 1, respostas: 1 },
  blocos: ["Rotina"],
  sintese: { Rotina: "txt" },
  sintese_perguntas: [],
  personas: [{ persona_id: "p1", nome: "Ana", info: { genero: "Feminino", idade: 30, ocupacao: "x", cidade: "y" }, respostas: [] }],
};

afterEach(() => {
  vi.clearAllMocks();
  mockTenantId = null;
  mockDeferred = false;
});

describe("useEntrevistaResultados", () => {
  it("sem entrevistaId → inerte (data null, sem loading), não busca", () => {
    const { result } = renderHook(() => useEntrevistaResultados(undefined));
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
    expect(fetchResultadosMock).not.toHaveBeenCalled();
  });

  it("com entrevistaId → busca, mapeia e popula data", async () => {
    fetchResultadosMock.mockResolvedValue(API);
    const { result } = renderHook(() => useEntrevistaResultados("e1"));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(fetchResultadosMock).toHaveBeenCalledWith("e1", "tkn", null);
    expect(result.current.data?.nome).toBe("Pesquisa X");
    expect(result.current.data?.blocos[0]).toEqual({ titulo: "Rotina", subtitulo: "", texto: "txt", citacoes: [] });
    expect(result.current.error).toBeNull();
  });

  it("erro na busca → error setado, loading falso", async () => {
    fetchResultadosMock.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useEntrevistaResultados("e1"));

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
  });

  it("não dispara busca duplicada em StrictMode (fetchedKeyRef dedupe)", async () => {
    fetchResultadosMock.mockResolvedValue(API);
    const { result } = renderHook(() => useEntrevistaResultados("e1"), {
      wrapper: ({ children }) => React.createElement(React.StrictMode, null, children),
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchResultadosMock).toHaveBeenCalledTimes(1);
  });

  it("mjv-admin sem cliente (deferred) → não busca nem com entrevistaId", async () => {
    mockDeferred = true;
    fetchResultadosMock.mockResolvedValue(API);
    const { result } = renderHook(() => useEntrevistaResultados("e1"));

    await act(async () => {});
    expect(fetchResultadosMock).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("deferred → ao escolher o cliente, busca no escopo dele", async () => {
    mockDeferred = true;
    fetchResultadosMock.mockResolvedValue(API);
    const { result, rerender } = renderHook(() => useEntrevistaResultados("e1"));

    await act(async () => {});
    expect(fetchResultadosMock).not.toHaveBeenCalled();

    mockDeferred = false;
    mockTenantId = "tenant-42";
    rerender();

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchResultadosMock).toHaveBeenCalledWith("e1", "tkn", "tenant-42");
    expect(result.current.data?.nome).toBe("Pesquisa X");
  });

  it("refetch dispara nova busca", async () => {
    fetchResultadosMock.mockResolvedValue(API);
    const { result } = renderHook(() => useEntrevistaResultados("e1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(fetchResultadosMock).toHaveBeenCalledTimes(1);

    act(() => result.current.refetch());
    await waitFor(() => expect(fetchResultadosMock).toHaveBeenCalledTimes(2));
  });
});
