/**
 * cast — escalar alguém num assento, como transformação pura.
 *
 * O que se afirma aqui é o ORDINAL, porque ele é a ordem do arquivo:
 * "`ordinal` é posição, não conteúdo" (`paresDosMembros`, que escreve o
 * manifesto). Duas pessoas com o mesmo ordinal deixam a mesa sem ordem
 * definida — e desde que a raia do canvas se arrasta, ordem é dado.
 */

import { describe, it, expect } from "vitest";

import { assentoLivre, assentoNovo, comAssento, comMembro, semAssento } from "./cast";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { StudioAgent, StudioSquad } from "../lib/studio-types";

const corpus = loadStudioCorpus();
const squad = corpus.squads.find((s) => s.slug === "comite-de-crise-risco")!;
const recipe = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const agente = corpus.agents.find((a) => !squad.members.some((m) => m.agentSlug === a.slug))!;

const ordinais = (s: StudioSquad) => s.members.map((m) => m.ordinal);

describe("comMembro", () => {
  it("o novo entra no fim da mesa", () => {
    const depois = comMembro(squad, "panelist", agente.slug);
    expect(depois.members).toHaveLength(squad.members.length + 1);
    const ultimo = depois.members[depois.members.length - 1];
    expect(ultimo.agentSlug).toBe(agente.slug);
    expect(ultimo.ordinal).toBe(Math.max(...ordinais(squad)) + 1);
  });

  /* O buraco no meio é o caso que `members.length` errava: sai quem tinha o
     ordinal 1, e o próximo nasceria com 2 — que já é de outro. */
  it("depois de alguém sair do meio, o ordinal do novo não colide", () => {
    const semOMeio: StudioSquad = {
      ...squad,
      members: squad.members.filter((m) => m.ordinal !== 1),
    };
    const depois = comMembro(semOMeio, "panelist", agente.slug);
    expect(new Set(ordinais(depois)).size).toBe(depois.members.length);
    expect(Math.max(...ordinais(depois))).toBe(
      depois.members.find((m) => m.agentSlug === agente.slug)!.ordinal,
    );
  });

  it("na mesa vazia o primeiro é zero", () => {
    const depois = comMembro({ ...squad, members: [] }, "panelist", agente.slug);
    expect(ordinais(depois)).toEqual([0]);
  });
});

describe("assentoNovo e assentoLivre", () => {
  it("o id do assento sai do slug do agente, e desvia quando já existe", () => {
    const um = assentoNovo(agente, recipe.roles);
    expect(um.roleId).toBe(agente.slug);
    const dois = assentoNovo(agente, [...recipe.roles, um]);
    expect(dois.roleId).toBe(`${agente.slug}-2`);
    expect(assentoLivre(agente.slug, [...recipe.roles, um, dois])).toBe(`${agente.slug}-3`);
  });

  /* Mesmo motivo do membro: o ordinal do assento é `max + 1`, e não a
     quantidade — remover um do meio faria o próximo nascer colidindo. */
  it("o ordinal do assento novo não colide com os que ficaram", () => {
    const comBuraco = recipe.roles.filter((r) => r.ordinal !== 0);
    const novo = assentoNovo(agente, comBuraco);
    expect(comBuraco.every((r) => r.ordinal !== novo.ordinal)).toBe(true);
  });

  it("o assento entra na receita sem tocar nas fases", () => {
    const novo = assentoNovo(agente, recipe.roles);
    const depois = comAssento(recipe, novo);
    expect(depois.roles).toHaveLength(recipe.roles.length + 1);
    expect(depois.phases).toBe(recipe.phases);
  });
});

describe("as duas escritas são independentes", () => {
  /* O assento mora na RECEITA e quem senta nele mora no MANIFESTO — escalar
     alguém num assento novo é uma escrita em cada objeto, nunca uma só. */
  it("comMembro não mexe na receita, comAssento não mexe no squad", () => {
    const agenteFora = agente as StudioAgent;
    const novo = assentoNovo(agenteFora, recipe.roles);
    expect(comAssento(recipe, novo).roles).not.toBe(recipe.roles);
    expect(comMembro(squad, novo.roleId, agenteFora.slug).members).not.toBe(squad.members);
    expect(comMembro(squad, novo.roleId, agenteFora.slug).recipeSlug).toBe(squad.recipeSlug);
  });
});

/* Daily de 22/10: tirar o último agente de um assento tira o assento, e as fases
   param de endereçá-lo, pelo assento e pelo slug de quem sentava. */
describe("semAssento", () => {
  const fase = recipe.phases[0];
  const comEndereco = {
    ...recipe,
    phases: [
      {
        ...fase,
        spec: {
          ...fase.spec,
          participants: ["validador", "ana", "outro"],
          tasks: { validador: "x", ana: "y", outro: "z" },
          inject: { ...(fase.spec.inject ?? {}), web: { ana: { pergunta: "", qualquerFonte: true, sites: [] } } },
        },
      },
      ...recipe.phases.slice(1),
    ],
    roles: [...recipe.roles, { roleId: "validador", archetype: "expert", hint: "", minCount: null, maxCount: null, ordinal: 99 }],
  } as typeof recipe;

  it("o assento sai do processo e das fases, pelos dois endereços", () => {
    const depois = semAssento(comEndereco, "validador", "ana");
    expect(depois.roles.some((r) => r.roleId === "validador")).toBe(false);
    const spec = depois.phases[0].spec;
    expect(spec.participants).toEqual(["outro"]);
    expect(spec.tasks).toEqual({ outro: "z" });
    expect(spec.inject?.web ?? null).toBeNull();
  });

  it("a fase que não citava o assento continua o mesmo objeto", () => {
    const depois = semAssento(comEndereco, "validador", "ana");
    expect(depois.phases[1]).toBe(comEndereco.phases[1]);
  });
});
