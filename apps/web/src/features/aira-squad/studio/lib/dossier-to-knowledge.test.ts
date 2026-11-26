/**
 * O seam dossiê→conhecimento.
 *
 * ⚠ **Sobre dado sintético, e não mais sobre a fixture do corpus.** O módulo passou a
 * adaptar o que a ROTA devolve (`GET /squad/v1/dossiers`), e a fixture não tem
 * `origin`, `size` nem `updatedAt` — medir contra ela testaria um formato que a tela
 * não recebe mais. O que se afirma aqui é o que quebraria a seção em silêncio: origem
 * lida do prefixo em vez do campo (a tela travaria o que o painel acabou de criar),
 * endereço de rota derivado do título, e comentário de curadoria chegando ao leitor.
 */

import { describe, it, expect } from "vitest";

import {
  CORPUS_PREFIX,
  dossierDocs,
  dossierFolders,
  enderecosDosDocs,
  idsSomenteLeitura,
  slugDaPasta,
} from "./dossier-to-knowledge";
import type { StudioDossier } from "./studio-types";

function slice(over: Partial<StudioDossier["slices"][number]> = {}) {
  return {
    slice: "Pix",
    filename: "01-pix.md",
    ordinal: 1,
    size: 120,
    updatedAt: "2026-09-20T10:00:00",
    sources: ["BCB Res. 1"],
    body: "# Pix\n\nArranjo de pagamentos.",
    ...over,
  };
}

function dossie(over: Partial<StudioDossier> = {}): StudioDossier {
  return {
    slug: "open-finance",
    name: "Open Finance",
    description: "Regulação",
    origin: "panel",
    updatedAt: "2026-09-20T10:00:00",
    slices: [slice()],
    ...over,
  };
}

describe("dossierFolders / dossierDocs", () => {
  it("uma pasta por dossiê, na raiz", () => {
    const folders = dossierFolders([dossie(), dossie({ slug: "b", name: "B" })]);
    expect(folders).toHaveLength(2);
    for (const f of folders) expect(f.parentId).toBeNull();
  });

  it("todo doc aponta para uma pasta que existe", () => {
    const acervo = [dossie(), dossie({ slug: "b", name: "B" })];
    const ids = new Set(dossierFolders(acervo).map((f) => f.id));
    // Doc com `category` órfã não aparece em NENHUM nó da árvore — some sem erro.
    for (const doc of dossierDocs(acervo)) expect(ids.has(doc.category)).toBe(true);
  });

  it("as slices entram na ordem do ordinal, não na da resposta", () => {
    const [doc1, doc2] = dossierDocs([
      dossie({
        slices: [
          slice({ slice: "B", filename: "02-b.md", ordinal: 2 }),
          slice({ slice: "A", filename: "01-a.md", ordinal: 1 }),
        ],
      }),
    ]);
    expect([doc1.name, doc2.name]).toEqual(["A", "B"]);
  });

  it("size e updatedAt vêm do DADO — não são mais derivados do texto", () => {
    /* Antes `size` era `TextEncoder().encode(body).length` e `updatedAt` era `""`.
       O primeiro exigia ter o corpo em mãos para escrever um número na linha; o
       segundo fazia a ordenação "Mais recentes" não ordenar nada. */
    const [doc] = dossierDocs([
      dossie({ slices: [slice({ size: 9999, updatedAt: "2026-01-02T03:04:05", body: "x" })] }),
    ]);
    expect(doc.size).toBe(9999);
    expect(doc.updatedAt).toBe("2026-01-02T03:04:05");
  });

  it("sem corpo carregado, `content` é undefined — e não string vazia", () => {
    // String vazia significaria documento EM BRANCO, e o painel abriria o editor
    // no lugar do preview de um texto que ninguém chegou a ler.
    const [doc] = dossierDocs([dossie({ slices: [slice({ body: undefined })] })]);
    expect(doc.content).toBeUndefined();
  });

  it("a descrição gravada vence a derivada das fontes", () => {
    const [doc] = dossierDocs([dossie({ slices: [slice({ description: "Regras do arranjo" })] })]);
    expect(doc.description).toBe("Regras do arranjo");
  });

  it("sem descrição gravada (ou em branco), volta à derivada", () => {
    const [semFonte, comFonte, emBranco] = dossierDocs([
      dossie({
        slices: [
          slice({ filename: "a.md", slice: "A", ordinal: 1, sources: [], description: null }),
          slice({ filename: "b.md", slice: "B", ordinal: 2 }),
          slice({ filename: "c.md", slice: "C", ordinal: 3, sources: [], description: "  " }),
        ],
      }),
    ]);
    expect(semFonte.description).toBe("Fatia de Open Finance");
    expect(comFonte.description).toBe("Fontes: BCB Res. 1");
    expect(emBranco.description).toBe("Fatia de Open Finance");
  });
});

describe("idsSomenteLeitura", () => {
  it("origem `files` tranca a pasta e os documentos dela", () => {
    const ids = idsSomenteLeitura([dossie({ origin: "files" })]);
    expect(ids.has(`${CORPUS_PREFIX}open-finance`)).toBe(true);
    expect(ids.has(`${CORPUS_PREFIX}open-finance/Pix`)).toBe(true);
  });

  it("origem `panel` não tranca nada — é o que a entrega veio destravar", () => {
    /* O predicado antigo respondia pelo PREFIXO do id. Todo dossiê da tela carrega
       `corpus:` hoje, inclusive o que o painel acabou de criar: responder pelo
       prefixo travaria justamente o que agora se pode editar. */
    expect(idsSomenteLeitura([dossie({ origin: "panel" })]).size).toBe(0);
  });

  it("os dois convivem no mesmo acervo", () => {
    const ids = idsSomenteLeitura([
      dossie({ origin: "files" }),
      dossie({ slug: "meu", name: "Meu", origin: "panel" }),
    ]);
    expect(ids.has(`${CORPUS_PREFIX}open-finance`)).toBe(true);
    expect(ids.has(`${CORPUS_PREFIX}meu`)).toBe(false);
  });
});

describe("enderecosDosDocs", () => {
  it("leva do id do doc ao par (slug, filename) que as rotas pedem", () => {
    const mapa = enderecosDosDocs([dossie()]);
    expect(mapa.get(`${CORPUS_PREFIX}open-finance/Pix`)).toEqual({
      slug: "open-finance",
      filename: "01-pix.md",
    });
  });

  it("o filename NÃO se deriva do título — é por isso que o mapa existe", () => {
    /* `slice` é o título ("Pix"); `filename` é o arquivo ("01-pix.md"). Nenhum dos
       dois se recompõe do outro, e adivinhar aqui endereçaria a rota errada. */
    const mapa = enderecosDosDocs([
      dossie({ slices: [slice({ slice: "Pix", filename: "99-arranjo-instantaneo.md" })] }),
    ]);
    expect(mapa.get(`${CORPUS_PREFIX}open-finance/Pix`)?.filename).toBe(
      "99-arranjo-instantaneo.md",
    );
  });
});

describe("slugDaPasta", () => {
  it("é o inverso de como o id da pasta é montado", () => {
    const [folder] = dossierFolders([dossie({ slug: "open-finance" })]);
    expect(slugDaPasta(folder.id)).toBe("open-finance");
  });
});

describe("comentários de curadoria não vazam para o leitor", () => {
  it("o bloco <!-- Audience: ... --> sai do conteúdo exibido", () => {
    const [doc] = dossierDocs([
      dossie({
        slices: [slice({ body: "<!-- Audience: quem escreve -->\n\n# Título\n\nCorpo." })],
      }),
    ]);
    expect(doc.content).toBe("# Título\n\nCorpo.");
  });

  it("some só na EXIBIÇÃO — o comentário continua no corpo gravado", () => {
    // O que o painel envia de volta é o texto do EDITOR; quem nunca abriu a vista de
    // código nunca mexe neles. Este teste fixa que a limpeza é de saída, não de dado.
    const acervo = [dossie({ slices: [slice({ body: "<!-- x -->\n\n# T" })] })];
    dossierDocs(acervo);
    expect(acervo[0].slices[0].body).toBe("<!-- x -->\n\n# T");
  });
});
