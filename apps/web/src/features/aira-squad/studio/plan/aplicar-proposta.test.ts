import { describe, it, expect } from "vitest";

import { loadModulosCorpus, modulosDisponiveis } from "../lib/modulos";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { StudioAgent, StudioMethod, StudioRecipe, StudioSquad } from "../lib/studio-types";
import { pausaDaFase } from "../compose/phase-run-mode";
import { aplicarProposta, diffDaProposta } from "./aplicar-proposta";
import type { SquadProposal } from "./proposal";
import { ID_ENTREGAVEL, idDaFase, idDoAssento, pecasTocadas } from "./propostos";

const corpus = loadStudioCorpus();
const crise = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const [a1, a2] = corpus.agents;

const receitaVazia: StudioRecipe = {
  slug: "squad-novo-receita",
  name: "",
  backbone: "",
  readoutTemplate: null,
  roles: [],
  phases: [],
};
const emBranco = {
  slug: "squad-novo",
  name: "",
  recipeSlug: receitaVazia.slug,
  members: [],
  rationale: {},
  objectiveChain: { goal: "", decision: "x", truth: "" },
} as unknown as StudioSquad;

const novo: StudioAgent = {
  slug: "especialista-x",
  name: "X",
  archetype: "x",
  description: "Proposto para: x",
  model: null,
  persona: "",
  origin: "panel",
  tensions: [],
  methodBindings: [],
  dossierBindings: [],
};

const propostaExistente: SquadProposal = {
  resumo: "",
  origem: "exemplo",
  processo: { tipo: "existente", recipeSlug: crise.slug, motivo: "perto" },
  elenco: [
    { roleId: crise.roles[0].roleId, agente: { tipo: "acervo", slug: a1.slug }, motivo: "casa" },
  ],
  entregavel: { modulos: [], motivo: "nada" },
};

const propostaNova: SquadProposal = {
  resumo: "",
  origem: "exemplo",
  processo: {
    tipo: "novo",
    roles: [{ roleId: "lente-1", archetype: "", hint: "", minCount: 1, maxCount: 1, ordinal: 0 }],
    phases: [
      {
        phaseId: "sintese",
        ordinal: 0,
        spec: {
          ...crise.phases[0].spec,
          name: "Síntese",
          primitive: "synthesis",
          participants: [],
          rationale: { proposta: "fecha" },
        },
      },
    ],
  },
  elenco: [{ roleId: "lente-1", agente: { tipo: "novo", draft: novo }, motivo: "ninguém cobre" }],
  entregavel: { modulos: ["m1"], motivo: "gera" },
};

describe("aplicarProposta", () => {
  /* O preset de quem nasce (23/09): a fase do processo NOVO em que alguém pode
     aplicar um método com `validacao-humana:` já vem com a validação ligada. */
  it("com o acervo, a fase nova nasce com a validação humana ligada", () => {
    const pesquisadora: StudioAgent = {
      ...novo,
      slug: "pesquisadora",
      name: "Pesquisadora",
      methodBindings: [{ methodSlug: "target-group", purpose: "", modes: ["inquiry"], ordinal: 0 }],
    };
    const grupoAlvo: StudioMethod = {
      slug: "target-group",
      name: "Grupo-alvo",
      kind: "technique",
      modes: ["inquiry"],
      description: "",
      humanValidation: { grau: "sugerida", motivo: "" },
    };
    const proposta: SquadProposal = {
      ...propostaNova,
      processo: {
        tipo: "novo",
        roles: [{ roleId: "lente-1", archetype: "", hint: "", minCount: 1, maxCount: 1, ordinal: 0 }],
        phases: [
          {
            phaseId: "leitura",
            ordinal: 0,
            spec: {
              ...crise.phases[0].spec,
              name: "Leitura",
              primitive: "parallel-inquiry",
              participants: ["lente-1"],
              participation: null,
              hitl: false,
              gateRequired: undefined,
            },
          },
          {
            phaseId: "sintese",
            ordinal: 1,
            spec: {
              ...crise.phases[0].spec,
              name: "Síntese",
              primitive: "synthesis",
              participants: [],
              participation: null,
              hitl: false,
              gateRequired: undefined,
            },
          },
        ],
      },
      elenco: [{ roleId: "lente-1", agente: { tipo: "novo", draft: pesquisadora }, motivo: "" }],
    };
    const acervo = { agents: corpus.agents, methods: [grupoAlvo] };
    const r = aplicarProposta(proposta, emBranco, receitaVazia, corpus.recipes, acervo);
    const leitura = r.recipe.phases.find((p) => p.phaseId === "leitura")!;
    expect(pausaDaFase(leitura.spec)).toBe("manual");
    expect(leitura.spec.participation).toBe("gate");
    // A síntese, sem participante, segue como nasceu.
    expect(pausaDaFase(r.recipe.phases.find((p) => p.phaseId === "sintese")!.spec)).toBe("nunca");
    // Sem o acervo não há como saber quem senta: nada muda.
    const sem = aplicarProposta(proposta, emBranco, receitaVazia, corpus.recipes);
    expect(pausaDaFase(sem.recipe.phases.find((p) => p.phaseId === "leitura")!.spec)).toBe("nunca");
  });

  /* Daily de 22/10: a proposta apontava para o processo do acervo, e o squad
     novo editava o dos outros. Agora leva uma cópia na receita própria. */
  it("processo existente vira cópia na receita própria, e o do acervo fica intacto", () => {
    const r = aplicarProposta(propostaExistente, emBranco, receitaVazia, corpus.recipes);
    expect(r.squad.recipeSlug).toBe(`${emBranco.slug}-receita`);
    expect(r.recipe.slug).toBe(`${emBranco.slug}-receita`);
    expect(r.recipe.origem).toBe(crise.slug);
    expect(r.recipe).not.toBe(crise);
    expect(r.recipe.phases).toEqual(crise.phases);
    expect(r.recipe.phases[0].spec).not.toBe(crise.phases[0].spec);
    expect(r.squad.members).toEqual([
      { role: crise.roles[0].roleId, agentSlug: a1.slug, dossierSlug: null, ordinal: 0 },
    ]);
    expect(r.squad.rationale[crise.roles[0].roleId]).toBe("casa");
    expect(r.squad.rationale.processo).toBe("perto");
    expect(r.agentesNovos).toEqual([]);
    expect(r.propostos).toContain(idDoAssento(crise.roles[0].roleId));
    expect(r.propostos).not.toContain(ID_ENTREGAVEL);
    expect(r.squad.deliverableModules).toBeUndefined();
  });

  it("processo novo escreve papéis e fases na receita própria e devolve o agente novo", () => {
    const r = aplicarProposta(propostaNova, emBranco, receitaVazia, corpus.recipes);
    expect(r.recipe.slug).toBe(receitaVazia.slug);
    expect(r.recipe.roles.map((x) => x.roleId)).toEqual(["lente-1"]);
    expect(r.recipe.phases[0].spec.rationale.proposta).toBe("fecha");
    expect(r.squad.members[0].agentSlug).toBe("especialista-x");
    expect(r.squad.deliverableModules).toEqual(["m1"]);
    expect(r.squad.rationale.entregavel).toBe("gera");
    expect(r.agentesNovos).toEqual([novo]);
    expect(r.propostos).toEqual([idDoAssento("lente-1"), idDaFase("sintese"), ID_ENTREGAVEL]);
  });

  /* 29/10: sem template na proposta, as abas próprias do squad ficam; a escolha só
     recorta o que está dentro delas e põe o que vem de fora na última. */
  it("proposta sem template recorta as abas próprias do squad em vez de apagá-las", () => {
    const comAbas = {
      ...emBranco,
      deliverableCabecalho: "cabecalho-da-crise",
      deliverableTabs: [{ value: "a", label: "A", modulos: ["mapa-de-impactos", "leitura-transversal"] }],
    } as StudioSquad;
    const proposta: SquadProposal = {
      ...propostaExistente,
      entregavel: { modulos: ["mapa-de-impactos", "m1"], motivo: "gera" },
    };
    const r = aplicarProposta(proposta, comAbas, receitaVazia, corpus.recipes);
    expect(r.squad.deliverableTabs).toEqual([{ value: "a", label: "A", modulos: ["mapa-de-impactos", "m1"] }]);
    expect(r.squad.deliverableCabecalho).toBe("cabecalho-da-crise");
    expect(r.squad.deliverableModules).toEqual(["cabecalho-da-crise", "mapa-de-impactos", "m1"]);
    expect(r.propostos).toContain(ID_ENTREGAVEL);
  });

  /* Uso na tela (01/11): a proposta trazia só o template, a cópia da estrutura dele levava
     componentes de método que ninguém do elenco traz, e a revisão recusava publicar o squad
     ("Ninguém do elenco traz o componente…"). A cópia é recortada ao que o elenco entrega. */
  it("template sem componentes: a estrutura copiada fica só com o que o elenco entrega", () => {
    const modulos = loadModulosCorpus();
    const template = "library/visual-artifacts/readout-concept-ideation-sprint.html";
    const daForma = modulos.layouts[template];
    expect(daForma).toBeDefined();
    // Elenco sem método: nenhum componente de método é entregue, e abas inteiras esvaziam.
    const proposta: SquadProposal = {
      ...propostaExistente,
      elenco: [{ roleId: crise.roles[0].roleId, agente: { tipo: "novo", draft: novo }, motivo: "x" }],
      entregavel: { template, modulos: [], motivo: "sprint" },
    };

    const r = aplicarProposta(proposta, emBranco, receitaVazia, corpus.recipes, {
      agents: corpus.agents,
      methods: [],
    });

    const disponiveis = new Set(
      modulosDisponiveis(r.squad, template, corpus.agents, modulos).map((d) => d.modulo.slug),
    );
    const orfaos = r.squad.deliverableModules.filter(
      (slug) => modulos.modulos[slug]?.origem === "metodo" && !disponiveis.has(slug),
    );
    expect(orfaos).toEqual([]);
    expect(r.squad.deliverableTemplate).toBe(template);
    expect(r.squad.deliverableModules.length).toBeGreaterThan(0);
    // A aba do template que o recorte esvaziou sai: aba sem componente é ruído na Estrutura.
    expect(r.squad.deliverableTabs?.every((aba) => aba.modulos.length > 0)).toBe(true);
  });

  /* 02/11: o compositor passou a ler os componentes do template no banco (AD-50) e devolve a
     lista dele. O banco não sabe quais são de método (nenhum método tem `gera`), então a lista
     vem com eles; a tela aplica a mesma regra da revisão, senão o squad nasce impublicável. */
  it("template com os componentes dele: os de método que ninguém traz saem, e a aba vazia também", () => {
    const modulos = loadModulosCorpus();
    const template = "library/visual-artifacts/readout-concept-ideation-sprint.html";
    const proposta: SquadProposal = {
      ...propostaExistente,
      elenco: [{ roleId: crise.roles[0].roleId, agente: { tipo: "novo", draft: novo }, motivo: "x" }],
      entregavel: { template, modulos: [...modulos.layouts[template].modulos], motivo: "sprint" },
    };

    const r = aplicarProposta(proposta, emBranco, receitaVazia, corpus.recipes, {
      agents: corpus.agents,
      methods: [],
    });

    const disponiveis = new Set(
      modulosDisponiveis(r.squad, template, corpus.agents, modulos).map((d) => d.modulo.slug),
    );
    const orfaos = r.squad.deliverableModules.filter(
      (slug) => modulos.modulos[slug]?.origem === "metodo" && !disponiveis.has(slug),
    );
    expect(orfaos).toEqual([]);
    expect(r.squad.deliverableTemplate).toBe(template);
    expect(r.squad.deliverableModules.length).toBeGreaterThan(0);
    expect(r.squad.deliverableTabs?.every((aba) => aba.modulos.length > 0)).toBe(true);
  });

  it("escolha só com componentes de método que ninguém traz: vale a cópia recortada do template", () => {
    const modulos = loadModulosCorpus();
    const template = "library/visual-artifacts/readout-concept-ideation-sprint.html";
    const deMetodo = modulos.layouts[template].modulos.filter((s) => modulos.modulos[s]?.origem === "metodo");
    expect(deMetodo.length).toBeGreaterThan(0);
    const proposta: SquadProposal = {
      ...propostaExistente,
      elenco: [{ roleId: crise.roles[0].roleId, agente: { tipo: "novo", draft: novo }, motivo: "x" }],
      entregavel: { template, modulos: deMetodo, motivo: "sprint" },
    };

    const r = aplicarProposta(proposta, emBranco, receitaVazia, corpus.recipes, {
      agents: corpus.agents,
      methods: [],
    });

    expect(r.squad.deliverableModules.some((s) => deMetodo.includes(s))).toBe(false);
    expect(r.squad.deliverableModules.length).toBeGreaterThan(0);
  });

  it("substitui a mesa inteira: quem estava sai", () => {
    const comMesa = {
      ...emBranco,
      members: [{ role: "z", agentSlug: a2.slug, dossierSlug: null, ordinal: 0 }],
    };
    const r = aplicarProposta(propostaNova, comMesa, receitaVazia, corpus.recipes);
    expect(r.squad.members.some((m) => m.agentSlug === a2.slug)).toBe(false);
  });

  it("processo proposto que não existe é erro, não silêncio", () => {
    const quebrada: SquadProposal = {
      ...propostaExistente,
      processo: { tipo: "existente", recipeSlug: "nao-existe", motivo: "" },
    };
    expect(() => aplicarProposta(quebrada, emBranco, receitaVazia, corpus.recipes)).toThrow();
  });
});

describe("diffDaProposta", () => {
  it("diz quem sai, quem entra e quantas fases antes e depois", () => {
    const comMesa = {
      ...emBranco,
      members: [{ role: "z", agentSlug: a2.slug, dossierSlug: null, ordinal: 0 }],
    };
    const d = diffDaProposta(propostaExistente, comMesa, receitaVazia, corpus.agents, corpus.recipes);
    expect(d.sai).toEqual([a2.name]);
    expect(d.entra).toEqual([a1.name]);
    expect(d.fasesAntes).toBe(0);
    expect(d.fasesDepois).toBe(crise.phases.length);
  });

  it("quem fica não aparece nem em sai nem em entra", () => {
    const jaSentado = {
      ...emBranco,
      members: [{ role: crise.roles[0].roleId, agentSlug: a1.slug, dossierSlug: null, ordinal: 0 }],
    };
    const d = diffDaProposta(propostaExistente, jaSentado, receitaVazia, corpus.agents, corpus.recipes);
    expect(d.sai).toEqual([]);
    expect(d.entra).toEqual([]);
  });

  it("agente novo entra pelo nome do rascunho", () => {
    const d = diffDaProposta(propostaNova, emBranco, receitaVazia, corpus.agents, corpus.recipes);
    expect(d.entra).toEqual(["X"]);
    expect(d.fasesDepois).toBe(1);
  });
});

describe("pecasTocadas", () => {
  it("assento mudado, fase mudada e entregável mudado saem do selo", () => {
    const r = aplicarProposta(propostaNova, emBranco, receitaVazia, corpus.recipes);
    const depois = {
      squad: { ...r.squad, members: [], deliverableModules: [] },
      recipe: {
        ...r.recipe,
        phases: r.recipe.phases.map((p) => ({ ...p, spec: { ...p.spec, name: "Outra" } })),
      },
    };
    const tocadas = pecasTocadas({ squad: r.squad, recipe: r.recipe }, depois);
    expect([...tocadas].sort()).toEqual(
      [idDoAssento("lente-1"), ID_ENTREGAVEL, idDaFase("sintese")].sort(),
    );
  });

  it("fase removida também conta como tocada", () => {
    const r = aplicarProposta(propostaNova, emBranco, receitaVazia, corpus.recipes);
    const depois = { squad: r.squad, recipe: { ...r.recipe, phases: [] } };
    const tocadas = pecasTocadas({ squad: r.squad, recipe: r.recipe }, depois);
    expect(tocadas.has(idDaFase("sintese"))).toBe(true);
  });

  it("nada mudou, nada tocado", () => {
    const r = aplicarProposta(propostaNova, emBranco, receitaVazia, corpus.recipes);
    const par = { squad: r.squad, recipe: r.recipe };
    expect(pecasTocadas(par, par).size).toBe(0);
  });
});
