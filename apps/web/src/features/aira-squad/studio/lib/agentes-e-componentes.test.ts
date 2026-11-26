/**
 * agentes-e-componentes — o que um agente vale para a mesa, sobre um universo
 * sintético mínimo. A chain de herança em si (método gera → agente traz) já
 * tem teste em `modulos.test.ts`; aqui o que se exercita é a leitura por
 * agente e a ordem do seletor.
 */

import { describe, expect, it } from "vitest";

import {
  afinidadeComAssento,
  componentesMostrados,
  componentesQueSoEleTraz,
  componentesQueTraz,
  listarNomes,
  ordenarParaAssento,
} from "./agentes-e-componentes";
import type { ModulosCorpus } from "./modulos";
import type { StudioAgent, StudioRecipeRole, StudioSquad } from "./studio-types";

const corpus: ModulosCorpus = {
  _generated: { command: "", corpusHash: "", counts: {} },
  modulos: {
    matriz: { slug: "matriz", nome: "Matriz", descricao: "", origem: "metodo", modes: [], requer: [], contrato: {} },
    riscos: { slug: "riscos", nome: "Riscos", descricao: "", origem: "metodo", modes: [], requer: [], contrato: {} },
    plano: { slug: "plano", nome: "Plano", descricao: "", origem: "metodo", modes: [], requer: [], contrato: {} },
    veredito: { slug: "veredito", nome: "Veredito", descricao: "", origem: "orquestrador", modes: [], requer: [], contrato: {} },
  },
  gera: { "decision-matrix": ["matriz"], "risk-review": ["riscos"], "test-plan": ["plano"] },
  layouts: { "tpl.html": { cabecalho: null, modulos: ["matriz", "riscos", "veredito"] } },
};

const agente = (slug: string, metodos: string[], extra: Partial<StudioAgent> = {}): StudioAgent => ({
  slug,
  name: slug,
  archetype: "expert",
  description: "",
  model: null,
  persona: "",
  origin: "git",
  tensions: [],
  methodBindings: metodos.map((m, i) => ({ methodSlug: m, purpose: "", modes: [], ordinal: i })),
  dossierBindings: [],
  ...extra,
});

const analista = agente("analista", ["decision-matrix"]);
const avaliador = agente("avaliador", ["risk-review", "decision-matrix"]);
const testador = agente("testador", ["test-plan"]);
const agents = [analista, avaliador, testador];

/* O template do squad, já resolvido por `templateDoSquad`. */
const TPL = "tpl.html";

const squad = (parcial?: Partial<StudioSquad>): StudioSquad => ({
  slug: "s",
  name: "Squad",
  recipeSlug: "r",
  description: "",
  language: "pt-BR",
  orchestratorTitle: "Orquestrador",
  lifecycle: "draft",
  origin: "panel",
  synthesizerAgent: null,
  qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
  context: "",
  posture: [],
  rationale: {},
  members: [
    { role: "a", agentSlug: "analista", dossierSlug: null, ordinal: 0 },
    { role: "b", agentSlug: "avaliador", dossierSlug: null, ordinal: 1 },
  ],
  ...parcial,
});

describe("componentesMostrados", () => {
  it("é a escolha declarada, ou o template sem ela", () => {
    expect(componentesMostrados(squad(), TPL, corpus)).toEqual(["matriz", "riscos", "veredito"]);
    expect(componentesMostrados(squad({ deliverableModules: ["riscos"] }), TPL, corpus)).toEqual(["riscos"]);
    expect(componentesMostrados(squad(), null, corpus)).toEqual([]);
  });
});

describe("componentesQueTraz", () => {
  it("só os que o entregável mostra, na ordem do entregável", () => {
    expect(componentesQueTraz(avaliador, ["matriz", "riscos", "veredito"], corpus).map((m) => m.slug)).toEqual([
      "matriz",
      "riscos",
    ]);
    /* `plano` o testador gera, mas o template não mostra: nada. */
    expect(componentesQueTraz(testador, ["matriz", "riscos", "veredito"], corpus)).toEqual([]);
  });
});

describe("componentesQueSoEleTraz", () => {
  it("o componente com dois na mesa não se perde; o com um só, sim", () => {
    /* A matriz o analista e o avaliador trazem; os riscos, só o avaliador. */
    expect(componentesQueSoEleTraz(squad(), TPL, agents, corpus, "avaliador").map((m) => m.slug)).toEqual([
      "riscos",
    ]);
    expect(componentesQueSoEleTraz(squad(), TPL, agents, corpus, "analista")).toEqual([]);
  });

  it("respeita a escolha declarada", () => {
    const s = squad({ deliverableModules: ["matriz"] });
    expect(componentesQueSoEleTraz(s, TPL, agents, corpus, "avaliador")).toEqual([]);
  });
});

describe("listarNomes", () => {
  it("vírgulas e um 'e' no fim", () => {
    expect(listarNomes([])).toBe("");
    expect(listarNomes(["A"])).toBe("A");
    expect(listarNomes(["A", "B"])).toBe("A e B");
    expect(listarNomes(["A", "B", "C"])).toBe("A, B e C");
  });
});

describe("ordenarParaAssento", () => {
  const assento: StudioRecipeRole = {
    roleId: "risco",
    archetype: "evaluator",
    hint: "Avalia o risco regulatório",
    minCount: 1,
    maxCount: 1,
    ordinal: 0,
  };
  const regulador = agente("regulador", [], { name: "Regulador", archetype: "evaluator", description: "Risco regulatório" });
  const designer = agente("designer", [], { name: "Designer", archetype: "expert", description: "Pesquisa com usuários" });
  const analistaB = agente("analista", [], { name: "Analista", archetype: "expert", description: "Mercado" });

  it("afinidade com o assento primeiro, depois o nome", () => {
    expect(afinidadeComAssento(assento, regulador)).toBeGreaterThan(afinidadeComAssento(assento, designer));
    expect(ordenarParaAssento([designer, analistaB, regulador], assento).map((a) => a.slug)).toEqual([
      "regulador",
      "analista",
      "designer",
    ]);
  });

  it("quem repõe o que se perde vem antes de qualquer afinidade", () => {
    const ordem = ordenarParaAssento([designer, analistaB, regulador], assento, new Set(["designer"]));
    expect(ordem.map((a) => a.slug)).toEqual(["designer", "regulador", "analista"]);
  });

  it("sem assento, só o nome ordena", () => {
    expect(ordenarParaAssento([regulador, designer, analistaB], null).map((a) => a.slug)).toEqual([
      "analista",
      "designer",
      "regulador",
    ]);
  });
});
