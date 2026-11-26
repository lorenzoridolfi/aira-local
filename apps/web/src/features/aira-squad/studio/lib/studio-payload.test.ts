/**
 * O que este teste protege não é o mapeamento feliz — é a LISTA DE AUSÊNCIAS.
 *
 * O backend recusa chave desconhecida (`extra="forbid"`). Um campo de rascunho local que
 * escape para o payload não falha aqui nem no `tsc`: falha em 422 na tela do usuário, no
 * primeiro save. É a regressão que este arquivo existe para pegar.
 */

import { describe, expect, it } from "vitest";

import { montarPayload } from "./studio-payload";
import type { StudioRecipe, StudioSquad } from "./studio-types";

function squad(over: Partial<StudioSquad> = {}): StudioSquad {
  return {
    slug: "squad-novo",
    name: "Comitê de precificação",
    recipeSlug: "squad-novo-receita",
    description: "decide preço",
    language: "pt-BR",
    orchestratorTitle: "Orquestrador",
    orchestratorType: null,
    lifecycle: "draft",
    origin: "panel",
    synthesizerAgent: null,
    qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
    context: "mercado em mudança",
    posture: ["direto"],
    rationale: {},
    members: [],
    ...over,
  } as StudioSquad;
}

function recipe(over: Partial<StudioRecipe> = {}): StudioRecipe {
  return {
    slug: "squad-novo-receita",
    name: "",
    backbone: "diverge-converge",
    readoutTemplate: null,
    roles: [],
    phases: [],
    ...over,
  };
}

/** As chaves que `SquadDoPainel` aceita — nenhuma a mais passa no servidor. */
const CHAVES_ACEITAS = [
  "name",
  "recipe_slug",
  "description",
  "language",
  "orchestrator_title",
  "synthesizer_agent",
  "quality_gate_enabled",
  "quality_gate_rubric",
  "context",
  "posture",
  "backbone",
  "recipe_origin",
  "objective_goal",
  "objective_decision",
  "objective_truth",
  "context_strategic",
  "roles",
  "phases",
  "members",
];

describe("montarPayload", () => {
  it("emite exatamente as chaves que o servidor aceita", () => {
    const corpo = montarPayload(squad(), recipe());

    expect(Object.keys(corpo).sort()).toEqual([...CHAVES_ACEITAS].sort());
  });

  it.each([
    ["lifecycle", { lifecycle: "published" }],
    ["origin", { origin: "git" }],
    ["audience", { audience: { tenantIds: ["x"], allClients: false } }],
    ["briefing", { briefing: "um texto" }],
    ["rationale", { rationale: { "identidade.nome": "porque sim" } }],
    ["orchestratorRights", { orchestratorRights: { allowed: ["deepen"], ceiling: 2 } }],
    ["validationState", { validationState: "ensaiado" }],
    ["scope", { scope: "cliente" }],
    ["deliverableModules", { deliverableModules: ["resumo"] }],
    ["deliverableTemplate", { deliverableTemplate: "readout-workshop" }],
    ["originSlug", { originSlug: "outro-squad" }],
  ])("não vaza o campo de rascunho local %s", (campo, patch) => {
    const corpo = montarPayload(squad(patch as Partial<StudioSquad>), recipe());

    expect(Object.keys(corpo)).not.toContain(campo);
    /* Nem sob outro nome: o teste acima pegaria a chave igual, este pega o VALOR
       viajando com uma chave traduzida. */
    expect(JSON.stringify(corpo)).not.toContain("readout-workshop");
    expect(JSON.stringify(corpo)).not.toContain("porque sim");
  });

  it("leva a cadeia de objetivo em três campos planos", () => {
    const corpo = montarPayload(
      squad({
        objectiveChain: {
          goal: "crescer 20%",
          decision: "entrar no B2B?",
          truth: "temos time de vendas",
        },
      }),
      recipe(),
    );

    expect(corpo.objective_goal).toBe("crescer 20%");
    expect(corpo.objective_decision).toBe("entrar no B2B?");
    expect(corpo.objective_truth).toBe("temos time de vendas");
  });

  it("manda null, e não string vazia, quando o elo não foi respondido", () => {
    const corpo = montarPayload(
      squad({ objectiveChain: { goal: "", decision: "  ", truth: "" } }),
      recipe(),
    );

    expect(corpo.objective_goal).toBeNull();
    expect(corpo.objective_decision).toBeNull();
    expect(corpo.objective_truth).toBeNull();
  });

  it("sobrevive ao squad em branco, que não tem cadeia de objetivo nenhuma", () => {
    const corpo = montarPayload(squad({ objectiveChain: undefined }), recipe());

    expect(corpo.objective_decision).toBeNull();
  });

  it.each([
    [null, false],
    [false, false],
    [true, true],
  ])("achata o tri-estado do gate: enabled=%s vira %s", (enabled, esperado) => {
    const corpo = montarPayload(
      squad({
        qualityGate: {
          enabled: enabled as boolean | null,
          rubric: "readout-workshop",
          grounding: null,
          judgeModel: null,
          samples: null,
        },
      }),
      recipe(),
    );

    expect(corpo.quality_gate_enabled).toBe(esperado);
    expect(corpo.quality_gate_rubric).toBe("readout-workshop");
  });

  it("traduz papéis e fases para as chaves do corpus", () => {
    const corpo = montarPayload(
      squad(),
      recipe({
        roles: [
          {
            roleId: "analista",
            archetype: "expert",
            hint: "lê números",
            minCount: 1,
            maxCount: 3,
            ordinal: 0,
          },
        ],
        phases: [
          {
            phaseId: "abertura",
            ordinal: 0,
            spec: {
              name: "Abertura",
              primitive: "frame-challenge",
              variant: null,
              participants: ["analista"],
              tasks: { analista: "abra o problema" },
              rounds: [],
              slots: {},
              gate: null,
              hitl: true,
              artifact: null,
              fields: null,
              inject: null,
              budget: null,
              units: null,
              unit: null,
              unitsFrom: null,
              consolidate: null,
              rationale: {},
            },
          },
        ],
      }),
    );

    expect(corpo.roles).toEqual([
      {
        role_id: "analista",
        archetype: "expert",
        hint: "lê números",
        min_count: 1,
        max_count: 3,
        ordinal: 0,
      },
    ]);
    expect(corpo.phases[0].phase_id).toBe("abertura");
    expect(corpo.phases[0].primitive).toBe("frame-challenge");
    expect(corpo.phases[0].hitl).toBe(true);
    expect(corpo.phases[0].gate_required).toBe(false);
    expect(corpo.phases[0].tasks).toEqual({ analista: "abra o problema" });
  });

  it("a validação obrigatória vai como gate_required, que o v4 grava como hitl sempre", () => {
    const corpo = montarPayload(
      squad(),
      recipe({
        phases: [
          {
            phaseId: "decisao",
            ordinal: 0,
            spec: {
              name: "Decisão",
              primitive: "synthesis",
              variant: null,
              participants: [],
              tasks: {},
              rounds: [],
              slots: {},
              gate: "winner",
              hitl: true,
              gateRequired: true,
              artifact: null,
              fields: null,
              inject: null,
              budget: null,
              units: null,
              unit: null,
              unitsFrom: null,
              consolidate: null,
              rationale: {},
            },
          },
        ],
      }),
    );

    expect(corpo.phases[0]).toMatchObject({ hitl: true, gate_required: true });
  });

  it("não emite as chaves de rascunho local que vivem DENTRO da fase", () => {
    /* `fields`, `inject`, `budget`, `participation` e companhia existem no `PhaseSpec` e
       não têm coluna. A fase é o lugar mais fácil de vazar sem perceber, porque o spec é
       um objeto inteiro. */
    const corpo = montarPayload(
      squad(),
      recipe({
        phases: [
          {
            phaseId: "abertura",
            ordinal: 0,
            spec: {
              name: "Abertura",
              primitive: "frame-challenge",
              variant: null,
              participants: [],
              tasks: {},
              rounds: [],
              slots: {},
              gate: null,
              hitl: false,
              artifact: null,
              fields: { notes: { a: "b" }, example: null, perUnit: null, phaseLevel: [], readoutBlock: null },
              inject: { dossier: 1, methods: null, record: null, direct: null, prior: [], lens: null },
              budget: 200,
              units: null,
              unit: null,
              unitsFrom: null,
              consolidate: null,
              rationale: { algo: "por quê" },
              participation: "observe",
            },
          },
        ],
      }),
    );

    const chavesDaFase = Object.keys(corpo.phases[0]);
    for (const proibida of ["fields", "inject", "budget", "participation", "rationale", "spec"]) {
      expect(chavesDaFase).not.toContain(proibida);
    }
  });

  describe("corte de métodos da fase (MET-16)", () => {
    const comCorte = (spec: Partial<StudioRecipe["phases"][number]["spec"]>) =>
      montarPayload(
        squad(),
        recipe({
          phases: [
            {
              phaseId: "abertura",
              ordinal: 0,
              spec: {
                name: "Abertura",
                primitive: "parallel-inquiry",
                variant: null,
                participants: ["analista"],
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
                ...spec,
              },
            },
          ],
        }),
      ).phases[0];

    it.each([null, 0, 3])("o spec com %s manda inject_methods igual, inclusive null", (valor) => {
      const fase = comCorte({ injectMethods: valor });
      expect(fase).toHaveProperty("inject_methods", valor);
    });

    it("spec sem a chave (receita do stub) OMITE inject_methods: o servidor mantém o valor", () => {
      expect(comCorte({})).not.toHaveProperty("inject_methods");
    });
  });

  it("traduz o elenco para papel → agente", () => {
    const corpo = montarPayload(
      squad({
        members: [
          { role: "analista", agentSlug: "analista-de-precos", dossierSlug: "setor", ordinal: 0 },
          { role: "cetico", agentSlug: "advogado-do-diabo", dossierSlug: null, ordinal: 1 },
        ],
      }),
      recipe(),
    );

    expect(corpo.members).toEqual([
      { role: "analista", agent: "analista-de-precos", dossier: "setor", ordinal: 0 },
      { role: "cetico", agent: "advogado-do-diabo", dossier: null, ordinal: 1 },
    ]);
  });

  it("não deixa o modelo do assento vazar para o payload", () => {
    /* `model` e `level` do membro são rascunho local, e `model` é um spec `provider:modelo`
       — exatamente o que nunca pode viajar numa superfície do cliente. */
    const corpo = montarPayload(
      squad({
        members: [
          {
            role: "analista",
            agentSlug: "analista-de-precos",
            dossierSlug: null,
            model: "azure:gpt-9",
            level: "profundo",
            ordinal: 0,
          },
        ],
      }),
      recipe(),
    );

    expect(JSON.stringify(corpo)).not.toContain("azure");
    expect(Object.keys(corpo.members[0])).toEqual(["role", "agent", "dossier", "ordinal"]);
  });
});
