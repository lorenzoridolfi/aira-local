import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ThemeToggle } from "./ThemeToggle";

const ctrl = vi.hoisted(() => ({
  isDarkMode: false,
  toggleTheme: vi.fn(),
}));

vi.mock("@/providers/ThemeProvider", () => ({
  useTheme: () => ({ isDarkMode: ctrl.isDarkMode, toggleTheme: ctrl.toggleTheme }),
}));

beforeEach(() => {
  ctrl.isDarkMode = false;
  ctrl.toggleTheme = vi.fn();
});

describe("ThemeToggle", () => {
  it("clicar chama toggleTheme", () => {
    render(<ThemeToggle />);

    fireEvent.click(screen.getByRole("button", { name: "Alternar tema" }));

    expect(ctrl.toggleTheme).toHaveBeenCalledOnce();
  });

  it("pressed reflete isDarkMode", () => {
    const { rerender } = render(<ThemeToggle />);
    expect(screen.getByRole("button", { name: "Alternar tema" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    ctrl.isDarkMode = true;
    rerender(<ThemeToggle />);

    expect(screen.getByRole("button", { name: "Alternar tema" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
