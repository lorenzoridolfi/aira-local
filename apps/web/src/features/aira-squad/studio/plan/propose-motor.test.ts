/**
 * propose-motor — a resposta do motor no contrato do plano, e a reserva.
 *
 * O que se pina: a tradução (assento → `roleId`, fase → `StudioPhase` do
 * `SPEC_BASE`, lacuna → agente novo em rascunho, síntese alimentando o
 * entregável), o corpo do pedido, e que o motor fora do ar cai no stub sem
 * a tela saber.
 */

import { describe, expect, it, vi } from "vitest";

import { apiFetch } from "@/lib/api";
import { loadStudioCorpus } from "../lib/studio-fixture";
import { loadModulosCorpus } from "../lib/modulos";
import type { EntradaDaProposta, ProporSquad } from "./proposal";
import {
  comReserva,
  completarDoMotor,
  corpoDoPedido,
  proporDoMotor,
  propostaDoMotor,
  type PropostaDoMotor,
} from "./propose-motor";
import type { SquadDaTela } from "./squad-da-tela";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

const corpus = loadStudioCorpus();
const acervo = {
  agents: corpus.agents,
  recipes: corpus.recipes,
  squads: corpus.squads,
  modulos: loadModulosCorpus(),
};
const entrada: EntradaDaProposta = {
  objectiveChain: { goal: " crescer ", decision: "onde investir", truth: "saber o custo" },
  description: "comitê",
  context: "BCB e Open Finance",
  anexos: [],
};

const RESPOSTA: PropostaDoMotor = {
  resumo: "Comitê enxuto",
  baseadoEm: { squad: "opportunity-committee", nome: "Comitê de Oportunidades", motivo: "perto" },
  assentos: [
    { assento: "mercado", foco: "Tamanho e tração", arquetipo: "expert", agente: "analista-de-mercado", novo: null, motivo: "faz o sizing" },
    { assento: "regulacao", foco: "Regulação do BCB", arquetipo: "stakeholder", agente: null, novo: { nome: "Regulador", descricao: "Lê a norma" }, motivo: "falta no acervo" },
  ],
  fases: [
    { slug: "leitura", nome: "Leitura", primitiva: "parallel-inquiry", participantes: ["mercado", "regulacao"], tarefa: "Ler", motivo: "abre" },
    { slug: "sintese", nome: "Síntese", primitiva: "synthesis", participantes: [], tarefa: "Fechar", motivo: "fecha" },
  ],
  entregavel: {
    template: "library/visual-artifacts/readout-opportunity-committee.html",
    modulos: ["matriz-de-priorizacao"],
    motivo: "o que o elenco traz",
  },
};

describe("corpoDoPedido", () => {
  it("leva os cinco campos do bloco 1, sem espaços nas pontas", () => {
    expect(corpoDoPedido(entrada)).toEqual({
      decisao: "onde investir",
      objetivo: "crescer",
      verdade: "saber o custo",
      contexto: "BCB e Open Finance",
      descricao: "comitê",
    });
  });
});

describe("propostaDoMotor", () => {
  const p = propostaDoMotor(RESPOSTA, corpus.agents, "onde investir");

  it("é uma proposta do motor, com processo próprio e o resumo dizendo de onde partiu", () => {
    expect(p.origem).toBe("motor");
    expect(p.resumo).toBe("Comitê enxuto (a partir de Comitê de Oportunidades)");
    expect(p.processo.tipo).toBe("novo");
  });

  it("assento vira assento do processo; agente do acervo senta, lacuna nasce em rascunho", () => {
    if (p.processo.tipo !== "novo") throw new Error("esperava processo novo");
    expect(p.processo.roles.map((r) => [r.roleId, r.archetype, r.hint])).toEqual([
      ["mercado", "expert", "Tamanho e tração"],
      ["regulacao", "stakeholder", "Regulação do BCB"],
    ]);
    const [mercado, regulacao] = p.elenco;
    expect(mercado.agente).toEqual({ tipo: "acervo", slug: "analista-de-mercado" });
    expect(regulacao.agente.tipo).toBe("novo");
    if (regulacao.agente.tipo !== "novo") return;
    expect(regulacao.agente.draft).toMatchObject({
      slug: "especialista-regulador",
      name: "Regulador",
      archetype: "stakeholder",
      description: "Lê a norma",
      origin: "panel",
      persona: "",
    });
  });

  it("as fases partem do SPEC_BASE, e a síntese alimenta o entregável", () => {
    if (p.processo.tipo !== "novo") throw new Error("esperava processo novo");
    const [leitura, sintese] = p.processo.phases;
    expect(leitura).toMatchObject({
      phaseId: "leitura",
      ordinal: 0,
      spec: { name: "Leitura", primitive: "parallel-inquiry", participants: ["mercado", "regulacao"], task: "Ler", rationale: { proposta: "abre" }, fields: null },
    });
    expect(sintese.spec.fields?.readoutBlock).toEqual(["matriz-de-priorizacao"]);
    expect(p.entregavel).toEqual({
      modulos: ["matriz-de-priorizacao"],
      motivo: "o que o elenco traz",
      template: "library/visual-artifacts/readout-opportunity-committee.html",
    });
  });

  it("o rascunho novo não colide com slug do acervo", () => {
    const resposta: PropostaDoMotor = {
      ...RESPOSTA,
      assentos: [{ assento: "a", foco: "Analista de mercado", arquetipo: "expert", agente: null, novo: null, motivo: "" }],
    };
    const agentes = [...corpus.agents, { ...corpus.agents[0], slug: "especialista-analista-de-mercado" }];
    const q = propostaDoMotor(resposta, agentes, "x");
    const a = q.elenco[0].agente;
    expect(a.tipo).toBe("novo");
    if (a.tipo !== "novo") return;
    expect(a.draft.slug).toBe("especialista-analista-de-mercado-2");
    expect(a.draft.description).toBe("Proposto para: x");
  });
});

describe("proporDoMotor", () => {
  it("chama a rota com token, cliente e o corpo do bloco 1", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(RESPOSTA);
    const propor = proporDoMotor({ token: "t", headers: { "x-customer-id": "c1" } });
    const [p] = await propor(entrada, acervo);
    expect(p.origem).toBe("motor");
    expect(apiFetch).toHaveBeenCalledWith("/squad/studio/propose", {
      method: "POST",
      token: "t",
      headers: { "x-customer-id": "c1" },
      body: JSON.stringify(corpoDoPedido(entrada)),
    });
  });

  it("sem token não vai à rede", async () => {
    vi.mocked(apiFetch).mockClear();
    await expect(proporDoMotor({ token: null })(entrada, acervo)).rejects.toThrow("sem identidade");
    expect(apiFetch).not.toHaveBeenCalled();
  });

  it("sem decisão devolve nada, como o stub", async () => {
    vi.mocked(apiFetch).mockClear();
    const semDecisao = { ...entrada, objectiveChain: { ...entrada.objectiveChain, decision: " " } };
    expect(await proporDoMotor({ token: "t" })(semDecisao, acervo)).toEqual([]);
    expect(apiFetch).not.toHaveBeenCalled();
  });
});

describe("comReserva", () => {
  const exemplo: ProporSquad = async () => [
    { resumo: "exemplo", origem: "exemplo", processo: { tipo: "novo", roles: [], phases: [] }, elenco: [], entregavel: { modulos: [], motivo: "" } },
  ];

  it("o motor respondendo vence", async () => {
    const motor: ProporSquad = async () => [{ ...(await exemplo(entrada, acervo))[0], origem: "motor" }];
    const [p] = await comReserva(motor, exemplo)(entrada, acervo);
    expect(p.origem).toBe("motor");
  });

  it("motor fora do ar ou vazio cai no exemplo", async () => {
    const fora: ProporSquad = async () => {
      throw new Error("502");
    };
    const vazio: ProporSquad = async () => [];
    expect((await comReserva(fora, exemplo)(entrada, acervo))[0].origem).toBe("exemplo");
    expect((await comReserva(vazio, exemplo)(entrada, acervo))[0].origem).toBe("exemplo");
  });
});

/* ── O squad da tela (AD-49) ───────────────────────────────────────────── */

const papelVago = { roleId: "regulador", archetype: "stakeholder", hint: "Regulação", minCount: 1, maxCount: 1, ordinal: 1 };
const TELA: SquadDaTela = {
  assentos: [
    { agente: "analista-de-mercado", foco: "Mercado", arquetipo: "expert" },
    { agente: null, foco: "Regulação", arquetipo: "stakeholder" },
  ],
  fases: [{ slug: "leitura", nome: "Leitura", primitiva: "parallel-inquiry", participantes: [0, 1] }],
  vagos: [{ indice: 1, papel: papelVago, fases: ["leitura"] }],
};
const RESPOSTA_COMPLETAR: PropostaDoMotor = {
  resumo: "1 assento preenchido com o acervo",
  baseadoEm: null,
  assentos: [
    { assento: "assento-1", foco: "Mercado", arquetipo: "expert", agente: "analista-de-mercado", novo: null, motivo: "" },
    { assento: "assento-2", foco: "Regulação", arquetipo: "stakeholder", agente: "cfo", novo: null, motivo: "lê a norma" },
  ],
  fases: [{ slug: "leitura", nome: "Leitura", primitiva: "parallel-inquiry", participantes: ["assento-1", "assento-2"], tarefa: "", motivo: "" }],
  entregavel: { template: null, modulos: [], motivo: "O entregável fica como está." },
  modo: "completar",
};

describe("o squad da tela no pedido", () => {
  it("rascunho em branco: o corpo é o de antes, sem `squad`", () => {
    expect(corpoDoPedido({ ...entrada, squad: null })).not.toHaveProperty("squad");
  });

  it("com squad, leva assentos e fases, sem o que é só da tela", () => {
    expect(corpoDoPedido({ ...entrada, squad: TELA }).squad).toEqual({
      assentos: TELA.assentos,
      fases: TELA.fases,
    });
  });
});

describe("completarDoMotor", () => {
  it("só os vagos, com o papel do processo de origem e as fases em que ele entra", () => {
    const proposta = completarDoMotor(RESPOSTA_COMPLETAR, TELA, corpus.agents, "decidir");
    expect(proposta.modo).toBe("completar");
    expect(proposta.processo).toEqual({ tipo: "completar", roles: [papelVago], fases: { leitura: ["regulador"] } });
    expect(proposta.elenco).toEqual([
      { roleId: "regulador", agente: { tipo: "acervo", slug: "cfo" }, motivo: "lê a norma" },
    ]);
    expect(proposta.entregavel.modulos).toEqual([]);
  });

  it("a lacuna nasce agente novo em rascunho", () => {
    const lacuna = {
      ...RESPOSTA_COMPLETAR,
      assentos: [
        RESPOSTA_COMPLETAR.assentos[0],
        { ...RESPOSTA_COMPLETAR.assentos[1], agente: null, novo: { nome: "Regulador", descricao: "Lê a norma" } },
      ],
    };
    const [assento] = completarDoMotor(lacuna, TELA, corpus.agents, "decidir").elenco;
    expect(assento.agente.tipo).toBe("novo");
    if (assento.agente.tipo === "novo") expect(assento.agente.draft.name).toBe("Regulador");
  });
});

describe("proporDoMotor com o squad da tela", () => {
  it("completar e completo chegam ao plano com o modo", async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce(RESPOSTA_COMPLETAR);
    const [completar] = await proporDoMotor({ token: "t" })({ ...entrada, squad: TELA }, acervo);
    expect(completar.modo).toBe("completar");
    expect(completar.elenco.map((a) => a.roleId)).toEqual(["regulador"]);

    vi.mocked(apiFetch).mockResolvedValueOnce({ ...RESPOSTA_COMPLETAR, modo: "completo" });
    const [completo] = await proporDoMotor({ token: "t" })({ ...entrada, squad: TELA }, acervo);
    expect(completo.modo).toBe("completo");
    expect(completo.elenco).toEqual([]);
  });

  it("no completar a falha do motor chega a quem chamou, sem o stub", async () => {
    const reserva = vi.fn<ProporSquad>(async () => []);
    const falha: ProporSquad = async () => {
      throw new Error("502");
    };
    await expect(comReserva(falha, reserva)({ ...entrada, squad: TELA }, acervo)).rejects.toThrow("502");
    expect(reserva).not.toHaveBeenCalled();
  });

  it("no compor o stub continua de reserva", async () => {
    const reserva = vi.fn<ProporSquad>(async () => []);
    const falha: ProporSquad = async () => {
      throw new Error("502");
    };
    const semFases = { ...TELA, fases: [] };
    await comReserva(falha, reserva)({ ...entrada, squad: semFases }, acervo);
    expect(reserva).toHaveBeenCalledTimes(1);
  });
});
