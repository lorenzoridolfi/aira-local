/**
 * phase-module — o módulo da fase como derivação pura, sobre o comitê de crise
 * (enquadramento só do orquestrador · deliberação de 3 panelists · síntese).
 */

import { describe, it, expect } from "vitest";

import { describePhase, facesByRole } from "./phase-module";
import { loadStudioCorpus } from "../../lib/studio-fixture";
import type { StudioAgent } from "../../lib/studio-types";

const corpus = loadStudioCorpus();
const recipe = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const squad = corpus.squads.find((s) => s.slug === "comite-de-crise-risco")!;
const agentsBySlug = new Map<string, StudioAgent>(corpus.agents.map((a) => [a.slug, a]));
const fases = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal);

const descreve = (i: number, s = squad) =>
  describePhase({ phase: fases[i], index: i + 1, roles: recipe.roles, squad: s, agentsBySlug });

describe("describePhase", () => {
  it("fase sem assento é do orquestrador, e o pé não fala da pausa", () => {
    const enquadramento = descreve(0);
    expect(enquadramento.orchestrator).toBe(true);
    expect(enquadramento.faces).toEqual([]);
    expect(enquadramento.whoLabel).toBe("orquestrador");
    // A pausa saiu dos chips em 2026-09-04. Quem diz se a fase para com você é
    // o switch Manual/Auto do card — e ele, além de dizer, muda. O nome interno
    // do checkpoint ("gate framing") saiu junto: inglês de motor no pé de um
    // card em português. Os dois continuam no dado e na aba Code.
    const rotulos = enquadramento.chips.map((c) => c.label);
    expect(rotulos).not.toContain("você decide");
    expect(rotulos.some((l) => l.startsWith("gate "))).toBe(false);
    expect(rotulos).toContain("sem teto");
    expect(enquadramento.index).toBe(1);
  });

  it("fase com assento mostra os rostos de quem senta", () => {
    const deliberacao = descreve(1);
    expect(deliberacao.faces).toHaveLength(3);
    expect(deliberacao.faces.every((f) => Boolean(f.avatarSrc))).toBe(true);
    expect(deliberacao.whoLabel).toBe("1 assento · 3 agentes");
    expect(deliberacao.chips).toContainEqual({ label: "sem teto", tone: "off" });
    expect(deliberacao.orchestrator).toBe(false);
  });

  it("assento vago aparece na frase e a tarefa vazia no pé", () => {
    const semNinguem = descreve(1, { ...squad, members: [] });
    expect(semNinguem.faces).toEqual([]);
    expect(semNinguem.whoLabel).toBe("1 assento · 0 agentes · 1 vago");
    const semTarefa = describePhase({
      phase: { ...fases[1], spec: { ...fases[1].spec, tasks: {} } },
      index: 2,
      roles: recipe.roles,
      squad,
      agentsBySlug,
    });
    /* TRÊS, e não uma: a conta é por AGENTE desde 2026-09-10, e o `panelist`
       desta fase é dividido por três painelistas. Contar o assento dizia "1
       tarefa vazia" onde faltam três textos — um por pessoa, que é como a
       lista de participantes passou a se editar. */
    expect(semTarefa.chips).toContainEqual({ label: "3 tarefas vazias", tone: "off" });
    expect(semTarefa.fill).toBe("vazio");
  });

  it("quem herda a tarefa do assento não conta como vazio", () => {
    /* A fase 2 do corpus declara `tasks: { panelist: … }` e mais ninguém. Os
       três painelistas não têm chave própria e mesmo assim falam: o texto do
       assento é o deles enquanto não houver o seu. Marcá-los como vazios diria
       que falta escrever o que já está escrito. */
    const herdando = descreve(1);
    expect(herdando.chips.some((c) => c.label.endsWith("tarefa vazia"))).toBe(false);
    expect(herdando.chips.some((c) => c.label.endsWith("tarefas vazias"))).toBe(false);
    expect(herdando.fill).toBe("cheio");
  });

  it("participar é por AGENTE: um slug em `participants` traz só ele", () => {
    /* A forma nova, que a tela escreve desde 10/09. A antiga (`[panelist]`) e
       esta convivem de propósito — o corpus só muda de forma quando alguém
       edita a fase. */
    const so = descreve(1);
    const primeiro = so.faces[0].slug;
    const um = describePhase({
      phase: { ...fases[1], spec: { ...fases[1].spec, participants: [primeiro] } },
      index: 2,
      roles: recipe.roles,
      squad,
      agentsBySlug,
    });
    expect(um.faces.map((f) => f.slug)).toEqual([primeiro]);
    expect(um.whoLabel).toBe("1 assento · 1 agente");
    expect(um.lanes.map((l) => l.face?.slug)).toEqual([primeiro]);
  });

  it("fase em paralelo abre uma raia por agente; síntese e enquadramento não", () => {
    const enquadramento = descreve(0);
    // Só o orquestrador conduz: uma raia, e por isso continua um card só.
    expect(enquadramento.lanes.map((l) => l.name)).toEqual(["orquestrador"]);
    expect(enquadramento.parallel).toBe(false);

    const deliberacao = descreve(1);
    expect(deliberacao.parallel).toBe(true);
    // O orquestrador não entra na pilha quando há assentos: numa fase `fanout`
    // ele consolida o que as raias produziram, não corre ao lado delas.
    expect(deliberacao.lanes.some((l) => l.orchestrator)).toBe(false);
    expect(deliberacao.lanes.map((l) => l.name)).toEqual(
      deliberacao.faces.map((f) => f.name),
    );
    expect(deliberacao.lanes.every((l) => l.roleId === "panelist")).toBe(true);

    // A síntese é convergência: um caminho só, nunca pilha.
    expect(descreve(2).parallel).toBe(false);
  });

  it("a pilha segue a execução, não a família", () => {
    const comPrimitiva = (primitive: string) =>
      describePhase({
        phase: { ...fases[1], spec: { ...fases[1].spec, primitive } },
        index: 2,
        roles: recipe.roles,
        squad,
        agentsBySlug,
      });
    // Convergir com três agentes sentados roda três lentes ao mesmo tempo.
    expect(comPrimitiva("converge-decision-matrix").parallel).toBe(true);
    // A triagem é fanout na família e roda só com o orquestrador, mesmo com assento.
    expect(comPrimitiva("frame-challenge").parallel).toBe(false);
  });

  it("assento vago vira raia vazia — some do desenho seria esconder o buraco", () => {
    const semNinguem = descreve(1, { ...squad, members: [] });
    expect(semNinguem.lanes).toEqual([
      { key: "panelist#vago", roleId: "panelist", name: "sem agente", vacant: true },
    ]);
    // Uma raia só: a fase volta a ser um card.
    expect(semNinguem.parallel).toBe(false);
  });

  it("o preenchimento segue a regra da árvore (orquestrador conta)", () => {
    expect(descreve(0).fill).toBe("cheio");
    expect(descreve(2).fill).toBe("cheio");
  });
});

describe("facesByRole", () => {
  it("agrupa os rostos por assento, na ordem do manifesto", () => {
    const porAssento = facesByRole(squad, agentsBySlug);
    expect(Object.keys(porAssento)).toEqual(["panelist"]);
    expect(porAssento.panelist.map((f) => f.name)).toEqual(
      squad.members.map((m) => agentsBySlug.get(m.agentSlug)!.name),
    );
  });
});
