/**
 * corpus-files — a aba Code escreve NO ARQUIVO, então o gate desta camada é um
 * só: `ler(emitir(x)) === x`, sobre o corpus inteiro e não sobre um exemplo
 * escolhido a dedo. É o round-trip que autoriza a edição textual; sem ele, uma
 * fase com aspas, dois-pontos ou parágrafo voltaria diferente do que o autor
 * escreveu — em silêncio, que é o pior jeito de perder texto.
 *
 * O resto verifica o que a tela promete: a âncora que leva o nó da árvore às
 * linhas certas, e as recusas (chave desconhecida, id repetido, troca de
 * receita) que espelham o `extra="forbid"` do motor.
 */

import { describe, it, expect } from "vitest";

import { loadStudioCorpus } from "./studio-fixture";
import {
  buildCorpusFiles,
  manifestoDeTexto,
  receitaDeTexto,
  type CorpusFile,
} from "./corpus-files";
import type { StudioRecipe, StudioSquad } from "./studio-types";

const corpus = loadStudioCorpus();

const arquivo = (files: CorpusFile[], id: "manifest" | "recipe") =>
  files.find((f) => f.id === id)!;

/** O par squad+receita de cada squad do corpus. */
const pares = corpus.squads.map((squad) => ({
  squad,
  recipe: corpus.recipes.find((r) => r.slug === squad.recipeSlug)!,
}));

/**
 * O documento não guarda `ordinal` — a POSIÇÃO no arquivo é o ordinal, e ao ler
 * de volta ele é reindexado a partir do zero. Normalizar a expectativa é dizer
 * isso, não afrouxar o teste: um corpus com ordinais 0,2,5 volta 0,1,2 e a
 * ordem é a mesma.
 */
function comoOArquivoGuarda(squad: StudioSquad): StudioSquad {
  return {
    ...squad,
    members: [...squad.members]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((m, i) => ({ ...m, ordinal: i })),
  };
}

function receitaComoOArquivoGuarda(recipe: StudioRecipe): StudioRecipe {
  return {
    ...recipe,
    roles: [...recipe.roles].sort((a, b) => a.ordinal - b.ordinal).map((r, i) => ({ ...r, ordinal: i })),
    phases: [...recipe.phases]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((p, i) => ({ ...p, ordinal: i })),
  };
}

describe("round-trip do corpus inteiro", () => {
  it.each(pares.map((p) => [p.squad.slug, p] as const))(
    "manifesto de %s volta idêntico",
    (_slug, { squad, recipe }) => {
      const files = buildCorpusFiles(squad, recipe);
      const lido = manifestoDeTexto(arquivo(files, "manifest").text, squad);
      expect(lido).toEqual(comoOArquivoGuarda(squad));
    },
  );

  it.each(
    [...new Map(pares.map((p) => [p.recipe.slug, p])).values()].map(
      (p) => [p.recipe.slug, p] as const,
    ),
  )("receita %s volta idêntica", (_slug, { squad, recipe }) => {
    const files = buildCorpusFiles(squad, recipe);
    const lida = receitaDeTexto(arquivo(files, "recipe").text, recipe);
    expect(lida).toEqual(receitaComoOArquivoGuarda(recipe));
  });

  it("a busca na web do squad atravessa o arquivo e volta (spec 2026-10-19 §10.4.1)", () => {
    const { squad, recipe } = pares[0];
    const comWeb: StudioSquad = {
      ...squad,
      webByDefault: true,
      sourcePolicy: { domains: ["bcb.gov.br", "anbima.com.br"], citeUrl: true },
    };
    const files = buildCorpusFiles(comWeb, recipe);
    const texto = arquivo(files, "manifest").text;
    expect(texto).toContain("inject_default:\n  web: true");
    expect(texto).toContain("source_policy:\n  domains: [bcb.gov.br, anbima.com.br]\n  cite_url: true");
    expect(manifestoDeTexto(texto, comWeb)).toEqual(comoOArquivoGuarda(comWeb));

    // Sem nada declarado, nenhuma das duas chaves aparece, e a leitura devolve o
    // mesmo "não" do emissor (`null`), não um objeto vazio.
    const semWeb: StudioSquad = { ...squad, webByDefault: null, sourcePolicy: null };
    const textoSem = arquivo(buildCorpusFiles(semWeb, recipe), "manifest").text;
    expect(textoSem).not.toContain("inject_default");
    expect(textoSem).not.toContain("source_policy");
    expect(manifestoDeTexto(textoSem, semWeb)).toEqual(comoOArquivoGuarda(semWeb));
  });

  it("quem busca, com a pergunta, vai ao arquivo como lista e volta como mapa (§10.4.3)", () => {
    const { squad, recipe } = pares[0];
    const [primeira, ...resto] = recipe.phases;
    const web = {
      "analista-de-mercado": { pergunta: "os três últimos movimentos de preço dos concorrentes", qualquerFonte: true, sites: [] },
      "avaliador-critico": { pergunta: "", qualquerFonte: true, sites: [] },
      "lider-de-operacoes": { pergunta: "custo do suporte", qualquerFonte: false, sites: ["bcb.gov.br", "anbima.com.br"] },
      "estrategista": { pergunta: "", qualquerFonte: true, sites: ["bcb.gov.br"] },
    };
    const comQuem: StudioRecipe = {
      ...recipe,
      phases: [
        {
          ...primeira,
          spec: {
            ...primeira.spec,
            inject: { dossier: null, methods: null, record: null, direct: null, prior: [], lens: null, web },
          },
        },
        ...resto,
      ],
    };
    const files = buildCorpusFiles(squad, comQuem);
    const texto = arquivo(files, "recipe").text;
    expect(texto).toMatch(
      /web:\n\s+- analista-de-mercado: os três últimos movimentos de preço dos concorrentes\n\s+- avaliador-critico\n\s+- lider-de-operacoes:\n\s+pergunta: custo do suporte\n\s+sites: \[bcb.gov.br, anbima.com.br\]\n\s+- estrategista:\n\s+sites: \[bcb.gov.br\]\n\s+qualquer_fonte: true\n/,
    );
    const lida = receitaDeTexto(texto, comQuem);
    expect(lida.phases[0].spec.inject?.web).toEqual(web);
    expect(lida).toEqual(receitaComoOArquivoGuarda(comQuem));
  });

  it("`inject.web: true` atravessa o arquivo e volta (spec 2026-10-19 §10.4)", () => {
    const { squad, recipe } = pares[0];
    const [primeira, ...resto] = recipe.phases;
    const comWeb: StudioRecipe = {
      ...recipe,
      phases: [
        {
          ...primeira,
          spec: {
            ...primeira.spec,
            inject: { dossier: null, methods: null, record: null, direct: null, prior: [], lens: null, web: true },
          },
        },
        ...resto,
      ],
    };
    const files = buildCorpusFiles(squad, comWeb);
    const lida = receitaDeTexto(arquivo(files, "recipe").text, comWeb);
    expect(lida.phases[0].spec.inject?.web).toBe(true);
  });

  it("texto que o YAML releria errado sobrevive com aspas", () => {
    const { squad, recipe } = pares[0];
    const armadilha: StudioSquad = {
      ...squad,
      // Cada um destes voltava como outra coisa antes das aspas de `escalar`:
      // booleano, número, item de lista, mapa.
      name: "true",
      description: "2026",
      language: "- pt",
      orchestratorTitle: "Coordenador: do comitê",
      posture: ["  margem preservada  ", "linha um\nlinha dois", "#comentário"],
    };
    const files = buildCorpusFiles(armadilha, recipe);
    expect(manifestoDeTexto(arquivo(files, "manifest").text, armadilha)).toEqual(
      comoOArquivoGuarda(armadilha),
    );
  });
});

describe("âncoras", () => {
  const { squad, recipe } = pares.find((p) => p.squad.context.trim() !== "") ?? pares[0];
  const files = buildCorpusFiles(squad, recipe);
  const manifesto = arquivo(files, "manifest");
  const linhas = manifesto.text.split("\n");

  it("o nó do contexto aponta as linhas do contexto", () => {
    const [de, ate] = manifesto.anchors["def:context"];
    expect(linhas[de - 1]).toMatch(/^context:/);
    // A faixa acaba antes da próxima chave de topo.
    expect(linhas.slice(de, ate).every((l) => l.startsWith(" ") || l === "")).toBe(true);
  });

  it("cada agente do elenco tem a faixa dele", () => {
    const primeiro = [...squad.members].sort((a, b) => a.ordinal - b.ordinal)[0];
    const [de] = manifesto.anchors[`cast:${primeiro.role}`];
    expect(linhas[de - 1]).toContain(`role: ${primeiro.role}`);
  });

  it("cada fase ancora no bloco dela dentro da receita", () => {
    const receita = arquivo(files, "recipe");
    const daReceita = receita.text.split("\n");
    for (const fase of recipe.phases) {
      const [de, ate] = receita.anchors[`phase:${fase.phaseId}`];
      // O id sai entre aspas quando parece número (`"0"`): é string no motor, e
      // sem as aspas o round-trip a devolveria como int.
      expect(daReceita[de - 1]).toMatch(new RegExp(`^ *- id: "?${fase.phaseId}"?$`));
      expect(ate).toBeGreaterThanOrEqual(de);
    }
  });

  it("os caminhos são os do corpus, e a receita vem marcada como front matter", () => {
    expect(manifesto.dir).toBe("crew_data/squads");
    expect(manifesto.name).toBe(`${squad.slug}.yaml`);
    const receita = arquivo(files, "recipe");
    expect(receita.dir).toBe("crew_data/engine/session-recipes");
    expect(receita.name).toBe(`${recipe.slug}.md`);
    expect(receita.nota).toBe("front matter");
    // O alcance é o aviso que a tela deve: a receita é compartilhada.
    expect(receita.alcance).toMatch(/todos os squads/i);
  });
});

describe("recusas", () => {
  const { squad, recipe } = pares[0];
  const files = buildCorpusFiles(squad, recipe);
  const manifesto = arquivo(files, "manifest").text;
  const receita = arquivo(files, "recipe").text;

  it("edição vale: trocar o nome no texto chega no squad", () => {
    const editado = manifesto.replace(/^name: .*/m, "name: Comitê renomeado");
    expect(manifestoDeTexto(editado, squad).name).toBe("Comitê renomeado");
  });

  it("chave desconhecida é recusada, como no ingest", () => {
    expect(() => manifestoDeTexto(`${manifesto}\nquality_gates: true`, squad)).toThrow(
      /Chave desconhecida "quality_gates"/,
    );
  });

  it("YAML quebrado diz a linha", () => {
    expect(() => manifestoDeTexto("name: [aberta\n", squad)).toThrow(/YAML inválido/);
  });

  it("trocar a receita pelo texto é recusado com o valor a manter", () => {
    const editado = manifesto.replace(/^recipe: .*/m, "recipe: outra-receita");
    expect(() => manifestoDeTexto(editado, squad)).toThrow(
      new RegExp(`Mantenha "recipe: ${squad.recipeSlug}"`),
    );
  });

  it("id de fase repetido é recusado", () => {
    const primeira = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal)[0];
    const segunda = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal)[1];
    const editado = receita.replace(
      new RegExp(`^( *- id: )"?${segunda.phaseId}"?$`, "m"),
      (_todo, cabeca: string) => `${cabeca}"${primeira.phaseId}"`,
    );
    expect(() => receitaDeTexto(editado, recipe)).toThrow(/duas fases com id/);
  });

  it("o que o documento não carrega vem do rascunho, não do zero", () => {
    const lido = manifestoDeTexto(manifesto, squad);
    // `slug` é o nome do arquivo; `origin` nasce no ingest; `rationale` é o
    // comentário canonicalizado — nenhum dos três está no texto.
    expect(lido.slug).toBe(squad.slug);
    expect(lido.origin).toBe(squad.origin);
    expect(lido.rationale).toEqual(squad.rationale);
  });

  it("o corte de métodos (MET-16) não está no texto e sobrevive à edição da receita", () => {
    const [primeira, ...resto] = [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal);
    const comCorte: StudioRecipe = {
      ...recipe,
      phases: [{ ...primeira, spec: { ...primeira.spec, injectMethods: 2 } }, ...resto],
    };
    const texto = arquivo(buildCorpusFiles(squad, comCorte), "recipe").text;
    expect(texto).not.toMatch(/inject_methods|injectMethods/);
    const lida = receitaDeTexto(texto, comCorte);
    expect(lida.phases.find((p) => p.phaseId === primeira.phaseId)?.spec.injectMethods).toBe(2);
    // Fase sem a chave no rascunho continua sem ela: ler de volta não a inventa.
    expect(lida.phases.filter((p) => p.phaseId !== primeira.phaseId).every((p) => !("injectMethods" in p.spec))).toBe(true);
  });
});

describe("a escolha de componentes do entregável (07/09)", () => {
  const { squad, recipe } = pares.find((p) => p.squad.slug === "opportunity-committee")!;

  it("declarada, sai no manifesto ancorada no Entregável e volta igual", () => {
    const escolhido = { ...squad, deliverableModules: ["matriz-de-priorizacao", "veredito-do-comite"] };
    const files = buildCorpusFiles(escolhido, recipe);
    const manifesto = arquivo(files, "manifest");
    expect(manifesto.text).toContain("deliverable_modules: [matriz-de-priorizacao, veredito-do-comite]");
    expect(manifesto.anchors["result:deliverable"]).toBeDefined();
    expect(manifestoDeTexto(manifesto.text, escolhido)).toEqual(comoOArquivoGuarda(escolhido));
  });

  it("não declarada, a chave não existe no documento — e ler de volta não a inventa", () => {
    const files = buildCorpusFiles(squad, recipe);
    const manifesto = arquivo(files, "manifest");
    expect(manifesto.text).not.toContain("deliverable_modules");
    expect("deliverableModules" in manifestoDeTexto(manifesto.text, squad)).toBe(false);
  });
});
