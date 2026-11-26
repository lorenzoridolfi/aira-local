/**
 * O seam corpus→vitrine sobre a FIXTURE REAL: o que o card recebe tem de ser o
 * que o manifesto diz, não uma aproximação simpática.
 */

import { describe, it, expect } from "vitest";
import { loadStudioCorpus } from "./studio-fixture";
import {
  studioAgentToExpert,
  studioAgentsToExperts,
  studioSquadToExpertSquad,
} from "./studio-to-vitrine";

const corpus = loadStudioCorpus();

describe("studioSquadToExpertSquad", () => {
  it("preserva identidade e contagem do MANIFESTO (não a da vitrine)", () => {
    for (const squad of corpus.squads) {
      const vitrine = studioSquadToExpertSquad(squad);
      expect(vitrine.id).toBe(squad.slug);
      expect(vitrine.name).toBe(squad.name);
      expect(vitrine.mission).toBe(squad.description);
      // O orquestrador NÃO entra: a vitrine soma +1, o autor vê o documento.
      expect(vitrine.members).toHaveLength(squad.members.length);
      expect(vitrine.leadTitle).toBe(squad.orchestratorTitle);
    }
  });

  it("ordena os membros por ordinal, e não pela ordem do JSON", () => {
    const squad = corpus.squads.find((s) => s.members.length > 1)!;
    const embaralhado = {
      ...squad,
      members: [...squad.members].sort((a, b) => b.ordinal - a.ordinal),
    };
    const esperado = [...squad.members]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((m) => m.agentSlug);
    expect(studioSquadToExpertSquad(embaralhado).members.map((m) => m.expertId)).toEqual(
      esperado,
    );
  });

  it("leadId é quem sintetiza; sem sintetizador cai no primeiro membro", () => {
    const squad = corpus.squads.find((s) => s.synthesizerAgent)!;
    expect(studioSquadToExpertSquad(squad).leadId).toBe(squad.synthesizerAgent);

    const semSintetizador = { ...squad, synthesizerAgent: null };
    const primeiro = [...squad.members].sort((a, b) => a.ordinal - b.ordinal)[0];
    expect(studioSquadToExpertSquad(semSintetizador).leadId).toBe(primeiro.agentSlug);
  });

  it("cada assento leva os métodos do agente, na ordem do repertório", () => {
    /* `skillIds` é o recorte da ficha (`AgentCard`): vazio, ela mostra
       "Métodos" sem nenhum. É o que o catálogo do motor manda
       (`catalog_squads._membros`): o repertório inteiro do agente. */
    const squad = corpus.squads.find((s) =>
      s.members.some((m) =>
        corpus.agents.find((a) => a.slug === m.agentSlug)?.methodBindings.length,
      ),
    )!;
    const vitrine = studioSquadToExpertSquad(squad, null, corpus.agents);
    for (const membro of vitrine.members) {
      const agente = corpus.agents.find((a) => a.slug === membro.expertId)!;
      const esperado = [...agente.methodBindings]
        .sort((a, b) => a.ordinal - b.ordinal)
        .map((b) => b.methodSlug);
      expect(membro.skillIds).toEqual(esperado);
    }
    expect(vitrine.members.some((m) => m.skillIds.length > 0)).toBe(true);
  });

  it("elenco vazio não quebra o card: leadId vira string vazia", () => {
    const vazio = { ...corpus.squads[0], synthesizerAgent: null, members: [] };
    expect(studioSquadToExpertSquad(vazio).leadId).toBe("");
  });

  it("não inventa categoria — o badge do autor é a situação, não o tema", () => {
    expect(studioSquadToExpertSquad(corpus.squads[0]).category).toBeUndefined();
  });

  it("todo membro do elenco é resolvível no pool de experts adaptado", () => {
    const pool = studioAgentsToExperts(corpus.agents);
    const ids = new Set(pool.map((e) => e.id));
    for (const squad of corpus.squads) {
      const vitrine = studioSquadToExpertSquad(squad);
      // Se um membro não resolve, o card PERDE gente em silêncio (`.find` →
      // undefined). O corpus é fechado: isso não pode acontecer.
      for (const m of vitrine.members) expect(ids.has(m.expertId)).toBe(true);
    }
  });
});

describe("studioAgentToExpert", () => {
  it("é determinístico: o mesmo agente não troca de cara entre renders", () => {
    const agente = corpus.agents[0];
    const a = studioAgentToExpert(agente);
    const b = studioAgentToExpert(agente);
    expect({ sexo: a.sexo, idade: a.idade, tone: a.tone }).toEqual({
      sexo: b.sexo,
      idade: b.idade,
      tone: b.tone,
    });
  });

  it("reaproveita a ilustração oficial quando o nome canônico casa", () => {
    const comIlustracao = corpus.agents
      .map((a) => studioAgentToExpert(a))
      .filter((e) => e.avatarUrl);
    // O corpus e o catálogo compartilham os nomes canônicos; se NENHUM casar, o
    // caminho de avatar quebrou (renome no catálogo, por exemplo) e o card
    // inteiro cai no DiceBear sem ninguém notar.
    expect(comIlustracao.length).toBeGreaterThan(0);
  });

  it("skills fica vazio — habilidade é da vitrine, não existe no corpus", () => {
    for (const e of studioAgentsToExperts(corpus.agents)) expect(e.skills).toEqual([]);
  });
});
