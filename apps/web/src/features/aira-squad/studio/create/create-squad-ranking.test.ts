/**
 * A ordenação da tela de criar squad — o filtro que a primeira pergunta faz.
 *
 * O que se pina: pergunta vazia não afirma proximidade nenhuma; nome pesa mais
 * que descrição; acento e caixa não separam palavras iguais; e nada some da
 * lista, porque esconder o acervo de quem está começando é o oposto do que a
 * tela existe para fazer.
 */

import { describe, it, expect } from "vitest";

import { rankSquads, temAlgumPerto, type RankableSquad } from "./create-squad-ranking";

const ACERVO: RankableSquad[] = [
  {
    slug: "simulacao-de-impactos",
    name: "Simulação de Impactos",
    description: "Mapa de impactos por seis lentes complementares, com recomendação estratégica.",
  },
  {
    slug: "comite-de-crise",
    name: "Comitê de Crise: Comportamento do Consumidor",
    description: "Stress-test de um cenário de futuro pela lente do consumidor.",
  },
  {
    slug: "comite-de-oportunidades",
    name: "Comitê de Oportunidades",
    description: "Mapa de oportunidades com recomendação executiva e plano de ação.",
  },
];

const nomes = (rank: ReturnType<typeof rankSquads<RankableSquad>>) =>
  rank.map((r) => r.squad.name);

describe("rankSquads", () => {
  it("sem pergunta, devolve o acervo inteiro em ordem alfabética e sem afirmar proximidade", () => {
    const rank = rankSquads(ACERVO, "");
    expect(nomes(rank)).toEqual([
      "Comitê de Crise: Comportamento do Consumidor",
      "Comitê de Oportunidades",
      "Simulação de Impactos",
    ]);
    // Score zero em todos: a tela não pode dizer "3 squads perto disso" sem pergunta.
    expect(temAlgumPerto(rank)).toBe(false);
  });

  it("o nome pesa mais que a descrição", () => {
    // "oportunidades" está no NOME de um e na DESCRIÇÃO de nenhum outro;
    // "recomendação" está na descrição de dois. Quem casa no nome vence.
    const rank = rankSquads(ACERVO, "oportunidades com recomendação");
    expect(rank[0].squad.slug).toBe("comite-de-oportunidades");
    expect(rank[0].score).toBeGreaterThan(rank[1].score);
  });

  it("casa por descrição quando a pergunta descreve o trabalho, não o squad", () => {
    const rank = rankSquads(ACERVO, "quero entender o comportamento do consumidor num cenário de futuro");
    expect(rank[0].squad.slug).toBe("comite-de-crise");
    expect(temAlgumPerto(rank)).toBe(true);
  });

  it("acento e caixa não separam a mesma palavra", () => {
    const comAcento = rankSquads(ACERVO, "simulação");
    const semAcento = rankSquads(ACERVO, "SIMULACAO");
    expect(comAcento[0].squad.slug).toBe("simulacao-de-impactos");
    expect(nomes(semAcento)).toEqual(nomes(comAcento));
    expect(semAcento[0].score).toBe(comAcento[0].score);
  });

  it("palavras de ligação sozinhas não pontuam nada", () => {
    const rank = rankSquads(ACERVO, "de que com para uma");
    expect(temAlgumPerto(rank)).toBe(false);
    // E a lista continua inteira, em ordem alfabética.
    expect(nomes(rank)).toEqual(nomes(rankSquads(ACERVO, "")));
  });

  it("nada some: mesmo sem nenhuma palavra em comum, o acervo inteiro volta", () => {
    const rank = rankSquads(ACERVO, "motor de recomendação de vídeo curto");
    expect(rank).toHaveLength(ACERVO.length);
  });

  it("sem nenhum casamento, a tela sabe que não achou nada", () => {
    // É o estado que promove "montar do zero" de última opção para única.
    expect(temAlgumPerto(rankSquads(ACERVO, "comprar ou construir infraestrutura"))).toBe(false);
  });

  it("não muda a lista que recebeu", () => {
    const antes = ACERVO.map((s) => s.slug);
    rankSquads(ACERVO, "comitê");
    expect(ACERVO.map((s) => s.slug)).toEqual(antes);
  });
});
