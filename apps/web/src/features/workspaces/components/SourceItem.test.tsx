import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { SourceItem } from "./SourceItem";

describe("SourceItem: falha de indexação", () => {
  it("mostra a razão da falha quando o api-app mandou uma", () => {
    render(
      <SourceItem
        id="doc-1"
        title="pesquisa.pptx"
        type="doc"
        indexingStatus="FAILED"
        indexError="Não conseguimos ler este arquivo."
      />,
    );

    expect(screen.getByText("Não conseguimos ler este arquivo.")).toBeInTheDocument();
    expect(screen.queryByText("Falhou")).not.toBeInTheDocument();
  });

  it("sem razão, segue dizendo que falhou", () => {
    render(<SourceItem id="doc-1" title="pesquisa.pptx" type="doc" indexingStatus="FAILED" />);

    expect(screen.getByText("Falhou")).toBeInTheDocument();
  });
});
