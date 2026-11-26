/**
 * yaml-phase-doc — a vista Documento é a fase na FORMA DE AUTORIA: ordem
 * estável, nada de chave que o autor não escreveu, e o mesmo documento da
 * fixture real renderiza sem explodir.
 */

import { describe, it, expect } from "vitest";

import { phaseSpecToYaml, squadToYaml } from "./yaml-phase-doc";
import { loadStudioCorpus } from "./studio-fixture";
import type { PhaseSpec } from "./studio-types";

function spec(parcial: Partial<PhaseSpec>): PhaseSpec {
  return {
    name: "Leitura Setorial",
    primitive: "parallel-inquiry",
    variant: null,
    participants: ["sector-specialist", "researcher"],
    tasks: { "sector-specialist": "Leia o desafio pela lente setorial." },
    rounds: [],
    slots: {},
    gate: null,
    hitl: false,
    artifact: null,
    fields: null,
    inject: null,
    budget: 600,
    units: null,
    unit: null,
    unitsFrom: null,
    consolidate: null,
    rationale: {},
    ...parcial,
  };
}

describe("phaseSpecToYaml", () => {
  it("mantém a ordem de autoria e omite o não escrito (null, vazio, hitl false)", () => {
    const yaml = phaseSpecToYaml(spec({}));
    const chaves = yaml.split("\n").filter((l) => !l.startsWith(" ")).map((l) => l.split(":")[0]);
    expect(chaves).toEqual(["name", "primitive", "participants", "tasks", "budget"]);
    expect(yaml).not.toMatch(/variant|hitl|slots|rationale/);
  });

  it("lista curta de escalares fica inline, como o autor escreve", () => {
    const yaml = phaseSpecToYaml(
      spec({
        inject: { dossier: 2, methods: null, record: null, direct: null, prior: [0, 2], lens: null },
      }),
    );
    expect(yaml).toContain("prior: [0, 2]");
    expect(yaml).toContain("dossier: 2");
  });

  it("hitl true e participation aparecem — são escolha, não default", () => {
    const yaml = phaseSpecToYaml(spec({ hitl: true, participation: "gate", gate: "framing" }));
    expect(yaml).toContain("gate: framing");
    expect(yaml).toContain("hitl: true");
    expect(yaml).toContain("participation: gate");
  });

  it("gate_required só aparece quando true, logo depois de participation", () => {
    const com = phaseSpecToYaml(spec({ hitl: true, participation: "gate", gateRequired: true }));
    expect(com).toMatch(/participation: gate\ngate_required: true/);
    const sem = phaseSpecToYaml(spec({ hitl: true, participation: "gate" }));
    expect(sem).not.toMatch(/gate_required/);
  });

  it("rationale sai como mapa por caminho, com o texto entre aspas quando preciso", () => {
    const yaml = phaseSpecToYaml(
      spec({ rationale: { "inject.dossier": "Dois é o teto: orçamento da fase." } }),
    );
    expect(yaml).toContain("rationale:");
    expect(yaml).toContain('inject.dossier: "Dois é o teto: orçamento da fase."');
  });

  /* Sub-bloco que fica sem NENHUMA linha: a chave existe, mas tudo dentro dela
     é vazio. Acontece na edição normal — apagar o texto da tarefa do último
     assento deixa `tasks: { panelist: "" }` —, e o documento é derivado a cada
     tecla: o que era um `undefined.startsWith` levava a tela inteira pelo
     ErrorBoundary. A chave some, como toda chave vazia neste emissor. */
  it("chave cujo conteúdo inteiro é vazio some, e não derruba o documento", () => {
    const apagado = phaseSpecToYaml(spec({ tasks: { "sector-specialist": "" } }));
    expect(apagado).not.toContain("tasks:");
    expect(apagado).toContain("primitive: parallel-inquiry");

    // O mesmo com um sub-objeto de chaves todas nulas (o caso do `inject`).
    const injetado = phaseSpecToYaml(
      spec({
        inject: { dossier: null, methods: null, record: null, direct: null, prior: [], lens: null },
      }),
    );
    expect(injetado).not.toContain("inject:");
    expect(injetado).toContain("primitive: parallel-inquiry");
  });

  it("`inject.web` só aparece no documento quando ligada (spec 2026-10-19 §10.4)", () => {
    const ligada = phaseSpecToYaml(
      spec({
        inject: { dossier: null, methods: null, record: null, direct: null, prior: [], lens: null, web: true },
      }),
    );
    expect(ligada).toContain("web: true");
    const desligada = phaseSpecToYaml(
      spec({
        inject: { dossier: 2, methods: null, record: null, direct: null, prior: [], lens: null, web: null },
      }),
    );
    expect(desligada).toContain("dossier: 2");
    expect(desligada).not.toContain("web:");
  });

  it("todas as 53 fases da fixture real renderizam sem lançar e não vazias", () => {
    const corpus = loadStudioCorpus();
    for (const recipe of corpus.recipes) {
      for (const phase of recipe.phases) {
        const yaml = phaseSpecToYaml(phase.spec);
        expect(yaml.length).toBeGreaterThan(0);
        expect(yaml.split("\n")[0]).toMatch(/^(name|primitive):/);
      }
    }
  });
});

describe("squadToYaml", () => {
  const corpus = loadStudioCorpus();
  const squad = corpus.squads.find((s) => s.recipeSlug === "opportunity-committee")!;

  it("é o manifesto na forma do arquivo: snake_case, `recipe`, ordem de autoria", () => {
    const yaml = squadToYaml(squad);
    const chaves = yaml
      .split("\n")
      .filter((l) => l && !l.startsWith(" "))
      .map((l) => l.split(":")[0]);
    expect(chaves[0]).toBe("name");
    expect(chaves).toContain("recipe");
    expect(chaves).toContain("quality_gate");
    // O tipo do front é camelCase; o DOCUMENTO é o arquivo.
    expect(yaml).not.toMatch(/recipeSlug|judgeModel|agentSlug|dossierSlug/);
  });

  it("membros saem na ordem do elenco, com o dossiê só de quem tem", () => {
    const yaml = squadToYaml(squad);
    const primeiro = [...squad.members].sort((a, b) => a.ordinal - b.ordinal)[0];
    expect(yaml).toContain(`- role: ${primeiro.role}`);
    expect(yaml).toContain(`agent: ${primeiro.agentSlug}`);
    const semDossie = squad.members.find((m) => !m.dossierSlug);
    if (semDossie) {
      const bloco = yaml.slice(yaml.indexOf(`- role: ${semDossie.role}`));
      expect(bloco.split("- role:")[0]).not.toContain("dossier:");
    }
  });

  it("gate não declarado não vira bloco (o tri-estado sobrevive ao documento)", () => {
    const semGate = {
      ...squad,
      qualityGate: {
        enabled: null,
        rubric: null,
        grounding: null,
        judgeModel: null,
        samples: null,
      },
    };
    expect(squadToYaml(semGate)).not.toContain("quality_gate");
    const desligado = { ...squad, qualityGate: { ...semGate.qualityGate, enabled: false } };
    expect(squadToYaml(desligado)).toContain("enabled: false");
  });

  it("lifecycle só aparece em rascunho — publicado é o default do modelo", () => {
    expect(squadToYaml({ ...squad, lifecycle: "draft" })).toContain("lifecycle: draft");
    expect(squadToYaml({ ...squad, lifecycle: "published" })).not.toContain("lifecycle");
  });

  it("texto longo vira bloco dobrado, e postura vira item por linha", () => {
    const yaml = squadToYaml(squad);
    expect(yaml).toContain("context: >-");
    // Nenhuma linha do documento estoura a largura do painel.
    for (const linha of yaml.split("\n")) expect(linha.length).toBeLessThanOrEqual(100);
    // Postura: uma frase por item, dobrada — não um [a, b, c] de 600 colunas.
    if (squad.posture.length > 0) expect(yaml).toMatch(/posture:\n  - >-/);
  });

  it("chave não escrita não aparece pelada (squad sem contexto)", () => {
    const semContexto = { ...squad, context: "" };
    expect(squadToYaml(semContexto)).not.toContain("context:");
    expect(squadToYaml(squad)).toContain("context:");
  });

  it("todos os squads da fixture renderizam sem lançar", () => {
    for (const s of corpus.squads) {
      expect(squadToYaml(s).length).toBeGreaterThan(0);
    }
  });
});
