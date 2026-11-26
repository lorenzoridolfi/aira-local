import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TenantContextBanner } from "./TenantContextBanner";

describe("TenantContextBanner", () => {
  it("mostra o nome do cliente e dispara onExit", async () => {
    const onExit = vi.fn();
    render(<TenantContextBanner tenantName="Itaú" onExit={onExit} />);
    expect(screen.getByText("Itaú")).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Voltar à visão global" }),
    );
    expect(onExit).toHaveBeenCalledOnce();
  });
});
