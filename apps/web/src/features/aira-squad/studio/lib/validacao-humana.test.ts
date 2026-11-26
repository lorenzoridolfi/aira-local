/**
 * A sugestão de validação humana (23/09): o método pede o usuário
 * (`validacao-humana:` no card), alguém que senta na fase o carrega num modo
 * que a forma serve, e a fase ainda não para.
 */

import { describe, it, expect } from "vitest";

import {
  comValidacaoSugerida,
  grauDasSugestoes,
  pausaSugerida,
  sugestoesDeValidacao,
  textoDaSugestao,
} from "./validacao-humana";
import { pausaDaFase } from "../compose/phase-run-mode";
import type { PhaseSpec, StudioAgent, StudioMethod, StudioSquadMember } from "./studio-types";

const metodo = (slug: string, parcial: Partial<StudioMethod> = {}): StudioMethod => ({
  slug,
  name: slug,
  kind: "technique",
  modes: ["inquiry"],
  description: "",
  ...parcial,
});

const agente = (slug: string, vinculos: [string, string[]][]): StudioAgent => ({
  slug,
  name: slug,
  archetype: "expert",
  description: "",
  model: null,
  persona: "",
  origin: "git",
  tensions: [],
  methodBindings: vinculos.map(([methodSlug, modes], i) => ({ methodSlug, purpose: "", modes, ordinal: i })),
  dossierBindings: [],
});

const spec = (parcial: Partial<PhaseSpec> = {}): PhaseSpec => ({
  name: "Leitura",
  primitive: "parallel-inquiry",
  variant: null,
  participants: ["researcher"],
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
});

const membros: StudioSquadMember[] = [
  { role: "researcher", agentSlug: "pesquisadora", dossierSlug: null, ordinal: 0 },
  { role: "analyst", agentSlug: "analista", dossierSlug: null, ordinal: 1 },
];

const grupoAlvo = metodo("target-group", {
  name: "Grupo-alvo",
  humanValidation: { grau: "sugerida", motivo: "Só o usuário conhece os beneficiários." },
});
const criterios = metodo("guiding-criteria", {
  name: "Critérios-guia",
  modes: ["inquiry", "opening"],
  humanValidation: { grau: "obrigatoria", motivo: "Só o usuário confirma os critérios." },
});
const brainstorming = metodo("brainstorming", { modes: ["divergence"] });

const pesquisadora = agente("pesquisadora", [["target-group", ["inquiry"]], ["brainstorming", ["divergence"]]]);
const analista = agente("analista", [["guiding-criteria", ["inquiry"]]]);
const agentes = [pesquisadora, analista];
const metodos = [grupoAlvo, criterios, brainstorming];

describe("sugestoesDeValidacao", () => {
  it("acha o par agente × método de quem senta na fase, no modo da forma", () => {
    const s = sugestoesDeValidacao(spec(), membros, agentes, metodos);
    expect(s.map((x) => [x.agente.slug, x.metodo.slug, x.grau])).toEqual([
      ["pesquisadora", "target-group", "sugerida"],
    ]);
    expect(s[0].motivo).toBe("Só o usuário conhece os beneficiários.");
  });

  it("quem não senta na fase não conta, e `all` senta todo mundo", () => {
    expect(sugestoesDeValidacao(spec({ participants: ["analyst"] }), membros, agentes, metodos)).toHaveLength(1);
    const todos = sugestoesDeValidacao(spec({ participants: ["all"] }), membros, agentes, metodos);
    expect(todos.map((x) => x.metodo.slug)).toEqual(["target-group", "guiding-criteria"]);
    // O slug do agente endereça a linha tanto quanto o assento (10/09).
    expect(sugestoesDeValidacao(spec({ participants: ["analista"] }), membros, agentes, metodos)).toHaveLength(1);
  });

  it("o modo da forma recorta: em divergência a pesquisadora só tem o brainstorming, que não pede nada", () => {
    expect(sugestoesDeValidacao(spec({ primitive: "parallel-diverge" }), membros, agentes, metodos)).toEqual([]);
    // Sem modo conhecido (forma que o motor não mapeia) não há o que sugerir.
    expect(sugestoesDeValidacao(spec({ primitive: "round-robin" }), membros, agentes, metodos)).toEqual([]);
  });

  it("o modo do vínculo vence o do método; sem modo no vínculo vale o do método", () => {
    const soAbertura = agente("pesquisadora", [["target-group", ["opening"]]]);
    expect(sugestoesDeValidacao(spec(), membros, [soAbertura, analista], metodos)).toEqual([]);
    const semModo = agente("pesquisadora", [["target-group", []]]);
    expect(sugestoesDeValidacao(spec(), membros, [semModo, analista], metodos)).toHaveLength(1);
  });

  it("método sem a chave não sugere nada", () => {
    const semChave = metodo("target-group", { name: "Grupo-alvo" });
    expect(sugestoesDeValidacao(spec(), membros, agentes, [semChave])).toEqual([]);
  });
});

describe("grau, pausa e texto", () => {
  it("uma obrigatória puxa o conjunto para `sempre`; só sugeridas dão `manual`", () => {
    const todos = sugestoesDeValidacao(spec({ participants: ["all"] }), membros, agentes, metodos);
    expect(grauDasSugestoes(todos)).toBe("obrigatoria");
    expect(pausaSugerida(todos)).toBe("sempre");
    const so = sugestoesDeValidacao(spec(), membros, agentes, metodos);
    expect(pausaSugerida(so)).toBe("manual");
    expect(pausaSugerida([])).toBeNull();
  });

  it("o texto nomeia quem e o quê, em terceira pessoa, e traz o motivo do primeiro", () => {
    const so = sugestoesDeValidacao(spec(), membros, agentes, metodos);
    expect(textoDaSugestao(so)).toBe(
      "pesquisadora pode usar Grupo-alvo, que pede validação do usuário. Só o usuário conhece os beneficiários.",
    );
    const todos = sugestoesDeValidacao(spec({ participants: ["all"] }), membros, agentes, metodos);
    expect(textoDaSugestao(todos)).toMatch(/^pesquisadora e analista podem usar Grupo-alvo e Critérios-guia, que pedem validação do usuário\./);
    expect(textoDaSugestao([])).toBe("");
  });
});

describe("comValidacaoSugerida (o preset de quem nasce)", () => {
  it("liga a validação na fase que não para e tem quem pede o usuário", () => {
    const nova = comValidacaoSugerida(spec(), membros, agentes, metodos);
    expect(pausaDaFase(nova)).toBe("manual");
    expect(nova.participation).toBe("gate");
    expect(nova.hitl).toBe(true);
  });

  it("obrigatória nasce com a pausa obrigatória", () => {
    const nova = comValidacaoSugerida(spec({ participants: ["analyst"] }), membros, agentes, metodos);
    expect(pausaDaFase(nova)).toBe("sempre");
    expect(nova.gateRequired).toBe(true);
  });

  it("fase que já declara a resposta não é tocada, e sem sugestão nada muda", () => {
    const declarada = spec({ participation: "none" });
    expect(comValidacaoSugerida(declarada, membros, agentes, metodos)).not.toBe(declarada);
    /* `participation: none` explícito ainda é "não para": o preset só respeita
       quem já PARA. A fase declarada como parando fica como está. */
    const para = spec({ participation: "gate", hitl: true });
    expect(comValidacaoSugerida(para, membros, agentes, metodos)).toBe(para);
    const semNada = spec({ primitive: "parallel-diverge" });
    expect(comValidacaoSugerida(semNada, membros, agentes, metodos)).toBe(semNada);
  });
});
