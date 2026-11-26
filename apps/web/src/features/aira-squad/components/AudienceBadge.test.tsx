import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AudienceBadge } from "./AudienceBadge";

const { setAudience, role } = vi.hoisted(() => ({
  setAudience: vi.fn(),
  role: { mjv: true, admin: true },
}));

vi.mock("@/providers/AuthProvider", () => ({
  useIsMJV: () => role.mjv,
  useIsMjvAdmin: () => role.admin,
}));
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({
    tenants: [
      { id: "claro", name: "Claro" },
      { id: "itau", name: "Itaú" },
    ],
  }),
}));
vi.mock("../lib/use-squad-audience", () => ({
  useSquadAudience: () => ({
    audienceOf: (slug: string) =>
      slug === "so-claro" ? { tenantIds: ["claro"], allClients: false } : undefined,
    setAudience,
    loading: false,
  }),
}));

describe("AudienceBadge", () => {
  beforeEach(() => {
    setAudience.mockReset();
    role.mjv = true;
    role.admin = true;
  });

  it("fora da MJV não renderiza", () => {
    role.mjv = false;
    const { container } = render(<AudienceBadge slug="so-claro" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("conta clientes, ou os nomeia com `names`", () => {
    const { unmount } = render(<AudienceBadge slug="so-claro" />);
    expect(screen.getByText("1 cliente")).toBeInTheDocument();
    unmount();
    render(<AudienceBadge slug="so-claro" names />);
    expect(screen.getByText("Claro")).toBeInTheDocument();
  });

  it("sem linha é Interno; sem slug é Geral e não abre menu", () => {
    const { unmount } = render(<AudienceBadge slug="novo" />);
    expect(screen.getByText("Interno")).toBeInTheDocument();
    unmount();
    render(<AudienceBadge slug={null} />);
    expect(screen.getByText("Geral")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /associar a clientes/i })).toBeNull();
  });

  it("mjv-member vê o selo mas não edita", () => {
    role.admin = false;
    render(<AudienceBadge slug="so-claro" />);
    expect(screen.getByText("1 cliente")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /associar a clientes/i })).toBeNull();
  });

  it("mjv-admin marca um cliente e grava a lista inteira", async () => {
    render(<AudienceBadge slug="so-claro" />);
    await userEvent.click(screen.getByRole("button", { name: /associar a clientes/i }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Itaú" }));
    expect(setAudience).toHaveBeenCalledWith("so-claro", {
      tenantIds: ["claro", "itau"],
      allClients: false,
    });
  });

  it("`variant=\"button\"` é só o gatilho, e some de quem não edita", () => {
    const { unmount } = render(<AudienceBadge slug="so-claro" variant="button" />);
    expect(screen.getByRole("button", { name: /associar a clientes/i })).toBeInTheDocument();
    expect(screen.queryByText("1 cliente")).toBeNull();
    unmount();
    role.admin = false;
    const { container } = render(<AudienceBadge slug="so-claro" variant="button" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("marcar Geral zera o recorte, e a lista fica guardada", async () => {
    render(<AudienceBadge slug="so-claro" />);
    await userEvent.click(screen.getByRole("button", { name: /associar a clientes/i }));
    await userEvent.click(
      await screen.findByRole("menuitemcheckbox", { name: "Todos os clientes" }),
    );
    expect(setAudience).toHaveBeenCalledWith("so-claro", { tenantIds: ["claro"], allClients: true });
  });
});
