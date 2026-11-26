import { beforeEach, describe, expect, it } from "vitest";

import { reiniciarComportamentosDoMock, resolverComportamentosNoMock } from "./comportamentos-mock";

const AUTO = "b7a4c1e2-5d3f-4a6b-9c8d-2e1f0a9b8c7d";
const base = (squad: string, tenant = AUTO) => `/squad/clients/${tenant}/squads/${squad}/comportamentos`;
const listar = (squad: string, tenant = AUTO) =>
  (
    resolverComportamentosNoMock(base(squad, tenant), "GET", undefined)?.data as {
      comportamentos: { faseId: string; agente: string; tarefa: string; busca: unknown }[];
    }
  ).comportamentos;

describe("comportamentos-mock", () => {
  beforeEach(() => reiniciarComportamentosDoMock());

  it("semeia a regra do CFO em cada fase em que ele participa nos squads de Autocompara", () => {
    expect(listar("bonus-e-vigencia-na-cotacao").map((c) => `${c.faseId}:${c.agente}`)).toEqual([
      "4:diretor-financeiro",
      "5:diretor-financeiro",
      "6:diretor-financeiro",
    ]);
    expect(listar("bonus-e-vigencia-na-cotacao", "outro-cliente")).toEqual([]);
  });

  it("grava por campo: a tarefa e a busca, cada uma sem mexer na outra, e a célula vazia some", () => {
    const celula = `${base("bonus-e-vigencia-na-cotacao")}/1/pesquisador-de-design`;
    const doPesquisador = () => listar("bonus-e-vigencia-na-cotacao").filter((c) => c.agente === "pesquisador-de-design");
    resolverComportamentosNoMock(celula, "PUT", { tarefa: "Fale da tela do corretor." });
    resolverComportamentosNoMock(celula, "PUT", { tarefa: "Fale da tela do gerente." });
    expect(doPesquisador()).toEqual([expect.objectContaining({ faseId: "1", tarefa: "Fale da tela do gerente.", busca: null })]);

    const busca = { pergunta: "preços", qualquerFonte: false, sites: ["bcb.gov.br"] };
    resolverComportamentosNoMock(celula, "PUT", { busca });
    expect(doPesquisador()).toEqual([expect.objectContaining({ tarefa: "Fale da tela do gerente.", busca })]);

    resolverComportamentosNoMock(celula, "PUT", { tarefa: "" });
    expect(doPesquisador()).toEqual([expect.objectContaining({ tarefa: "", busca })]);
    expect(resolverComportamentosNoMock(celula, "PUT", { busca: null })).toEqual({ data: null });
    expect(doPesquisador()).toEqual([]);
  });

  it("copiar leva o que cada cliente tinha no original, e nada quando não havia", () => {
    const copia = resolverComportamentosNoMock("/squad/comportamentos/copiar", "POST", {
      deSquad: "bonus-e-vigencia-na-cotacao",
      paraSquad: "bonus-e-vigencia-na-cotacao-copia",
    });
    expect(copia?.data).toEqual({ copiados: 3 });
    expect(listar("bonus-e-vigencia-na-cotacao-copia")).toHaveLength(3);

    const vazia = resolverComportamentosNoMock("/squad/comportamentos/copiar", "POST", {
      deSquad: "comite-de-crise-risco",
      paraSquad: "comite-de-crise-risco-copia",
    });
    expect(vazia?.data).toEqual({ copiados: 0 });
  });

  it("o que não é desta camada passa adiante", () => {
    expect(resolverComportamentosNoMock(`/squad/clients/${AUTO}/layer`, "GET", undefined)).toBeNull();
  });
});
