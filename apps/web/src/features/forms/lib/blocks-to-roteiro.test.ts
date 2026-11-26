import { describe, expect, it } from "vitest";
import type { QuestionnaireBlock } from "@/mocks";
import { blocksToRoteiro } from "./blocks-to-roteiro";

const blocks: QuestionnaireBlock[] = [
  { id: "b1", label: "Rotina", questions: ["P1", "P2"], scope: "grupo-a" },
  { id: "b2", label: "Consumo", questions: ["P3"], scope: "grupo-a" },
  { id: "b3", label: "Outro grupo", questions: ["X1"], scope: "grupo-b" },
];

describe("blocksToRoteiro", () => {
  it("filtra pelos blocos do scope e mapeia label→titulo_bloco, questions→perguntas", () => {
    const roteiro = blocksToRoteiro(blocks, "grupo-a");
    expect(roteiro).toEqual({
      blocos: [
        { titulo_bloco: "Rotina", perguntas: ["P1", "P2"] },
        { titulo_bloco: "Consumo", perguntas: ["P3"] },
      ],
    });
  });

  it("preserva a ordem dos blocos e das perguntas", () => {
    const roteiro = blocksToRoteiro(blocks, "grupo-a");
    expect(roteiro.blocos.map((b) => b.titulo_bloco)).toEqual(["Rotina", "Consumo"]);
    expect(roteiro.blocos[0].perguntas).toEqual(["P1", "P2"]);
  });

  it("retorna { blocos: [] } quando o grupo não tem blocos", () => {
    expect(blocksToRoteiro(blocks, "grupo-inexistente")).toEqual({ blocos: [] });
  });
});
