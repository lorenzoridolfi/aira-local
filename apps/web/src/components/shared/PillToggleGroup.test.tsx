import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PillToggleGroup } from "./PillToggleGroup";

const ITEMS = [
  { value: "a", label: "Inovação" },
  { value: "b", label: "Risco" },
  { value: "c", label: "Crédito", disabled: true },
];

describe("PillToggleGroup", () => {
  it('shape=pill renderiza role=tablist com aria-selected no item ativo', () => {
    render(
      <PillToggleGroup
        shape="pill"
        ariaLabel="Temas de desafio"
        items={ITEMS}
        value="b"
        onValueChange={vi.fn()}
      />,
    );

    expect(screen.getByRole("tablist", { name: "Temas de desafio" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Risco" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Inovação" })).toHaveAttribute("aria-selected", "false");
  });

  it("clicar num item chama onValueChange com o value", () => {
    const onValueChange = vi.fn();
    render(
      <PillToggleGroup shape="pill" items={ITEMS} value="a" onValueChange={onValueChange} />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Risco" }));

    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("item disabled não dispara onValueChange", () => {
    const onValueChange = vi.fn();
    render(
      <PillToggleGroup shape="pill" items={ITEMS} value="a" onValueChange={onValueChange} />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Crédito" }));

    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("shape=rounded (default) usa aria-pressed e exibe o count em badge", () => {
    const onValueChange = vi.fn();
    render(
      <PillToggleGroup
        items={[
          { value: "a", label: "Bloco 1", count: 3 },
          { value: "b", label: "Bloco 2" },
        ]}
        value="a"
        onValueChange={onValueChange}
      />,
    );

    expect(screen.getByRole("button", { name: /Bloco 1/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Bloco 2/ }));
    expect(onValueChange).toHaveBeenCalledExactlyOnceWith("b");
  });
});
