/**
 * A cópia do cliente (spec 2026-10-22): nasce do rascunho, guarda a assinatura do
 * original, avisa quando ele muda e ocupa o lugar dele na aba do cliente.
 */

import { describe, it, expect } from "vitest";

import {
  agentesDoAcervo,
  agentesNaVisaoDoCliente,
  assinaturaDoSquad,
  comCopiasNoLugar,
  copiaAtualizada,
  copiaDoAgente,
  copiaDoCliente,
  gravacaoDoAgenteDoCliente,
  montarCopiaDoCliente,
  originalMudou,
  slugDaCopia,
  slugDaCopiaDoAgente,
  soDoAcervo,
} from "./copia-do-cliente";
import { loadStudioCorpus } from "./studio-fixture";
import type { StudioState } from "./studio-store";
import type { StudioSquad } from "./studio-types";

const corpus = loadStudioCorpus();
const original = corpus.squads.find((s) => s.slug === "opportunity-committee")!;
const receita = corpus.recipes.find((r) => r.slug === original.recipeSlug)!;
const TENANT = "tenant-bradesco";

const estado = (squads: StudioSquad[], recipes = corpus.recipes) =>
  ({ squads, recipes }) as unknown as StudioState;

describe("montarCopiaDoCliente", () => {
  const rascunho = { ...original, name: "Comitê do Bradesco" };
  const { squad: copia, recipe } = montarCopiaDoCliente(
    rascunho,
    receita,
    { squad: original, recipe: receita },
    TENANT,
  );

  it("leva o rascunho, com slug, receita e audiência próprios do cliente", () => {
    expect(copia.slug).toBe(slugDaCopia(original.slug, TENANT));
    expect(copia.name).toBe("Comitê do Bradesco");
    expect(copia.recipeSlug).toBe(`${copia.slug}-receita`);
    expect(recipe.slug).toBe(copia.recipeSlug);
    expect(copia.doCliente).toBe(TENANT);
    expect(copia.audience).toEqual({ tenantIds: [TENANT], allClients: false });
  });

  it("guarda a origem e a assinatura do original, não a do rascunho", () => {
    expect(copia.originSlug).toBe(original.slug);
    expect(copia.originRevision).toBe(assinaturaDoSquad(original, receita));
    expect(copia.originRevision).not.toBe(assinaturaDoSquad(rascunho, receita));
  });

  it("o processo da cópia não é o mesmo objeto do original", () => {
    expect(recipe.phases[0].spec).not.toBe(receita.phases[0].spec);
    expect(recipe.phases).toEqual(receita.phases);
  });

  /* A estrutura do entregável é do squad (29/10): mudar o template, o cabeçalho, as
     abas ou o nome muda o que o cliente herda, e a cópia avisa. */
  it("a assinatura muda com a estrutura do entregável", () => {
    const base = assinaturaDoSquad(original, receita);
    expect(assinaturaDoSquad({ ...original, deliverableNome: "Impactos" }, receita)).not.toBe(base);
    expect(
      assinaturaDoSquad({ ...original, deliverableTemplate: "library/visual-artifacts/readout-x.html" }, receita),
    ).not.toBe(base);
    expect(assinaturaDoSquad({ ...original, deliverableCabecalho: "cabecalho-da-crise" }, receita)).not.toBe(base);
    expect(
      assinaturaDoSquad({ ...original, deliverableTabs: [{ value: "a", label: "A", modulos: [] }] }, receita),
    ).not.toBe(base);
  });
});

describe("originalMudou e copiaAtualizada", () => {
  const { squad: copia, recipe } = montarCopiaDoCliente(
    original,
    receita,
    { squad: original, recipe: receita },
    TENANT,
  );

  it("o original intocado não acusa mudança", () => {
    expect(originalMudou(estado([original, copia], [...corpus.recipes, recipe]), copia)).toBe(false);
  });

  it("mexer no original acusa, e atualizar devolve a cópia ao original de agora", () => {
    const mudado = { ...original, description: "Outra descrição" };
    const s = estado([mudado, copia], [...corpus.recipes, recipe]);
    expect(originalMudou(s, copia)).toBe(true);

    const nova = copiaAtualizada(s, copia)!;
    expect(nova.squad.slug).toBe(copia.slug);
    expect(nova.squad.description).toBe("Outra descrição");
    expect(originalMudou(estado([mudado, nova.squad]), nova.squad)).toBe(false);
  });
});

describe("listas", () => {
  const outro = corpus.squads.find((s) => s.slug !== original.slug)!;
  const { squad: copia } = montarCopiaDoCliente(
    original,
    receita,
    { squad: original, recipe: receita },
    TENANT,
  );
  const deOutroCliente = { ...copia, slug: slugDaCopia(original.slug, "tenant-x"), doCliente: "tenant-x" };

  it("na aba do cliente a cópia fica no lugar do original", () => {
    const lista = comCopiasNoLugar([original, outro, copia, deOutroCliente], TENANT);
    expect(lista.map((s) => s.slug)).toEqual([copia.slug, outro.slug]);
  });

  it("a cópia cujo original saiu da lista continua do cliente", () => {
    expect(comCopiasNoLugar([outro, copia], TENANT).map((s) => s.slug)).toEqual([outro.slug, copia.slug]);
  });

  it("o acervo não mostra cópias, e a cópia se acha pelo original e pelo cliente", () => {
    expect(soDoAcervo([original, copia, deOutroCliente])).toEqual([original]);
    expect(copiaDoCliente([original, copia, deOutroCliente], original.slug, TENANT)).toBe(copia);
    expect(copiaDoCliente([original], original.slug, TENANT)).toBeNull();
  });
});

/* O agente do cliente (23/10): a cópia nasce no primeiro Salvar da aba do cliente e toma
   o lugar do agente do acervo com o slug da origem, que é por onde o squad o escala. */
describe("a cópia do agente", () => {
  const agente = corpus.agents[0];
  const outro = corpus.agents[1];

  it("o primeiro Salvar cria a cópia, com o slug de cópia, o dono e a origem", () => {
    const { agente: copia, criar } = gravacaoDoAgenteDoCliente({ ...agente, name: "Do Bradesco" }, TENANT);
    expect(criar).toBe(true);
    expect(copia).toMatchObject({
      slug: slugDaCopiaDoAgente(agente.slug, TENANT),
      doCliente: TENANT,
      originSlug: agente.slug,
      name: "Do Bradesco",
    });
  });

  it("na visão do cliente a cópia ocupa o lugar da origem, com o slug dela, e o Salvar seguinte a atualiza", () => {
    const { agente: copia } = gravacaoDoAgenteDoCliente({ ...agente, name: "Do Bradesco" }, TENANT);
    const deOutroCliente = { ...copia, slug: slugDaCopiaDoAgente(agente.slug, "t-itau"), doCliente: "t-itau" };
    const visao = agentesNaVisaoDoCliente([agente, outro, copia, deOutroCliente], TENANT);
    expect(visao.map((a) => a.slug)).toEqual([agente.slug, outro.slug]);
    expect(visao[0].name).toBe("Do Bradesco");

    const depois = gravacaoDoAgenteDoCliente({ ...visao[0], name: "De novo" }, TENANT);
    expect(depois.criar).toBe(false);
    expect(depois.agente.slug).toBe(copia.slug);
    expect(copiaDoAgente([agente, copia], agente.slug, TENANT)).toBe(copia);
  });

  it("as listas do acervo não mostram as cópias", () => {
    const { agente: copia } = gravacaoDoAgenteDoCliente(agente, TENANT);
    expect(agentesDoAcervo([agente, copia])).toEqual([agente]);
  });
});
