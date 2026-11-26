import { describe, it, expect } from "vitest";
import { camposDoResumo, resumoDaFase1 } from "../resumo-fase1";

describe("resumoDaFase1", () => {
  it("guarda os três campos da resposta da Fase 1, aparados", () => {
    expect(
      resumoDaFase1({ nome_grupo: " Varejo ", resumo_grupo: "r", resumo_contexto_produto: "c" }),
    ).toEqual({ nomeGrupo: "Varejo", resumoGrupo: "r", resumoContextoProduto: "c" });
  });

  it("campo vazio fica de fora; tudo vazio → undefined", () => {
    expect(resumoDaFase1({ nome_grupo: "", resumo_grupo: "r", resumo_contexto_produto: "  " })).toEqual({
      resumoGrupo: "r",
    });
    expect(resumoDaFase1({})).toBeUndefined();
  });
});

describe("camposDoResumo", () => {
  it("vira os campos snake_case do payload da geração", () => {
    expect(
      camposDoResumo({ nomeGrupo: "Varejo", resumoGrupo: "r", resumoContextoProduto: "c" }),
    ).toEqual({ nome_grupo: "Varejo", resumo_grupo: "r", resumo_contexto_produto: "c" });
  });

  it("sem resumo (review antigo) não acrescenta campo nenhum", () => {
    expect(camposDoResumo(undefined)).toEqual({});
    expect(camposDoResumo({ resumoGrupo: " " })).toEqual({});
  });
});
