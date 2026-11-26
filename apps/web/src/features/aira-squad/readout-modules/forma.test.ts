/**
 * A forma do entregável que veio na sessão (`meta.forma`, 26/10) vira o layout que
 * o `ReadoutComposto` desenha: o que é do squad (cabeçalho, abas, módulos) vem dela;
 * o que é só de tela (`rotulos`, `grupos`, `className`) vem do layout do front da mesma
 * forma, quando ele existe. Módulo que o front não conhece fica de fora sem quebrar.
 */

import { describe, expect, it } from "vitest";

import type { DeliverableData, FormaDoEntregavel } from "../lib/squad-engine";
import { layoutDaForma, layoutDoEntregavel } from "./forma";
import { LAYOUTS } from "./layouts";

const FORMA: FormaDoEntregavel = {
  template: "library/visual-artifacts/readout-ideation-workshop.html",
  cabecalho: "cabecalho-da-ideacao",
  abas: [
    { valor: "leitura", rotulo: "Leitura própria", modulos: ["recomendacao-da-ideacao"] },
    { valor: "ideias", rotulo: "O mural", modulos: [["ranking-de-ideias", "matriz-de-decisao"]] },
  ],
  origem: "squad",
};

describe("layoutDaForma", () => {
  it("converte as abas da forma para o layout da tela", () => {
    const layout = layoutDaForma(FORMA)!;

    expect(layout.cabecalho).toBe("cabecalho-da-ideacao");
    expect(layout.abas).toEqual([
      { value: "leitura", label: "Leitura própria", modulos: ["recomendacao-da-ideacao"] },
      { value: "ideias", label: "O mural", modulos: [["ranking-de-ideias", "matriz-de-decisao"]] },
    ]);
  });

  it("herda do layout do front só o que é de tela: rótulos, e className e grupos por aba", () => {
    const forma: FormaDoEntregavel = {
      cabecalho: "cabecalho-do-diagnostico",
      abas: [{ valor: "proposta", rotulo: "Proposta própria", modulos: ["veredito-do-comite"] }],
    };
    const layout = layoutDaForma(forma, LAYOUTS.diagnostico)!;
    expect(layout.rotulos).toEqual(LAYOUTS.diagnostico.rotulos);

    const mural = layoutDaForma(FORMA, LAYOUTS.ideation)!;
    expect(mural.abas[1].className).toBe(LAYOUTS.ideation.abas[1].className);
    expect(mural.abas[0].className).toBeUndefined();
  });

  it("descarta módulo que o front não conhece e aba que ficou vazia, sem lançar", () => {
    const forma: FormaDoEntregavel = {
      cabecalho: "cabecalho-da-ideacao",
      abas: [
        { valor: "leitura", rotulo: "Leitura", modulos: ["modulo-que-nao-existe", "recomendacao-da-ideacao"] },
        { valor: "vazia", rotulo: "Vazia", modulos: [["modulo-que-nao-existe"]] },
      ],
    };

    const layout = layoutDaForma(forma)!;

    expect(layout.abas).toEqual([{ value: "leitura", label: "Leitura", modulos: ["recomendacao-da-ideacao"] }]);
  });

  it("sem cabeçalho que o front conheça não há layout", () => {
    expect(layoutDaForma({ cabecalho: "cabecalho-que-nao-existe", abas: FORMA.abas })).toBeNull();
  });
});

describe("layoutDoEntregavel", () => {
  const ideacao = { titulo: "T", sintese: {}, decisao: {}, plano: {} };

  it("a forma vence a receita e a chave do JSON", () => {
    const data = { meta: { squad: "S", question: "Q", recipe: "ideation-workshop", forma: FORMA }, ...ideacao };

    const layout = layoutDoEntregavel(data as unknown as DeliverableData)!;

    expect(layout.abas.map((a) => a.label)).toEqual(["Leitura própria", "O mural"]);
  });

  it("sem forma, segue pela receita, como sempre", () => {
    const data = { meta: { squad: "S", question: "Q", recipe: "ideation-workshop" }, ...ideacao };

    expect(layoutDoEntregavel(data as unknown as DeliverableData)).toBe(LAYOUTS.ideation);
  });

  it("sem forma e sem forma reconhecida, não há layout", () => {
    expect(layoutDoEntregavel({ meta: { squad: "S", question: "Q" } } as unknown as DeliverableData)).toBeNull();
    expect(layoutDoEntregavel(null)).toBeNull();
  });
});
