import { describe, expect, it } from "vitest";
import { mapResultados, type ResultadosApi } from "./entrevistas-api";

const API: ResultadosApi = {
  nome: "Pesquisa X",
  stats: { personas: 2, blocos: 2, perguntas: 3, respostas: 5 },
  blocos: ["Rotina", "Consumo"],
  sintese: { Rotina: "síntese da rotina" }, // Consumo sem síntese ainda
  sintese_perguntas: [{ bloco: "Rotina", pergunta: "P1", sintese: "s1" }],
  personas: [
    {
      persona_id: "p1",
      nome: "Ana Souza",
      info: { genero: "Feminino", idade: 30, ocupacao: "Designer", cidade: "Curitiba" },
      atributos_comportamentais: [{ nome: "Frequência de Compra", valor: "Alta" }],
      atributos_demograficos: [{ nome: "Estado civil personalizado", valor: "Casado" }],
      atributos_firmograficos: [{ nome: "Faturamento anual", valor: "R$ 10-50M" }],
      respostas: [{ bloco: "Rotina", pergunta: "P1", resposta: "R1" }],
    },
    {
      persona_id: "p2",
      nome: "Bruno Lima",
      info: { genero: null, idade: null, ocupacao: null, cidade: null },
      respostas: [],
    },
  ],
};

describe("mapResultados", () => {
  it("deriva blocos SinteseBloco de blocos[str] + sintese (texto do bloco, citacoes vazias)", () => {
    const r = mapResultados(API);
    expect(r.blocos).toEqual([
      { titulo: "Rotina", subtitulo: "", texto: "síntese da rotina", citacoes: [] },
      { titulo: "Consumo", subtitulo: "", texto: "", citacoes: [] },
    ]);
  });

  it("não define sintese_geral (backend não fornece)", () => {
    expect(mapResultados(API).sintese_geral).toBeUndefined();
  });

  it("passa stats, nome e sintese_perguntas adiante", () => {
    const r = mapResultados(API);
    expect(r.nome).toBe("Pesquisa X");
    expect(r.stats).toEqual({ personas: 2, blocos: 2, perguntas: 3, respostas: 5 });
    expect(r.sintese_perguntas).toEqual([{ bloco: "Rotina", pergunta: "P1", sintese: "s1" }]);
  });

  it("mapeia personas e preenche info com defaults quando nulo", () => {
    const r = mapResultados(API);
    expect(r.personas[0].info).toEqual({
      genero: "Feminino", idade: 30, ocupacao: "Designer", cidade: "Curitiba",
      escolaridade: null, bairro: null, classe: null,
    });
    expect(r.personas[0].respostas).toEqual([{ bloco: "Rotina", pergunta: "P1", resposta: "R1" }]);
    expect(r.personas[1].info).toEqual({
      genero: "", idade: 0, ocupacao: "", cidade: "",
      escolaridade: null, bairro: null, classe: null,
    });
  });

  it("carrega atributos_comportamentais adiante (seção Dados comportamentais)", () => {
    const r = mapResultados(API);
    expect(r.personas[0].atributos_comportamentais).toEqual([
      { nome: "Frequência de Compra", valor: "Alta" },
    ]);
    // persona sem o campo → undefined (accordion não renderiza)
    expect(r.personas[1].atributos_comportamentais).toBeUndefined();
  });

  it("carrega atributos_demograficos/firmograficos custom adiante (seções da ficha)", () => {
    const r = mapResultados(API);
    expect(r.personas[0].atributos_demograficos).toEqual([
      { nome: "Estado civil personalizado", valor: "Casado" },
    ]);
    expect(r.personas[0].atributos_firmograficos).toEqual([
      { nome: "Faturamento anual", valor: "R$ 10-50M" },
    ]);
    // persona sem os campos → undefined
    expect(r.personas[1].atributos_demograficos).toBeUndefined();
    expect(r.personas[1].atributos_firmograficos).toBeUndefined();
  });
});
