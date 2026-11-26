/**
 * studio-validate — cada regra com caso positivo e negativo, sobre um universo
 * sintético mínimo (o teste da fixture real já garante que o corpus de hoje
 * fecha as referências — aqui o que se exercita é a REGRA).
 */

import { describe, it, expect } from "vitest";

import type { ModulosCorpus } from "./modulos";
import { validateComposition, type ValidationUniverse } from "./studio-validate";
import type { StudioAgent, StudioRecipe, StudioSquad } from "./studio-types";

const UNIVERSO: ValidationUniverse = {
  agentSlugs: new Set(["analista", "avaliador"]),
  dossierSlugs: new Set(["setor-financeiro"]),
};

function receita(parcial?: Partial<StudioRecipe>): StudioRecipe {
  return {
    slug: "r",
    name: "Receita",
    backbone: "",
    readoutTemplate: null,
    roles: [
      { roleId: "analyst", archetype: "expert", hint: "", minCount: null, maxCount: null, ordinal: 0 },
      { roleId: "validator", archetype: "evaluator", hint: "", minCount: 1, maxCount: 1, ordinal: 1 },
    ],
    phases: [
      { phaseId: "0", ordinal: 0, spec: spec({ name: "Setup" }) },
      { phaseId: "1", ordinal: 1, spec: spec({ name: "Leitura", inject: { dossier: 2, methods: null, record: null, direct: null, prior: [0], lens: ["analyst"] } }) },
    ],
    ...parcial,
  };
}

function spec(parcial: object) {
  return {
    name: "",
    primitive: "parallel-diverge",
    variant: null,
    participants: [],
    tasks: {},
    rounds: [],
    slots: {},
    gate: null,
    hitl: false,
    artifact: null,
    fields: null,
    inject: null,
    budget: null,
    units: null,
    unit: null,
    unitsFrom: null,
    consolidate: null,
    rationale: {},
    ...parcial,
  } as StudioRecipe["phases"][number]["spec"];
}

function squad(parcial?: Partial<StudioSquad>): StudioSquad {
  return {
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
      { role: "analyst", agentSlug: "analista", dossierSlug: null, ordinal: 0 },
      { role: "validator", agentSlug: "avaliador", dossierSlug: null, ordinal: 1 },
    ],
    ...parcial,
  };
}

const soErros = (r: ReturnType<typeof validateComposition>) =>
  r.achados.filter((a) => a.severity === "error");

describe("lotação por assento", () => {
  it("composição completa não tem erro (e o warning de participação não bloqueia)", () => {
    const resultado = validateComposition(squad(), receita(), UNIVERSO);
    expect(soErros(resultado)).toHaveLength(0);
    expect(resultado.blocked).toBe(false);
  });

  it("assento vago é erro, com min default 1 e âncora no assento", () => {
    const s = squad({ members: [{ role: "analyst", agentSlug: "analista", dossierSlug: null, ordinal: 0 }] });
    const resultado = validateComposition(s, receita(), UNIVERSO);
    const erro = soErros(resultado).find((a) => a.fieldPath === "elenco.validator");
    expect(erro?.message).toMatch(/sem agente.*pelo menos 1/);
    expect(resultado.blocked).toBe(true);
  });

  /* Usuário, 07/10: "panelist ≥ 3" com 3 agentes na mesa — um no panelist e dois
     escolhidos à mão, cada um no assento próprio — acusava "sem agente". */
  it("o mínimo conta a mesa inteira, não só o assento", () => {
    const r = receita({
      roles: [
        { roleId: "panelist", archetype: "expert", hint: "", minCount: 3, maxCount: 6, ordinal: 0 },
        { roleId: "analista", archetype: "synthesizer", hint: "", minCount: null, maxCount: null, ordinal: 1 },
        { roleId: "avaliador", archetype: "thinking-lens", hint: "", minCount: null, maxCount: null, ordinal: 2 },
      ],
      phases: [],
    });
    const membros = [
      { role: "panelist", agentSlug: "analista", dossierSlug: null, ordinal: 0 },
      { role: "analista", agentSlug: "analista", dossierSlug: null, ordinal: 1 },
      { role: "avaliador", agentSlug: "avaliador", dossierSlug: null, ordinal: 2 },
    ];
    const lotacao = (s: StudioSquad) =>
      soErros(validateComposition(s, r, UNIVERSO)).filter((a) => a.fieldPath.startsWith("elenco."));
    expect(lotacao(squad({ members: membros }))).toHaveLength(0);
    expect(lotacao(squad({ members: membros.slice(0, 2) }))[0]?.message).toBe(
      "A mesa tem 2 agentes e o assento panelist exige pelo menos 3. · Escale mais agentes no elenco",
    );
  });

  it("acima do max é erro", () => {
    const s = squad({
      members: [
        ...squad().members,
        { role: "validator", agentSlug: "analista", dossierSlug: null, ordinal: 2 },
      ],
    });
    const resultado = validateComposition(s, receita(), UNIVERSO);
    expect(soErros(resultado).some((a) => a.fieldPath === "elenco.validator")).toBe(true);
  });
});

describe("membro sem assento no processo", () => {
  /* Trocar de processo mantém a mesa (use-studio-draft.ts::switchRecipe) e o
     SwitchRecipeDialog promete que quem ficar sem assento "fica apontado na
     revisão". Até 2026-09-08 não ficava: o laço de assentos só conta ocupantes
     dos assentos DECLARADOS, e o de membros só conferia agente e dossiê. */
  it("agente num assento que o processo não declara é erro, ancorado no elenco", () => {
    const s = squad({
      members: [
        ...squad().members,
        { role: "panelist", agentSlug: "analista", dossierSlug: null, ordinal: 2 },
      ],
    });
    const resultado = validateComposition(s, receita(), UNIVERSO);
    const erro = soErros(resultado).find((a) => a.message.includes("panelist"));
    expect(erro?.fieldPath).toBe("elenco");
    expect(erro?.message).toBe(
      "O agente analista ocupa o assento panelist, que o processo não declara. · Escolha um assento do processo ou tire o agente da mesa",
    );
    expect(resultado.blocked).toBe(true);
  });

  it("a âncora é o GRUPO do elenco, não `cast:<assento>`", () => {
    /* `elenco.<roleId>` viraria `cast:panelist` (field-anchor.ts:18), um nó que
       a árvore não desenha justamente porque o assento não existe. */
    const s = squad({
      members: [{ role: "orfao", agentSlug: "analista", dossierSlug: null, ordinal: 0 }],
    });
    const erro = soErros(validateComposition(s, receita(), UNIVERSO)).find((a) =>
      a.message.includes("orfao"),
    );
    expect(erro?.fieldPath).toBe("elenco");
  });

  it("mesa inteira com assento declarado não dispara a regra", () => {
    const resultado = validateComposition(squad(), receita(), UNIVERSO);
    expect(resultado.achados.some((a) => a.message.includes("não declara"))).toBe(false);
  });
});

describe("processo existe", () => {
  it("processo sem fases é erro, com a saída dita", () => {
    const s = squad({ members: [] });
    const r = validateComposition(s, receita({ roles: [], phases: [] }), UNIVERSO);
    const achado = r.achados.find((a) => a.fieldPath === "processo");
    expect(achado?.severity).toBe("error");
    expect(achado?.message).toBe(
      "O processo não tem fases. · Escolha um processo ou crie a primeira fase",
    );
    expect(r.blocked).toBe(true);
  });

  it("com fases a regra não fala", () => {
    const r = validateComposition(squad(), receita(), UNIVERSO);
    expect(r.achados.some((a) => a.fieldPath === "processo")).toBe(false);
  });
});

describe("referências fecham no corpus", () => {
  it("agente inexistente é erro ancorado no assento", () => {
    const s = squad({
      members: [
        { role: "analyst", agentSlug: "fantasma", dossierSlug: null, ordinal: 0 },
        { role: "validator", agentSlug: "avaliador", dossierSlug: null, ordinal: 1 },
      ],
    });
    const resultado = validateComposition(s, receita(), UNIVERSO);
    expect(soErros(resultado).some((a) => a.fieldPath === "elenco.analyst.agente")).toBe(true);
  });

  it("sem `agentSlugs`, a regra do assento NÃO roda", () => {
    /* Desde que o acervo de agentes passou a vir de rota, existe uma janela em que nada
       se sabe sobre ele. Acusar "o agente X não existe no corpus" nessa janela bloquearia
       o publicar por um problema de rede. Mesma regra, e mesma razão, do `dossierSlugs`. */
    const s = squad({
      members: [{ role: "analyst", agentSlug: "fantasma", dossierSlug: null, ordinal: 0 }],
    });
    const resultado = validateComposition(s, receita(), { ...UNIVERSO, agentSlugs: undefined });
    expect(soErros(resultado).some((a) => a.fieldPath === "elenco.analyst.agente")).toBe(false);
  });

  it("acervo de agentes conhecido e VAZIO continua sendo erro", () => {
    // Vazio não é desconhecido — é a diferença que `agentesCarregados` carrega.
    const s = squad({
      members: [{ role: "analyst", agentSlug: "fantasma", dossierSlug: null, ordinal: 0 }],
    });
    const resultado = validateComposition(s, receita(), {
      ...UNIVERSO,
      agentSlugs: new Set<string>(),
    });
    expect(soErros(resultado).some((a) => a.fieldPath === "elenco.analyst.agente")).toBe(true);
  });

  it("dossiê inexistente é erro; dossiê válido não", () => {
    const ok = squad({
      members: [
        { role: "analyst", agentSlug: "analista", dossierSlug: "setor-financeiro", ordinal: 0 },
        { role: "validator", agentSlug: "avaliador", dossierSlug: null, ordinal: 1 },
      ],
    });
    expect(soErros(validateComposition(ok, receita(), UNIVERSO))).toHaveLength(0);
    const ruim = squad({
      members: [
        { role: "analyst", agentSlug: "analista", dossierSlug: "nada", ordinal: 0 },
        { role: "validator", agentSlug: "avaliador", dossierSlug: null, ordinal: 1 },
      ],
    });
    expect(
      soErros(validateComposition(ruim, receita(), UNIVERSO)).some(
        (a) => a.fieldPath === "elenco.analyst.dossie",
      ),
    ).toBe(true);
  });
});

describe("inject.prior e inject.lens", () => {
  it("prior por int fecha com phaseId string (o YAML de autoria escreve [0, 2])", () => {
    expect(soErros(validateComposition(squad(), receita(), UNIVERSO))).toHaveLength(0);
  });

  it("prior para fase inexistente é erro ancorado na fase que injeta", () => {
    const r = receita();
    r.phases[1].spec.inject!.prior = [99];
    const resultado = validateComposition(squad(), r, UNIVERSO);
    expect(soErros(resultado).some((a) => a.fieldPath === "fases.1.inject.prior")).toBe(true);
  });

  it("lens referencia ASSENTO da receita — assento desconhecido é erro", () => {
    const r = receita();
    r.phases[1].spec.inject!.lens = ["nao-papel"];
    const resultado = validateComposition(squad(), r, UNIVERSO);
    expect(soErros(resultado).some((a) => a.fieldPath === "fases.1.inject.lens")).toBe(true);
  });
});

describe("fricção proporcional (§4.4)", () => {
  it("síntese com grau explícito observe gera recomendação ancorada na fase, sem bloquear", () => {
    const r = receita();
    r.phases[1].spec.consolidate = "synthesize";
    r.phases[1].spec.participation = "observe";
    const resultado = validateComposition(squad(), r, UNIVERSO);
    const achado = resultado.achados.find((a) => a.fieldPath === "fases.1.participacao");
    expect(achado?.severity).toBe("warning");
    expect(achado?.message).toMatch(/fecha o entregável/);
    expect(resultado.blocked).toBe(false);
  });

  it("grau ausente não dispara — a escolha tem de ser explícita", () => {
    const r = receita();
    r.phases[1].spec.consolidate = "synthesize";
    const resultado = validateComposition(squad(), r, UNIVERSO);
    expect(resultado.achados.some((a) => a.fieldPath === "fases.1.participacao")).toBe(false);
  });

  it("gate na síntese não dispara — a régua pede parada, e ela existe", () => {
    const r = receita();
    r.phases[1].spec.consolidate = "synthesize";
    r.phases[1].spec.participation = "gate";
    const resultado = validateComposition(squad(), r, UNIVERSO);
    expect(resultado.achados.some((a) => a.fieldPath === "fases.1.participacao")).toBe(false);
  });
});

describe("verificação final", () => {
  /* 22/10: sem rubrica o juiz confere as dimensões padrão — não é mais erro. */
  it("ligada sem rubrica NÃO é erro; tri-estado null/false não exige nada", () => {
    const ligadaSem = squad({ qualityGate: { enabled: true, rubric: null, grounding: null, judgeModel: null, samples: null } });
    expect(
      soErros(validateComposition(ligadaSem, receita(), UNIVERSO)).some(
        (a) => a.fieldPath === "verificacao.criterio",
      ),
    ).toBe(false);

    for (const enabled of [null, false] as const) {
      const s = squad({ qualityGate: { enabled, rubric: null, grounding: null, judgeModel: null, samples: null } });
      expect(soErros(validateComposition(s, receita(), UNIVERSO))).toHaveLength(0);
    }
  });

  it("ligada num squad sem template avisa que ela não vai rodar, sem bloquear", () => {
    const ligada = squad({ qualityGate: { enabled: true, rubric: null, grounding: null, judgeModel: null, samples: null } });
    const semTemplate = { ...receita(), readoutTemplate: null };
    const resultado = validateComposition({ ...ligada, deliverableTemplate: null }, semTemplate, UNIVERSO);
    const aviso = resultado.achados.find((a) => a.fieldPath === "verificacao.criterio");
    expect(aviso?.severity).toBe("warning");
    expect(aviso?.message).toMatch(/não vai rodar/);
  });
});

describe("recomendação — participação", () => {
  it("nenhuma fase com você = warning que NÃO bloqueia", () => {
    const resultado = validateComposition(squad(), receita(), UNIVERSO);
    // Desde 09/09 há outras recomendações (template e contrato ausentes): esta
    // olha só a da participação.
    const w = resultado.achados.find((a) => a.fieldPath === "fases.participacao");
    expect(w?.severity).toBe("warning");
    expect(resultado.blocked).toBe(false);
  });

  it("hitl OU participation acima de none silenciam a recomendação", () => {
    const comHitl = receita();
    comHitl.phases[0].spec.hitl = true;
    expect(
      validateComposition(squad(), comHitl, UNIVERSO).achados.some(
        (a) => a.fieldPath === "fases.participacao",
      ),
    ).toBe(false);

    const comGrau = receita();
    comGrau.phases[0].spec.participation = "gate";
    expect(
      validateComposition(squad(), comGrau, UNIVERSO).achados.some(
        (a) => a.fieldPath === "fases.participacao",
      ),
    ).toBe(false);
  });
});

describe("entregável — a escolha de componentes", () => {
  const corpus: ModulosCorpus = {
    _generated: { command: "", corpusHash: "", counts: {} },
    modulos: {
      matriz: { slug: "matriz", nome: "Matriz", descricao: "", origem: "metodo", modes: ["convergence"], requer: [], contrato: {} },
      plano: { slug: "plano", nome: "Plano de teste", descricao: "", origem: "metodo", modes: ["inquiry"], requer: [], contrato: {} },
      veredito: { slug: "veredito", nome: "Veredito", descricao: "", origem: "orquestrador", modes: [], requer: [], contrato: {} },
    },
    gera: { "decision-matrix": ["matriz"], "prototype-testing-plan": ["plano"] },
    /* O template mostra os três: é a lista que vale quando o squad não declara. */
    layouts: { "tpl.html": { cabecalho: null, modulos: ["matriz", "plano", "veredito"] } },
  };
  const agente = (slug: string, metodos: string[]): StudioAgent => ({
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
  });
  const universo: ValidationUniverse = {
    ...UNIVERSO,
    modulos: { corpus, agents: [agente("analista", ["decision-matrix"]), agente("avaliador", [])] },
  };
  const alimenta = (slug: string) =>
    receita({
      phases: [
        { phaseId: "0", ordinal: 0, spec: spec({ name: "Setup" }) },
        {
          phaseId: "1",
          ordinal: 1,
          spec: spec({
            name: "Priorizar",
            fields: { notes: {}, example: null, perUnit: null, phaseLevel: [], readoutBlock: [slug] },
          }),
        },
      ],
    });
  const doEntregavel = (r: ReturnType<typeof validateComposition>) =>
    r.achados.filter((a) => a.fieldPath.startsWith("entregavel.componentes."));

  it("sem escolha declarada e sem template nada é conferido", () => {
    expect(doEntregavel(validateComposition(squad(), receita(), universo))).toEqual([]);
  });

  it("sem escolha declarada o template decide, e o componente que ninguém traz é RECOMENDAÇÃO com a frase do template", () => {
    /* `plano` nasce do `prototype-testing-plan`, que nenhum dos dois agentes tem;
       `matriz` o analista traz; `veredito` é da síntese. Só o `plano` aparece, e
       a frase diz de onde a lista veio e onde se tira. Aviso, não erro: a lista
       é o default do template, não uma escolha (o motor, que é a autoridade,
       recusa na ingestão). */
    const r = validateComposition(squad(), receita({ readoutTemplate: "tpl.html" }), universo);
    const achados = doEntregavel(r);
    expect(achados).toHaveLength(1);
    expect(achados[0]).toMatchObject({ severity: "warning", fieldPath: "entregavel.componentes.plano" });
    expect(achados[0].message).toContain("O template mostra o componente Plano de teste e ninguém do elenco o traz");
    expect(achados[0].message).toContain("prototype-testing-plan");
    expect(achados[0].message).toContain("tire o componente da Estrutura");
    expect(r.blocked).toBe(false);
  });

  it("no herdado, tirar quem trazia o componente faz o aviso aparecer", () => {
    const r = validateComposition(
      squad({ members: [{ role: "validator", agentSlug: "avaliador", dossierSlug: null, ordinal: 0 }] }),
      receita({ readoutTemplate: "tpl.html" }),
      universo,
    );
    const slugs = doEntregavel(r).map((a) => a.fieldPath);
    expect(slugs).toContain("entregavel.componentes.matriz");
    expect(slugs).toContain("entregavel.componentes.plano");
    expect(slugs).not.toContain("entregavel.componentes.veredito");
  });

  it("componente que o elenco alcança e uma fase alimenta passa limpo", () => {
    const r = validateComposition(squad({ deliverableModules: ["matriz"] }), alimenta("matriz"), universo);
    expect(doEntregavel(r)).toEqual([]);
  });

  it("componente de método que ninguém do elenco traz é ERRO, e nomeia o método", () => {
    const r = validateComposition(squad({ deliverableModules: ["plano"] }), alimenta("plano"), universo);
    const [achado] = doEntregavel(r);
    expect(achado.severity).toBe("error");
    expect(achado.fieldPath).toBe("entregavel.componentes.plano");
    expect(achado.message).toContain("Ninguém do elenco traz o componente Plano de teste");
    expect(achado.message).toContain("prototype-testing-plan");
    expect(r.blocked).toBe(true);
  });

  it("componente da síntese não exige elenco — mas sem fase que o alimente é recomendação", () => {
    const r = validateComposition(squad({ deliverableModules: ["veredito"] }), receita(), universo);
    expect(doEntregavel(r)).toEqual([
      {
        severity: "warning",
        origin: "s",
        fieldPath: "entregavel.componentes.veredito",
        message: "Nenhuma fase alimenta o componente Veredito. · Aponte o bloco do entregável de uma fase para ele",
      },
    ]);
    expect(r.blocked).toBe(false);
  });

  it("componente que não existe no corpus é erro", () => {
    const r = validateComposition(squad({ deliverableModules: ["fantasma"] }), receita(), universo);
    expect(doEntregavel(r)[0]).toMatchObject({ severity: "error", fieldPath: "entregavel.componentes.fantasma" });
  });

  it("sem o universo de módulos as regras do entregável não rodam", () => {
    const r = validateComposition(squad({ deliverableModules: ["fantasma"] }), receita(), UNIVERSO);
    expect(doEntregavel(r)).toEqual([]);
  });
});

describe("desligar a estrutura custa, e o custo é dito (PRD v2 §6.10, H14.8)", () => {
  it("squad sem template recebe recomendação, não erro", () => {
    const r = validateComposition(squad(), receita({ readoutTemplate: null }), UNIVERSO);
    const a = r.achados.find((x) => x.fieldPath === "entregavel.template");
    expect(a?.severity).toBe("warning");
    expect(a?.message).toContain("entrega os documentos das fases em ordem");
    expect(r.blocked).toBe(false);
  });

  it("com template, a recomendação some", () => {
    const r = validateComposition(squad(), receita({ readoutTemplate: "library/visual-artifacts/readout-x.html" }), UNIVERSO);
    expect(r.achados.find((x) => x.fieldPath === "entregavel.template")).toBeUndefined();
  });

  it("fase fanout sem contrato e sem componente recebe recomendação com o nome da fase", () => {
    const r = validateComposition(squad(), receita(), UNIVERSO);
    const a = r.achados.find((x) => x.fieldPath === "fases.1.contrato");
    expect(a?.severity).toBe("warning");
    expect(a?.message).toContain('"Leitura"');
    expect(a?.message).toContain("só confere quem respondeu");
  });

  it("contrato declarado, ou componente apontado, silenciam a recomendação", () => {
    const comContrato = receita();
    comContrato.phases[1].spec.fields = { notes: {}, example: null, perUnit: ["nota", "motivo"], phaseLevel: [], readoutBlock: null };
    expect(validateComposition(squad(), comContrato, UNIVERSO).achados.find((x) => x.fieldPath === "fases.1.contrato")).toBeUndefined();

    const comComponente = receita();
    comComponente.phases[1].spec.fields = { notes: {}, example: null, perUnit: null, phaseLevel: [], readoutBlock: ["matriz"] };
    expect(validateComposition(squad(), comComponente, UNIVERSO).achados.find((x) => x.fieldPath === "fases.1.contrato")).toBeUndefined();
  });

  it("converge sem contrato não recebe a recomendação: o orquestrador fecha sozinho", () => {
    const r = receita();
    r.phases[1].spec.primitive = "synthesis";
    expect(validateComposition(squad(), r, UNIVERSO).achados.find((x) => x.fieldPath === "fases.1.contrato")).toBeUndefined();
  });

  it("a triagem sem contrato também não: é fanout, mas ninguém além do orquestrador responde", () => {
    const r = receita();
    r.phases[1].spec.primitive = "frame-challenge";
    expect(validateComposition(squad(), r, UNIVERSO).achados.find((x) => x.fieldPath === "fases.1.contrato")).toBeUndefined();
  });
});

describe("capacidade do componente × o que a fase produz (PRD v2 H14.13)", () => {
  const corpus: ModulosCorpus = {
    _generated: { command: "", corpusHash: "", counts: {} },
    modulos: {
      mapa: { slug: "mapa", nome: "Mapa de impactos", descricao: "", origem: "orquestrador", modes: [], requer: [], contrato: {}, capacidade: { min: 5, max: 8 } },
    },
    gera: {},
    layouts: {},
  };
  const universo: ValidationUniverse = { ...UNIVERSO, modulos: { corpus, agents: [] } };
  const alimentaCom = (units: number | null) =>
    receita({
      phases: [
        { phaseId: "0", ordinal: 0, spec: spec({ name: "Setup" }) },
        {
          phaseId: "1",
          ordinal: 1,
          spec: spec({
            name: "Varredura de sinais",
            primitive: "parallel-inquiry",
            participants: ["analyst", "validator"],
            units,
            fields: { notes: {}, example: null, perUnit: ["sinal"], phaseLevel: [], readoutBlock: ["mapa"] },
          }),
        },
      ],
    });
  const daCapacidade = (r: ReturnType<typeof validateComposition>) =>
    r.achados.filter((a) => a.fieldPath === "entregavel.componentes.mapa" && a.message.includes("comporta"));

  it("fase que produz mais do que o componente comporta é recomendação com os números", () => {
    const r = validateComposition(squad({ deliverableModules: ["mapa"] }), alimentaCom(5), universo);
    const [a] = daCapacidade(r);
    expect(a?.severity).toBe("warning");
    expect(a?.message).toBe(
      'A fase "Varredura de sinais" produz cerca de 10 itens e o componente Mapa de impactos comporta de 5 a 8. · Acrescente uma fase de seleção, ou mude a regra do componente',
    );
  });

  it("dentro da capacidade, nada; sem units declarado, nada", () => {
    expect(daCapacidade(validateComposition(squad({ deliverableModules: ["mapa"] }), alimentaCom(3), universo))).toEqual([]);
    expect(daCapacidade(validateComposition(squad({ deliverableModules: ["mapa"] }), alimentaCom(null), universo))).toEqual([]);
  });
});


describe("o vínculo com o dossiê só é conferido depois de o acervo chegar", () => {
  /* ⚠ O acervo vem de rota (`GET /squad/v1/dossiers`). Antes ele vinha da fixture
     e estava sempre em mãos; agora há uma janela — e pode haver uma FALHA — em que
     nada se sabe sobre ele. Acusar "o dossiê X não existe no corpus" nessa janela
     bloquearia o publicar por um problema de rede, e o erro apontaria para o assento,
     que não tem nada de errado. */

  const comVinculo = squad({
    members: [
      { role: "analyst", agentSlug: "analista", dossierSlug: "setor-financeiro", ordinal: 0 },
      { role: "validator", agentSlug: "avaliador", dossierSlug: "nao-existe", ordinal: 1 },
    ],
  });

  /** Os achados que falam de dossiê, em qualquer severidade. */
  const sobreDossie = (r: { achados: Array<{ message: string }> }) =>
    r.achados.filter((a) => a.message.includes("dossiê"));

  it("com o acervo conhecido, o dossiê fora dele é ERRO", () => {
    const resultado = validateComposition(comVinculo, receita(), UNIVERSO);
    expect(
      soErros(resultado).some((a) => a.message.includes("nao-existe")),
    ).toBe(true);
  });

  it("sem `dossierSlugs`, a regra NÃO roda — nem para o vínculo inválido", () => {
    const resultado = validateComposition(comVinculo, receita(), {
      ...UNIVERSO,
      dossierSlugs: undefined,
    });
    expect(sobreDossie(resultado)).toHaveLength(0);
  });

  it("acervo conhecido e VAZIO continua sendo erro — vazio não é desconhecido", () => {
    // São estados diferentes, e é essa diferença que `dossiersCarregados` carrega.
    const resultado = validateComposition(comVinculo, receita(), {
      ...UNIVERSO,
      dossierSlugs: new Set<string>(),
    });
    expect(soErros(resultado).filter((a) => a.message.includes("dossiê"))).toHaveLength(2);
  });
});

/* 22/10: a fase que cita assento sem agente roda sem aquela lente, em silêncio. */
describe("fase que cita assento vago", () => {
  it("avisa sem bloquear quando o assento citado não tem agente", () => {
    const comVago = receita({
      phases: [{ phaseId: "0", ordinal: 0, spec: spec({ name: "Análise", participants: ["fantasma"] }) }],
    });
    const resultado = validateComposition(squad(), comVago, UNIVERSO);
    const aviso = resultado.achados.find((a) => a.fieldPath === "fases.0.participantes");
    expect(aviso?.severity).toBe("warning");
    expect(aviso?.message).toMatch(/um assento vago/);
  });

  it("assento ocupado e 'all' não avisam", () => {
    const ocupado = squad().members[0];
    const semVago = receita({
      phases: [{ phaseId: "0", ordinal: 0, spec: spec({ participants: [ocupado.role, ocupado.agentSlug, "all"] }) }],
    });
    const resultado = validateComposition(squad(), semVago, UNIVERSO);
    expect(resultado.achados.some((a) => a.fieldPath === "fases.0.participantes")).toBe(false);
  });
});

describe("entregável — o que o componente requer (26/10)", () => {
  /* Aviso, não erro: o `requer` de alguns módulos do corpus aponta para peças de outro
     template (medido em 26/10: 7 dos 14 squads reais), e o que se acusa é só o que dá
     para resolver aqui, a dependência que o squad alcança. */
  const corpus: ModulosCorpus = {
    _generated: { command: "", corpusHash: "", counts: {} },
    modulos: {
      matriz: { slug: "matriz", nome: "Matriz", descricao: "", origem: "metodo", modes: ["convergence"], requer: [], contrato: {} },
      plano: { slug: "plano", nome: "Plano de teste", descricao: "", origem: "metodo", modes: ["inquiry"], requer: [], contrato: {} },
      veredito: { slug: "veredito", nome: "Veredito", descricao: "", origem: "orquestrador", modes: [], requer: ["matriz"], contrato: {} },
      riscos: { slug: "riscos", nome: "Riscos", descricao: "", origem: "orquestrador", modes: [], requer: ["plano"], contrato: {} },
    },
    gera: { "decision-matrix": ["matriz"], "prototype-testing-plan": ["plano"] },
    layouts: { "tpl.html": { cabecalho: null, modulos: ["matriz", "plano", "veredito", "riscos"] } },
  };
  const agente = (slug: string, metodos: string[]): StudioAgent => ({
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
  });
  const universo: ValidationUniverse = {
    ...UNIVERSO,
    modulos: { corpus, agents: [agente("analista", ["decision-matrix"])] },
  };
  const doRequer = (r: ReturnType<typeof validateComposition>) =>
    r.achados.filter((a) => a.message.includes("precisa de"));

  it("componente escolhido sem a dependência que o squad alcança é AVISO, com o nome dos dois", () => {
    const r = validateComposition(
      squad({ deliverableModules: ["veredito"] }),
      receita({ readoutTemplate: "tpl.html" }),
      universo,
    );
    const [a] = doRequer(r);
    expect(a).toMatchObject({ severity: "warning", fieldPath: "entregavel.componentes.veredito" });
    expect(a.message).toBe(
      "O componente Veredito precisa de Matriz, que não está no entregável. · Adicione Matriz ou tire Veredito",
    );
    expect(r.blocked).toBe(false);
  });

  it("com a dependência escolhida não há aviso; dependência que ninguém traz também não acusa", () => {
    expect(
      doRequer(
        validateComposition(
          squad({ deliverableModules: ["matriz", "veredito"] }),
          receita({ readoutTemplate: "tpl.html" }),
          universo,
        ),
      ),
    ).toEqual([]);
    // `riscos` requer `plano`, que nenhum agente traz: não há o que adicionar.
    expect(
      doRequer(
        validateComposition(squad({ deliverableModules: ["riscos"] }), receita({ readoutTemplate: "tpl.html" }), universo),
      ),
    ).toEqual([]);
  });
});
