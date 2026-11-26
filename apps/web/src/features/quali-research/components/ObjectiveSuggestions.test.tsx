import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ObjectiveSuggestions } from "./ObjectiveSuggestions";
import { OBJECTIVE_SUGGESTIONS, objectivePrompt } from "../objective-suggestions";

const [PRIMEIRA] = OBJECTIVE_SUGGESTIONS;

function abrirAccordion() {
  fireEvent.click(screen.getByRole("button", { name: /Me sugira um objetivo/i }));
}

describe("ObjectiveSuggestions", () => {
  it("o accordion nasce fechado (só o gatilho aparece)", () => {
    render(<ObjectiveSuggestions onPick={vi.fn()} />);

    expect(screen.getByRole("button", { name: /Me sugira um objetivo/i })).toBeInTheDocument();
    for (const s of OBJECTIVE_SUGGESTIONS) {
      expect(screen.queryByText(s.title)).not.toBeInTheDocument();
    }
  });

  it("abrir revela um card por sugestão, sem chips de tema", () => {
    render(<ObjectiveSuggestions onPick={vi.fn()} />);

    abrirAccordion();

    for (const s of OBJECTIVE_SUGGESTIONS) {
      expect(screen.getByText(s.title)).toBeInTheDocument();
    }
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("cada card chama onPick com o SEU parágrafo integral", () => {
    // Percorre a lista inteira: com um único card não daria para separar
    // "mandou o texto do card clicado" de "mandou o texto do primeiro".
    for (const s of OBJECTIVE_SUGGESTIONS) {
      const onPick = vi.fn();
      const { unmount } = render(<ObjectiveSuggestions onPick={onPick} />);
      abrirAccordion();

      fireEvent.click(screen.getByText(s.title));

      expect(onPick).toHaveBeenCalledExactlyOnceWith(objectivePrompt(s));
      unmount();
    }
  });

  it("o card mostra o contexto e o fecho, e só o fecho vai em negrito", () => {
    render(<ObjectiveSuggestions onPick={vi.fn()} />);
    abrirAccordion();

    // O texto sai em dois nós (contexto + fecho em <strong>), então a asserção é
    // sobre o card inteiro, não sobre uma string solta.
    const card = screen.getByText(PRIMEIRA.title).closest("button");
    expect(card?.textContent).toContain(objectivePrompt(PRIMEIRA));

    const forte = screen.getByText(PRIMEIRA.question);
    expect(forte.tagName).toBe("STRONG");
  });
});
