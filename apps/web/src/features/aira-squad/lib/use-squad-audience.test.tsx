import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useSquadAudienceState } from "./use-squad-audience";

const { fetchMock, apiFetchMock, toastError, role } = vi.hoisted(() => ({
  fetchMock: vi.fn(),
  apiFetchMock: vi.fn(),
  toastError: vi.fn(),
  role: { mjv: true },
}));

vi.mock("@/hooks/use-fetch", () => ({ default: fetchMock }));
vi.mock("@/lib/api", () => ({ apiFetch: apiFetchMock }));
vi.mock("sonner", () => ({ toast: { error: toastError } }));
vi.mock("@/providers/AuthProvider", () => ({
  useIsMJV: () => role.mjv,
  useAuth: () => ({ accessToken: "token-de-teste" }),
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: null }),
}));

const MAPA = { geral: { tenantIds: [], allClients: true } };

describe("useSquadAudienceState", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    apiFetchMock.mockReset();
    toastError.mockReset();
    role.mjv = true;
    fetchMock.mockReturnValue({ data: MAPA, loading: false, error: null });
  });

  it("MJV busca o mapa e responde por slug; sem linha é undefined", () => {
    const { result } = renderHook(() => useSquadAudienceState());
    expect(fetchMock.mock.calls[0][0]).toBe("/squad/catalog/audience");
    expect(result.current.audienceOf("geral")).toEqual(MAPA.geral);
    expect(result.current.audienceOf("novo")).toBeUndefined();
  });

  it("quem não é MJV não busca (url null)", () => {
    role.mjv = false;
    renderHook(() => useSquadAudienceState());
    expect(fetchMock.mock.calls[0][0]).toBeNull();
  });

  it("gravar faz PUT com o corpo e refaz a leitura", async () => {
    apiFetchMock.mockResolvedValue({ tenantIds: ["claro"], allClients: false });
    const { result } = renderHook(() => useSquadAudienceState());
    const nonceAntes = fetchMock.mock.calls[0][2];
    await act(async () => {
      await result.current.setAudience("so-claro", { tenantIds: ["claro"], allClients: false });
    });
    const [path, init] = apiFetchMock.mock.calls[0];
    expect(path).toBe("/squad/catalog/squads/so-claro/audience");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({ tenantIds: ["claro"], allClients: false });
    expect(init.token).toBe("token-de-teste");
    const nonceDepois = fetchMock.mock.calls[fetchMock.mock.calls.length - 1][2];
    expect(nonceDepois).toBe((nonceAntes as number) + 1);
  });

  it("erro do PUT vira toast, sem derrubar o hook", async () => {
    apiFetchMock.mockRejectedValue(new Error("403"));
    const { result } = renderHook(() => useSquadAudienceState());
    await act(async () => {
      await result.current.setAudience("geral", { tenantIds: [], allClients: true });
    });
    expect(toastError).toHaveBeenCalledWith("Não foi possível atualizar a associação", {
      description: "403",
    });
  });
});
