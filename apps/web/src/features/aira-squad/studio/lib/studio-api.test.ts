/**
 * Cliente de escrita do Estúdio — contrato com `PUT /squad/studio/squads/{slug}` e
 * `POST .../publish`. A sugestão de elenco é o modo completar do Sugerir squad (AD-49).
 *
 * `fetch` é stubado e o `apiFetch` REAL fica no caminho: é ele que anexa o Bearer e faz o
 * retry de 401, e trocá-lo por um dublê apagaria justamente o que importa verificar.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";

import {
  despublicarSquad,
  erroDaDespublicacao,
  erroDaPublicacao,
  erroDoEstudio,
  publicarSquad,
  salvarSquad,
} from "./studio-api";
import type { SquadPayload } from "./studio-payload";

const PAYLOAD = { name: "Squad", recipe_slug: "r" } as unknown as SquadPayload;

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

describe("salvarSquad", () => {
  it("faz PUT no caminho do slug, com o corpo e o token", async () => {
    const spy = mockFetch({ slug: "squad-novo", version: 1, status: "draft", acao: "criar_identidade" });

    const r = await salvarSquad("squad-novo", PAYLOAD, "tok-123");

    expect(r.acao).toBe("criar_identidade");
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/studio/squads/squad-novo");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual(PAYLOAD);
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("escapa o slug na URL", async () => {
    const spy = mockFetch({ slug: "a/b", version: 1, status: "draft", acao: "inalterado" });

    await salvarSquad("a/b", PAYLOAD);

    expect(String(spy.mock.calls[0][0])).toContain("squads/a%2Fb");
  });

  it("propaga o 409 como ApiError, para a tela pedir outro nome", async () => {
    mockFetch({ detail: "slug em uso" }, 409);

    await expect(salvarSquad("squad-novo", PAYLOAD)).rejects.toBeInstanceOf(ApiError);
  });
});

describe("publicarSquad", () => {
  it("faz POST em .../publish, sem corpo, com o token", async () => {
    const spy = mockFetch({ slug: "comite", version: 2, status: "published" });

    const r = await publicarSquad("comite", "tok-123");

    expect(r).toEqual({ slug: "comite", version: 2, status: "published" });
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/studio/squads/comite/publish");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("propaga o 422 como ApiError — o squad segue rascunho", async () => {
    mockFetch({ code: "invalid_body", problems: [] }, 422);

    await expect(publicarSquad("comite")).rejects.toBeInstanceOf(ApiError);
  });
});

describe("despublicarSquad", () => {
  it("faz POST em .../unpublish com o token e devolve o rascunho", async () => {
    const spy = mockFetch({ slug: "comite", version: 3, status: "draft" });

    const r = await despublicarSquad("comite", "tok-123");

    expect(r.status).toBe("draft");
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/studio/squads/comite/unpublish");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });
});

describe("erroDaDespublicacao", () => {
  it("409 diz que já não está publicado; o resto segue o Estúdio", () => {
    expect(erroDaDespublicacao(new ApiError(409, "x"))).toBe("O squad já não está publicado.");
    expect(erroDaDespublicacao(new ApiError(503, "x"))).toContain("indisponível");
    expect(erroDaDespublicacao(new Error("boom"))).toBe("Não foi possível despublicar o squad.");
  });
});

describe("erroDaPublicacao", () => {
  it.each([
    [409, "já está publicado"],
    [422, "não pode ser publicado"],
    [404, "não existe"],
    [403, "sessão"],
    [503, "indisponível"],
  ])("traduz o %s numa frase própria", (status, trecho) => {
    expect(erroDaPublicacao(new ApiError(status as number, "x"))).toContain(trecho as string);
  });

  it("cai numa frase de publicação para o que não é ApiError", () => {
    expect(erroDaPublicacao(new Error("boom"))).toBe("Não foi possível publicar o squad.");
  });
});

describe("erroDoEstudio", () => {
  it.each([
    [409, "identificador"],
    [422, "incompleto"],
    [404, "não existe"],
    [401, "sessão"],
    [502, "montar a mesa"],
    [503, "indisponível"],
  ])("traduz o %s numa frase própria", (status, trecho) => {
    expect(erroDoEstudio(new ApiError(status as number, "x"))).toContain(trecho as string);
  });

  it("cai numa frase genérica para o que não é ApiError", () => {
    expect(erroDoEstudio(new Error("boom"))).toBe("Não foi possível salvar o squad.");
  });

  it("nunca devolve a mensagem crua do servidor", () => {
    /* Erro de provider costuma carregar endpoint, deployment e modelo no texto. A
       tradução existe para que isso não chegue à tela por acidente. */
    const frase = erroDoEstudio(new ApiError(502, "azure://deployment-x fora do ar"));

    expect(frase).not.toContain("azure");
    expect(frase).not.toContain("deployment");
  });
});
