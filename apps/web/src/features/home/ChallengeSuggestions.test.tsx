import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { ChallengeSuggestions } from "./ChallengeSuggestions";
import { CHALLENGE_THEMES, challengePrompt } from "./challenge-suggestions";

const [FIRST_THEME, SECOND_THEME] = CHALLENGE_THEMES;

function openAccordion() {
  fireEvent.click(screen.getByRole("button", { name: /Me sugira um desafio/i }));
}

describe("ChallengeSuggestions", () => {
  it("o accordion nasce fechado (só o gatilho aparece)", () => {
    render(<ChallengeSuggestions onPick={vi.fn()} />);

    expect(screen.getByRole("button", { name: /Me sugira um desafio/i })).toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "Temas de desafio" })).not.toBeInTheDocument();
    expect(screen.queryByText(FIRST_THEME.suggestions[0].title)).not.toBeInTheDocument();
  });

  it("abrir revela os chips de tema e os 3 cards do primeiro tema", () => {
    render(<ChallengeSuggestions onPick={vi.fn()} />);

    openAccordion();

    const tablist = screen.getByRole("tablist", { name: "Temas de desafio" });
    for (const theme of CHALLENGE_THEMES) {
      expect(within(tablist).getByRole("tab", { name: theme.label })).toBeInTheDocument();
    }
    for (const s of FIRST_THEME.suggestions) {
      expect(screen.getByText(s.title)).toBeInTheDocument();
    }
  });

  it("trocar de tema troca o trio de cards", () => {
    render(<ChallengeSuggestions onPick={vi.fn()} />);
    openAccordion();

    fireEvent.click(screen.getByRole("tab", { name: SECOND_THEME.label }));

    for (const s of SECOND_THEME.suggestions) {
      expect(screen.getByText(s.title)).toBeInTheDocument();
    }
    for (const s of FIRST_THEME.suggestions) {
      expect(screen.queryByText(s.title)).not.toBeInTheDocument();
    }
  });

  it("clicar num card chama onPick com o prompt do desafio", () => {
    const onPick = vi.fn();
    render(<ChallengeSuggestions onPick={onPick} />);
    openAccordion();

    const target = FIRST_THEME.suggestions[1];
    fireEvent.click(screen.getByText(target.title));

    expect(onPick).toHaveBeenCalledExactlyOnceWith(challengePrompt(target));
  });

  it("o card mostra o fato e a pergunta, e só a pergunta vai em negrito", () => {
    render(<ChallengeSuggestions onPick={vi.fn()} />);
    openAccordion();

    const s = FIRST_THEME.suggestions[0];
    // O texto sai em dois nós (fato + pergunta em <strong>), então a asserção é
    // sobre o card inteiro, não sobre uma string solta.
    const card = screen.getByText(s.title).closest("button");
    expect(card?.textContent).toContain(challengePrompt(s));

    const forte = screen.getByText(s.question);
    expect(forte.tagName).toBe("STRONG");
    expect(forte.textContent).toBe(s.question);
  });
});
