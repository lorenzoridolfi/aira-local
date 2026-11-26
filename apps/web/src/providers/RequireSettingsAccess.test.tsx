/**
 * RequireSettingsAccess — o COMPORTAMENTO DE ROTA da matriz de settings.
 *
 * A matriz célula a célula está em app-role.test.ts (`canAccessSettings`). Aqui
 * se afirma o que o guard faz com a resposta: permitido → Outlet; negado →
 * `logout()` uma vez, `/login` sem `state.from` e NENHUM render do filho (é o
 * filho que dispararia `GET /admin/*`).
 */

import { StrictMode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import * as Auth from "./AuthProvider";
import { RequireSettingsAccess } from "./RequireSettingsAccess";

const authValue = (over: Partial<ReturnType<typeof Auth.useAuth>>) =>
  ({
    user: null,
    isAuthenticated: true,
    isLoading: false,
    accessToken: null,
    login: vi.fn(),
    logout: vi.fn(),
    setTokens: vi.fn(),
    setMockUser: vi.fn(),
    ...over,
  }) as ReturnType<typeof Auth.useAuth>;

function mockRole(appRole: Auth.AppRole) {
  const logout = vi.fn();
  vi.spyOn(Auth, "useAuth").mockReturnValue(
    authValue({ user: { appRole } as Auth.User, logout }),
  );
  return logout;
}

// Tela de login que expõe o `state` recebido: o guard não pode preservar o
// destino (loop login → settings → logout).
function LoginProbe() {
  const location = useLocation();
  return <div data-testid="login">{JSON.stringify(location.state ?? null)}</div>;
}

// Controle de navegação interna, para simular o clique no aside.
let navigateRef: ReturnType<typeof useNavigate> | null = null;
function NavigateProbe() {
  navigateRef = useNavigate();
  return null;
}

const SETTINGS_PATHS = [
  "settings",
  "settings/dashboard",
  "settings/usage",
  "settings/plans",
  "settings/email-templates",
  "settings/email-templates/:section",
  "settings/email-templates/:section/:scenario",
  "settings/email-templates/:section/:scenario/:role",
  "settings/internals",
  "settings/tenant/:tenantId",
];

function renderAt(url: string, { strict = false } = {}) {
  const tree = (
    <MemoryRouter initialEntries={[url]}>
      <NavigateProbe />
      <Routes>
        <Route path="/login" element={<LoginProbe />} />
        <Route element={<RequireSettingsAccess />}>
          {SETTINGS_PATHS.map((p) => (
            <Route key={p} path={p} element={<div data-testid="settings" />} />
          ))}
        </Route>
      </Routes>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

function expectDenied(logout: ReturnType<typeof vi.fn>) {
  expect(screen.queryByTestId("settings")).not.toBeInTheDocument();
  expect(screen.getByTestId("login")).toHaveTextContent("null");
  expect(logout).toHaveBeenCalledTimes(1);
}

const SUBPATH_URLS = [
  "/settings/dashboard",
  "/settings/usage",
  "/settings/plans",
  "/settings/email-templates",
  "/settings/email-templates/notifications/boas-vindas/customer-admin",
  "/settings/internals",
  "/settings/tenant/t-1",
];

describe("RequireSettingsAccess", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    navigateRef = null;
  });

  describe("mjv-admin — todas as rotas renderizam", () => {
    it.each(["/settings", "/settings?tab=profile", "/settings?tab=perfil", ...SUBPATH_URLS])(
      "%s",
      (url) => {
        const logout = mockRole("mjv-admin");
        renderAt(url);
        expect(screen.getByTestId("settings")).toBeInTheDocument();
        expect(logout).not.toHaveBeenCalled();
      },
    );
  });

  describe.each(["customer-admin", "mjv-member"] as const)("%s", (role) => {
    it.each(["/settings?tab=profile", "/settings?tab=overview", "/settings/?tab=overview"])(
      "%s renderiza",
      (url) => {
        const logout = mockRole(role);
        renderAt(url);
        expect(screen.getByTestId("settings")).toBeInTheDocument();
        expect(logout).not.toHaveBeenCalled();
      },
    );

    it.each([
      "/settings",
      "/settings?tab=perfil",
      "/settings?tab=uso",
      "/settings?tab=members",
      ...SUBPATH_URLS,
    ])("%s desloga e vai para /login sem render do filho", (url) => {
      const logout = mockRole(role);
      renderAt(url);
      expectDenied(logout);
    });

    /* Critério de aceite 2: alternar Perfil ↔ Visão geral no aside não desloga. */
    it("alternar entre ?tab=profile e ?tab=overview não chama logout", () => {
      const logout = mockRole(role);
      renderAt("/settings?tab=profile");
      act(() => navigateRef!("/settings?tab=overview"));
      expect(screen.getByTestId("settings")).toBeInTheDocument();
      act(() => navigateRef!("/settings?tab=profile"));
      expect(screen.getByTestId("settings")).toBeInTheDocument();
      expect(logout).not.toHaveBeenCalled();
    });

    /* Remover o `?tab=` com a tela aberta é navegação para uma célula ⛔. */
    it("tirar o ?tab= com a tela aberta desloga", () => {
      const logout = mockRole(role);
      renderAt("/settings?tab=profile");
      act(() => navigateRef!("/settings"));
      expectDenied(logout);
    });
  });

  describe("customer-member — nada", () => {
    it.each(["/settings?tab=profile", "/settings?tab=overview", "/settings", ...SUBPATH_URLS])(
      "%s desloga",
      (url) => {
        const logout = mockRole("customer-member");
        renderAt(url);
        expectDenied(logout);
      },
    );
  });

  /* O StrictMode roda o efeito duas vezes no mesmo componente; a trava de ref
     segura o segundo POST /auth/logout. */
  it("sob StrictMode, logout é chamado uma vez só", () => {
    const logout = mockRole("customer-member");
    renderAt("/settings?tab=profile", { strict: true });
    expectDenied(logout);
  });
});
