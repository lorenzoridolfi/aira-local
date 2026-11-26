/**
 * O template como ponto de partida (29/10): "Usar neste squad" COPIA as abas, o
 * cabeçalho e o nome do template para o squad, e a estrutura passa a ser dele.
 * Renomear grava no squad; em branco, o nome volta ao genérico.
 */

import { describe, expect, it } from "vitest";

import { modulosDasAbas } from "./deliverable-tabs";
import { loadModulosCorpus } from "./modulos";
import { loadStudioCorpus } from "./studio-fixture";
import { nomeDoTemplate, renomearEstrutura, TEMPLATES, templatesDaBiblioteca, usarTemplate } from "./templates";

const corpus = loadModulosCorpus();
const studio = loadStudioCorpus();
const crise = studio.squads.find((s) => s.recipeSlug === "crisis-committee")!;
const semEscolha = { ...crise, deliverableModules: undefined, deliverableTabs: undefined };
const CRISE = "library/visual-artifacts/readout-crisis-committee.html";
const FECHADO = "library/visual-artifacts/readout-decision-council.html";

describe("usarTemplate copia a estrutura do template para o squad", () => {
  it("as abas, o cabeçalho, os componentes e o nome genérico passam a ser do squad", () => {
    const squad = usarTemplate(semEscolha, CRISE, corpus);
    expect(squad.deliverableTemplate).toBe(CRISE);
    expect(squad.deliverableTabs!.map((a) => a.value)).toEqual(["recomendacao", "mapa", "contexto"]);
    expect(squad.deliverableTabs!.map((a) => a.label)).toEqual(["Recomendação", "Mapa de impactos", "Processo"]);
    expect(squad.deliverableCabecalho).toBe("cabecalho-da-crise");
    expect(squad.deliverableNome).toBe("Mapa de impactos");
    // A lista plana é a de leitura (cabeçalho na frente); como conjunto, é a do layout.
    expect([...squad.deliverableModules!].sort()).toEqual([...corpus.layouts[CRISE].modulos].sort());
    expect(squad.deliverableModules).toEqual(modulosDasAbas(squad.deliverableCabecalho!, squad.deliverableTabs!));
  });

  it("a cópia não compartilha os arrays do corpus: editar a aba não muda o template", () => {
    const squad = usarTemplate(semEscolha, CRISE, corpus);
    const doCorpus = corpus.layouts[CRISE].abas!;
    squad.deliverableTabs!.forEach((aba, i) => {
      expect(aba.modulos).not.toBe(doCorpus[i].modulos);
      expect(aba.modulos).toEqual(doCorpus[i].modulos);
    });
  });

  it("trocar por outro template substitui a estrutura inteira, sem resto do anterior", () => {
    const antes = {
      ...crise,
      deliverableTabs: [{ value: "so", label: "Só uma", modulos: ["mapa-de-impactos"] }],
      deliverableNome: "Impactos da crise",
    };
    const squad = usarTemplate(antes, "library/visual-artifacts/readout-ideation-workshop.html", corpus);
    expect(squad.deliverableNome).toBe("Mural de ideias");
    expect(squad.deliverableCabecalho).toBe("cabecalho-da-ideacao");
    expect(squad.deliverableTabs!.map((a) => a.value)).toContain("ideias");
    expect(squad.deliverableTabs!.map((a) => a.value)).not.toContain("so");
  });

  it("template fechado (sem layout) zera abas, cabeçalho e componentes, e fica só com o nome", () => {
    const squad = usarTemplate(usarTemplate(semEscolha, CRISE, corpus), FECHADO, corpus);
    expect(squad.deliverableTemplate).toBe(FECHADO);
    expect(squad.deliverableTabs).toEqual([]);
    expect(squad.deliverableCabecalho).toBeNull();
    expect(squad.deliverableModules).toEqual([]);
    expect(squad.deliverableNome).toBe(nomeDoTemplate(FECHADO));
  });
});

describe("renomearEstrutura", () => {
  it("grava o nome aparado no squad", () => {
    expect(renomearEstrutura(crise, "  Impactos da crise ").deliverableNome).toBe("Impactos da crise");
  });

  it("em branco volta a null, que é o nome genérico do template", () => {
    const renomeado = renomearEstrutura(crise, "Impactos da crise");
    expect(renomearEstrutura(renomeado, "  ").deliverableNome).toBeNull();
  });
});

/* 02/11: a grade lista o que o banco tem. A lista daqui é só o dicionário de nomes; o
   template que o banco não tem (os seis de cliente, cujos arquivos não estão no corpus)
   não aparece, e o que o banco tem e o front não conhece entra pelo arquivo. */
describe("templatesDaBiblioteca", () => {
  const CONSULTA = "library/visual-artifacts/readout-consulta.html";
  const NOVO = "library/visual-artifacts/readout-novo.html";

  it("sem a lista do banco (carregando ou falha), lista todos daqui, sem bloquear", () => {
    expect(templatesDaBiblioteca(null)).toEqual(TEMPLATES);
  });

  it("com a lista, só os que o banco tem, na ordem daqui, com o nome e a descrição daqui", () => {
    const lista = templatesDaBiblioteca(new Set([FECHADO, CRISE]));
    expect(lista.map((t) => t.path)).toEqual([CRISE, FECHADO]);
    expect(lista[0].nome).toBe("Mapa de impactos");
    expect(lista.some((t) => t.path === CONSULTA)).toBe(false);
  });

  it("o que o banco tem e o front não conhece entra pelo nome do arquivo, depois dos conhecidos", () => {
    const lista = templatesDaBiblioteca(new Set([NOVO, CRISE]));
    expect(lista.map((t) => [t.path, t.nome])).toEqual([
      [CRISE, "Mapa de impactos"],
      [NOVO, "readout-novo.html"],
    ]);
    expect(lista[1].descricao).toBe("");
  });

  it("o template em uso entra mesmo fora do banco, para o squad ver o que tem", () => {
    const lista = templatesDaBiblioteca(new Set([CRISE]), CONSULTA);
    expect(lista.map((t) => t.path)).toEqual([CRISE, CONSULTA]);
  });
});
