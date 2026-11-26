/**
 * Paridade de ESTRUTURA entre o entregável de antes e o de agora.
 *
 * O refactor dos quatro readouts em layouts sobre o registro de módulos
 * (`readout-modules/`) não pode mudar o que a pessoa vê: as mesmas abas, na
 * mesma ordem, com os mesmos títulos de seção e os mesmos blocos. Este teste
 * fotografa essa estrutura por forma — abas, headings em ordem, tabelas,
 * cabeçalhos de coluna e cards expansíveis — e compara com a fotografia
 * gravada em `__fixtures__/estrutura-<forma>.json`, tirada ANTES do refactor
 * (commit aec247c9, os quatro `*Readout.tsx` originais).
 *
 * Não é snapshot de pixel: é a lista do que existe e em que ordem. Mudar a
 * estrutura de propósito é regravar o JSON (`vitest -u`) no mesmo commit que
 * explica a mudança.
 *
 * Duas fotografias por forma: a de TELA (só a lista de abas e o cabeçalho —
 * cada painel monta sob demanda) e a de IMPRESSÃO, onde as abas viram
 * capítulos em sequência e todo card expansível abre: é onde a estrutura
 * inteira está no DOM de uma vez.
 */

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { DeliverableData } from "../lib/squad-engine";
import { DeliverableReadout } from "../components/DeliverableReadout";
import { ReadoutPrintContext } from "../components/readout-print-context";
import { FORMAS } from "./__fixtures__/formas";

interface Capitulo {
  aba: string;
  /** h1/h2/h3 do capítulo, na ordem do DOM (título de bloco, de card, de seção). */
  headings: string[];
  tabelas: number;
  colunas: string[][];
  cardsExpansiveis: number;
}

interface Estrutura {
  /** Título e todas as linhas de texto do cabeçalho (assinatura, lead, meta). */
  cabecalho: { titulo: string; linhas: string[] };
  abasNaTela: string[];
  capitulos: Capitulo[];
}

function textoLimpo(el: Element): string {
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
}

function capitulo(section: Element): Capitulo {
  const aba = textoLimpo(section.querySelector(":scope > h2")!);
  // Radix mantém o painel inativo no DOM, escondido e vazio: só o visível conta.
  const painel = section.querySelector("[role='tabpanel']:not([hidden])") ?? section;
  return {
    aba,
    headings: Array.from(painel.querySelectorAll("h1, h2, h3"), textoLimpo),
    tabelas: painel.querySelectorAll("table").length,
    colunas: Array.from(painel.querySelectorAll("table"), (t) =>
      Array.from(t.querySelectorAll("thead th"), textoLimpo),
    ),
    cardsExpansiveis: painel.querySelectorAll("[aria-expanded]").length,
  };
}

async function fotografar(data: DeliverableData): Promise<Estrutura> {
  // Tela: a lista de abas e o cabeçalho.
  const tela = render(<DeliverableReadout data={data} />);
  const abas = await screen.findAllByRole("tab", {}, { timeout: 15000 });
  const abasNaTela = abas.map(textoLimpo);
  const header = tela.container.querySelector("header")!;
  const titulo = textoLimpo(header.querySelector("h1")!);
  const linhas = Array.from(header.querySelectorAll("p"), textoLimpo);
  tela.unmount();

  // Impressão: todos os capítulos, todos os cards abertos.
  const print = render(
    <ReadoutPrintContext.Provider value={true}>
      <DeliverableReadout data={data} />
    </ReadoutPrintContext.Provider>,
  );
  await screen.findByText(titulo, {}, { timeout: 15000 });
  const capitulos = Array.from(
    print.container.querySelectorAll("section.readout-chapter"),
    capitulo,
  );
  print.unmount();

  return { cabecalho: { titulo, linhas }, abasNaTela, capitulos };
}

describe("paridade de estrutura do entregável, por forma", () => {
  for (const [forma, data] of Object.entries(FORMAS)) {
    it(`${forma}: as mesmas abas, títulos e blocos de antes`, async () => {
      const estrutura = await fotografar(data as DeliverableData);
      // Sanidade antes da comparação: a forma tem abas e capítulos.
      expect(estrutura.abasNaTela.length).toBeGreaterThan(0);
      expect(estrutura.capitulos.map((c) => c.aba)).toEqual(estrutura.abasNaTela);
      await expect(JSON.stringify(estrutura, null, 2) + "\n").toMatchFileSnapshot(
        `./__fixtures__/estrutura-${forma}.json`,
      );
    });
  }
});
