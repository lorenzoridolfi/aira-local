/**
 * `useStudioMethods` — o catálogo do seletor de métodos: os COMPARTILHADOS de
 * `/squad/v1/methods` (a rota da estante), que devolve um ARRAY CRU — sem envelope.
 *
 * O que se afirma aqui: a URL, a forma que o `PickMethodDialog` consome, que só entram os
 * compartilhados, e que o hook NÃO escreve (D-3) — nenhuma chamada sai com método diferente
 * de GET.
 *
 * `fetch` é stubado e o resto é REAL (`apiFetch`, o `useFetch`): é a cadeia inteira que
 * se quer medir, e um dublê no meio apagaria justamente o elo.
 *
 * E `useEstanteDeMetodos` — a estante da aba Métodos, sobre `/squad/v1/methods`: a
 * lista no store, o `x-customer-id` nas leituras (e NÃO no "Criar método", que grava no
 * acervo compartilhado, D-13) e a recarga depois de gravar.
 */

import { createElement, type ReactNode } from "react";
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import { StudioProvider, useStudioStore } from "./studio-store";
import {
  catalogoDaEstante,
  metodosDaEstante,
  useEstanteDeMetodos,
  useStudioMethods,
} from "./use-studio-methods";
import { ESTANTE_DE_METODOS, type MetodoDaEstante } from "./methods-api";

const toastes = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastes }));
const baixarTexto = vi.hoisted(() => vi.fn());
vi.mock("../../lib/download", () => ({ baixarTexto }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "tok-123" }),
}));
const escopo = vi.hoisted(() => ({
  customerHeaders: undefined as Record<string, string> | undefined,
}));
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ deferred: false, customerHeaders: escopo.customerHeaders, scopeKey: "" }),
}));

/** Um item da estante só com o que o catálogo usa; o resto vem de `daEstante` (abaixo). */
const resumo = (parcial: Partial<MetodoDaEstante> & Pick<MetodoDaEstante, "slug">) =>
  daEstante(parcial);

/** Uma resposta para toda chamada, guardando o que saiu do front. */
function roteia(corpo: unknown, status = 200) {
  const chamadas: Array<{ metodo: string; url: string }> = [];
  const spy = vi.fn(async (url: unknown, init: { method?: string } = {}) => {
    chamadas.push({ metodo: (init.method ?? "GET").toUpperCase(), url: String(url) });
    return new Response(JSON.stringify(corpo), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", spy);
  return chamadas;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("catalogoDaEstante", () => {
  it("devolve só o que o PickMethodDialog pede", () => {
    expect(
      catalogoDaEstante([
        resumo({ slug: "swot-analysis", name: "SWOT", description: "Forças" }),
      ]),
    ).toEqual([{ slug: "swot-analysis", name: "SWOT", description: "Forças" }]);
  });

  it("descrição nula vira texto vazio — a busca do diálogo não pode receber null", () => {
    expect(catalogoDaEstante([resumo({ slug: "how-might-we" })])[0].description).toBe(
      "",
    );
  });

  it("D-13: só os compartilhados — o método do cliente não vai para o seletor do agente", () => {
    const catalogo = catalogoDaEstante([
      resumo({ slug: "swot-analysis" }),
      resumo({ slug: "do-cliente", shared: false }),
    ]);
    expect(catalogo.map((m) => m.slug)).toEqual(["swot-analysis"]);
  });
});

describe("useStudioMethods", () => {
  it("ASM-12: lê GET /squad/v1/methods (array cru) e devolve o catálogo", async () => {
    const chamadas = roteia([
      resumo({ slug: "swot-analysis", name: "SWOT", description: "Forças e fraquezas" }),
      resumo({ slug: "how-might-we", name: "How Might We" }),
    ]);

    const { result } = renderHook(() => useStudioMethods());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeNull();
    expect(result.current.methods).toEqual([
      { slug: "swot-analysis", name: "SWOT", description: "Forças e fraquezas" },
      { slug: "how-might-we", name: "How Might We", description: "" },
    ]);
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].url).toContain(ESTANTE_DE_METODOS);
  });

  it("D-3: só leitura — nenhuma chamada sai com método de escrita", async () => {
    const chamadas = roteia([resumo({ slug: "swot-analysis" })]);

    const { result } = renderHook(() => useStudioMethods());

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(chamadas.map((c) => c.metodo)).toEqual(["GET"]);
  });

  it("`versao` nova re-busca o catálogo — o método criado na aba chega ao seletor", async () => {
    const chamadas = roteia([resumo({ slug: "swot-analysis" })]);

    const { result, rerender } = renderHook(({ v }) => useStudioMethods(v), {
      initialProps: { v: 0 },
    });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(chamadas).toHaveLength(1);

    rerender({ v: 1 });
    await waitFor(() => expect(chamadas).toHaveLength(2));
  });

  it("erro da rota chega como erro, com o catálogo vazio", async () => {
    roteia({ detail: "boom" }, 500);

    const { result } = renderHook(() => useStudioMethods());

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.methods).toEqual([]);
  });
});

/* ═══════════════════════ A ESTANTE ═══════════════════════ */

function daEstante(
  parcial: Partial<MetodoDaEstante> & Pick<MetodoDaEstante, "slug">,
): MetodoDaEstante {
  return {
    name: parcial.slug,
    kind: "technique",
    description: null,
    sources: [],
    modes: [],
    visual_artifact_path: null,
    version: 1,
    status: "published",
    updated_at: "2026-10-01T10:00:00",
    published_at: "2026-10-01T10:00:00",
    size: 0,
    shared: true,
    ...parcial,
  };
}

interface Chamada {
  metodo: string;
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** O banco de mentira: o GET devolve a estante, e o POST acrescenta a ela (ou recusa). */
function banco(inicial: MetodoDaEstante[], postStatus = 201) {
  let estante = [...inicial];
  const chamadas: Chamada[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init: RequestInit = {}) => {
      const metodo = (init.method ?? "GET").toUpperCase();
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      chamadas.push({
        metodo, url: String(url), headers: (init.headers ?? {}) as Record<string, string>, body,
      });
      if (metodo === "POST") {
        if (postStatus >= 400) {
          return new Response(JSON.stringify({ detail: "recusado" }), {
            status: postStatus, headers: { "Content-Type": "application/json" },
          });
        }
        estante = [...estante, daEstante({ slug: body.slug, name: body.name, shared: false })];
        return new Response(
          JSON.stringify({ slug: body.slug, version: 1, status: "published", acao: "criar_identidade" }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify(estante), {
        status: 200, headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return chamadas;
}

/** O hook e o store lado a lado: o que se afirma é o que CHEGA ao store. */
function montaEstante() {
  return renderHook(
    () => ({ estante: useEstanteDeMetodos(), loja: useStudioStore().state }),
    {
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(StudioProvider, null, children),
    },
  );
}

beforeEach(() => {
  escopo.customerHeaders = undefined;
});

describe("metodosDaEstante", () => {
  it("descrição nula vira texto vazio, e o `gera:` do corpus entra em `generates`", () => {
    const [m] = metodosDaEstante([daEstante({ slug: "affinity-diagram", modes: ["synthesis"] })]);
    expect(m).toMatchObject({
      slug: "affinity-diagram", kind: "technique", modes: ["synthesis"], description: "",
    });
    expect(m.generates?.length).toBeGreaterThan(0);
  });

  it("método sem `gera:` não ganha a chave", () => {
    const [m] = metodosDaEstante([daEstante({ slug: "mapa-de-tensoes" })]);
    expect("generates" in m).toBe(false);
  });

  /* 29/10: a lista da rota passa a trazer `generates` (Frente B, T10); quando vem, é ele
     que vale, mesmo vazio. Sem a chave, o `gera:` da fixture segue como antes. */
  it("`generates` da rota vence o `gera:` da fixture, inclusive vazio", () => {
    const [comBanco] = metodosDaEstante([daEstante({ slug: "affinity-diagram", generates: ["x"] })]);
    expect(comBanco.generates).toEqual(["x"]);
    const [vazio] = metodosDaEstante([daEstante({ slug: "affinity-diagram", generates: [] })]);
    expect(vazio.generates).toEqual([]);
    const [semChave] = metodosDaEstante([daEstante({ slug: "affinity-diagram" })]);
    expect(semChave.generates?.length).toBeGreaterThan(0);
  });
});

describe("useEstanteDeMetodos", () => {
  it("entrega o catálogo do seletor (só compartilhados) da MESMA chamada", async () => {
    const chamadas = banco([daEstante({ slug: "swot" }), daEstante({ slug: "mapa", shared: false })]);

    const { result } = montaEstante();

    await waitFor(() => expect(result.current.estante.loading).toBe(false));
    expect(result.current.estante.catalogo).toEqual([
      { slug: "swot", name: "swot", description: "" },
    ]);
    expect(chamadas).toHaveLength(1);
  });

  it("põe a estante da rota no store", async () => {
    const chamadas = banco([daEstante({ slug: "swot" }), daEstante({ slug: "mapa", shared: false })]);

    const { result } = montaEstante();

    await waitFor(() => expect(result.current.loja.methods).toHaveLength(2));
    expect(result.current.loja.methods.map((m) => m.slug)).toEqual(["swot", "mapa"]);
    expect(chamadas[0].url).toContain("/squad/v1/methods");
  });

  it("o cliente selecionado vai no GET como `x-customer-id`", async () => {
    escopo.customerHeaders = { "x-customer-id": "cliente-a" };
    const chamadas = banco([]);

    const { result } = montaEstante();

    await waitFor(() => expect(result.current.estante.loading).toBe(false));
    expect(chamadas[0].headers["x-customer-id"]).toBe("cliente-a");
  });

  it("sem cliente, o GET sai SEM o header — nunca com string vazia", async () => {
    const chamadas = banco([]);

    const { result } = montaEstante();

    await waitFor(() => expect(result.current.estante.loading).toBe(false));
    expect("x-customer-id" in chamadas[0].headers).toBe(false);
  });

  it("falha de rede vira `error`, e o store não ganha métodos", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ detail: "fora" }), { status: 503 })),
    );

    const { result } = montaEstante();

    await waitFor(() => expect(result.current.estante.error).toBeTruthy());
    expect(result.current.loja.methods).toEqual([]);
  });

  it("criar: POST SEM o cliente (acervo compartilhado, D-13), e a estante recarrega", async () => {
    escopo.customerHeaders = { "x-customer-id": "cliente-a" };
    const chamadas = banco([daEstante({ slug: "swot" })]);
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));

    let resposta: unknown;
    await act(async () => {
      resposta = await result.current.estante.criarMetodo({
        slug: "mapa-de-tensoes", name: "Mapa de tensões", kind: "technique", modes: [],
      });
    });

    expect(resposta).toMatchObject({ slug: "mapa-de-tensoes", acao: "criar_identidade" });
    const post = chamadas.find((c) => c.metodo === "POST");
    expect(post && "x-customer-id" in post.headers).toBe(false);
    expect(post?.body).toEqual({
      slug: "mapa-de-tensoes", name: "Mapa de tensões", kind: "technique", modes: [],
    });
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(2));
    expect(result.current.estante.versao).toBe(1);
    expect(toastes.success).toHaveBeenCalledWith("Método criado");
  });

  it("criar recusado (409): devolve `undefined`, toast nomeado, e o store não muda", async () => {
    banco([daEstante({ slug: "swot" })], 409);
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));

    let resposta: unknown = "não chamou";
    await act(async () => {
      resposta = await result.current.estante.criarMetodo({
        slug: "swot", name: "SWOT", kind: "technique",
      });
    });

    expect(resposta).toBeUndefined();
    expect(toastes.error).toHaveBeenCalledWith(
      "Já existe um método com este nome. Escolha outro.",
      expect.anything(),
    );
    expect(result.current.loja.methods).toHaveLength(1);
  });
});

/* ═══════════════════════ APAGAR ═══════════════════════ */

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

/** GET da estante, GET do `/usage` e DELETE. `usoNoDelete` cheio = o DELETE recusa por uso. */
function bancoDeApagar(
  inicial: MetodoDaEstante[],
  { uso = [], usoNoDelete = [] }: { uso?: unknown[]; usoNoDelete?: unknown[] } = {},
) {
  let estante = [...inicial];
  const chamadas: Chamada[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init: RequestInit = {}) => {
      const metodo = (init.method ?? "GET").toUpperCase();
      const caminho = String(url);
      chamadas.push({
        metodo, url: caminho, headers: (init.headers ?? {}) as Record<string, string>,
        body: undefined,
      });
      if (caminho.endsWith("/usage")) return json({ referenciado_por: uso });
      if (metodo === "DELETE") {
        if (usoNoDelete.length) {
          return json({ detail: "método 'swot' está em uso", referenciado_por: usoNoDelete }, 409);
        }
        const slug = decodeURIComponent(caminho.split("/").pop() ?? "");
        estante = estante.filter((m) => m.slug !== slug);
        return new Response(null, { status: 204 });
      }
      return json(estante);
    }),
  );
  return chamadas;
}

describe("useEstanteDeMetodos — apagar", () => {
  const ANALISTA = { entidade: "expert", slug: "analista", name: "Analista" };

  it("consultarUso: GET /usage com o cliente, devolvendo Bloqueador[]", async () => {
    escopo.customerHeaders = { "x-customer-id": "cliente-a" };
    const chamadas = bancoDeApagar([daEstante({ slug: "swot" })], { uso: [ANALISTA] });
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));

    let quem: unknown;
    await act(async () => {
      quem = await result.current.estante.consultarUso("swot");
    });

    expect(quem).toEqual([{ tipo: "expert", slug: "analista", name: "Analista" }]);
    const uso = chamadas.find((c) => c.url.endsWith("/squad/v1/methods/swot/usage"));
    expect(uso?.headers["x-customer-id"]).toBe("cliente-a");
  });

  it("apagar livre: DELETE, toast, e a estante recarrega sem ele", async () => {
    escopo.customerHeaders = { "x-customer-id": "cliente-a" };
    const chamadas = bancoDeApagar([daEstante({ slug: "swot" }), daEstante({ slug: "mapa" })]);
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(2));

    let quem: unknown;
    await act(async () => {
      quem = await result.current.estante.apagarMetodo("mapa");
    });

    expect(quem).toEqual([]);
    const del = chamadas.find((c) => c.metodo === "DELETE");
    expect(del?.url).toContain("/squad/v1/methods/mapa");
    expect(del?.headers["x-customer-id"]).toBe("cliente-a");
    expect(toastes.success).toHaveBeenCalledWith("Método apagado");
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));
  });

  it("apagar em uso (409): devolve quem usa, SEM toast de erro, e nada some", async () => {
    bancoDeApagar([daEstante({ slug: "swot" })], { usoNoDelete: [ANALISTA] });
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));

    let quem: unknown;
    await act(async () => {
      quem = await result.current.estante.apagarMetodo("swot");
    });

    expect(quem).toEqual([{ tipo: "expert", slug: "analista", name: "Analista" }]);
    expect(toastes.error).not.toHaveBeenCalled();
    expect(result.current.loja.methods).toHaveLength(1);
  });
});

describe("useEstanteDeMetodos — baixar", () => {
  /** A lista no GET da estante; a ficha (com corpo) no GET do slug — ou `fichaStatus`. */
  function bancoDeBaixar(fichaStatus = 200) {
    const chamadas: Chamada[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: unknown, init: RequestInit = {}) => {
        const caminho = new URL(String(url), "http://x").pathname;
        chamadas.push({
          metodo: (init.method ?? "GET").toUpperCase(), url: caminho,
          headers: (init.headers ?? {}) as Record<string, string>, body: undefined,
        });
        const corpo = caminho.endsWith("/methods")
          ? [daEstante({ slug: "swot" })]
          : fichaStatus === 200
            ? { ...daEstante({ slug: "swot", name: "SWOT" }), body: "# SWOT\n\nCorpo." }
            : { detail: "não" };
        return new Response(JSON.stringify(corpo), {
          status: caminho.endsWith("/methods") ? 200 : fichaStatus,
          headers: { "Content-Type": "application/json" },
        });
      }),
    );
    return chamadas;
  }

  it("busca a ficha com o cliente e baixa `<slug>.md` com o corpo", async () => {
    escopo.customerHeaders = { "x-customer-id": "cliente-a" };
    const chamadas = bancoDeBaixar();
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));

    await act(async () => {
      await result.current.estante.baixarMetodo("swot");
    });

    const ficha = chamadas.find((c) => c.url.endsWith("/squad/v1/methods/swot"));
    expect(ficha?.metodo).toBe("GET");
    expect(ficha?.headers["x-customer-id"]).toBe("cliente-a");
    expect(baixarTexto).toHaveBeenCalledWith(
      "swot.md", expect.stringContaining("# SWOT\n\nCorpo."), "text/markdown",
    );
  });

  it("ficha que não veio: toast nomeado e nada baixado", async () => {
    bancoDeBaixar(404);
    const { result } = montaEstante();
    await waitFor(() => expect(result.current.loja.methods).toHaveLength(1));

    await act(async () => {
      await result.current.estante.baixarMetodo("swot");
    });

    expect(baixarTexto).not.toHaveBeenCalled();
    expect(toastes.error).toHaveBeenCalledWith("Este método não existe mais. Recarregue a lista.");
  });
});

describe("useEstanteDeMetodos — ativo", () => {
  it("desligado não lê; ligado depois, lê uma vez", async () => {
    const chamadas = banco([daEstante({ slug: "swot" })]);
    const { result, rerender } = renderHook(({ ativo }) => useEstanteDeMetodos(ativo), {
      initialProps: { ativo: false },
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(StudioProvider, null, children),
    });
    await act(async () => {});
    expect(chamadas).toHaveLength(0);

    rerender({ ativo: true });
    await waitFor(() => expect(result.current.catalogo).toHaveLength(1));
    expect(chamadas).toHaveLength(1);
  });
});
