import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { ApiError } from "@/lib/api";
import { SessaoEmEdicao, type SessionLock } from "./squad-engine";
import { RENOVA_A_CADA_MS, useTravaDaSessao } from "./trava-da-sessao";

const lockSquadSession = vi.fn();
const unlockSquadSession = vi.fn();

vi.mock("./squad-engine", async () => {
  const real = await vi.importActual<typeof import("./squad-engine")>("./squad-engine");
  return {
    ...real,
    lockSquadSession: (...args: unknown[]) => lockSquadSession(...args),
    unlockSquadSession: (...args: unknown[]) => unlockSquadSession(...args),
  };
});

const TRAVA: SessionLock = { owner_sub: "sub-da-ana", owner_name: "Ana", until: "2026-10-29T10:01:30" };

function monta(sessionId: string | null = "sid-1") {
  return renderHook(() =>
    useTravaDaSessao({ sessionId, nome: "Bruno", token: "tok", customerId: "cliente-a" }),
  );
}

const flush = () => act(async () => {});

describe("useTravaDaSessao", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    lockSquadSession.mockReset().mockResolvedValue(TRAVA);
    unlockSquadSession.mockReset().mockResolvedValue(undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("toma a trava ao abrir, com o nome de quem abre, e renova a cada 30 s", async () => {
    const { result } = monta();
    await flush();
    expect(result.current).toEqual({ status: "minha" });
    expect(lockSquadSession).toHaveBeenCalledWith("sid-1", "Bruno", "tok", "cliente-a");

    await act(async () => {
      vi.advanceTimersByTime(RENOVA_A_CADA_MS);
    });
    expect(lockSquadSession).toHaveBeenCalledTimes(2);
  });

  it("solta a trava ao sair", async () => {
    const { unmount } = monta();
    await flush();
    unmount();
    expect(unlockSquadSession).toHaveBeenCalledWith("sid-1", "tok", "cliente-a");
  });

  it("com outra pessoa na sessão fica bloqueada, com o nome dela, e não renova", async () => {
    lockSquadSession.mockRejectedValue(new SessaoEmEdicao(TRAVA));
    const { result } = monta();
    await flush();
    expect(result.current).toEqual({ status: "bloqueada", porNome: "Ana" });

    await act(async () => {
      vi.advanceTimersByTime(RENOVA_A_CADA_MS * 2);
    });
    expect(lockSquadSession).toHaveBeenCalledTimes(1);
  });

  it("motor sem a rota ou fora do ar não bloqueia ninguém", async () => {
    lockSquadSession.mockRejectedValue(new ApiError(404, "Not Found"));
    const { result } = monta();
    await flush();
    expect(result.current).toEqual({ status: "minha" });
  });

  it("sem sessão na URL não toma nada", async () => {
    const { result } = monta(null);
    await flush();
    expect(result.current).toEqual({ status: "sem-sessao" });
    expect(lockSquadSession).not.toHaveBeenCalled();
  });
});
