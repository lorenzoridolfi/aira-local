import { describe, expect, it } from "vitest";
import type { EntrevistaResultado } from "@/features/users/types";
import type { QuestionnaireBlock } from "@/mocks";
import { ordenarRespostasPeloRoteiro } from "./ordem-do-roteiro";

const ROTEIRO: QuestionnaireBlock[] = [
  { id: "b1", label: "Hábitos", questions: ["Como você ouve rádio?", "Em que horário?"], scope: "g1" },
  { id: "b2", label: "Marca", questions: ["O que pensa da Mundo Livre?"], scope: "g1" },
];

const resposta = (bloco: string, pergunta: string) => ({ bloco, pergunta, resposta: `r: ${pergunta}` });

function resultado(respostas: EntrevistaResultado["personas"][number]["respostas"]): EntrevistaResultado {
  return {
    nome: "Pesquisa",
    stats: { personas: 1, blocos: 2, perguntas: 3, respostas: respostas.length },
    blocos: [],
    sintese: {},
    sintese_perguntas: [],
    personas: [{ persona_id: "p1", nome: "Bruna", info: { genero: "", idade: 0, ocupacao: "", cidade: "" }, respostas }],
  };
}

const perguntas = (data: EntrevistaResultado) => data.personas[0].respostas.map((r) => r.pergunta);

describe("ordenarRespostasPeloRoteiro", () => {
  it("põe as respostas na ordem das perguntas do roteiro, atravessando blocos", () => {
    const data = resultado([
      resposta("Marca", "O que pensa da Mundo Livre?"),
      resposta("Hábitos", "Em que horário?"),
      resposta("Hábitos", "Como você ouve rádio?"),
    ]);

    expect(perguntas(ordenarRespostasPeloRoteiro(data, ROTEIRO))).toEqual([
      "Como você ouve rádio?",
      "Em que horário?",
      "O que pensa da Mundo Livre?",
    ]);
  });

  it("casa pela pergunta quando o bloco voltou com outro texto, e ignora caixa e espaços", () => {
    const data = resultado([
      resposta("habitos de escuta", "em que   horário?"),
      resposta("Hábitos", "Como você ouve rádio?"),
    ]);

    expect(perguntas(ordenarRespostasPeloRoteiro(data, ROTEIRO))).toEqual([
      "Como você ouve rádio?",
      "em que   horário?",
    ]);
  });

  it("deixa o que não está no roteiro depois, na ordem em que chegou", () => {
    const data = resultado([
      resposta("Extra", "Pergunta solta B"),
      resposta("Marca", "O que pensa da Mundo Livre?"),
      resposta("Extra", "Pergunta solta A"),
      resposta("Hábitos", "Como você ouve rádio?"),
    ]);

    expect(perguntas(ordenarRespostasPeloRoteiro(data, ROTEIRO))).toEqual([
      "Como você ouve rádio?",
      "O que pensa da Mundo Livre?",
      "Pergunta solta B",
      "Pergunta solta A",
    ]);
  });

  it("sem roteiro devolve o resultado intacto", () => {
    const data = resultado([resposta("Marca", "O que pensa da Mundo Livre?")]);
    expect(ordenarRespostasPeloRoteiro(data, undefined)).toBe(data);
    expect(ordenarRespostasPeloRoteiro(data, [])).toBe(data);
  });
});
