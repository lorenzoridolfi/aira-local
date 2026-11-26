/**
 * UserMenu — o item "Configurações" (`/settings?tab=profile`) só aparece para
 * quem o `RequireSettingsAccess` deixa entrar ali (spec
 * `settings-somente-mjv-admin`, SET-05). Para o customer-member o link levaria
 * a logout, então ele some.
 *
 * O `canAccessSettings` é o REAL (não mockado): o que se prova é que o menu e o
 * guard concordam.
 */
import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

const ctrl = vi.hoisted(() => ({
  role: "customer-member" as string,
  avatarUrl: undefined as string | undefined,
}));

vi.mock("react-router", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ user: { appRole: ctrl.role, avatarUrl: ctrl.avatarUrl }, logout: vi.fn() }),
  useIsMjvAdmin: () => ctrl.role === "mjv-admin",
}));
vi.mock("@/providers/ThemeProvider", () => ({
  useTheme: () => ({ isDarkMode: false, toggleTheme: vi.fn() }),
}));
vi.mock("@/providers/LanguageProvider", () => ({
  useLanguage: () => ({ language: "pt-BR", setLanguage: vi.fn(), getLanguageLabel: (l: string) => l }),
}));
vi.mock("@/hooks/use-user-avatar", () => ({
  useUserAvatar: () => ({
    userName: "Ana",
    userEmail: "ana@x.com",
    userImg: ctrl.avatarUrl ?? "",
    avatarInitials: "AN",
  }),
}));
// O Avatar real (Radix) só monta o <img> depois do onload — que o jsdom não
// dispara. O que importa aqui é QUAL identidade é renderizada, não o Radix.
vi.mock("@aira/ui/components/avatar", () => ({
  Avatar: ({ children }: { children?: ReactNode }) => <span data-testid="avatar">{children}</span>,
  AvatarImage: ({ src }: { src: string }) => <img src={src} alt="" />,
  AvatarFallback: ({ children }: { children?: ReactNode }) => <span>{children}</span>,
}));
vi.mock("@aira/ui/components/mjv-logo", () => ({
  MjvLogo: () => <span data-testid="mjv-logo" />,
}));
// Menu sempre aberto: o que está sob teste é quais itens existem, não o Radix.
vi.mock("@aira/ui/components/dropdown-menu", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuItem: Pass,
    DropdownMenuSeparator: () => null,
    DropdownMenuTrigger: Pass,
    DropdownMenuSub: Pass,
    DropdownMenuSubTrigger: Pass,
    DropdownMenuSubContent: Pass,
    DropdownMenuPortal: Pass,
  };
});

import { UserMenu } from "./UserMenu";

describe("UserMenu — item Configurações", () => {
  beforeEach(() => {
    ctrl.role = "customer-member";
    ctrl.avatarUrl = undefined;
  });

  it.each(["mjv-admin", "customer-admin", "mjv-member"])("aparece para %s", (role) => {
    ctrl.role = role;
    render(<UserMenu />);
    expect(screen.getByText("Configurações")).toBeInTheDocument();
  });

  it("some para o customer-member (o destino o deslogaria)", () => {
    render(<UserMenu />);
    expect(screen.queryByText("Configurações")).not.toBeInTheDocument();
    // O resto do menu segue lá.
    expect(screen.getByText("Idioma")).toBeInTheDocument();
  });
});

describe("UserMenu — avatar do Google no sidebar", () => {
  const FOTO = "https://lh3.googleusercontent.com/a/foto";

  beforeEach(() => {
    ctrl.avatarUrl = undefined;
  });

  it.each(["mjv-admin", "mjv-member"])("%s com foto do Google vê a própria foto", (role) => {
    ctrl.role = role;
    ctrl.avatarUrl = FOTO;
    const { container } = render(<UserMenu />);

    expect(container.querySelector(`img[src="${FOTO}"]`)).not.toBeNull();
    expect(screen.queryByTestId("mjv-logo")).not.toBeInTheDocument();
  });

  it("mjv-admin com foto mostra o próprio nome e e-mail, não a marca MJV", () => {
    ctrl.role = "mjv-admin";
    ctrl.avatarUrl = FOTO;
    render(<UserMenu />);

    // Sidebar aberta: trigger completo (nome + e-mail), não o avatar compacto.
    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByText("ana@x.com")).toBeInTheDocument();
    expect(screen.queryByText("MJV innovation")).not.toBeInTheDocument();
  });

  it("mjv-admin sem foto continua com o logo da MJV", () => {
    ctrl.role = "mjv-admin";
    render(<UserMenu />);

    expect(screen.getAllByTestId("mjv-logo").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("avatar")).not.toBeInTheDocument();
  });
});
