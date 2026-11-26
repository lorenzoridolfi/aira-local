import { describe, expect, it } from "vitest";
import {
  MOCK_TRIAGE_ANALYSIS_STEPS,
  MOCK_TRIAGE_MATCH_STEPS,
  MOCK_TRIAGE_FINALIZE_STEPS,
  MOCK_TRIAGE_CHECKPOINT,
} from "@/mocks";
import {
  INITIAL_TRIAGE_STATE,
  agentStatusFor,
  buildAnalysisSteps,
  buildCheckpointQuestion,
  buildMatchSteps,
  selectedSuggestion,
  statusMessageFor,
  toggleExpertActive,
  triageReducer,
  NO_CUSTOMER_SQUAD,
  truncatePrompt,
  type TriageEvent,
  type TriageState,
} from "./triage-agent";
import type { SquadSuggestion } from "./triage-suggest";
import type { TriageScript } from "./squad-catalog";
import type { TriageStage } from "../types";

// Script de triagem a partir dos templates reais (mock) — os build* recebem o
// script por parâmetro. São TEXTOS de narração, não escolha de time.
const SCRIPT: TriageScript = {
  analysis: MOCK_TRIAGE_ANALYSIS_STEPS,
  match: MOCK_TRIAGE_MATCH_STEPS,
  finalize: MOCK_TRIAGE_FINALIZE_STEPS,
  checkpoint: MOCK_TRIAGE_CHECKPOINT,
};

const at = (overrides: Partial<TriageState>): TriageState => ({
  ...INITIAL_TRIAGE_STATE,
  ...overrides,
});

const SUG: SquadSuggestion[] = [
  { squadId: "s1", engineSlug: "slug-1", name: "Time 1", rationale: "primeiro" },
  { squadId: "s2", engineSlug: "slug-2", name: "Time 2", rationale: "segundo" },
];

/** Sugestão em voo (START + CHECKPOINT_CONFIRM). */
function matching(prompt = "reduzir churn"): TriageState {
  const started = triageReducer(INITIAL_TRIAGE_STATE, { type: "START", prompt });
  return triageReducer(started, { type: "CHECKPOINT_CONFIRM" });
}

/** Ranking recebido, aguardando confirmação do usuário. */
function review(): TriageState {
  return triageReducer(matching(), { type: "MATCH_OK", suggestions: SUG });
}

describe("START", () => {
  it("entrega direto no checkpoint — a análise não tem requisição para esperar", () => {
    const next = triageReducer(INITIAL_TRIAGE_STATE, {
      type: "START",
      prompt: "  redesenhar o onboarding  ",
    });
    expect(next.stage).toBe("checkpoint");
    expect(next.prompt).toBe("redesenhar o onboarding");
    expect(next.selectedSquadId).toBeNull();
  });

  it("ignora prompt vazio e fases em execução", () => {
    expect(triageReducer(INITIAL_TRIAGE_STATE, { type: "START", prompt: "   " })).toBe(
      INITIAL_TRIAGE_STATE,
    );
    const running = at({ stage: "matching", prompt: "x" });
    expect(triageReducer(running, { type: "START", prompt: "novo" })).toBe(running);
  });

  it("re-triagem em review descarta o ranking anterior", () => {
    const next = triageReducer(review(), { type: "START", prompt: "outro desafio" });
    expect(next.stage).toBe("checkpoint");
    expect(next.suggestions).toEqual([]);
    expect(next.selectedSquadId).toBeNull();
  });

  it("em error permite recomeçar com outro prompt", () => {
    const failed = at({ stage: "error", failedStage: "matching", prompt: "a" });
    const next = triageReducer(failed, { type: "START", prompt: "b" });
    expect(next.stage).toBe("checkpoint");
    expect(next.failedStage).toBeNull();
  });
});

describe("sugestão do backend", () => {
  it("CHECKPOINT_CONFIRM só abre a fase — a máquina não escolhe time", () => {
    const s = matching();
    expect(s.stage).toBe("matching");
    expect(s.selectedSquadId).toBeNull();
    expect(s.suggestions).toEqual([]);
  });

  it("MATCH_OK guarda o ranking e pré-seleciona o primeiro", () => {
    const s = review();
    expect(s.stage).toBe("review");
    expect(s.suggestions).toHaveLength(2);
    expect(s.selectedSquadId).toBe("s1");
    expect(selectedSuggestion(s)?.engineSlug).toBe("slug-1");
  });

  it("MATCH_OK sem nenhum time é erro, não sucesso", () => {
    const s = triageReducer(matching(), { type: "MATCH_OK", suggestions: [] });
    expect(s.stage).toBe("error");
    expect(s.failedStage).toBe("matching");
    expect(s.errorMessage).toBe(NO_CUSTOMER_SQUAD);
  });

  it("MATCH_FAIL leva ao erro carregando a mensagem", () => {
    const s = triageReducer(matching(), { type: "MATCH_FAIL", message: "catálogo fora" });
    expect(s).toMatchObject({
      stage: "error",
      failedStage: "matching",
      errorMessage: "catálogo fora",
    });
  });
});

describe("SELECT_SUGGESTION", () => {
  it("troca entre os times SUGERIDOS", () => {
    const s = triageReducer(review(), { type: "SELECT_SUGGESTION", squadId: "s2" });
    expect(s.selectedSquadId).toBe("s2");
    expect(selectedSuggestion(s)?.engineSlug).toBe("slug-2");
  });

  it("ignora time fora do ranking — o front não escolhe por conta própria", () => {
    const s = triageReducer(review(), { type: "SELECT_SUGGESTION", squadId: "s99" });
    expect(s.selectedSquadId).toBe("s1");
  });
});

describe("execução", () => {
  it("review → finalizing → done segue o flow completo", () => {
    let s = triageReducer(review(), { type: "REVIEW_CONFIRM" });
    expect(s.stage).toBe("finalizing");
    s = triageReducer(s, { type: "FINALIZE_OK" });
    expect(s.stage).toBe("done");
  });

  it("REVIEW_CONFIRM sem time selecionado não sai do lugar", () => {
    const semTime = at({ ...review(), selectedSquadId: null });
    expect(triageReducer(semTime, { type: "REVIEW_CONFIRM" })).toBe(semTime);
  });

  it("FINALIZE_FAIL vira erro retentável da própria fase", () => {
    const f = triageReducer(review(), { type: "REVIEW_CONFIRM" });
    const s = triageReducer(f, { type: "FINALIZE_FAIL", message: "sem vagas" });
    expect(s).toMatchObject({ stage: "error", failedStage: "finalizing" });
    expect(triageReducer(s, { type: "RETRY" }).stage).toBe("finalizing");
  });

  it("RETRY volta para a fase que falhou, não para o começo", () => {
    const err = triageReducer(matching(), { type: "MATCH_FAIL", message: "x" });
    const s = triageReducer(err, { type: "RETRY" });
    expect(s).toMatchObject({ stage: "matching", failedStage: null, errorMessage: null });
  });
});

describe("REWRITE e RESET", () => {
  it("REWRITE volta ao idle preservando o prompt e descartando as sugestões", () => {
    const s = triageReducer(review(), { type: "REWRITE" });
    expect(s.stage).toBe("idle");
    expect(s.prompt).toBe("reduzir churn");
    expect(s.suggestions).toEqual([]);
  });

  it("REWRITE também sai do checkpoint", () => {
    expect(triageReducer(matching(), { type: "REWRITE" }).stage).toBe("matching");
    const checkpoint = at({ stage: "checkpoint", prompt: "desafio original" });
    expect(triageReducer(checkpoint, { type: "REWRITE" }).stage).toBe("idle");
  });

  it("RESET volta ao estado inicial", () => {
    expect(triageReducer(review(), { type: "RESET" })).toEqual(INITIAL_TRIAGE_STATE);
  });
});

describe("guardas de fase — evento fora da sua fase é no-op", () => {
  // Trava TODAS as guardas do reducer: cada evento só age na fase dona dele e,
  // fora dela, devolve o MESMO objeto de estado (identidade, não cópia igual).
  const cases: { event: TriageEvent; wrongStage: TriageStage }[] = [
    { event: { type: "CHECKPOINT_CONFIRM" }, wrongStage: "review" },
    { event: { type: "MATCH_OK", suggestions: SUG }, wrongStage: "checkpoint" },
    { event: { type: "MATCH_FAIL", message: "x" }, wrongStage: "review" },
    { event: { type: "SELECT_SUGGESTION", squadId: "s1" }, wrongStage: "matching" },
    { event: { type: "REWRITE" }, wrongStage: "finalizing" },
    { event: { type: "REVIEW_CONFIRM" }, wrongStage: "checkpoint" },
    { event: { type: "FINALIZE_OK" }, wrongStage: "review" },
    { event: { type: "FINALIZE_FAIL", message: "x" }, wrongStage: "matching" },
    { event: { type: "RETRY" }, wrongStage: "review" },
  ];

  for (const { event, wrongStage } of cases) {
    it(`${event.type} em "${wrongStage}" não muda o estado`, () => {
      const s = at({ stage: wrongStage, prompt: "p", suggestions: SUG, selectedSquadId: "s1" });
      expect(triageReducer(s, event)).toBe(s);
    });
  }

  it("RETRY em error sem failedStage não sai do lugar", () => {
    const s = at({ stage: "error", failedStage: null, errorMessage: "x" });
    expect(triageReducer(s, { type: "RETRY" })).toBe(s);
  });

  it("FINALIZE_FAIL guarda 'finalizing' como fase retentável", () => {
    const s = at({ stage: "finalizing", selectedSquadId: "s1", suggestions: SUG });
    expect(triageReducer(s, { type: "FINALIZE_FAIL", message: "boom" })).toMatchObject({
      stage: "error",
      failedStage: "finalizing",
      errorMessage: "boom",
    });
  });
});

describe("status do agente", () => {
  it("mapeia cada stage para o status do indicador", () => {
    expect(agentStatusFor("idle")).toBe("idle");
    expect(agentStatusFor("checkpoint")).toBe("idle");
    expect(agentStatusFor("matching")).toBe("processing");
    expect(agentStatusFor("review")).toBe("idle");
    expect(agentStatusFor("finalizing")).toBe("processing");
    expect(agentStatusFor("done")).toBe("done");
    expect(agentStatusFor("error")).toBe("error");
  });

  it("toda stage tem statusMessage não vazio", () => {
    const stages = [
      "idle", "checkpoint", "matching", "review", "finalizing", "done", "error",
    ] as const;
    for (const stage of stages) {
      expect(statusMessageFor(stage).length).toBeGreaterThan(0);
    }
  });
});

describe("passos interpolados", () => {
  it("buildAnalysisSteps injeta o prompt truncado", () => {
    const longPrompt = "preciso entender os clientes do app de frota ".repeat(5);
    const steps = buildAnalysisSteps(SCRIPT, longPrompt);
    expect(steps[0]).toContain("preciso entender os clientes");
    expect(steps[0]).toContain("…");
    expect(steps[0]).not.toContain("{prompt}");
  });

  it("buildMatchSteps injeta o nome do time", () => {
    const steps = buildMatchSteps(SCRIPT, "Time de descoberta");
    expect(steps[steps.length - 1]).toContain("Time de descoberta");
  });

  it("buildCheckpointQuestion injeta o prompt", () => {
    expect(buildCheckpointQuestion(SCRIPT, "mapear a jornada")).toContain("mapear a jornada");
  });

  it("truncatePrompt colapsa espaços e respeita o limite", () => {
    expect(truncatePrompt("a  b\n c")).toBe("a b c");
    const long = "x".repeat(200);
    expect(truncatePrompt(long).length).toBeLessThanOrEqual(80);
    expect(truncatePrompt(long).endsWith("…")).toBe(true);
  });
});

describe("regras do plano", () => {
  it("toggleExpertActive liga e desliga experts, mas nunca remove o lead", () => {
    const active = ["lead", "e2"];
    expect(toggleExpertActive(active, "e2", "lead")).toEqual(["lead"]);
    expect(toggleExpertActive(active, "e3", "lead")).toEqual(["lead", "e2", "e3"]);
    expect(toggleExpertActive(active, "lead", "lead")).toBe(active);
  });
});
