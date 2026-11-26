import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SelectionToolbar } from "./SelectionToolbar";

describe("SelectionToolbar", () => {
  it("renders count label in a polite live region", () => {
    render(<SelectionToolbar count={3} countLabel="3 selecionados" />);
    const label = screen.getByText("3 selecionados");
    expect(label).toHaveAttribute("aria-live", "polite");
    expect(label).toHaveAttribute("aria-atomic", "true");
  });

  it("exposes a toolbar role with accessible name", () => {
    render(<SelectionToolbar count={2} countLabel="2 selecionados" />);
    expect(
      screen.getByRole("toolbar", { name: "Ações da seleção" }),
    ).toBeInTheDocument();
  });

  it("renders children in the action slot", () => {
    render(
      <SelectionToolbar count={2} countLabel="2 selecionados">
        <button type="button">Ação extra</button>
      </SelectionToolbar>,
    );
    expect(
      screen.getByRole("button", { name: "Ação extra" }),
    ).toBeInTheDocument();
  });
});
