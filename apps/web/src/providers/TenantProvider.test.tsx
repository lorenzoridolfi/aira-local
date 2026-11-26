import { renderHook, act } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { TenantProvider, useTenant, useTenantScope } from "./TenantProvider";

const STORAGE_KEY = "currentTenantId";

// `user` controlado por teste. O AuthProvider é mockado inteiro porque
// `useIsMjvAdmin` chama o `useAuth` interno do próprio módulo — sobrescrever só
// o export `useAuth` não alcançaria o derivado.
let mockUser: { appRole: string } | undefined;
// `isLoading` do AuthProvider: `true` enquanto o /auth/refresh do boot está em
// voo. O provider usa isso para NÃO confundir o boot com logout — sem a flag no
// mock, os testes de boot abaixo não distinguem os dois estados.
let mockIsLoading = false;
const refreshForTenantMock = vi.fn();

vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return {
    ...actual,
    useAuth: () => ({
      user: mockUser,
      isLoading: mockIsLoading,
      refreshForTenant: refreshForTenantMock,
    }),
    useIsMjvAdmin: () => mockUser?.appRole === "mjv-admin",
  };
});

// A camada de mock fica desligada em teste; aqui ela liga por caso.
const envMock = vi.hoisted(() => ({ useMocks: false }));
vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    get USE_MOCKS() {
      return envMock.useMocks;
    },
  };
});

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <TenantProvider>{children}</TenantProvider>
);

/** Renderiza o hook com um papel e (opcionalmente) um cliente já selecionado. */
function renderScope(appRole: string | undefined, tenantId?: string) {
  mockUser = appRole ? { appRole } : undefined;
  if (tenantId) window.sessionStorage.setItem(STORAGE_KEY, tenantId);
  return renderHook(() => useTenantScope(), { wrapper });
}

beforeEach(() => {
  mockUser = undefined;
  mockIsLoading = false;
  envMock.useMocks = false;
  refreshForTenantMock.mockReset();
  refreshForTenantMock.mockResolvedValue(undefined);
  window.sessionStorage.clear();
});

afterEach(() => {
  window.sessionStorage.clear();
});

describe("useTenantScope", () => {
  it("throws when used outside TenantProvider", () => {
    const { result } = renderHook(() => {
      try {
        return useTenantScope();
      } catch (e) {
        return e;
      }
    });
    expect(result.current).toBeInstanceOf(Error);
    expect((result.current as Error).message).toMatch(
      /useTenant must be used within a TenantProvider/,
    );
  });

  it("defers for mjv-admin without a selected customer", () => {
    const { result } = renderScope("mjv-admin");

    expect(result.current.deferred).toBe(true);
    expect(result.current.customerHeaders).toBeUndefined();
    expect(result.current.scopeKey).toBe("");
  });

  it("does not defer for mjv-admin with a selected customer", () => {
    const { result } = renderScope("mjv-admin", "cliente-1");

    expect(result.current.deferred).toBe(false);
    expect(result.current.customerHeaders).toEqual({ "x-customer-id": "cliente-1" });
    expect(result.current.scopeKey).toBe("cliente-1");
  });

  it("does not defer for mjv-member without a selected customer", () => {
    const { result } = renderScope("mjv-member");

    expect(result.current.deferred).toBe(false);
    expect(result.current.customerHeaders).toBeUndefined();
    expect(result.current.scopeKey).toBe("");
  });

  it("does not defer for customer-admin without a selected customer", () => {
    const { result } = renderScope("customer-admin");

    expect(result.current.deferred).toBe(false);
    expect(result.current.customerHeaders).toBeUndefined();
    expect(result.current.scopeKey).toBe("");
  });

  it("does not defer for customer-member without a selected customer", () => {
    const { result } = renderScope("customer-member");

    expect(result.current.deferred).toBe(false);
    expect(result.current.customerHeaders).toBeUndefined();
    expect(result.current.scopeKey).toBe("");
  });

  it("does not defer when there is no authenticated user", () => {
    const { result } = renderScope(undefined);

    expect(result.current.deferred).toBe(false);
    expect(result.current.customerHeaders).toBeUndefined();
    expect(result.current.scopeKey).toBe("");
  });

  // ⚠ `x-customer-id: ""` faria o serviço resolver o customer DEFAULT em vez de
  // nenhum (ver squad-engine.ts ~617): o header tem de estar AUSENTE.
  it("never emits an empty x-customer-id header", () => {
    const { result } = renderScope("mjv-admin");

    expect(result.current.customerHeaders).toBeUndefined();
    expect(result.current.customerHeaders?.["x-customer-id"]).toBeUndefined();
  });

  it("keeps the same object identity across re-renders", () => {
    const { result, rerender } = renderScope("mjv-admin", "cliente-1");
    const first = result.current;

    rerender();

    expect(result.current).toBe(first);
  });

  it("returns a new value when the selected customer changes", () => {
    mockUser = { appRole: "mjv-admin" };
    const { result } = renderHook(
      () => ({ scope: useTenantScope(), tenant: useTenant() }),
      { wrapper },
    );

    const before = result.current.scope;
    expect(before.deferred).toBe(true);

    act(() => result.current.tenant.setCurrentTenant("cliente-2"));

    expect(result.current.scope).not.toBe(before);
    expect(result.current.scope.deferred).toBe(false);
    expect(result.current.scope.customerHeaders).toEqual({ "x-customer-id": "cliente-2" });
    expect(result.current.scope.scopeKey).toBe("cliente-2");
  });
});

// Regressão: o cliente escolhido sobrevive ao boot.
//
// O ramo `if (!user)` do provider existe para o LOGOUT, mas `user === null` é
// também o estado normal do boot, enquanto o /auth/refresh está em voo. Como
// efeito de FILHO roda antes do efeito do PAI, limpar ali apagava o
// sessionStorage ANTES de o AuthProvider lê-lo para montar o `x-customer-id` do
// refresh — e a sessão voltava viva, porém sem cliente e com as flags na
// baseline (sidebar sem tools, home na órbita, pessoa ainda logada).
describe("TenantProvider — boot não é logout", () => {
  it("com a sessão ainda carregando, preserva o cliente do sessionStorage", () => {
    window.sessionStorage.setItem(STORAGE_KEY, "cliente-1");
    mockUser = undefined;
    mockIsLoading = true;

    const { result } = renderHook(() => useTenant(), { wrapper });

    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe("cliente-1");
    expect(result.current.currentTenantId).toBe("cliente-1");
  });

  it("quando o user chega depois do boot, o cliente continua lá", () => {
    window.sessionStorage.setItem(STORAGE_KEY, "cliente-1");
    mockUser = undefined;
    mockIsLoading = true;

    const { result, rerender } = renderHook(() => useTenant(), { wrapper });

    // /auth/refresh respondeu: user presente, loading liberado.
    mockUser = { appRole: "mjv-admin" };
    mockIsLoading = false;
    rerender();

    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe("cliente-1");
    expect(result.current.currentTenantId).toBe("cliente-1");
  });

  // O outro lado da moeda: logout de verdade (sessão resolvida, sem user) tem de
  // continuar limpando — senão o cliente de quem saiu sobrevive para o próximo.
  it("logout de verdade (sem user, sessão resolvida) limpa o cliente", () => {
    window.sessionStorage.setItem(STORAGE_KEY, "cliente-1");
    mockUser = { appRole: "mjv-admin" };
    mockIsLoading = false;

    const { result, rerender } = renderHook(() => useTenant(), { wrapper });
    expect(result.current.currentTenantId).toBe("cliente-1");

    mockUser = undefined;
    rerender();

    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBeNull();
    expect(result.current.currentTenantId).toBeNull();
  });
});

describe("TenantProvider · cliente inicial do mock", () => {
  const AUTOCOMPARA = "b7a4c1e2-5d3f-4a6b-9c8d-2e1f0a9b8c7d";

  it("com o mock ligado, o mjv-admin sem cliente entra em Autocompara", () => {
    envMock.useMocks = true;
    mockUser = { appRole: "mjv-admin" };

    const { result } = renderHook(() => useTenant(), { wrapper });

    expect(result.current.currentTenantId).toBe(AUTOCOMPARA);
    expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe(AUTOCOMPARA);
    expect(refreshForTenantMock).toHaveBeenCalledWith(AUTOCOMPARA);
  });

  it("voltar à Visão geral fica: o mock não repõe o cliente na mesma sessão", () => {
    envMock.useMocks = true;
    mockUser = { appRole: "mjv-admin" };
    const { result } = renderHook(() => useTenant(), { wrapper });

    act(() => result.current.setCurrentTenant(null));

    expect(result.current.currentTenantId).toBeNull();
  });

  it("o cliente já escolhido e os outros perfis ficam como estão", () => {
    envMock.useMocks = true;
    window.sessionStorage.setItem(STORAGE_KEY, "cliente-1");
    mockUser = { appRole: "mjv-admin" };
    expect(renderHook(() => useTenant(), { wrapper }).result.current.currentTenantId).toBe("cliente-1");

    window.sessionStorage.clear();
    mockUser = { appRole: "customer-admin" };
    expect(renderHook(() => useTenant(), { wrapper }).result.current.currentTenantId).toBeNull();
  });

  it("com o mock desligado nada muda: o mjv-admin segue sem cliente", () => {
    mockUser = { appRole: "mjv-admin" };
    expect(renderHook(() => useTenant(), { wrapper }).result.current.currentTenantId).toBeNull();
  });
});
