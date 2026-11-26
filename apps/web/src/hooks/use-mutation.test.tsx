import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useMutation } from "./use-mutation";

// Mock sonner — verificamos que toast.error/success são chamados com args certos.
const toastMock = {
  success: vi.fn(),
  error: vi.fn(),
};
vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastMock.success(...args),
    error: (...args: unknown[]) => toastMock.error(...args),
  },
}));

beforeEach(() => {
  toastMock.success.mockClear();
  toastMock.error.mockClear();
});

describe("useMutation", () => {
  it("reports success and calls onSuccess + toast.success", async () => {
    const mutationFn = vi.fn(async (n: number) => n * 2);
    const onSuccess = vi.fn();
    const { result } = renderHook(() =>
      useMutation<[number], number>({
        mutationFn,
        successMessage: (r) => `doubled=${r}`,
        onSuccess,
      }),
    );

    await act(async () => {
      await result.current.mutate(21);
    });

    expect(mutationFn).toHaveBeenCalledWith(21);
    expect(onSuccess).toHaveBeenCalledWith(42, 21);
    expect(toastMock.success).toHaveBeenCalledWith("doubled=42");
    expect(result.current.isPending).toBe(false);
    expect(result.current.error).toBe(null);
  });

  it("reports error and offers retry action in toast.error", async () => {
    const mutationFn = vi
      .fn()
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce("ok");
    const { result } = renderHook(() =>
      useMutation({ mutationFn, errorMessage: "Falhou." }),
    );

    await act(async () => {
      await result.current.mutate("arg");
    });

    expect(toastMock.error).toHaveBeenCalledTimes(1);
    const [msg, opts] = toastMock.error.mock.calls[0] as [
      string,
      { id: string; action: { onClick: () => void } },
    ];
    expect(msg).toBe("Falhou.");
    expect(opts.id).toMatch(/^mutation-/);
    expect(result.current.error).toBeInstanceOf(Error);

    // Dispara o retry da action — deve re-invocar mutationFn com mesmo arg.
    await act(async () => {
      opts.action.onClick();
      await waitFor(() => expect(mutationFn).toHaveBeenCalledTimes(2));
    });
    expect(mutationFn).toHaveBeenLastCalledWith("arg");
  });

  it("reuses same toast id across retries (substitui em vez de empilhar)", async () => {
    const mutationFn = vi.fn().mockRejectedValue(new Error("fail"));
    const { result } = renderHook(() => useMutation({ mutationFn }));

    await act(async () => {
      await result.current.mutate();
    });
    await act(async () => {
      await result.current.mutate();
    });

    const firstId = (toastMock.error.mock.calls[0][1] as { id: string }).id;
    const secondId = (toastMock.error.mock.calls[1][1] as { id: string }).id;
    expect(firstId).toBe(secondId);
  });

  it("reset clears error and pending", async () => {
    const mutationFn = vi.fn().mockRejectedValue(new Error("nope"));
    const { result } = renderHook(() => useMutation({ mutationFn }));

    await act(async () => {
      await result.current.mutate();
    });
    expect(result.current.error).toBeInstanceOf(Error);

    act(() => result.current.reset());
    expect(result.current.error).toBe(null);
    expect(result.current.isPending).toBe(false);
  });

  it("does not throw on setState after unmount", async () => {
    let resolveFn: ((v: string) => void) | undefined;
    const mutationFn = vi.fn(
      () => new Promise<string>((r) => (resolveFn = r)),
    );
    const { result, unmount } = renderHook(() =>
      useMutation({ mutationFn }),
    );

    // Dispara a mutation, desmonta, então resolve. Não deve crashar.
    const promise = act(async () => {
      const p = result.current.mutate();
      unmount();
      resolveFn?.("late");
      await p;
    });
    await expect(promise).resolves.toBeUndefined();
  });
});
