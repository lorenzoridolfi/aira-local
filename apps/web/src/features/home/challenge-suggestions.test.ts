import { describe, it, expect } from "vitest";
import { CHALLENGE_THEMES, challengePrompt } from "./challenge-suggestions";

describe("CHALLENGE_THEMES — desafios sugeridos do perfil demo-febraban", () => {
  it("cada tema tem exatamente 3 sugestões", () => {
    expect(CHALLENGE_THEMES.length).toBeGreaterThan(0);
    for (const theme of CHALLENGE_THEMES) {
      expect(theme.suggestions, `tema ${theme.id}`).toHaveLength(3);
    }
  });

  it("nenhum título, fato ou pergunta é vazio", () => {
    for (const theme of CHALLENGE_THEMES) {
      expect(theme.label.trim(), `label do tema ${theme.id}`).not.toBe("");
      for (const s of theme.suggestions) {
        expect(s.title.trim(), `título em ${theme.id}`).not.toBe("");
        expect(s.context.trim(), `fato de "${s.title}"`).not.toBe("");
        expect(s.question.trim(), `pergunta de "${s.title}"`).not.toBe("");
      }
    }
  });

  // O card destaca a pergunta em negrito (ChallengeSuggestions.tsx). O negrito
  // só significa alguma coisa se `question` for de fato a pergunta e `context`
  // de fato o cenário — senão o card enfatiza a frase errada.
  it("o pedaço em negrito é a pergunta, e só ela", () => {
    for (const s of CHALLENGE_THEMES.flatMap((t) => t.suggestions)) {
      expect(s.question, s.title).toMatch(/\?$/);
      expect(s.context, s.title).not.toMatch(/\?$/);
    }
  });

  // A triagem do backend decide o time pelo vocabulário da frase remontada, não
  // pelos pedaços. Se a divisão engolir um espaço ou uma palavra, o roteamento
  // muda sem ninguém notar — o card continua bonito e a sessão cai no time errado.
  it("challengePrompt remonta a frase inteira, com um espaço só", () => {
    for (const s of CHALLENGE_THEMES.flatMap((t) => t.suggestions)) {
      const frase = challengePrompt(s);
      expect(frase, s.title).toBe(`${s.context} ${s.question}`);
      expect(frase, s.title).not.toMatch(/\s{2,}/);
      expect(frase.length, s.title).toBe(s.context.length + s.question.length + 1);
    }
  });

  it("os ids dos temas são únicos", () => {
    const ids = CHALLENGE_THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
