import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuestionnaireBlock } from "@/mocks";

vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "tkn" }) }));
// O real lança fora de um TenantProvider.
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ customerHeaders: { "x-customer-id": "cli" } }),
}));
const gravarNoRascunho = vi.fn();
vi.mock("@/features/quali-research/services/rascunho", () => ({
  gravarNoRascunho: (...a: unknown[]) => gravarNoRascunho(...a),
}));

import { AUTOSAVE_MS, useAutosaveQuestionario } from "./use-autosave-questionario";

function bloco(label: string, questions: string[], scope = "g1"): QuestionnaireBlock {
  return { id: `${scope}-${label}`, label, questions, scope };
}

beforeEach(() => {
  vi.useFakeTimers();
  gravarNoRascunho.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("useAutosaveQuestionario", () => {
  it("grava só a última edição, depois da pausa, e só os blocos completos do grupo", () => {
    const { result } = renderHook(() => useAutosaveQuestionario("g1", true));

    act(() => result.current.agendar([bloco("A", ["P1"])]));
    act(() => {
      result.current.agendar([
        bloco("A", ["P1", "P2"]),
        bloco("Vazio", [""]),
        bloco("De outro grupo", ["X"], "g2"),
      ]);
    });
    act(() => vi.advanceTimersByTime(AUTOSAVE_MS - 1));
    expect(gravarNoRascunho).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));

    expect(gravarNoRascunho).toHaveBeenCalledTimes(1);
    expect(gravarNoRascunho).toHaveBeenCalledWith(
      "g1",
      [{ titulo_bloco: "A", perguntas: ["P1", "P2"] }],
      "tkn",
      { "x-customer-id": "cli" },
    );
  });

  it("cancelar descarta a gravação pendente", () => {
    const { result } = renderHook(() => useAutosaveQuestionario("g1", true));

    act(() => result.current.agendar([bloco("A", ["P1"])]));
    act(() => result.current.cancelar());
    act(() => vi.advanceTimersByTime(AUTOSAVE_MS));

    expect(gravarNoRascunho).not.toHaveBeenCalled();
  });

  it("sair da tela com edição pendente grava na hora", () => {
    const { result, unmount } = renderHook(() => useAutosaveQuestionario("g1", true));

    act(() => result.current.agendar([bloco("A", ["P1"])]));
    unmount();

    expect(gravarNoRascunho).toHaveBeenCalledTimes(1);
  });

  it("inativo não grava", () => {
    const { result } = renderHook(() => useAutosaveQuestionario("g1", false));

    act(() => result.current.agendar([bloco("A", ["P1"])]));
    act(() => vi.advanceTimersByTime(AUTOSAVE_MS));

    expect(gravarNoRascunho).not.toHaveBeenCalled();
  });
});
