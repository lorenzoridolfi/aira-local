import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { cleanRefs, premissasDoTexto } from "../lib/readout";
import { PremissaChip } from "./PremissaChip";
import { ReadoutPrintContext } from "./readout-print-context";

/* ── o que vira chip ───────────────────────────────────────────────────────── */

describe("premissasDoTexto — a premissa sai do texto e vira chip", () => {
  it("colhe a premissa declarada na frase", () => {
    expect(
      premissasDoTexto("Receita cai 12% [premissa: pricing uniforme destrói economics]."),
    ).toEqual(["pricing uniforme destrói economics"]);
  });

  it("colhe VÁRIAS premissas do mesmo trecho, na ordem", () => {
    expect(
      premissasDoTexto("x [premissa: concentração na cauda] y [premissa: adesão estável] z"),
    ).toEqual(["concentração na cauda", "adesão estável"]);
  });

  it("não repete a mesma premissa declarada duas vezes", () => {
    expect(premissasDoTexto("a [premissa: p] e b [premissa: p]")).toEqual(["p"]);
  });

  it("ignora tags de fonte, texto sem tag e entrada não-string", () => {
    expect(premissasDoTexto("x [fonte: setor-financeiro/a.md]")).toEqual([]);
    expect(premissasDoTexto("texto sem tag nenhuma")).toEqual([]);
    expect(premissasDoTexto(undefined)).toEqual([]);
  });
});

describe("cleanRefs — os dois destinos da premissa", () => {
  it("default (papel/export): vira parêntese inline, que funciona sem clique", () => {
    expect(cleanRefs("Risco alto [premissa: adesão estável].")).toBe(
      "Risco alto (premissa: adesão estável).",
    );
  });

  it('modo "chip": a tag sai inteira do texto — a premissa mora no PremissaChip', () => {
    expect(cleanRefs("Risco alto [premissa: adesão estável].", "chip")).toBe("Risco alto.");
    // duas premissas coladas no meio da frase saem sem deixar espaço órfão
    expect(cleanRefs("visível [premissa: a] [premissa: b]. A resposta", "chip")).toBe(
      "visível. A resposta",
    );
  });
});

/* ── o chip ────────────────────────────────────────────────────────────────── */

describe("PremissaChip", () => {
  it("não renderiza nada quando o trecho não declara premissa", () => {
    const { container } = render(<PremissaChip premissas={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("é rótulo de categoria, não o texto da premissa — o conteúdo mora no popover", () => {
    render(<PremissaChip premissas={["pricing uniforme destrói economics"]} />);
    const chip = screen.getByRole("button");
    expect(chip).toHaveTextContent("Premissa");
    expect(chip).not.toHaveTextContent("pricing uniforme");
  });

  it("com mais de uma premissa mostra quantas sobram", () => {
    render(<PremissaChip premissas={["a", "b", "c"]} />);
    expect(screen.getByRole("button")).toHaveTextContent("+2");
  });

  it("ao clicar abre popover com o texto e o estatuto: assumido, sem fonte no acervo", () => {
    /* O contrato de honestidade: premissa NÃO é fonte. O popover entrega o
       texto integral e diz que não há documento por trás — é o que separa
       "declarar o que não se sabe" de "citar o que se leu". */
    render(<PremissaChip premissas={["concentração na cauda", "adesão estável"]} />);
    fireEvent.click(screen.getByRole("button"));

    expect(screen.getByText("Premissas assumidas")).toBeInTheDocument();
    expect(screen.getByText("concentração na cauda")).toBeInTheDocument();
    expect(screen.getByText("adesão estável")).toBeInTheDocument();
    expect(screen.getByText(/Não há fonte no acervo/)).toBeInTheDocument();
  });

  it("clicar no chip NÃO alcança o card que o hospeda", () => {
    // Mesmo hospedeiro do SourceChips (ExpandableCard com onClick no elemento
    // inteiro), mesma defesa: sem parar a propagação o card fecha e o popover
    // perde a âncora.
    const noCard = vi.fn();
    render(
      <div role="button" tabIndex={0} onClick={noCard} onKeyDown={noCard}>
        <PremissaChip premissas={["p"]} />
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Premissa deste trecho/ }));
    expect(noCard).not.toHaveBeenCalled();
  });

  it("no papel o chip não existe — a premissa impressa é o parêntese do cleanRefs", () => {
    const { container } = render(
      <ReadoutPrintContext.Provider value={true}>
        <PremissaChip premissas={["p"]} />
      </ReadoutPrintContext.Provider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
