import { describe, it, expect } from "vitest";
import { OBJECTIVE_SUGGESTIONS, objectivePrompt } from "./objective-suggestions";

/**
 * O texto integral do objetivo é contrato com o roteiro do demo — ele vai
 * literal para o campo Objetivo e de lá para a geração do questionário. Por
 * isso a asserção é contra a STRING, e não contra `objectivePrompt()`: montar a
 * expectativa com a própria função sob teste passaria mesmo se o texto mudasse.
 */
const TEXTO_CREDITO =
  "Testar a proposta de valor de uma oferta de crédito personalizada, gerada " +
  "automaticamente a partir dos dados que o cliente já compartilha via Open " +
  "Finance. O objetivo é entender se o cliente perceberia valor real em receber " +
  "uma condição de crédito sob medida logo após autorizar o compartilhamento de " +
  "dados e mapear as principais objeções antes de decidir migrar ou portar o " +
  "crédito.";

const TEXTO_SEGURO =
  "Testar a proposta de valor de um seguro oferecido no exato momento de uma " +
  "transação bancária (por exemplo, ao contratar um empréstimo ou fazer uma " +
  "compra maior), sem precisar buscar isso separadamente. O objetivo é entender " +
  "a percepção de utilidade e confiança nessa oferta contextual, e medir a " +
  "intenção de contratação comparada à forma como o cliente contrata seguro " +
  "hoje.";

/** Título → parágrafo esperado. Casar por TÍTULO, e não por índice, é o que faz
    o teste sobreviver a uma reordenação da lista sem deixar de acusar troca de
    texto. */
const TEXTOS = new Map([
  ["Oferta de crédito personalizada", TEXTO_CREDITO],
  ["Seguro contextual", TEXTO_SEGURO],
]);

describe("objective-suggestions", () => {
  it("objectivePrompt remonta o parágrafo integral de cada sugestão", () => {
    expect(OBJECTIVE_SUGGESTIONS.map((s) => s.title).sort()).toEqual(
      [...TEXTOS.keys()].sort(),
    );
    for (const s of OBJECTIVE_SUGGESTIONS) {
      expect(objectivePrompt(s)).toBe(TEXTOS.get(s.title));
    }
  });

  it("a quebra em contexto/fecho não perde nem duplica vocabulário", () => {
    for (const s of OBJECTIVE_SUGGESTIONS) {
      const integral = TEXTOS.get(s.title)!;
      expect(s.context.trim()).toBe(s.context);
      expect(s.question.trim()).toBe(s.question);
      expect(integral.startsWith(s.context)).toBe(true);
      expect(integral.endsWith(s.question)).toBe(true);
    }
  });

  it("os títulos são únicos (são a key da lista e o alvo dos testes de UI)", () => {
    const titulos = OBJECTIVE_SUGGESTIONS.map((s) => s.title);
    expect(new Set(titulos).size).toBe(titulos.length);
  });

  it("todo item tem título, contexto e fecho preenchidos", () => {
    expect(OBJECTIVE_SUGGESTIONS.length).toBeGreaterThan(0);
    for (const s of OBJECTIVE_SUGGESTIONS) {
      expect(s.title.length).toBeGreaterThan(0);
      expect(s.context.length).toBeGreaterThan(0);
      expect(s.question.length).toBeGreaterThan(0);
    }
  });
});
