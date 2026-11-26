/**
 * `methods-api` — o transporte das rotas de método do Estúdio.
 *
 * O que se afirma: o `POST` sai com o corpo e o escopo que a tela deu, e cada recusa da
 * rota vira a frase certa. `fetch` é stubado; `apiFetch` é real.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";

import {
  ESTANTE_DE_METODOS,
  arquivarMetodo,
  atualizarMetodo,
  criarMetodo,
  erroAoApagarMetodo,
  erroAoBaixarMetodo,
  erroAoSalvarMetodo,
  erroDoMetodo,
  lerMetodo,
  usoDoMetodo,
} from "./methods-api";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("criarMetodo", () => {
  it("POST na estante, com o corpo, o token e o cliente no header", async () => {
    const spy = vi.fn(async () =>
      new Response(
        JSON.stringify({ slug: "mapa", version: 1, status: "published", acao: "criar_identidade" }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", spy);

    const r = await criarMetodo(
      { slug: "mapa", name: "Mapa", kind: "technique" },
      "tok-123",
      { "x-customer-id": "cliente-a" },
    );

    expect(r.acao).toBe("criar_identidade");
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(ESTANTE_DE_METODOS);
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ slug: "mapa", name: "Mapa", kind: "technique" });
    const headers = init.headers as Record<string, string>;
    expect(headers["x-customer-id"]).toBe("cliente-a");
    expect(headers.Authorization).toBe("Bearer tok-123");
  });
});

describe("erroDoMetodo", () => {
  it.each([
    [409, "Já existe um método com este nome. Escolha outro."],
    [422, "Há algo incompleto — confira o nome antes de criar."],
    [403, "Você não tem permissão para criar métodos."],
    [503, "O serviço de métodos está indisponível no momento."],
  ])("%i vira frase própria", (status, frase) => {
    expect(erroDoMetodo(new ApiError(status, "x"))).toBe(frase);
  });

  it("o resto cai na frase genérica", () => {
    expect(erroDoMetodo(new Error("rede"))).toBe("Não foi possível criar o método.");
  });
});

describe("usoDoMetodo e arquivarMetodo", () => {
  it("GET /{slug}/usage traduz `referenciado_por` para Bloqueador", async () => {
    const spy = vi.fn(async () =>
      new Response(
        JSON.stringify({ referenciado_por: [{ entidade: "squad", slug: "comite", name: "Comitê" }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", spy);

    const quem = await usoDoMetodo("swot", "tok", { "x-customer-id": "cliente-a" });

    expect(quem).toEqual([{ tipo: "squad", slug: "comite", name: "Comitê" }]);
    const [url] = spy.mock.calls[0] as unknown as [string];
    expect(url).toContain(`${ESTANTE_DE_METODOS}/swot/usage`);
  });

  it("DELETE no slug, com o cliente no header; 204 resolve", async () => {
    const spy = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", spy);

    await expect(arquivarMetodo("swot", "tok", { "x-customer-id": "cliente-a" })).resolves.toBeUndefined();
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`${ESTANTE_DE_METODOS}/swot`);
    expect(init.method).toBe("DELETE");
    expect((init.headers as Record<string, string>)["x-customer-id"]).toBe("cliente-a");
  });

  it.each([
    [404, "Este método não existe mais. Recarregue a lista."],
    [403, "Você não tem permissão para apagar métodos."],
    [503, "O serviço de métodos está indisponível no momento."],
  ])("erro de apagar %i vira frase própria", (status, frase) => {
    expect(erroAoApagarMetodo(new ApiError(status, "x"))).toBe(frase);
  });
});

describe("atualizarMetodo", () => {
  it("lê a ficha e devolve no PUT o método inteiro, com a troca e sem metadado", async () => {
    const ficha = {
      slug: "swot", name: "SWOT", kind: "technique", description: null, sources: ["livro"],
      modes: [], visual_artifact_path: null, output_schema: null, body: "# SWOT",
      version: 2, status: "published", updated_at: "x", published_at: "x", size: 6, shared: true,
    };
    const spy = vi.fn(async (_url: string, init?: RequestInit) =>
      new Response(
        JSON.stringify((init?.method ?? "GET") === "PUT"
          ? { slug: "swot", version: 3, status: "published", acao: "nova_versao" }
          : ficha),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", spy);

    const r = await atualizarMetodo(
      "swot",
      { name: "SWOT revisado", kind: "framework", description: "Forças e fraquezas", modes: ["inquiry"] },
      "tok",
      { "x-customer-id": "cliente-a" },
    );

    expect(r.acao).toBe("nova_versao");
    const [url, init] = spy.mock.calls[1] as unknown as [string, RequestInit];
    expect(url).toContain(`${ESTANTE_DE_METODOS}/swot`);
    expect(init.method).toBe("PUT");
    // O PUT grava no acervo compartilhado, como o POST: sem o cliente no header.
    expect((init.headers as Record<string, string>)["x-customer-id"]).toBeUndefined();
    const corpo = JSON.parse(init.body as string);
    expect(corpo).toMatchObject({ name: "SWOT revisado", kind: "framework", modes: ["inquiry"] });
    // O que a ficha não edita volta como o banco tem.
    expect(corpo.body).toBe("# SWOT");
    expect(corpo.sources).toEqual(["livro"]);
    for (const chave of ["version", "status", "updated_at", "published_at", "size", "shared"]) {
      expect(corpo).not.toHaveProperty(chave);
    }
  });

  it.each([
    [404, "Este método não está mais na biblioteca."],
    [403, "Você não tem permissão para editar métodos."],
    [500, "Não foi possível salvar o método."],
  ])("erro de salvar %i vira frase própria", (status, frase) => {
    expect(erroAoSalvarMetodo(new ApiError(status, "x"))).toBe(frase);
  });
});

describe("lerMetodo", () => {
  it("GET na ficha do slug, com o cliente no header, e devolve o corpo", async () => {
    const spy = vi.fn(async () =>
      new Response(JSON.stringify({ slug: "swot", body: "# SWOT" }), {
        status: 200, headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", spy);

    const ficha = await lerMetodo("swot", "tok", { "x-customer-id": "cliente-a" });

    expect(ficha.body).toBe("# SWOT");
    const [url, init] = spy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain(`${ESTANTE_DE_METODOS}/swot`);
    expect((init.method ?? "GET").toUpperCase()).toBe("GET");
    expect((init.headers as Record<string, string>)["x-customer-id"]).toBe("cliente-a");
  });

  it.each([
    [404, "Este método não existe mais. Recarregue a lista."],
    [503, "O serviço de métodos está indisponível no momento."],
    [500, "Não foi possível baixar o método."],
  ])("erro de baixar %i vira frase própria", (status, frase) => {
    expect(erroAoBaixarMetodo(new ApiError(status, "x"))).toBe(frase);
  });
});
