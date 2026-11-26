/**
 * proporDoAcervo — o stub do assistente de composição, sobre a fixture real.
 *
 * O que se pina é o CONTRATO que o motor vai herdar, não a frase: processo
 * existente quando a decisão casa com um do acervo; três fases com a síntese
 * por último quando não casa; agente novo em rascunho quando nenhuma lente
 * cobre; entregável só do que o elenco traz.
 */

import { describe, it, expect } from "vitest";

import { loadStudioCorpus } from "../lib/studio-fixture";
import { loadModulosCorpus } from "../lib/modulos";
import { proporDoAcervo } from "./propose";
import type { EntradaDaProposta } from "./proposal";

const corpus = loadStudioCorpus();
const acervo = {
  agents: corpus.agents,
  recipes: corpus.recipes,
  squads: corpus.squads,
  modulos: loadModulosCorpus(),
};
const entrada = (decision: string, description = ""): EntradaDaProposta => ({
  objectiveChain: { goal: "", decision, truth: "" },
  description,
  context: "",
  anexos: [],
});

/* A descrição dos squads do comitê de crise na fixture fala de "stress-test de
   um cenário fictício de futuro" — é por ela que a decisão casa. */
const PERTO_DA_CRISE = "stress-test de um cenário de futuro pela lente de risco regulatório";
const LONGE_DE_TUDO = "xyzzy plugh";

describe("proporDoAcervo", () => {
  it("sem decisão devolve nada", async () => {
    expect(await proporDoAcervo(entrada(""), acervo)).toEqual([]);
  });

  it("decisão que casa com um processo do acervo reaproveita o processo e senta gente do acervo", async () => {
    const [p] = await proporDoAcervo(entrada(PERTO_DA_CRISE), acervo);
    expect(p.origem).toBe("exemplo");
    expect(p.processo.tipo).toBe("existente");
    if (p.processo.tipo !== "existente") return;
    const { recipeSlug } = p.processo;
    expect(recipeSlug).toBe("crisis-committee");
    const receita = corpus.recipes.find((r) => r.slug === recipeSlug)!;
    const assentos = new Set(receita.roles.map((r) => r.roleId));
    for (const a of assentos) {
      const min = receita.roles.find((r) => r.roleId === a)!.minCount ?? 1;
      expect(p.elenco.filter((e) => e.roleId === a).length).toBeGreaterThanOrEqual(min);
    }
    for (const a of p.elenco) {
      expect(assentos.has(a.roleId)).toBe(true);
      expect(a.motivo.length).toBeGreaterThan(0);
    }
    /* Ninguém senta duas vezes. */
    const slugs = p.elenco.map((a) => (a.agente.tipo === "acervo" ? a.agente.slug : a.agente.draft.slug));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("decisão que não casa com nenhum processo propõe três fases, com a síntese por último", async () => {
    const [p] = await proporDoAcervo(entrada(LONGE_DE_TUDO), acervo);
    expect(p.processo.tipo).toBe("novo");
    if (p.processo.tipo !== "novo") return;
    const nomes = p.processo.phases.map((f) => f.spec.name);
    expect(nomes).toEqual(["Leitura por lente", "Confronto", "Síntese"]);
    expect(p.processo.phases[2].spec.primitive).toBe("synthesis");
    expect(p.processo.phases[0].spec.participants).toEqual(p.processo.roles.map((r) => r.roleId));
    expect(p.processo.phases.every((f) => typeof f.spec.rationale.proposta === "string")).toBe(true);
    expect(p.processo.roles).toHaveLength(3);
    expect(p.elenco.map((a) => a.roleId)).toEqual(p.processo.roles.map((r) => r.roleId));
  });

  it("assento sem lente no acervo vira agente novo em rascunho", async () => {
    const [p] = await proporDoAcervo(entrada(LONGE_DE_TUDO), { ...acervo, agents: [] });
    expect(p.elenco.length).toBeGreaterThan(0);
    for (const a of p.elenco) {
      expect(a.agente.tipo).toBe("novo");
      if (a.agente.tipo !== "novo") continue;
      expect(a.agente.draft.origin).toBe("panel");
      expect(a.agente.draft.persona).toBe("");
      expect(a.agente.draft.description).toContain(LONGE_DE_TUDO);
    }
    const slugs = p.elenco.map((a) => (a.agente.tipo === "novo" ? a.agente.draft.slug : ""));
    expect(new Set(slugs).size).toBe(slugs.length);
  });

  it("o entregável só declara o que o elenco proposto traz", async () => {
    const [p] = await proporDoAcervo(entrada(PERTO_DA_CRISE), acervo);
    const doElenco = new Set(
      p.elenco.flatMap((a) => (a.agente.tipo === "acervo" ? [a.agente.slug] : [])),
    );
    const gera = new Set(
      corpus.agents
        .filter((a) => doElenco.has(a.slug))
        .flatMap((a) => a.methodBindings.flatMap((b) => acervo.modulos.gera[b.methodSlug] ?? [])),
    );
    for (const m of p.entregavel.modulos) expect(gera.has(m)).toBe(true);
    expect(p.entregavel.motivo.length).toBeGreaterThan(0);
  });

  it("o resumo conta o que a proposta tem", async () => {
    const [p] = await proporDoAcervo(entrada(LONGE_DE_TUDO), acervo);
    expect(p.resumo).toMatch(/do acervo/);
    expect(p.resumo).toMatch(/processo de 3 fases/);
  });
});
