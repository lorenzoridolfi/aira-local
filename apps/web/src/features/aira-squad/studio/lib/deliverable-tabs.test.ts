/**
 * As abas do entregável na autoria, sobre a fixture REAL: herdadas da forma
 * até a primeira edição, e toda edição reescreve as duas chaves juntas.
 */

import { describe, expect, it } from "vitest";

import {
  abaDoModulo,
  abasDoEntregavel,
  adicionarAba,
  escolhaDoLayout,
  escolherModulo,
  gravarAbas,
  layoutParaOBanco,
  modulosDasAbas,
  moverModulo,
  removerAba,
  renomearAba,
  tirarModulo,
} from "./deliverable-tabs";
import { loadModulosCorpus } from "./modulos";
import { loadStudioCorpus } from "./studio-fixture";

const corpus = loadModulosCorpus();
const studio = loadStudioCorpus();
const crise = studio.squads.find((s) => s.recipeSlug === "crisis-committee")!;
const template = studio.recipes.find((r) => r.slug === "crisis-committee")!.readoutTemplate;
const CRISE = "library/visual-artifacts/readout-crisis-committee.html";

describe("abasDoEntregavel", () => {
  it("sem declaração, são as abas do layout da forma, com o cabeçalho fora delas", () => {
    const { cabecalho, abas, herdadoDaForma } = abasDoEntregavel(
      { ...crise, deliverableModules: undefined, deliverableTabs: undefined },
      template,
      corpus,
    );
    expect(herdadoDaForma).toBe(true);
    expect(cabecalho).toBe("cabecalho-da-crise");
    expect(abas.map((a) => a.label)).toEqual(["Recomendação", "Mapa de impactos", "Processo"]);
    // A lista plana é a ORDEM DE LEITURA (cabeçalho, depois aba a aba), não a
    // ordem de montagem do `layout.json`; o motor trata a escolha como
    // conjunto (`graph.py:501`, `serializer.py:399`), então o que importa é
    // o conjunto ser o mesmo.
    expect([...modulosDasAbas(cabecalho, abas)].sort()).toEqual([...corpus.layouts[CRISE].modulos].sort());
    expect(modulosDasAbas(cabecalho, abas)[0]).toBe("cabecalho-da-crise");
  });

  it("com a lista plana escolhida e sem abas (squad de antes de 10/09), filtra as da forma e põe o resto na última", () => {
    const { abas } = abasDoEntregavel(
      {
        ...crise,
        deliverableTabs: undefined,
        deliverableModules: ["cabecalho-da-crise", "recomendacao-estrategica", "ideias-por-lente"],
      },
      template,
      corpus,
    );
    expect(abas.map((a) => a.modulos)).toEqual([["recomendacao-estrategica"], [], ["ideias-por-lente"]]);
  });

  it("declaradas vencem", () => {
    const minhas = [{ value: "tudo", label: "Tudo", modulos: ["mapa-de-impactos"] }];
    const r = abasDoEntregavel({ ...crise, deliverableTabs: minhas }, template, corpus);
    expect(r.herdadoDaForma).toBe(false);
    expect(r.abas).toBe(minhas);
  });

  /* 29/10: tirar a última aba não devolve as do template; a estrutura segue declarada. */
  it("abas declaradas vazias continuam declaradas: as do template não voltam", () => {
    const r = abasDoEntregavel(
      { ...crise, deliverableTabs: [], deliverableCabecalho: "cabecalho-da-crise" },
      template,
      corpus,
    );
    expect(r.herdadoDaForma).toBe(false);
    expect(r.abas).toEqual([]);
    expect(r.cabecalho).toBe("cabecalho-da-crise");
  });

  it("sem forma não há abas", () => {
    expect(abasDoEntregavel(crise, null, corpus).abas).toEqual([]);
  });

  /* 29/10: o cabeçalho e o nome são do squad; o template só vale sem declaração. */
  it("o cabeçalho e o nome declarados no squad vencem os do template, mesmo sem template", () => {
    const minhas = [{ value: "tudo", label: "Tudo", modulos: ["mapa-de-impactos"] }];
    const r = abasDoEntregavel(
      { ...crise, deliverableTabs: minhas, deliverableCabecalho: "cabecalho-da-crise", deliverableNome: "Impactos" },
      null,
      corpus,
    );
    expect(r.cabecalho).toBe("cabecalho-da-crise");
    expect(r.nome).toBe("Impactos");
    expect(r.abas).toBe(minhas);
  });

  it("sem nome declarado, o nome é null e o cabeçalho vem do template", () => {
    const r = abasDoEntregavel({ ...crise, deliverableModules: undefined, deliverableTabs: undefined }, template, corpus);
    expect(r.nome).toBeNull();
    expect(r.cabecalho).toBe("cabecalho-da-crise");
  });
});

describe("gravarAbas escreve as duas chaves", () => {
  it("as abas e a lista plana, com o cabeçalho na frente e sem repetição", () => {
    const abas = [
      { value: "a", label: "A", modulos: ["mapa-de-impactos", ["leitura-transversal", "deliberacao-por-especialista"]] },
      { value: "b", label: "B", modulos: ["mapa-de-impactos"] },
    ];
    const squad = gravarAbas(crise, "cabecalho-da-crise", abas);
    expect(squad.deliverableTabs).toEqual(abas);
    // E o cabeçalho (29/10): a estrutura inteira é do squad.
    expect(squad.deliverableCabecalho).toBe("cabecalho-da-crise");
    expect(squad.deliverableModules).toEqual([
      "cabecalho-da-crise",
      "mapa-de-impactos",
      "leitura-transversal",
      "deliberacao-por-especialista",
    ]);
  });
});

describe("as edições", () => {
  const abas = abasDoEntregavel(
    { ...crise, deliverableModules: undefined, deliverableTabs: undefined },
    template,
    corpus,
  ).abas;

  it("renomear troca só o rótulo", () => {
    const r = renomearAba(abas, "mapa", "Impactos");
    expect(r[1]).toEqual({ ...abas[1], label: "Impactos" });
  });

  it("adicionar cria uma aba vazia no fim, com value único", () => {
    const r = adicionarAba(adicionarAba(abas, "Processo"), "Processo");
    expect(r.slice(-2).map((a) => a.value)).toEqual(["processo", "processo-2"]);
    expect(r[r.length - 1].modulos).toEqual([]);
  });

  it("remover apaga a aba inteira", () => {
    expect(removerAba(abas, "contexto").map((a) => a.value)).toEqual(["recomendacao", "mapa"]);
  });

  it("tirar remove de onde estiver, e desfaz grupo de um", () => {
    const comGrupo = [{ value: "x", label: "X", modulos: [["a", "b"], "c"] }];
    expect(tirarModulo(comGrupo, "a")[0].modulos).toEqual(["b", "c"]);
    expect(tirarModulo(tirarModulo(comGrupo, "a"), "b")[0].modulos).toEqual(["c"]);
  });

  it("escolher põe no fim da aba, e um módulo mora numa aba só", () => {
    const r = escolherModulo(abas, "recomendacao", "mapa-de-impactos");
    expect(abaDoModulo(r, "mapa-de-impactos")?.value).toBe("recomendacao");
    expect(r[0].modulos).toEqual(["recomendacao-estrategica", "mapa-de-impactos"]);
    expect(r[1].modulos).not.toContain("mapa-de-impactos");
  });

  it("mover é tirar e escolher", () => {
    const r = moverModulo(abas, "percurso-da-crise", "recomendacao");
    expect(r[0].modulos).toContain("percurso-da-crise");
    expect(r[2].modulos).toEqual(["enquadramento-da-crise"]);
  });
});

/* 22/10: as abas escolhidas vão ao v4 (`deliverable_layout`) e voltam pela ficha. */
describe("o layout no banco", () => {
  it("sem escolha do autor, nada vai ao banco: a sala segue com o template", () => {
    expect(
      layoutParaOBanco({ ...crise, deliverableModules: undefined, deliverableTabs: undefined }, template, corpus),
    ).toBeNull();
  });

  it("com abas escolhidas, vai o cabeçalho do template e as abas do autor, sem nome", () => {
    const abas = [{ value: "so", label: "Só a recomendação", modulos: ["veredito-da-crise"] }];
    const layout = layoutParaOBanco({ ...crise, deliverableTabs: abas }, template, corpus);
    expect(layout).toEqual({ nome: null, cabecalho: "cabecalho-da-crise", abas });
  });

  it("template fechado (sem cabeçalho desenhável) não leva layout", () => {
    const abas = [{ value: "x", label: "X", modulos: ["veredito-da-crise"] }];
    expect(layoutParaOBanco({ ...crise, deliverableTabs: abas }, null, corpus)).toBeNull();
  });

  /* 29/10: a estrutura é do squad. Com o cabeçalho declarado, vai mesmo sem template
     reconhecido (o squad lido do banco com um template fora dos compostos do front). */
  it("com o cabeçalho e o nome declarados, vai o que o squad declarou, mesmo sem template", () => {
    const abas = [{ value: "so", label: "Só a recomendação", modulos: ["veredito-da-crise"] }];
    const layout = layoutParaOBanco(
      { ...crise, deliverableTabs: abas, deliverableCabecalho: "cabecalho-da-crise", deliverableNome: "Impactos" },
      null,
      corpus,
    );
    expect(layout).toEqual({ nome: "Impactos", cabecalho: "cabecalho-da-crise", abas });
  });

  it("de volta, o layout vira as quatro chaves do rascunho, com o cabeçalho na frente da lista", () => {
    const abas = [{ value: "a", label: "A", modulos: ["m1", ["m2", "m3"]] }];
    expect(escolhaDoLayout({ nome: "Impactos", cabecalho: "cabecalho-da-crise", abas })).toEqual({
      deliverableTabs: abas,
      deliverableModules: ["cabecalho-da-crise", "m1", "m2", "m3"],
      deliverableCabecalho: "cabecalho-da-crise",
      deliverableNome: "Impactos",
    });
    // Sem abas, o cabeçalho e o nome ainda são do squad.
    expect(escolhaDoLayout({ cabecalho: "c", abas: [] })).toEqual({
      deliverableTabs: [],
      deliverableModules: ["c"],
      deliverableCabecalho: "c",
      deliverableNome: null,
    });
    expect(escolhaDoLayout(null)).toEqual({});
  });
});

/* As dependências entre componentes (`requer`, 26/10): adicionar traz o que o componente
   requer e ainda não está em aba nenhuma; tirar pergunta por quem depende dele. */
import { dependentesEscolhidos, fechoDeDependencias, tirarModulos } from "./deliverable-tabs";

describe("dependências entre componentes", () => {
  const vazia = [{ value: "a", label: "A", modulos: [] as (string | string[])[] }];

  it("fechoDeDependencias segue o requer até o fundo, a dependência mais funda primeiro", () => {
    // recomendacao-estrategica requer mapa-de-impactos, que requer deliberacao-por-especialista.
    expect(fechoDeDependencias("recomendacao-estrategica", corpus)).toEqual([
      "deliberacao-por-especialista",
      "mapa-de-impactos",
    ]);
    expect(fechoDeDependencias("enquadramento-da-crise", corpus)).toEqual([]);
  });

  it("escolherModulo com o corpus traz as dependências antes do componente", () => {
    const abas = escolherModulo(vazia, "a", "recomendacao-estrategica", { corpus });
    expect(abas[0].modulos).toEqual([
      "deliberacao-por-especialista",
      "mapa-de-impactos",
      "recomendacao-estrategica",
    ]);
  });

  it("escolherModulo não repete o que já está em alguma aba, e só traz o que está disponível", () => {
    const comB = [...vazia, { value: "b", label: "B", modulos: ["mapa-de-impactos"] }];
    const abas = escolherModulo(comB, "a", "recomendacao-estrategica", { corpus });
    expect(abas[0].modulos).toEqual(["deliberacao-por-especialista", "recomendacao-estrategica"]);
    expect(abas[1].modulos).toEqual(["mapa-de-impactos"]);

    const soUma = escolherModulo(vazia, "a", "recomendacao-estrategica", {
      corpus,
      disponiveis: new Set(["mapa-de-impactos"]),
    });
    expect(soUma[0].modulos).toEqual(["mapa-de-impactos", "recomendacao-estrategica"]);
  });

  it("dependentesEscolhidos devolve quem requer o componente, transitivo e na ordem das abas", () => {
    const { abas } = abasDoEntregavel(
      { ...crise, deliverableModules: undefined, deliverableTabs: undefined },
      template,
      corpus,
    );
    // Na crise, o mapa e a leitura transversal requerem a deliberação por especialista,
    // e a recomendação requer o mapa: três saem junto, na ordem das abas.
    expect(dependentesEscolhidos(abas, "deliberacao-por-especialista", corpus)).toEqual([
      "recomendacao-estrategica",
      "mapa-de-impactos",
      "leitura-transversal",
    ]);
    expect(dependentesEscolhidos(abas, "percurso-da-crise", corpus)).toEqual([]);
  });

  it("tirarModulos tira vários de uma vez, de onde estiverem", () => {
    const { abas } = abasDoEntregavel(
      { ...crise, deliverableModules: undefined, deliverableTabs: undefined },
      template,
      corpus,
    );
    const depois = tirarModulos(abas, ["deliberacao-por-especialista", "mapa-de-impactos", "leitura-transversal"]);
    expect(depois.find((a) => a.value === "mapa")!.modulos).toEqual([]);
    expect(depois.find((a) => a.value === "recomendacao")!.modulos).toEqual(["recomendacao-estrategica"]);
  });
});

/* Mover é arrastar e soltar (26/10): soltar sobre a aba põe no fim; sobre um componente,
   antes dele, inclusive dentro da própria aba, que é como se reordena. */
describe("moverModulo com posição", () => {
  const abas = [
    { value: "a", label: "A", modulos: ["x", ["y", "z"], "w"] as (string | string[])[] },
    { value: "b", label: "B", modulos: ["k"] as (string | string[])[] },
  ];

  it("sem antesDe vai para o fim da aba de destino", () => {
    expect(moverModulo(abas, "x", "b").map((t) => t.modulos)).toEqual([[["y", "z"], "w"], ["k", "x"]]);
  });

  it("com antesDe entra antes daquele componente na aba de destino", () => {
    expect(moverModulo(abas, "k", "a", "w").map((t) => t.modulos)).toEqual([["x", ["y", "z"], "k", "w"], []]);
  });

  it("antesDe dentro de um grupo entra antes do grupo", () => {
    expect(moverModulo(abas, "k", "a", "z")[0].modulos).toEqual(["x", "k", ["y", "z"], "w"]);
  });

  it("na mesma aba, reordena", () => {
    expect(moverModulo(abas, "w", "a", "x")[0].modulos).toEqual(["w", "x", ["y", "z"]]);
  });
});
