import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { FullPageLoader } from "@aira/ui/components/full-page-loader";

describe("FullPageLoader", () => {
  it("expõe status acessível com o label informado", () => {
    render(<FullPageLoader label="Carregando sessão" />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText("Carregando sessão")).toBeInTheDocument();
  });

  it("usa label padrão quando não informado", () => {
    render(<FullPageLoader />);
    expect(screen.getByText("Carregando")).toBeInTheDocument();
  });
});
