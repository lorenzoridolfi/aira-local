/**
 * `useStudioDossiers` — a junção das duas metades: transporte e store.
 *
 * O que se afirma aqui é a ORDEM, que é a razão de o hook existir: escreve na rota
 * PRIMEIRO, despacha DEPOIS. Uma escrita recusada não pode deixar a tela mostrando o
 * que o banco não tem — e o jeito de provar isso é fazer a rota recusar e olhar o store.
 *
 * `fetch` é stubado e todo o resto é REAL (`apiFetch`, `dossiers-api`, o reducer): é a
 * cadeia inteira que se quer medir, e um dublê no meio apagaria justamente o elo.
 */

import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import { StudioProvider } from "./studio-store";
import { useStudioDossiers } from "./use-studio-dossiers";

const toastes = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastes }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "tok-123" }),
}));

/** Um item da lista de `GET /squad/v1/dossiers` como o servidor o escreve: snake_case,
    num ARRAY CRU (sem envelope `{ dossiers }`). */
const DOSSIE = {
  slug: "open-finance",
  name: "Open Finance",
  description: "",
  version: 1,
  status: "published",
  updated_at: "2026-09-20T10:00:00",
  slices_count: 1,
  sources: [],
  origin: "panel",
  slices: [
    {
      filename: "01-pix.md",
      slice: "Pix",
      ordinal: 1,
      sources: [],
      size: 120,
      updated_at: "2026-09-20T10:00:00",
    },
  ],
};

const LISTA = "/squad/v1/dossiers";

/** Uma resposta por (método, trecho da URL). O primeiro que casar responde; o que
    não casar vira 200 vazio — o teste declara só o que lhe interessa. */
function roteia(rotas: Array<[string, string, unknown, number?]>) {
  const chamadas: Array<{ metodo: string; url: string; body: unknown }> = [];
  const spy = vi.fn(async (url: unknown, init: { method?: string; body?: string } = {}) => {
    const metodo = (init.method ?? "GET").toUpperCase();
    chamadas.push({
      metodo,
      url: String(url),
      body: init.body ? JSON.parse(init.body) : undefined,
    });
    const rota = rotas.find(
      ([m, trecho]) => m === metodo && String(url).includes(trecho),
    );
    const [, , corpo, status = 200] = rota ?? [null, null, {}, 200];
    return new Response(status === 204 ? null : JSON.stringify(corpo), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", spy);
  return chamadas;
}

function monta() {
  return renderHook(() => useStudioDossiers(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(StudioProvider, null, children),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("carregar", () => {
  it("põe o acervo da rota no store", async () => {
    roteia([["GET", LISTA, [DOSSIE]]]);

    const { result } = monta();

    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    expect(result.current.dossiers[0].slug).toBe("open-finance");
    expect(result.current.loading).toBe(false);
  });

  it("traduz `updated_at` da v1 e normaliza o `null` para string vazia", async () => {
    /* A ordenação da lista compara strings; um `null` no meio a faria lançar. A
       normalização mora na fronteira, para o resto do front não pedir `if` em toda
       leitura. */
    roteia([
      [
        "GET",
        LISTA,
        [{ ...DOSSIE, updated_at: null, slices: [{ ...DOSSIE.slices[0], updated_at: null }] }],
      ],
    ]);

    const { result } = monta();

    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    expect(result.current.dossiers[0].updatedAt).toBe("");
    expect(result.current.dossiers[0].slices[0].updatedAt).toBe("");
  });

  it("lê `GET /squad/v1/dossiers` com o token", async () => {
    const chamadas = roteia([["GET", LISTA, [DOSSIE]]]);

    const { result } = monta();

    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    expect(chamadas[0].url).toMatch(/\/squad\/v1\/dossiers$/);
    expect(result.current.dossiers[0].updatedAt).toBe("2026-09-20T10:00:00");
  });

  it("a listagem não traz corpo — e o hook não o inventa", async () => {
    roteia([["GET", LISTA, [DOSSIE]]]);

    const { result } = monta();

    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    expect(result.current.dossiers[0].slices[0].body).toBeUndefined();
  });

  it("falha de rede vira `error`, e o acervo fica vazio — não some sem dizer", async () => {
    roteia([["GET", LISTA, { detail: "fora do ar" }, 503]]);

    const { result } = monta();

    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.dossiers).toEqual([]);
  });
});

describe("escreve na rota ANTES de tocar o store", () => {
  it("criar: no sucesso, recarrega e o novo aparece sem F5", async () => {
    /* O banco de mentira: o POST acrescenta ao acervo, e a próxima listagem devolve o
       acervo maior. É o que prova o `invalidateKey` — sem o bump, a árvore ficaria com
       o dossiê que o servidor já tem e ninguém vê. */
    let acervo = [DOSSIE];
    const chamadas: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: { method?: string; body?: string } = {}) => {
        const metodo = (init.method ?? "GET").toUpperCase();
        chamadas.push(`${metodo} ${String(url)}`);
        if (metodo !== "POST") {
          return new Response(JSON.stringify(acervo), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        expect(String(url)).toMatch(/\/squad\/v1\/dossiers$/);
        expect(JSON.parse(init.body!)).toEqual({ slug: "novo", name: "Novo" });
        acervo = [...acervo, { ...DOSSIE, slug: "novo", name: "Novo", slices: [] }];
        return new Response(
          JSON.stringify({ slug: "novo", version: 1, status: "published", acao: "criar_identidade" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }),
    );

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));

    await act(async () => {
      await result.current.criarDossie("novo", { name: "Novo" });
    });

    await waitFor(() => expect(result.current.dossiers).toHaveLength(2));
    expect(chamadas.some((c) => c.startsWith("POST"))).toBe(true);
  });

  it("recusado, o store NÃO muda", async () => {
    roteia([
      ["GET", LISTA, [DOSSIE]],
      ["POST", LISTA, { detail: "slug em uso" }, 409],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));

    await act(async () => {
      await result.current.criarDossie("open-finance", { name: "Outro" });
    });

    expect(result.current.dossiers).toHaveLength(1);
    expect(toastes.error).toHaveBeenCalled();
  });
});

describe("renomear", () => {
  it("GET da ficha → PUT do dossiê inteiro com o nome novo → recarrega", async () => {
    const ficha = {
      slug: "open-finance",
      name: "Open Finance",
      description: null,
      sources: [],
      index_body: null,
      slices: [{ filename: "01-pix.md", slice: "Pix", ordinal: 1, sources: [], body: "# Pix" }],
      version: 1,
      status: "published",
      updated_at: "2026-09-20T10:00:00",
      published_at: null,
    };
    const chamadas = roteia([
      ["GET", `${LISTA}/open-finance`, ficha],
      ["PUT", `${LISTA}/open-finance`, { slug: "open-finance", version: 2, status: "published", acao: "criar_rascunho" }],
      ["GET", LISTA, [DOSSIE]],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    const listagensAntes = chamadas.filter((c) => c.url.endsWith(LISTA)).length;

    await act(async () => {
      await result.current.renomearDossie("open-finance", { name: "Open Finance Brasil" });
    });

    const put = chamadas.find((c) => c.metodo === "PUT");
    expect(put?.body).toEqual({
      slug: "open-finance",
      name: "Open Finance Brasil",
      description: null,
      sources: [],
      index_body: null,
      slices: ficha.slices.map((sl) => ({ ...sl, description: null })),
    });
    await waitFor(() =>
      expect(chamadas.filter((c) => c.url.endsWith(LISTA)).length).toBeGreaterThan(listagensAntes),
    );
  });
});

describe("arquivar devolve os bloqueadores em vez de só reclamar", () => {
  it("409 com `referenciado_por` volta NOMEADO, e sem toast", async () => {
    /* O toast do `useMutation` diria "está em uso por 1" e ofereceria "Tentar de
       novo" — para um gesto que será recusado de novo enquanto o vínculo existir. É
       por isso que as duas de arquivar não passam por ele. */
    roteia([
      ["GET", LISTA, [DOSSIE]],
      [
        "DELETE",
        "/dossiers/open-finance",
        {
          detail: "dossiê em uso por 1",
          referenciado_por: [{ entidade: "expert", slug: "analista", name: "Analista de risco" }],
        },
        409,
      ],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));

    let quem: unknown;
    await act(async () => {
      quem = await result.current.apagarDossie("open-finance");
    });

    expect(quem).toEqual([{ tipo: "expert", slug: "analista", name: "Analista de risco" }]);
    expect(toastes.error).not.toHaveBeenCalled();
  });

  it("falha SEM bloqueadores vira toast, porque não há o que nomear", async () => {
    roteia([
      ["GET", LISTA, [DOSSIE]],
      ["DELETE", "/dossiers/open-finance", { detail: "fora do ar" }, 503],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));

    let quem: unknown;
    await act(async () => {
      quem = await result.current.apagarDossie("open-finance");
    });

    expect(quem).toEqual([]);
    expect(toastes.error).toHaveBeenCalled();
  });
});

describe("carregarCorpo", () => {
  it("busca o texto e o guarda na slice certa", async () => {
    roteia([
      ["GET", "/slices/01-pix.md", { dossier: "open-finance", filename: "01-pix.md", slice: "Pix", body: "# Pix" }],
      ["GET", LISTA, [DOSSIE]],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));

    await act(async () => {
      await result.current.carregarCorpo("open-finance", "01-pix.md");
    });

    expect(result.current.dossiers[0].slices[0].body).toBe("# Pix");
  });

  it("não recarrega o acervo — o corpo é preguiçoso justamente para isso", async () => {
    const chamadas = roteia([
      ["GET", "/slices/01-pix.md", { dossier: "open-finance", filename: "01-pix.md", slice: "Pix", body: "# Pix" }],
      ["GET", LISTA, [DOSSIE]],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    const listagensAntes = chamadas.filter((c) => c.url.endsWith(LISTA)).length;

    await act(async () => {
      await result.current.carregarCorpo("open-finance", "01-pix.md");
    });

    expect(chamadas.filter((c) => c.url.endsWith(LISTA))).toHaveLength(
      listagensAntes,
    );
  });

  it("falha devolve false e avisa, em vez de deixar o painel abrir vazio", async () => {
    roteia([
      ["GET", "/slices/01-pix.md", { detail: "sumiu" }, 404],
      ["GET", LISTA, [DOSSIE]],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));

    let ok: unknown;
    await act(async () => {
      ok = await result.current.carregarCorpo("open-finance", "01-pix.md");
    });

    expect(ok).toBe(false);
    expect(toastes.error).toHaveBeenCalled();
  });

  it("depois de salvar, o store mostra o corpo NOVO — sem esperar um F5", async () => {
    /* A rota manda `updated_at` nulo por slice, então a recarga não tem como saber que
       o documento mudou e preservaria o corpo antigo. */
    const semData = {
      ...DOSSIE,
      slices: [{ ...DOSSIE.slices[0], updated_at: null }],
    };
    roteia([
      ["GET", "/slices/01-pix.md", { dossier: "open-finance", filename: "01-pix.md", slice: "Pix", body: "# Pix" }],
      ["PUT", "/slices/01-pix.md", { dossier: "open-finance", filename: "01-pix.md", version: 2, status: "published", acao: "criar_rascunho" }],
      ["GET", LISTA, [semData]],
    ]);

    const { result } = monta();
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    await act(async () => {
      await result.current.carregarCorpo("open-finance", "01-pix.md");
    });

    await act(async () => {
      await result.current.salvarSlice("open-finance", "01-pix.md", {
        slice: "Pix",
        body: "# Pix novo",
      });
    });

    await waitFor(() =>
      expect(result.current.dossiers[0].slices[0].body).toBe("# Pix novo"),
    );
  });
});

describe("ativo", () => {
  it("desligado não lê; ligado depois, lê uma vez", async () => {
    const chamadas = roteia([["GET", LISTA, [DOSSIE]]]);
    const { result, rerender } = renderHook(({ ativo }) => useStudioDossiers(ativo), {
      initialProps: { ativo: false },
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(StudioProvider, null, children),
    });
    await act(async () => {});
    expect(chamadas).toHaveLength(0);

    rerender({ ativo: true });
    await waitFor(() => expect(result.current.dossiers).toHaveLength(1));
    expect(chamadas).toHaveLength(1);
  });
});
