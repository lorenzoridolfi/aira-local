import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { ErrorBoundary } from "@aira/ui/components/error-boundary";

function Boom(): never {
  throw new Error("boom");
}

describe("ErrorBoundary", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("mostra o fallback quando um filho lança no render", () => {
    render(
      <ErrorBoundary>
        <Boom />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recarregar" })).toBeInTheDocument();
  });

  it("renderiza os filhos quando não há erro", () => {
    render(
      <ErrorBoundary>
        <span>conteúdo ok</span>
      </ErrorBoundary>,
    );
    expect(screen.getByText("conteúdo ok")).toBeInTheDocument();
  });
});
