/**
 * Cliente das rotas de dossiê — contrato com `/squad/v1/dossiers*` (api-ai-squad-v4).
 *
 * `fetch` é stubado e o `apiFetch` REAL fica no caminho: é ele que anexa o Bearer e faz
 * o retry de 401, e trocá-lo por um dublê apagaria justamente o que importa verificar.
 * Molde: `studio-api.test.ts`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";

import {
  acervoDaLista,
  arquivarDossie,
  arquivarSlice,
  bloqueadoresDe,
  criarDossie,
  editarDossie,
  erroDoDossie,
  gravarSlice,
  lerDossie,
  lerSlice,
  listarDossiers,
  moverSlice,
  restaurarDossie,
} from "./dossiers-api";

function mockFetch(body: unknown, status = 200) {
  const spy = vi.fn().mockResolvedValue(
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Um item da LISTA da v1, como o servidor o escreve: snake_case, array cru. */
const DOSSIE = {
  slug: "open-finance",
  name: "Open Finance",
  description: null,
  version: 2,
  status: "published",
  updated_at: "2026-09-20T10:00:00",
  slices_count: 1,
  sources: ["bcb"],
  origin: "panel" as const,
  slices: [
    {
      filename: "01-pix.md",
      slice: "Pix",
      ordinal: 1,
      sources: [],
      size: 120,
      updated_at: null,
    },
  ],
};

/** A FICHA da v1 (`GET /{slug}`): o corpo do `PUT` + metadados que o servidor carimba. */
const FICHA = {
  slug: "open-finance",
  name: "Open Finance",
  description: "Regulação",
  sources: ["bcb"],
  index_body: "# Índice",
  slices: [
    {
      filename: "01-pix.md",
      slice: "Pix",
      ordinal: 1,
      sources: ["bcb"],
      body: "# Pix",
      description: "Pagamentos instantâneos",
    },
    { filename: "02-ted.md", slice: "TED", ordinal: 2, sources: [], body: "# TED" },
  ],
  version: 3,
  status: "published",
  updated_at: "2026-09-20T10:00:00",
  published_at: "2026-09-20T10:00:00",
  id: 12,
  ingestion_status: "READY",
};

describe("as leituras", () => {
  it("listarDossiers lê o ARRAY CRU de /squad/v1/dossiers e leva o token", async () => {
    const spy = mockFetch([DOSSIE]);

    const r = await listarDossiers("tok-123");

    expect(r).toHaveLength(1);
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toMatch(/\/squad\/v1\/dossiers$/);
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("traduz o snake_case da v1 para o vocabulário da tela, na fronteira", async () => {
    mockFetch([DOSSIE]);

    const [d] = await listarDossiers();

    expect(d).toEqual({
      slug: "open-finance",
      name: "Open Finance",
      description: "",
      sources: ["bcb"],
      origin: "panel",
      updatedAt: "2026-09-20T10:00:00",
      slices: [
        {
          filename: "01-pix.md",
          slice: "Pix",
          ordinal: 1,
          sources: [],
          description: null,
          size: 120,
          updatedAt: null,
        },
      ],
    });
  });

  it("resposta que não é array vira lista vazia, não undefined", async () => {
    // A tela itera sobre isto sem guarda; um `undefined` aqui derrubaria a árvore.
    mockFetch({});
    await expect(listarDossiers()).resolves.toEqual([]);
    expect(acervoDaLista(null)).toEqual([]);
  });

  it("lerSlice endereça dossiê e arquivo, escapando os dois", async () => {
    const spy = mockFetch({ dossier: "a b", filename: "c#d.md", slice: "C", body: "x" });

    await lerSlice("a b", "c#d.md");

    // O `#` cru cortaria o pedido ao meio — o que vem depois dele nunca sairia do
    // navegador, e o servidor responderia 404 por um arquivo que existe.
    const url = String(spy.mock.calls[0][0]);
    expect(url).toContain("/squad/v1/dossiers/a%20b/slices/c%23d.md");
  });

  it("lerDossie busca a ficha no slug", async () => {
    const spy = mockFetch(FICHA);

    await expect(lerDossie("open-finance")).resolves.toMatchObject({ index_body: "# Índice" });
    expect(String(spy.mock.calls[0][0])).toMatch(/\/squad\/v1\/dossiers\/open-finance$/);
  });
});

describe("as quatro escritas do dossiê", () => {
  it("criarDossie faz POST na coleção, com o slug no CORPO", async () => {
    const spy = mockFetch({ slug: "x", version: 1, status: "published", acao: "criar_identidade" });

    await criarDossie("open-finance", { name: "Open Finance" }, "tok");

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toMatch(/\/squad\/v1\/dossiers$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ slug: "open-finance", name: "Open Finance" });
  });

  it("criarDossie manda o corpo em snake_case — `index_body`, não `indexBody`", async () => {
    // O `DossierIn` da v1 tem `extra="forbid"`: `indexBody` seria 422.
    const spy = mockFetch({ slug: "x", version: 1, status: "published", acao: "criar_identidade" });

    await criarDossie("x", { name: "X", description: "d", sources: ["s"], index_body: "# I" });

    expect(JSON.parse(spy.mock.calls[0][1].body)).toEqual({
      slug: "x",
      name: "X",
      description: "d",
      sources: ["s"],
      index_body: "# I",
    });
  });

  it("editarDossie: GET da ficha fresca → troca o nome → PUT com o dossiê INTEIRO", async () => {
    /* O PUT da v1 substitui o dossiê e exige TODAS as slices atuais (sem elas, 422).
       A tela não tem o corpo das slices, então o corpo sai da ficha — e os metadados
       que o servidor carimba ficam de fora (`extra="forbid"`). */
    const spy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify(FICHA), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ slug: "open-finance", version: 4, status: "published", acao: "criar_rascunho" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    vi.stubGlobal("fetch", spy);

    await editarDossie("open-finance", { name: "Outro nome" }, "tok");

    expect(spy).toHaveBeenCalledTimes(2);
    const [urlGet, initGet] = spy.mock.calls[0];
    expect(String(urlGet)).toMatch(/\/squad\/v1\/dossiers\/open-finance$/);
    expect(initGet.method ?? "GET").toBe("GET");

    const [urlPut, initPut] = spy.mock.calls[1];
    expect(String(urlPut)).toMatch(/\/squad\/v1\/dossiers\/open-finance$/);
    expect(initPut.method).toBe("PUT");
    expect(JSON.parse(initPut.body)).toEqual({
      slug: "open-finance",
      name: "Outro nome",
      description: "Regulação",
      sources: ["bcb"],
      index_body: "# Índice",
      /* A descrição de cada documento volta junto — sem ela, renomear o dossiê a
         apagaria; quem não tem uma vai como `null`. */
      slices: [FICHA.slices[0], { ...FICHA.slices[1], description: null }],
    });
  });

  it("editarDossie não faz o PUT quando a ficha não vem", async () => {
    const spy = mockFetch({ detail: "não encontrado" }, 404);

    await expect(editarDossie("sumiu", { name: "X" })).rejects.toBeInstanceOf(ApiError);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("arquivarDossie é DELETE e aceita o 204 sem corpo", async () => {
    const spy = mockFetch(null, 204);

    await expect(arquivarDossie("open-finance")).resolves.toBeUndefined();
    expect(spy.mock.calls[0][1].method).toBe("DELETE");
  });

  it("restaurarDossie bate em /restore", async () => {
    const spy = mockFetch(FICHA);

    await restaurarDossie("open-finance");

    expect(String(spy.mock.calls[0][0])).toContain("/squad/v1/dossiers/open-finance/restore");
    expect(spy.mock.calls[0][1].method).toBe("POST");
  });
});

describe("as três escritas do documento", () => {
  it("gravarSlice faz PUT no arquivo e NÃO manda ordinal", async () => {
    /* Quem numera é o servidor. Mandar `ordinal` é 422 do outro lado (o corpo tem
       `extra=forbid`), então o tipo do cliente nem o oferece. */
    const spy = mockFetch({
      dossier: "open-finance",
      filename: "01-pix.md",
      version: 1,
      status: "published",
      acao: "criar_identidade",
    });

    await gravarSlice("open-finance", "01-pix.md", { slice: "Pix", body: "# Pix" });

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toMatch(/\/squad\/v1\/dossiers\/open-finance\/slices\/01-pix\.md$/);
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).not.toHaveProperty("ordinal");
  });

  it("arquivarSlice é DELETE no arquivo", async () => {
    const spy = mockFetch(null, 204);
    await arquivarSlice("open-finance", "01-pix.md");
    expect(String(spy.mock.calls[0][0])).toContain("/squad/v1/dossiers/open-finance/slices/01-pix.md");
    expect(spy.mock.calls[0][1].method).toBe("DELETE");
  });

  it("moverSlice manda o destino em `para`", async () => {
    const spy = mockFetch({ dossier: "outro", filename: "01-pix.md" });

    await moverSlice("open-finance", "01-pix.md", "outro");

    expect(String(spy.mock.calls[0][0])).toContain(
      "/squad/v1/dossiers/open-finance/slices/01-pix.md/move",
    );
    expect(JSON.parse(spy.mock.calls[0][1].body)).toEqual({ para: "outro" });
  });
});

describe("erroDoDossie distingue as causas de 409", () => {
  /* Cada uma pede uma AÇÃO diferente de quem está na tela: renomear, desfazer um
     vínculo, ou desistir. Um "conflito, tente de novo" para as três mandaria a pessoa
     repetir o gesto que acabou de ser recusado. */

  it("identificador tomado → pede outro nome", () => {
    const e = new ApiError(409, JSON.stringify({ detail: "slug em uso" }));
    expect(erroDoDossie(e)).toMatch(/identificador/i);
  });

  it("em uso → NOMEIA quem impede", () => {
    const e = new ApiError(
      409,
      JSON.stringify({
        detail: "dossiê em uso por 1",
        referenciado_por: [{ entidade: "expert", slug: "analista", name: "Analista de risco" }],
      }),
    );
    expect(erroDoDossie(e)).toContain("Analista de risco");
  });

  it("em uso por muitos → não despeja a lista inteira na frase", () => {
    const e = new ApiError(
      409,
      JSON.stringify({
        detail: "em uso",
        referenciado_por: ["Ana", "Bruno", "Carla", "Dario"].map((name, i) => ({
          entidade: "expert",
          slug: `s${i}`,
          name,
        })),
      }),
    );
    // O diálogo mostra os nomes um a um; a frase resume.
    expect(erroDoDossie(e)).toBe("Está em uso por Ana, Bruno e mais 2. Desfaça o vínculo antes de apagar.");
  });

  it("identificador de dossiê ARQUIVADO → manda restaurar, não renomear", () => {
    const e = new ApiError(409, JSON.stringify({ detail: "slug ARQUIVADO: restaure" }));
    expect(erroDoDossie(e)).toMatch(/Restaure-o/);
  });

  it("origem do repositório → diz que não se edita por aqui", () => {
    const e = new ApiError(409, JSON.stringify({ detail: "dossiê do motor: só leitura" }));
    expect(erroDoDossie(e)).toMatch(/repositório do motor/);
  });

  it("mover para um dossiê que já tem o nome → pede para renomear, não fala de identificador", () => {
    for (const detail of [
      "a document named '01-pix.md' already exists in dossier 'outro'",
      "the target dossier already has a document with this name",
    ]) {
      const e = new ApiError(409, JSON.stringify({ detail }));
      expect(erroDoDossie(e)).toMatch(/destino já tem um documento/);
    }
  });

  it("corpo que não é JSON não derruba a tradução", () => {
    // `ApiError.message` é o TEXTO cru da resposta; um proxy no meio pode devolver HTML.
    expect(erroDoDossie(new ApiError(409, "<html>502</html>"))).toMatch(/identificador/i);
  });
});

describe("os outros status", () => {
  it.each([
    [422, /incompleto/i],
    [404, /não existe mais/i],
    [403, /permissão/i],
    [503, /indisponível/i],
  ])("%i vira frase própria", (status, esperado) => {
    expect(erroDoDossie(new ApiError(status, ""))).toMatch(esperado);
  });

  it("o que não é ApiError cai na frase genérica", () => {
    expect(erroDoDossie(new TypeError("failed to fetch"))).toBe(
      "Não foi possível salvar o dossiê.",
    );
  });
});

describe("bloqueadoresDe", () => {
  it("lê o `referenciado_por` da v1 e normaliza `entidade` → `tipo`", () => {
    const e = new ApiError(
      409,
      JSON.stringify({
        detail: "em uso",
        referenciado_por: [{ entidade: "expert", slug: "a", name: "A" }],
      }),
    );
    expect(bloqueadoresDe(e)).toEqual([{ tipo: "expert", slug: "a", name: "A" }]);
  });

  it("o envelope antigo (`bloqueadores`) não é mais lido", () => {
    const e = new ApiError(
      409,
      JSON.stringify({ bloqueadores: [{ tipo: "expert", slug: "a", name: "A" }] }),
    );
    expect(bloqueadoresDe(e)).toEqual([]);
  });

  it("vazio para qualquer outra falha — quem chama não precisa olhar o status", () => {
    expect(bloqueadoresDe(new ApiError(409, JSON.stringify({ detail: "x" })))).toEqual([]);
    expect(bloqueadoresDe(new ApiError(404, ""))).toEqual([]);
    expect(bloqueadoresDe(new Error("rede"))).toEqual([]);
  });
});
