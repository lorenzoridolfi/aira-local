import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router";
import { AuthGuard } from "./AuthGuard";
import * as Auth from "./AuthProvider";

function renderGuard() {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/login" element={<div>tela de login</div>} />
        <Route element={<AuthGuard />}>
          <Route path="/" element={<div>conteúdo protegido</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const authValue = (over: Partial<ReturnType<typeof Auth.useAuth>>) =>
  ({
    user: null,
    isAuthenticated: false,
    isLoading: false,
    accessToken: null,
    login: vi.fn(),
    logout: vi.fn(),
    setTokens: vi.fn(),
    setMockUser: vi.fn(),
    ...over,
  }) as ReturnType<typeof Auth.useAuth>;

describe("AuthGuard — role inválida", () => {
  afterEach(() => vi.restoreAllMocks());

  it("autenticado com role conhecida → conteúdo", () => {
    vi.spyOn(Auth, "useAuth").mockReturnValue(
      authValue({
        isAuthenticated: true,
        user: { appRole: "customer-member" } as Auth.User,
      }),
    );
    renderGuard();
    expect(screen.getByText("conteúdo protegido")).toBeInTheDocument();
  });

  it("autenticado com appRole vazio → tela de sem acesso (não o conteúdo)", () => {
    vi.spyOn(Auth, "useAuth").mockReturnValue(
      authValue({
        isAuthenticated: true,
        user: { appRole: "" } as unknown as Auth.User,
      }),
    );
    renderGuard();
    expect(screen.queryByText("conteúdo protegido")).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});
