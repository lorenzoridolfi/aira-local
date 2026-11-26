/**
 * As derivações do plano, sobre a FIXTURE REAL — o corpus é a única fonte que
 * não pode ser ajustada para o teste passar.
 *
 * O comitê de crise é o caso do wireframe: três fases, a do meio com três
 * assentos em paralelo, a última escrevendo o entregável inteiro.
 */

import { describe, it, expect } from "vitest";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { StudioRecipe, StudioSquad } from "../lib/studio-types";
import { deliverableItems, entryPoints, fasesEmOrdem, pausasDe, planBlockStates } from "./plan-summary";

const corpus = loadStudioCorpus();
const crise = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const squadDaCrise = corpus.squads.find((s) => s.recipeSlug === crise.slug)!;

describe("plan-summary", () => {
  /* O roteiro de chat mora no bloco 5 (29/10): a proposta da Flint à espera entra no
     resumo; validada, some. */
  it("o bloco da verificação conta as mensagens do roteiro a validar", () => {
    const linha = (id: string, validada: boolean) => ({
      id, momento: "entrega" as const, fase: null, mensagem: "m", esperado: "e", validada,
    });
    const estado = (squad: StudioSquad) =>
      planBlockStates(squad, crise).find((b) => b.id === "verificacao")!.status;

    expect(estado(squadDaCrise)).not.toMatch(/a validar/);
    expect(estado({ ...squadDaCrise, chatScript: [linha("a", false), linha("b", false)] })).toMatch(
      / · 2 mensagens a validar$/,
    );
    expect(estado({ ...squadDaCrise, chatScript: [linha("a", true)] })).not.toMatch(/a validar/);
  });

  it("as fases saem por ordinal, e não pela posição no array", () => {
    const embaralhado: StudioRecipe = { ...crise, phases: [...crise.phases].reverse() };
    expect(fasesEmOrdem(embaralhado).map((p) => p.ordinal)).toEqual(
      [...crise.phases].map((p) => p.ordinal).sort((a, b) => a - b),
    );
  });

  it("a fase que escreve o entregável inteiro vira um bloco por campo", () => {
    const itens = deliverableItems(crise, squadDaCrise);
    const daSintese = itens.filter((i) => i.fromPhase.index === 3);
    // `(raiz)` + per_unit de 4 campos = 4 blocos, não um item chamado "raiz".
    expect(daSintese.map((i) => i.name)).toEqual([
      "Leitura transversal",
      "Contexto uma linha",
      "Mapa impactos",
      "Recomendacao estrategica",
    ]);
    for (const item of daSintese) expect(item.fields).toEqual([]);
  });

  it("o bloco da deliberação carrega os campos e diz que é uma linha por agente", () => {
    const matriz = deliverableItems(crise, squadDaCrise).find((i) => i.fromPhase.index === 2)!;
    expect(matriz.name).toBe("Matriz impacto");
    expect(matriz.fields).toEqual(["lente", "impactos", "efeitos", "recomendacoes"]);
    expect(matriz.perAgent).toBe(true);
    expect(matriz.backstage).toBe(false);
  });

  it("bloco com caminho é bastidor, e o rótulo é só o último trecho", () => {
    const sprint = corpus.recipes.find((r) => r.slug === "concept-ideation-sprint")!;
    const doSprint = corpus.squads.find((s) => s.recipeSlug === sprint.slug)!;
    const bastidor = deliverableItems(sprint, doSprint).find((i) => i.backstage)!;
    expect(bastidor).toBeTruthy();
    expect(bastidor.name).not.toContain(".");
    expect(bastidor.name[0]).toBe(bastidor.name[0].toUpperCase());
  });

  it("fase sem readout_block não entrega bloco nenhum", () => {
    const semBloco: StudioRecipe = {
      ...crise,
      phases: crise.phases.map((p) => ({ ...p, spec: { ...p.spec, fields: null } })),
    };
    expect(deliverableItems(semBloco, squadDaCrise)).toEqual([]);
  });

  it("onde você entra lista TODAS as fases, e só as com interação humana têm motivo", () => {
    const pontos = entryPoints(crise);
    expect(pontos).toHaveLength(crise.phases.length);
    expect(pontos.map((p) => p.index)).toEqual([1, 2, 3]);
    for (const p of pontos) {
      if (p.mode === "none") {
        expect(p.modeLabel).toBe("Sem interação humana");
        expect(p.reason).toBe("");
      } else {
        expect(p.reason).not.toBe("");
      }
    }
    // A primeira do comitê é `participacao: gate`.
    expect(pontos[0].modeLabel).toBe("Decido");
    expect(pausasDe(crise)).toBe(
      pontos.filter((p) => ["gate", "contribute", "collaborate"].includes(p.mode)).length,
    );
  });

  it("quem só acompanha está na fase, mas não conta como pausa", () => {
    const acompanhada: StudioRecipe = {
      ...crise,
      phases: crise.phases.map((p) => ({
        ...p,
        spec: { ...p.spec, participation: "observe", hitl: false },
      })),
    };
    expect(entryPoints(acompanhada).every((p) => p.reason !== "")).toBe(true);
    expect(pausasDe(acompanhada)).toBe(0);
  });

  it("todo processo do corpus atravessa as derivações sem quebrar", () => {
    for (const recipe of corpus.recipes) {
      const dono = corpus.squads.find((s) => s.recipeSlug === recipe.slug) ?? squadDaCrise;
      expect(() => deliverableItems(recipe, dono)).not.toThrow();
      expect(entryPoints(recipe)).toHaveLength(recipe.phases.length);
    }
  });
  describe("planBlockStates · a ordem de preenchimento", () => {
    const vazio: StudioRecipe = {
      slug: "r",
      name: "",
      backbone: "",
      readoutTemplate: null,
      roles: [],
      phases: [],
    };
    const emBranco = {
      members: [],
      qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
      objectiveChain: { goal: "", decision: "", truth: "" },
    } as unknown as StudioSquad;
    const disponiveis = (s: StudioSquad, r: StudioRecipe) =>
      planBlockStates(s, r)
        .filter((b) => b.disponivel)
        .map((b) => b.id);

    it("sem decisão, só o Sobre está disponível", () => {
      expect(disponiveis(emBranco, vazio)).toEqual(["sobre"]);
    });

    it("com decisão, Mesa e Processo abrem JUNTOS: o processo declara os assentos da mesa", () => {
      const s = { ...emBranco, objectiveChain: { goal: "", decision: "x", truth: "" } };
      expect(disponiveis(s, vazio)).toEqual(["sobre", "mesa", "processo"]);
    });

    /* A Verificação entrou no grupo em 2026-09-10 (noite): nunca pendente,
       como os outros dois, e respondida quando o processo existe. Até ali ela
       esperava a mesa, porque `null` contava como pergunta sem resposta. */
    it("processo com fases e mesa vazia: Entregável e Verificação já têm resposta (dependem das fases)", () => {
      const s = { ...emBranco, objectiveChain: { goal: "", decision: "x", truth: "" } };
      const r = { ...vazio, phases: crise.phases };
      expect(disponiveis(s, r)).toEqual([
        "sobre",
        "mesa",
        "processo",
        "entregavel",
        "verificacao",
      ]);
    });

    it("mesa e processo respondidos abrem o resto de uma vez", () => {
      const s = {
        ...emBranco,
        objectiveChain: { goal: "", decision: "x", truth: "" },
        members: [{ role: "a", agentSlug: "b", dossierSlug: null, ordinal: 0 }],
      };
      const r = { ...vazio, phases: crise.phases };
      expect(disponiveis(s, r)).toEqual([
        "sobre",
        "mesa",
        "processo",
        "entregavel",
        "verificacao",
      ]);
    });

    /* As regras da mesa entraram no resumo da Mesa em 2026-09-11, quando a
       postura saiu do bloco Orquestrador. Só aparecem quando há alguma. */
    it("o resumo da Mesa conta os agentes e, quando há, as regras", () => {
      const semRegras = { ...squadDaCrise, posture: [] };
      const mesa = (s: StudioSquad) => planBlockStates(s, crise).find((b) => b.id === "mesa")!.status;
      expect(mesa(semRegras)).toMatch(/^\d+ agentes$/);
      expect(mesa({ ...squadDaCrise, posture: ["nunca prometa prazo"] })).toMatch(/^\d+ agentes · 1 regra$/);
      expect(mesa({ ...squadDaCrise, posture: ["a", "b"] })).toMatch(/^\d+ agentes · 2 regras$/);
    });

    /* Respondido é DECLARADO (2026-09-10, fim do dia): "Ligada" com
       "Dimensões padrão" é modo suportado (sem rubrica o juiz aplica as seis
       canônicas), e o bloco não pode ficar pendente por isso. Antes ficava,
       e a tela dizia "sem critério" para uma verificação que ia rodar. */
    it("a verificação ligada sem rubrica está respondida, e o resumo diz contra o quê", () => {
      const ligada = {
        ...squadDaCrise,
        qualityGate: { enabled: true, rubric: null, grounding: null, judgeModel: null, samples: null },
      };
      const bloco = planBlockStates(ligada, crise).find((b) => b.id === "verificacao")!;
      expect(bloco.pendente).toBe(false);
      expect(bloco.respondido).toBe(true);
      expect(bloco.status).toBe("ligada · dimensões padrão");
      const desligada = { ...ligada, qualityGate: { ...ligada.qualityGate, enabled: false } };
      expect(planBlockStates(desligada, crise).find((b) => b.id === "verificacao")!.status).toBe("desligada");
    });

    /* Nunca pendente (2026-09-10, noite): `null` é desligada na sessão e o
       interruptor mostra isso. O segmento tinha o gesto de confirmar o
       desligado; o Switch não, e cobrar a resposta obrigaria a ligar e
       desligar só para calar o sumário. */
    it("a verificação não declarada diz desligada e não fica pendente", () => {
      const naoDeclarada = {
        ...squadDaCrise,
        qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
      };
      const bloco = planBlockStates(naoDeclarada, crise).find((b) => b.id === "verificacao")!;
      expect(bloco.status).toBe("desligada");
      expect(bloco.pendente).toBe(false);
      expect(bloco.respondido).toBe(true);
    });

    /* O entregável nunca é pendente: sem forma o motor entrega em markdown, e
       o resumo diz isso em vez de cobrar uma escolha que não existe. */
    it("o entregável sem forma diz markdown, e com escolha conta os componentes", () => {
      const semForma = { ...squadDaCrise, deliverableModules: ["a", "b"] };
      const r = { ...crise, readoutTemplate: null };
      const bloco = planBlockStates(semForma, r).find((b) => b.id === "entregavel")!;
      expect(bloco.pendente).toBe(false);
      expect(bloco.status).toBe("markdown");
      const comForma = { ...crise, readoutTemplate: "library/visual-artifacts/readout-crisis.html" };
      expect(planBlockStates(semForma, comForma).find((b) => b.id === "entregavel")!.status).toBe("2 componentes");
      expect(
        planBlockStates({ ...semForma, deliverableModules: [] }, comForma).find((b) => b.id === "entregavel")!.status,
      ).toBe("pela estrutura");
    });

    it("um squad da biblioteca não esconde nada, mesmo sem decisão: o que tem resposta fica", () => {
      // Nenhum squad do corpus declara decisão. Esconder a mesa deles por isso
      // seria punir quem já respondeu o resto.
      expect(planBlockStates(squadDaCrise, crise).every((b) => b.disponivel)).toBe(true);
    });

    /* Até 10/09 (noite) a verificação não declarada era o exemplo de bloco
       VAZIO posterior, e ficava escondida. Deixou de ser vazio: `null` é
       desligada, e com o processo existindo o bloco está respondido. */
    it("num squad da biblioteca sem decisão, nem a verificação não declarada fica escondida", () => {
      const semVerificacao = {
        ...squadDaCrise,
        qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
      };
      const escondidos = planBlockStates(semVerificacao, crise)
        .filter((b) => !b.disponivel)
        .map((b) => b.id);
      expect(escondidos).toEqual([]);
    });
  });
});
