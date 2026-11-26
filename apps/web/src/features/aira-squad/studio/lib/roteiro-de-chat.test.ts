/**
 * Os helpers do roteiro de chat (29/10), sobre a fixture real: o comitê de crise, com
 * três fases, é o caso do wireframe, como em `plan-summary.test.ts`.
 */

import { describe, expect, it } from "vitest";
import { loadStudioCorpus } from "./studio-fixture";
import {
  fasesDoRoteiro,
  fraseDeValidacao,
  linhaEmBranco,
  linhasPendentes,
  linhasPropostas,
  linhasValidadas,
  pedidoDoRoteiro,
  placarDoEnsaio,
  precisaDeProposta,
} from "./roteiro-de-chat";
import type { ChatScriptLine, StudioRecipe } from "./studio-types";

const corpus = loadStudioCorpus();
const crise = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const squadDaCrise = corpus.squads.find((s) => s.recipeSlug === crise.slug)!;

const linha = (over: Partial<ChatScriptLine>): ChatScriptLine => ({
  id: "x",
  momento: "entrega",
  fase: null,
  mensagem: "m",
  esperado: "e",
  validada: false,
  ...over,
});

describe("roteiro-de-chat", () => {
  it("as fases saem por ordinal, com o slug que a linha do gate cita", () => {
    const fases = fasesDoRoteiro(crise);
    const porOrdinal = [...crise.phases].sort((a, b) => a.ordinal - b.ordinal);
    expect(fases.map((f) => f.slug)).toEqual(porOrdinal.map((p) => p.phaseId));
    expect(fases.map((f) => f.nome)).toEqual(porOrdinal.map((p) => p.spec.name));
  });

  it("a fase que para para validar é a com HITL ou com gate declarado", () => {
    const recipe: StudioRecipe = {
      ...crise,
      phases: crise.phases.map((p, i) => ({
        ...p,
        spec: { ...p.spec, hitl: i === 0, gate: i === 1 ? "framing" : null },
      })),
    };
    expect(fasesDoRoteiro(recipe).map((f) => f.validacaoHumana)).toEqual([true, true, false]);
  });

  it("o pedido à Flint leva o squad, as fases e os rótulos das abas", () => {
    const pedido = pedidoDoRoteiro(
      {
        ...squadDaCrise,
        deliverableTabs: [
          { value: "leitura", label: "Leitura", modulos: [] },
          { value: "mapa", label: "Mapa", modulos: [] },
        ],
      },
      crise,
    );
    expect(pedido.nome).toBe(squadDaCrise.name);
    expect(pedido.fases).toHaveLength(crise.phases.length);
    expect(pedido.fases[0]).toEqual({
      slug: fasesDoRoteiro(crise)[0].slug,
      nome: fasesDoRoteiro(crise)[0].nome,
      tarefa: fasesDoRoteiro(crise)[0].tarefa,
      validacao_humana: fasesDoRoteiro(crise)[0].validacaoHumana,
    });
    expect(pedido.abas).toEqual(["Leitura", "Mapa"]);
  });

  it("a proposta chega à espera, com id, e a fase só no gate", () => {
    const linhas = linhasPropostas([
      { momento: "gate", fase: "leitura", mensagem: "m1", esperado: "e1" },
      { momento: "entrega", fase: "leitura", mensagem: "m2", esperado: "e2" },
    ]);
    expect(linhas.map((l) => l.validada)).toEqual([false, false]);
    expect(linhas.map((l) => l.fase)).toEqual(["leitura", null]);
    expect(new Set(linhas.map((l) => l.id)).size).toBe(2);
  });

  it("a linha do autor nasce validada e vazia", () => {
    expect(linhaEmBranco()).toMatchObject({ momento: "entrega", fase: null, mensagem: "", esperado: "", validada: true });
  });

  it("o resumo conta só o que falta validar, no singular e no plural", () => {
    expect(fraseDeValidacao({ chatScript: [] })).toBe("");
    expect(fraseDeValidacao({ chatScript: [linha({ validada: true })] })).toBe("");
    expect(fraseDeValidacao({ chatScript: [linha({})] })).toBe("1 mensagem a validar");
    expect(fraseDeValidacao({ chatScript: [linha({}), linha({ id: "y" })] })).toBe("2 mensagens a validar");
    expect(linhasPendentes({ chatScript: [linha({}), linha({ id: "y", validada: true })] })).toBe(1);
  });

  it("só as linhas validadas e completas vão ao PUT e ao ensaio, com fase só no gate", () => {
    expect(
      linhasValidadas({
        chatScript: [
          linha({ id: "a", momento: "gate", fase: "f1", mensagem: " m ", validada: true }),
          linha({ id: "b", momento: "entrega", fase: "f1", validada: true }),
          linha({ id: "c", validada: false }),
          linha({ id: "d", mensagem: " ", validada: true }),
        ],
      }),
    ).toEqual([
      { momento: "gate", fase: "f1", mensagem: "m", esperado: "e" },
      { momento: "entrega", mensagem: "m", esperado: "e" },
    ]);
  });

  it("o placar do ensaio conta o que atende, no singular e no plural", () => {
    const r = (atende: boolean) => ({ momento: "entrega" as const, fase: null, mensagem: "m", resposta: "r", atende, motivo: "" });
    expect(placarDoEnsaio([r(true)])).toBe("1 de 1 mensagem atende");
    expect(placarDoEnsaio([r(true), r(false), r(true)])).toBe("2 de 3 mensagens atendem");
  });

  it("a Flint propõe só com fases e sem roteiro", () => {
    expect(precisaDeProposta({ chatScript: [] }, crise)).toBe(true);
    expect(precisaDeProposta({ chatScript: [linha({})] }, crise)).toBe(false);
    expect(precisaDeProposta({ chatScript: [] }, { ...crise, phases: [] })).toBe(false);
  });
});
