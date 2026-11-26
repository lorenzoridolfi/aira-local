import { describe, expect, it } from "vitest";
import {
  DOCUMENTO,
  DOSSIE,
  GRUPO_DOSSIES,
  GRUPO_METODOS,
  METODO,
  MODO,
  abertosDoRascunho,
  comMarcados,
  marcadosDoRascunho,
  nosDeDossies,
  nosDeMetodos,
  type DossieDoCatalogo,
  type MetodoDoCatalogo,
  type RepertorioDoRascunho,
} from "./repertorio-em-edicao";

const METODOS: MetodoDoCatalogo[] = [
  { slug: "affinity-diagram", name: "Diagrama de afinidade", modes: ["synthesis", "convergence"] },
  { slug: "people-map", name: "Mapa de pessoas", modes: ["inquiry"] },
  { slug: "brainstorm", name: "Brainstorm", modes: [] },
];

const DOSSIES: DossieDoCatalogo[] = [
  {
    slug: "seguros",
    name: "Seguros",
    slices: [
      { slice: "regulacao", filename: "regulacao.md", ordinal: 1 },
      { slice: "mercado", filename: "mercado.md", ordinal: 0 },
    ],
  },
  { slug: "vazio", name: "Vazio", slices: [] },
];

const base: RepertorioDoRascunho = {
  methodSlugs: ["people-map", "affinity-diagram"],
  methodModes: { "affinity-diagram": ["synthesis"] },
  dossiers: [{ dossierSlug: "seguros", files: ["regulacao.md"] }],
};

describe("repertório em edição: a árvore", () => {
  it("método com dois modos desce para os modos, e com um ou nenhum é folha", () => {
    const nos = nosDeMetodos(METODOS, base);
    expect(nos.map((n) => n.name)).toEqual(["Brainstorm", "Diagrama de afinidade", "Mapa de pessoas"]);
    const afinidade = nos.find((n) => n.id === METODO("affinity-diagram"));
    /* Na ordem da sessão: Convergência antes de Síntese. */
    expect(afinidade?.children?.map((c) => c.name)).toEqual(["Convergência", "Síntese"]);
    expect(nos.find((n) => n.id === METODO("people-map"))?.children).toBeUndefined();
  });

  it("o método que o rascunho usa e o catálogo não conhece entra no fim, para se desmarcar", () => {
    const nos = nosDeMetodos(METODOS, { methodSlugs: ["fantasma"] });
    expect(nos[nos.length - 1]).toMatchObject({ id: METODO("fantasma"), name: "fantasma" });
  });

  it("dossiê desce para os documentos na ordem, e o sem documento não entra", () => {
    const nos = nosDeDossies(DOSSIES);
    expect(nos.map((n) => n.name)).toEqual(["Seguros"]);
    expect(nos[0].children?.map((c) => c.name)).toEqual(["mercado", "regulacao"]);
  });

  it("marca os modos e os documentos do vínculo", () => {
    expect([...marcadosDoRascunho(base, METODOS, DOSSIES)].sort()).toEqual(
      [
        METODO("people-map"),
        MODO("affinity-diagram", "synthesis"),
        DOCUMENTO("seguros", "regulacao.md"),
      ].sort(),
    );
  });

  it("vínculo sem modos guardados marca todos os modos do card", () => {
    const marcados = marcadosDoRascunho({ methodSlugs: ["affinity-diagram"] }, METODOS, []);
    expect(marcados).toEqual(
      new Set([MODO("affinity-diagram", "synthesis"), MODO("affinity-diagram", "convergence")]),
    );
  });
});

describe("repertório em edição: o que entra aberto", () => {
  it("abre só o caminho até o que está marcado", () => {
    expect(abertosDoRascunho(base, METODOS, DOSSIES)).toEqual(
      new Set([GRUPO_METODOS, METODO("affinity-diagram"), GRUPO_DOSSIES, DOSSIE("seguros")]),
    );
  });

  it("sem nada marcado, nada abre", () => {
    expect(abertosDoRascunho({ methodSlugs: [] }, METODOS, DOSSIES)).toEqual(new Set());
  });
});

describe("repertório em edição: a marcação volta ao rascunho", () => {
  const marcar = (rascunho: RepertorioDoRascunho, mudar: (s: Set<string>) => void) => {
    const marcados = marcadosDoRascunho(rascunho, METODOS, DOSSIES);
    mudar(marcados);
    return comMarcados(rascunho, METODOS, DOSSIES, marcados);
  };

  it("marcar um método o põe no fim do repertório, sem mexer nos outros", () => {
    const r = marcar(base, (s) => s.add(METODO("brainstorm")));
    expect(r.methodSlugs).toEqual(["people-map", "affinity-diagram", "brainstorm"]);
    expect(r.methodModes).toEqual({ "affinity-diagram": ["synthesis"] });
  });

  it("marcar mais um modo grava os modos do método", () => {
    const r = marcar(base, (s) => s.add(MODO("affinity-diagram", "convergence")));
    expect(r.methodModes?.["affinity-diagram"]).toEqual(["convergence", "synthesis"]);
  });

  it("desmarcar o último modo tira o método do repertório", () => {
    const r = marcar(base, (s) => s.delete(MODO("affinity-diagram", "synthesis")));
    expect(r.methodSlugs).toEqual(["people-map"]);
    expect(r.methodModes).toEqual({});
  });

  it("o método que ninguém mexeu guarda o modo que o card não conhece", () => {
    const comModoVelho = { ...base, methodModes: { "affinity-diagram": ["synthesis", "legado"] } };
    const r = marcar(comModoVelho, (s) => s.add(METODO("brainstorm")));
    expect(r.methodModes?.["affinity-diagram"]).toEqual(["synthesis", "legado"]);
  });

  it("marcar um documento grava o arquivo no vínculo do dossiê", () => {
    const r = marcar(base, (s) => s.add(DOCUMENTO("seguros", "mercado.md")));
    expect(r.dossiers).toEqual([{ dossierSlug: "seguros", files: ["mercado.md", "regulacao.md"] }]);
  });

  it("desmarcar o último documento tira o dossiê, e o vínculo fora do catálogo fica", () => {
    const comSolto = {
      ...base,
      dossiers: [...(base.dossiers ?? []), { dossierSlug: "de-fora", files: ["x.md"] }],
    };
    const r = marcar(comSolto, (s) => s.delete(DOCUMENTO("seguros", "regulacao.md")));
    expect(r.dossiers).toEqual([{ dossierSlug: "de-fora", files: ["x.md"] }]);
  });

  it("o primeiro dossiê de quem não tinha nenhum cria a lista", () => {
    const r = marcar({ methodSlugs: [] }, (s) => s.add(DOCUMENTO("seguros", "mercado.md")));
    expect(r.dossiers).toEqual([{ dossierSlug: "seguros", files: ["mercado.md"] }]);
  });
});
