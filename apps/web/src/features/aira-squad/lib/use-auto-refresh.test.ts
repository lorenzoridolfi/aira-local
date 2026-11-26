import { renderHook, act } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useAutoRefresh } from "./use-auto-refresh";

/* Atualização automática do histórico de sessões: a cada 10 s enquanto a página está
   aberta e a aba do navegador visível (quick 042), com a contagem do botão (quick 043).
   Ao zerar, fica "Atualizando" por no mínimo 1,5 s e depois volta à contagem (quick 044),
   então um ciclo completo dura 10 s + 1,5 s. */

const INTERVALO = 10_000;
const ATUALIZANDO = 1_500;
const CICLO = INTERVALO + ATUALIZANDO;

let visibilidade: DocumentVisibilityState = "visible";

function mudarVisibilidade(v: DocumentVisibilityState) {
  visibilidade = v;
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useAutoRefresh", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    visibilidade = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibilidade);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("chama o tique ao zerar a contagem, e o próximo um ciclo depois", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }));

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO - 1));
    expect(tick).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(tick).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(CICLO - 1));
    expect(tick).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("desligado (enabled=false) não chama nada", async () => {
    const tick = vi.fn();
    renderHook(() => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: false }));

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO * 3));
    expect(tick).not.toHaveBeenCalled();
  });

  it("para ao sair da página (desmontar)", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    const { unmount } = renderHook(() =>
      useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
    );
    unmount();

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO * 3));
    expect(tick).not.toHaveBeenCalled();
  });

  it("pausa com a aba oculta e atualiza na hora ao voltar", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }));

    act(() => mudarVisibilidade("hidden"));
    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO * 3));
    expect(tick).not.toHaveBeenCalled();

    await act(async () => mudarVisibilidade("visible"));
    expect(tick).toHaveBeenCalledTimes(1);
    // A volta também passa pelo "Atualizando"; o próximo tique vem um ciclo depois.
    await act(async () => vi.advanceTimersByTimeAsync(CICLO));
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("aberto com a aba oculta não chama até ela ficar visível", async () => {
    visibilidade = "hidden";
    const tick = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }));

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO * 2));
    expect(tick).not.toHaveBeenCalled();
  });

  it("não sobrepõe: com a leitura pendente não há outro tique", async () => {
    let responder: () => void = () => {};
    const tick = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          responder = resolve;
        }),
    );
    renderHook(() => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }));

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO));
    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO * 3));
    expect(tick).toHaveBeenCalledTimes(1);

    await act(async () => responder());
    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO));
    expect(tick).toHaveBeenCalledTimes(2);
  });

  it("expõe a contagem regressiva em segundos", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
    );

    expect(result.current.secondsLeft).toBe(10);
    await act(async () => vi.advanceTimersByTimeAsync(1_000));
    expect(result.current.secondsLeft).toBe(9);
    await act(async () => vi.advanceTimersByTimeAsync(8_000));
    expect(result.current.secondsLeft).toBe(1);
  });

  /* Quick 044: ao zerar, "Atualizando" (ícone girando, botão desativado) por 1,5 s,
     sem contagem; depois volta a "Atualizar (10)". */
  it("ao zerar fica atualizando por 1,5 s e depois recomeça a contagem", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
    );
    expect(result.current.refreshing).toBe(false);

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO));
    expect(result.current.refreshing).toBe(true);
    expect(result.current.secondsLeft).toBeNull();

    await act(async () => vi.advanceTimersByTimeAsync(ATUALIZANDO - 1));
    expect(result.current.refreshing).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current.refreshing).toBe(false);
    expect(result.current.secondsLeft).toBe(10);
  });

  it("leitura mais lenta que 1,5 s segue atualizando até responder", async () => {
    let responder: () => void = () => {};
    const tick = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          responder = resolve;
        }),
    );
    const { result } = renderHook(() =>
      useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
    );

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO + ATUALIZANDO * 2));
    expect(result.current.refreshing).toBe(true);

    await act(async () => responder());
    expect(result.current.refreshing).toBe(false);
    expect(result.current.secondsLeft).toBe(10);
  });

  it("falha do tique também termina o atualizando", async () => {
    const tick = vi.fn().mockRejectedValue(new Error("rede"));
    const { result } = renderHook(() =>
      useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
    );

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO + ATUALIZANDO));
    expect(result.current.refreshing).toBe(false);
    expect(result.current.secondsLeft).toBe(10);
  });

  it("sem contagem (null) quando desligado ou com a aba oculta", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ enabled }) => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled }),
      { initialProps: { enabled: false } },
    );
    expect(result.current.secondsLeft).toBeNull();

    rerender({ enabled: true });
    expect(result.current.secondsLeft).toBe(10);

    act(() => mudarVisibilidade("hidden"));
    expect(result.current.secondsLeft).toBeNull();
  });

  it("reset (clique manual) volta a contagem ao início", async () => {
    const tick = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() =>
      useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
    );

    await act(async () => vi.advanceTimersByTimeAsync(6_000));
    expect(result.current.secondsLeft).toBe(4);
    act(() => result.current.reset());
    expect(result.current.secondsLeft).toBe(10);
    // O tique automático passa a contar do reset: nada aos 4 s que faltavam antes.
    await act(async () => vi.advanceTimersByTimeAsync(4_000));
    expect(tick).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(6_000));
    expect(tick).toHaveBeenCalledTimes(1);
  });

  it("usa sempre o tique mais recente sem rearmar o relógio", async () => {
    const primeiro = vi.fn().mockResolvedValue(undefined);
    const segundo = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(
      ({ tick }) => useAutoRefresh(tick, { intervalMs: INTERVALO, enabled: true }),
      { initialProps: { tick: primeiro } },
    );

    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO / 2));
    rerender({ tick: segundo });
    await act(async () => vi.advanceTimersByTimeAsync(INTERVALO / 2));

    expect(primeiro).not.toHaveBeenCalled();
    expect(segundo).toHaveBeenCalledTimes(1);
  });
});
