import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ErrorState } from "@aira/ui/components/error-state";

describe("ErrorState", () => {
  it("renderiza título e descrição com role=alert", () => {
    render(<ErrorState title="Algo deu errado" description="Detalhe" />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Algo deu errado")).toBeInTheDocument();
    expect(screen.getByText("Detalhe")).toBeInTheDocument();
  });

  it("dispara a ação primária ao clicar", async () => {
    const onClick = vi.fn();
    render(<ErrorState action={{ label: "Tentar de novo", onClick }} />);
    await userEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(onClick).toHaveBeenCalledOnce();
  });
});
