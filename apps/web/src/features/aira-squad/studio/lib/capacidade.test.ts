import { describe, it, expect } from "vitest";
import { achadoDeCapacidade, producaoEstimada } from "./capacidade";
import type { StudioModulo } from "./modulos";
import type { StudioPhase } from "./studio-types";

/* A capacidade é o (min, max) da regra de cardinalidade do componente; a produção é
   `units` vezes participantes em fanout (um bloco por lente) e `units` em converge.
   Sem `units` numérico não se estima, e sem estimativa não há achado (P15: avisar
   não é inventar). */

function fase(units: number | object | null, participantes: string[], primitive = "parallel-inquiry"): StudioPhase {
  return {
    phaseId: "varredura",
    ordinal: 2,
    spec: { name: "Varredura de sinais", primitive, participants: participantes, units } as StudioPhase["spec"],
  };
}

const modulo = {
  slug: "mapa-de-impactos",
  nome: "Mapa de impactos",
  capacidade: { min: 5, max: 8 },
} as StudioModulo;

describe("producaoEstimada", () => {
  it("em fanout, units vezes participantes", () => {
    expect(producaoEstimada(fase(3, ["a", "b", "c"]), 4)).toBe(9);
  });

  it("sem participantes declarados, o elenco inteiro", () => {
    expect(producaoEstimada(fase(2, []), 4)).toBe(8);
  });

  it("em converge, só units: o orquestrador fecha sozinho", () => {
    expect(producaoEstimada(fase(6, ["a", "b"], "synthesis"), 4)).toBe(6);
  });

  it("na triagem, só units: ela é fanout e quem escreve é o orquestrador", () => {
    // Sem participantes, a conta de fanout multiplicava pelo ELENCO inteiro:
    // uma triagem de 3 unidades num squad de 5 estimava 15 itens.
    expect(producaoEstimada(fase(3, [], "frame-challenge"), 5)).toBe(3);
  });

  it("sem units numérico, não estima", () => {
    expect(producaoEstimada(fase(null, ["a"]), 4)).toBeNull();
    expect(producaoEstimada(fase({ a: 3 }, ["a"]), 4)).toBeNull();
  });
});

describe("achadoDeCapacidade", () => {
  it("acusa excesso com a fase, o número e o intervalo", () => {
    expect(achadoDeCapacidade(modulo, [fase(3, ["a", "b", "c"])], 4)).toBe(
      'A fase "Varredura de sinais" produz cerca de 9 itens e o componente Mapa de impactos comporta de 5 a 8. · Acrescente uma fase de seleção, ou mude a regra do componente',
    );
  });

  it("acusa falta quando fica aquém do piso", () => {
    expect(achadoDeCapacidade(modulo, [fase(1, ["a", "b"])], 4)).toBe(
      'A fase "Varredura de sinais" produz cerca de 2 itens e o componente Mapa de impactos pede pelo menos 5. · Peça mais unidades na fase, ou mude a regra do componente',
    );
  });

  it("dentro do intervalo, nada", () => {
    expect(achadoDeCapacidade(modulo, [fase(2, ["a", "b", "c"])], 4)).toBeNull();
  });

  it("sem capacidade ou sem estimativa, nada", () => {
    expect(achadoDeCapacidade({ ...modulo, capacidade: null }, [fase(3, ["a"])], 4)).toBeNull();
    expect(achadoDeCapacidade(modulo, [fase(null, ["a"])], 4)).toBeNull();
  });
});
