import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CorpoDeTexto } from "./CorpoDeTexto";

const TEXTO = "## Título\n\nUm parágrafo.";

describe("CorpoDeTexto", () => {
  it("visualizar mostra o markdown formatado, sem a área de código", () => {
    render(<CorpoDeTexto nome="a.md" texto={TEXTO} vista="visualizar" />);
    expect(screen.getByRole("heading", { name: "Título" })).toBeInTheDocument();
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("código mostra o texto cru, com o nome do arquivo", () => {
    render(<CorpoDeTexto nome="a.md" texto={TEXTO} vista="codigo" />);
    expect(screen.getByRole("group", { name: "Texto de a.md" })).toHaveTextContent("## Título");
    expect(screen.queryByRole("heading")).not.toBeInTheDocument();
  });

  it.each(["visualizar", "codigo"] as const)("texto só de espaços avisa, em %s", (vista) => {
    render(<CorpoDeTexto nome="a.md" texto={"  \n"} vista={vista} />);
    expect(screen.getByText("Nenhum texto foi extraído deste arquivo.")).toBeInTheDocument();
  });
});
