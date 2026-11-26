import { describe, expect, it } from "vitest";
import {
  CADEIA_VAZIA,
  aplicarElo,
  cadeiaDeTexto,
  ehDerivado,
  textoDaCadeia,
} from "./objective-chain";

/**
 * A fusão de 2026-09-03: os três elos são a entrada, `context_strategic` é o
 * que o motor lê, e a tradução entre as duas formas é o que este arquivo faz.
 *
 * O teste que importa é o ÚLTIMO: prosa que não saiu daqui não pode ser
 * substituída por digitação num elo. É a única forma de perder texto do autor.
 */
describe("alvo da sessão", () => {
  const cheia = {
    goal: "Crescer 20% em receita recorrente.",
    decision: "Entrar ou não em entrega expressa.",
    truth: "Saber qual segmento sustenta a operação.",
  };

  it("elo vazio não vira linha: o texto diz o que foi respondido", () => {
    expect(textoDaCadeia({ ...CADEIA_VAZIA, goal: "Crescer." })).toBe(
      "Objetivo maior: Crescer.",
    );
    expect(textoDaCadeia(CADEIA_VAZIA)).toBe("");
  });

  it("ida e volta preserva os três elos", () => {
    expect(cadeiaDeTexto(textoDaCadeia(cheia))).toEqual(cheia);
  });

  it("prosa do autor não é reconhecida como derivada", () => {
    expect(ehDerivado("Decide o comitê de investimento, na revisão do trimestre.")).toBe(
      false,
    );
    expect(cadeiaDeTexto("Decide o comitê.")).toBeNull();
    // Uma única linha de prosa no meio já basta: o texto é do autor.
    expect(ehDerivado(`Objetivo maior: Crescer.\nE o resto é conversa.`)).toBe(false);
  });

  it("texto vazio aceita a primeira escrita", () => {
    const r = aplicarElo({ contextStrategic: "" }, "goal", "Crescer.");
    expect(r.contextStrategic).toBe("Objetivo maior: Crescer.");
    expect(r.objectiveChain.goal).toBe("Crescer.");
  });

  it("só sobrescreve o que ele mesmo escreveu", () => {
    // Derivado: pode reescrever.
    const derivado = aplicarElo(
      { objectiveChain: cheia, contextStrategic: textoDaCadeia(cheia) },
      "goal",
      "Outro objetivo.",
    );
    expect(derivado.contextStrategic).toContain("Objetivo maior: Outro objetivo.");

    // Prosa do autor (de um manifesto antigo ou da aba Code): fica INTACTA, e o
    // elo digitado vive só no rascunho até alguém decidir o que fazer com ela.
    const prosa = "Decide o comitê de investimento, na revisão de orçamento.";
    const doAutor = aplicarElo({ contextStrategic: prosa }, "goal", "Crescer.");
    expect(doAutor.contextStrategic).toBe(prosa);
    expect(doAutor.objectiveChain.goal).toBe("Crescer.");
  });
});
