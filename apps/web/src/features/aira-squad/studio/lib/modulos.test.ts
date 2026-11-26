/**
 * A chain de herança dos módulos no Estúdio, sobre a fixture REAL
 * (`modulos-corpus.json` + `studio-corpus.json`): o que o elenco alcança, o que
 * o squad escolhe e quem alimenta — espelho das guardas do motor.
 */

import { describe, expect, it } from "vitest";

import {
  blocosNomeados,
  exemploDoModulo,
  fasesQueAlimentam,
  loadModulosCorpus,
  modulosDisponiveis,
  modulosEscolhidos,
  modulosGeradosPor,
} from "./modulos";
import { loadStudioCorpus } from "./studio-fixture";

const corpus = loadModulosCorpus();
const studio = loadStudioCorpus();
const comite = studio.squads.find((s) => s.slug === "opportunity-committee")!;
const processo = studio.recipes.find((r) => r.slug === comite.recipeSlug)!;

describe("a fixture dos módulos", () => {
  it("tem os 40 módulos, com origem no vocabulário e os layouts das 4 formas", () => {
    // Os 40 do documento e as 4 formas da fixture enxuta (27/10): os módulos e os
    // layouts das demos (pesquisa quali, consulta, diagnóstico, voz, descoberta,
    // case e canal) ficaram fora do repositório com as sessões de exemplo.
    expect(Object.keys(corpus.modulos)).toHaveLength(40);
    for (const m of Object.values(corpus.modulos)) {
      expect(["metodo", "orquestrador", "sistema"]).toContain(m.origem);
    }
    expect(Object.keys(corpus.layouts).sort()).toEqual([
      "library/visual-artifacts/readout-concept-ideation-sprint.html",
      "library/visual-artifacts/readout-crisis-committee.html",
      "library/visual-artifacts/readout-ideation-workshop.html",
      "library/visual-artifacts/readout-opportunity-committee.html",
    ]);
  });

  it("`generates` chega ao StudioMethod pela fixture, e só onde o card declara", () => {
    const matriz = studio.methods.find((m) => m.slug === "decision-matrix")!;
    expect(matriz.generates).toContain("matriz-de-priorizacao");
    const escada = studio.methods.find((m) => m.slug === "abstraction-laddering")!;
    expect(escada.generates).toBeUndefined();
  });
});

describe("modulosGeradosPor", () => {
  it("devolve os módulos do `gera:` na ordem do card", () => {
    expect(modulosGeradosPor("guiding-criteria", corpus).map((m) => m.slug)).toEqual([
      "criterios-de-priorizacao",
      "criterios-de-avaliacao",
      "criterios-360",
    ]);
    expect(modulosGeradosPor("empathy-map", corpus)).toEqual([]);
  });
});

describe("exemploDoModulo", () => {
  it("junta o contrato do módulo ao dos que ele requer — a matriz leva os critérios", () => {
    const exemplo = exemploDoModulo("matriz-de-priorizacao", corpus) as {
      decisao: Record<string, unknown>;
    };
    expect(exemplo.decisao.matriz).toBeDefined();
    expect(exemplo.decisao.criterios).toBeDefined();
  });

  it("não leva as chaves internas do contrato (`_opcionais`)", () => {
    const exemplo = exemploDoModulo("veredito-do-comite", corpus);
    expect(Object.keys(exemplo).some((k) => k.startsWith("_"))).toBe(false);
    expect(exemplo.recomendacao).toBeDefined();
  });
});

describe("modulosDisponiveis", () => {
  const disponiveis = modulosDisponiveis(comite, processo.readoutTemplate, studio.agents, corpus);
  const porSlug = new Map(disponiveis.map((d) => [d.modulo.slug, d]));

  it("o comitê alcança a matriz pelos agentes com `decision-matrix`, e diz quem a traz", () => {
    const matriz = porSlug.get("matriz-de-priorizacao")!;
    expect(matriz.trazidoPor.map((t) => t.agentSlug)).toEqual([
      "analista-de-mercado",
      "especialista-em-parcerias-e-ecossistema",
    ]);
    expect(matriz.trazidoPor[0].metodos).toEqual(["decision-matrix"]);
  });

  it("o que vem de método e ninguém do elenco tem NÃO está disponível", () => {
    // `prototype-testing-plan` não está no repertório de nenhum membro do comitê.
    expect(porSlug.has("plano-de-teste")).toBe(false);
  });

  it("os módulos da síntese e do sistema entram pelo layout da forma, sem quem os traga", () => {
    expect(porSlug.get("veredito-do-comite")!.trazidoPor).toEqual([]);
    expect(porSlug.get("percurso-do-comite")!.trazidoPor).toEqual([]);
    // A verificação é da forma da ideação, e o cabeçalho da crise, da crise: não entram.
    expect(porSlug.has("verificacao")).toBe(false);
    expect(porSlug.has("cabecalho-da-crise")).toBe(false);
  });

  it("sem forma, só o que o elenco alcança", () => {
    const soElenco = modulosDisponiveis(comite, null, studio.agents, corpus);
    expect(soElenco.every((d) => d.modulo.origem === "metodo")).toBe(true);
  });

  /* 29/10: o `gera` do banco (`generates` na lista de métodos) vence o da fixture, método a
     método; e com a lista de componentes do banco, o que não está nela não entra. */
  describe("com o gera e os componentes do banco", () => {
    const primeiro = comite.members[0].agentSlug;
    const comSwot = studio.agents.map((a) =>
      a.slug === primeiro
        ? { ...a, methodBindings: [...a.methodBindings, { methodSlug: "swot", purpose: "", modes: [], ordinal: 99 }] }
        : a,
    );

    it("o gera do banco traz o componente por quem tem o método", () => {
      const lista = modulosDisponiveis(comite, processo.readoutTemplate, comSwot, corpus, {
        gera: { swot: ["mapa-de-impactos"] },
      });
      const mapa = lista.find((d) => d.modulo.slug === "mapa-de-impactos")!;
      expect(mapa.trazidoPor.map((t) => t.agentSlug)).toEqual([primeiro]);
      expect(mapa.trazidoPor[0].metodos).toEqual(["swot"]);
    });

    it("o gera do banco vence o da fixture no mesmo método: vazio, o método não traz nada", () => {
      const lista = modulosDisponiveis(comite, processo.readoutTemplate, studio.agents, corpus, {
        gera: { "decision-matrix": [] },
      });
      expect(lista.some((d) => d.modulo.slug === "matriz-de-priorizacao")).toBe(false);
      // Os outros métodos seguem com o `gera:` da fixture.
      expect(lista.some((d) => d.modulo.slug === "criterios-de-priorizacao")).toBe(true);
    });

    it("com a lista do banco, só o que está nela fica; sem a lista (null), nada é filtrado", () => {
      const so = modulosDisponiveis(comite, processo.readoutTemplate, studio.agents, corpus, {
        noBanco: new Set(["veredito-do-comite"]),
      });
      expect(so.map((d) => d.modulo.slug)).toEqual(["veredito-do-comite"]);
      const tudo = modulosDisponiveis(comite, processo.readoutTemplate, studio.agents, corpus, { noBanco: null });
      expect(tudo).toEqual(disponiveis);
    });
  });
});

describe("modulosEscolhidos", () => {
  it("sem declaração, herda a lista do layout da forma e diz que herdou", () => {
    const escolha = modulosEscolhidos(comite, processo.readoutTemplate, corpus);
    expect(escolha.herdadoDaForma).toBe(true);
    expect(escolha.slugs).toEqual(corpus.layouts[processo.readoutTemplate!].modulos);
  });

  it("declarada, a escolha do squad vence o layout", () => {
    const escolha = modulosEscolhidos(
      { ...comite, deliverableModules: ["veredito-do-comite"] },
      processo.readoutTemplate,
      corpus,
    );
    expect(escolha).toEqual({ slugs: ["veredito-do-comite"], herdadoDaForma: false });
  });
});

describe("fasesQueAlimentam", () => {
  it("lê string, lista e as chaves de um mapa — o `_blocos_nomeados` do motor", () => {
    expect(blocosNomeados("conceitos")).toEqual(["conceitos"]);
    expect(blocosNomeados(["decisao", "conceitos[].score"])).toEqual(["decisao", "conceitos[].score"]);
    expect(blocosNomeados({ orchestrator: "brief.como_podemos" })).toEqual(["orchestrator"]);
    expect(blocosNomeados(null)).toEqual([]);
  });

  it("acha a fase pelo nome do módulo no bloco, e não acha caminho de seção", () => {
    const comMatriz = {
      ...processo,
      phases: processo.phases.map((p, i) =>
        i === 5
          ? { ...p, spec: { ...p.spec, fields: { ...p.spec.fields!, readoutBlock: ["matriz-de-priorizacao"] } } }
          : p,
      ),
    };
    expect(fasesQueAlimentam(comMatriz, "matriz-de-priorizacao").map((p) => p.phaseId)).toEqual(["5"]);
    expect(fasesQueAlimentam(processo, "matriz-de-priorizacao")).toEqual([]);
  });
});
