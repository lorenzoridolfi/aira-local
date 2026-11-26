import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ReviewProvider,
  useReview,
  type ReviewState,
} from "./ReviewContext";

const resetTodosMock = vi.fn();
vi.mock("@/features/quali-research/services/setup-session", () => ({
  resetTodos: () => resetTodosMock(),
}));

beforeEach(() => {
  resetTodosMock.mockClear();
});

const baseReview: ReviewState = {
  descricao: "d",
  objetivos: "o",
  participantes: 0,
  groups: [{ id: "g1", label: "G1" }],
  phase: "interviews",
};

function wrapper(initialReview: ReviewState | null) {
  return ({ children }: { children: ReactNode }) => (
    <ReviewProvider initialReview={initialReview}>{children}</ReviewProvider>
  );
}

describe("ReviewContext.setEntrevistaId", () => {
  it("define entrevistaId preservando os demais campos do review", () => {
    const { result } = renderHook(() => useReview(), { wrapper: wrapper(baseReview) });

    act(() => result.current.setEntrevistaId("ent-123"));

    expect(result.current.review?.entrevistaId).toBe("ent-123");
    expect(result.current.review?.descricao).toBe("d");
    expect(result.current.review?.groups).toHaveLength(1);
  });

  it("é no-op quando não há review", () => {
    const { result } = renderHook(() => useReview(), { wrapper: wrapper(null) });

    act(() => result.current.setEntrevistaId("ent-123"));

    expect(result.current.review).toBeNull();
  });
});

describe("ReviewContext.resetReview", () => {
  it("descarta o review atual (volta a null)", () => {
    const { result } = renderHook(() => useReview(), { wrapper: wrapper(baseReview) });

    expect(result.current.review).not.toBeNull();

    act(() => result.current.resetReview());

    expect(result.current.review).toBeNull();
  });

  it("descarta os setups de todos os grupos (dispara o DELETE de cada id)", () => {
    const { result } = renderHook(() => useReview(), { wrapper: wrapper(baseReview) });

    act(() => result.current.resetReview());

    // Estes ids nunca viraram pesquisa: são setups abandonados, e a limpeza
    // deles é justamente o que `resetTodos` faz antes de esvaziar o mapa.
    expect(resetTodosMock).toHaveBeenCalledTimes(1);
  });

  it("é idempotente quando já não há review", () => {
    const { result } = renderHook(() => useReview(), { wrapper: wrapper(null) });

    act(() => result.current.resetReview());

    expect(result.current.review).toBeNull();
  });
});
