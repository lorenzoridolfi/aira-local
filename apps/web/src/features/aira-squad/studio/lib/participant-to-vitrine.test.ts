/**
 * Participantes → vitrine. O que importa provar: o card de um agente sai IGUAL pelas duas
 * rotas (R-6), e a persona tem o mesmo avatar que a rota do personas gera hoje.
 */

import { describe, expect, it } from "vitest";

import { generateAvatar } from "@/lib/avatar";

import { personaAvatarSrc } from "../../lib/persona-profile";
import { agenteDoCracha } from "./agent-ficha-v3";
import type { AgentResumoV3 } from "./agents-api";
import {
  agenteParaExpert,
  gruposDasPersonas,
  personaParaMembro,
} from "./participant-to-vitrine";
import type { ParticipanteAgenteV3, ParticipantePersonaV3 } from "./participants-api";
import { studioAgentToExpert } from "./studio-to-vitrine";

/** O mesmo agente nos dois formatos de fio. */
const RESUMO: AgentResumoV3 = {
  slug: "analista-de-varejo",
  name: "Analista de Varejo",
  description: "Lê o ponto de venda.",
  version: 3,
  status: "published",
  updated_at: "2026-09-30T12:00:00Z",
  archetype: "expert",
  avatar_url: "https://cdn.exemplo/analista.png",
  group: "Mercado",
  traits: ["cético", "numérico"],
};

const AGENTE: ParticipanteAgenteV3 = {
  kind: "agent",
  ref: "agent:7",
  slug: RESUMO.slug,
  name: RESUMO.name,
  description: RESUMO.description,
  avatar_url: RESUMO.avatar_url,
  group: { id: null, label: "Mercado", description: null },
  tags: RESUMO.traits,
  archetype: RESUMO.archetype,
  tenant_id: null,
};

const persona = (
  id: string,
  grupo: { id: string; label: string; description?: string | null } | null,
  extra: Partial<ParticipantePersonaV3["demographics"]> = {},
): ParticipantePersonaV3 => ({
  kind: "persona",
  ref: `persona:${id}`,
  id,
  name: `Pessoa ${id}`,
  description: null,
  avatar_url: null,
  group: grupo && { description: null, ...grupo },
  tags: [],
  tenant_id: "cli-a",
  demographics: { idade: 34, genero: "Feminino", profissao: "Gerente", cidade: "Recife", ...extra },
});

describe("agenteParaExpert", () => {
  it("dá o MESMO card que a lista de /squad/v1/agents (R-6)", () => {
    expect(agenteParaExpert(AGENTE)).toEqual(studioAgentToExpert(agenteDoCracha(RESUMO)));
  });

  it("repassa o catálogo de métodos, como a lista de agentes", () => {
    const catalogo = [{ slug: "jtbd", name: "JTBD", description: "Jobs" }];
    expect(agenteParaExpert(AGENTE, catalogo)).toEqual(
      studioAgentToExpert(agenteDoCracha(RESUMO), catalogo),
    );
  });

  it("o grupo vira o texto do rótulo; sem grupo, fica sem grupo", () => {
    expect(agenteParaExpert(AGENTE).group).toBe("Mercado");
    expect(agenteParaExpert({ ...AGENTE, group: null }).group).toBeUndefined();
  });

  it("o repertório vem do acervo: a lista de participantes não o traz", () => {
    const catalogo = [{ slug: "jtbd", name: "JTBD", description: "Jobs" }];
    const doAcervo = {
      methodBindings: [{ methodSlug: "jtbd", purpose: "achar o job", modes: [], ordinal: 0 }],
      dossierBindings: [],
    };
    expect(agenteParaExpert(AGENTE, catalogo, doAcervo).skills.map((k) => k.id)).toEqual([
      "jtbd",
    ]);
    expect(agenteParaExpert(AGENTE, catalogo).skills).toEqual([]);
  });

  it("tags viram traits, e nada de repertório sem catálogo", () => {
    const expert = agenteParaExpert(AGENTE);
    expect(expert.traits).toEqual(["cético", "numérico"]);
    expect(expert.skills).toEqual([]);
  });

  /* A lista não traz repertório: sem a ficha, a árvore e a ficha do agente diziam
     "nenhum método" de um agente que tem. */
  it("com a ficha carregada, os métodos dela viram skills, na ordem do vínculo", () => {
    const catalogo = [
      { slug: "jtbd", name: "JTBD", description: "Jobs" },
      { slug: "swot", name: "SWOT", description: "Forças" },
    ];
    const ficha = {
      methodBindings: [
        { methodSlug: "swot", purpose: "", modes: [], ordinal: 1 },
        { methodSlug: "jtbd", purpose: "enquadrar", modes: [], ordinal: 0 },
      ],
    };
    const expert = agenteParaExpert(AGENTE, catalogo, ficha);
    expect(expert.skills.map((s) => [s.id, s.name, s.description])).toEqual([
      ["jtbd", "JTBD", "enquadrar"],
      ["swot", "SWOT", "Forças"],
    ]);
    // Sem ficha, segue o card da lista.
    expect(agenteParaExpert(AGENTE, catalogo, null).skills).toEqual([]);
  });
});

describe("agenteDoCracha", () => {
  it("o que o resumo não traz nasce vazio, e o model nunca vem", () => {
    expect(agenteDoCracha(RESUMO)).toEqual({
      slug: RESUMO.slug,
      name: RESUMO.name,
      archetype: "expert",
      description: "Lê o ponto de venda.",
      model: null,
      persona: "",
      origin: "panel",
      tensions: [],
      methodBindings: [],
      dossierBindings: [],
      avatarUrl: "https://cdn.exemplo/analista.png",
      group: "Mercado",
      traits: ["cético", "numérico"],
    });
  });

  it("descrição, avatar e grupo nulos viram vazio e ausente", () => {
    const a = agenteDoCracha({ ...RESUMO, description: null, avatar_url: null, group: null });
    expect(a.description).toBe("");
    expect(a.avatarUrl).toBeUndefined();
    expect(a.group).toBeUndefined();
  });
});

describe("personaParaMembro", () => {
  it("monta o perfil do card: sexo ← genero, e a demografia", () => {
    const { user } = personaParaMembro(persona("p1", { id: "g1", label: "Varejo" }));
    expect(user).toMatchObject({
      id: "p1",
      nome: "Pessoa p1",
      sexo: "Feminino",
      idade: 34,
      profissao: "Gerente",
      cidade: "Recife",
      clusterId: "g1",
    });
  });

  it("gera o mesmo avatar que o perfil completo, para o mesmo nome, sexo e idade", () => {
    const { user } = personaParaMembro(persona("p1", { id: "g1", label: "Varejo" }));
    expect(personaAvatarSrc(user)).toBe(
      generateAvatar({ seed: "Pessoa p1", sexo: "Feminino", idade: 34 }),
    );
  });

  it("o grupo leva id, label e description", () => {
    const { group } = personaParaMembro(
      persona("p1", { id: "g1", label: "Varejo", description: "Classe C" }),
    );
    expect(group).toEqual({ id: "g1", label: "Varejo", description: "Classe C" });
  });

  it("demografia ausente não vira fato: textos vazios e idade NaN, não 0", () => {
    const { user } = personaParaMembro(
      persona("p1", { id: "g1", label: "Varejo" }, {
        idade: null,
        genero: null,
        profissao: null,
        cidade: null,
      }),
    );
    expect(user.sexo).toBe("");
    expect(user.profissao).toBe("");
    expect(user.cidade).toBe("");
    expect(Number.isNaN(user.idade)).toBe(true);
  });

  it("sem grupo no fio, ainda devolve um membro desenhável", () => {
    const membro = personaParaMembro(persona("p1", null));
    expect(membro.group).toEqual({ id: "", label: "", description: "" });
    expect(membro.user.clusterId).toBeUndefined();
  });
});

describe("gruposDasPersonas", () => {
  it("sem repetição, na ordem em que aparecem, com description", () => {
    const membros = [
      persona("p1", { id: "g2", label: "B", description: "desc B" }),
      persona("p2", { id: "g1", label: "A", description: "desc A" }),
      persona("p3", { id: "g2", label: "B", description: "desc B" }),
    ].map(personaParaMembro);
    expect(gruposDasPersonas(membros)).toEqual([
      { id: "g2", label: "B", description: "desc B" },
      { id: "g1", label: "A", description: "desc A" },
    ]);
  });
});
