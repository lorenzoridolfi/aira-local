/**
 * Cliente da sugestão de times — contrato com `POST /squad/v1/session/suggestions`.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import { SUGGEST_LIMIT, suggestErrorMessage, suggestSquads } from "./triage-suggest";

const OK = {
  suggestions: [
    { squadId: "s1", engineSlug: "slug-1", name: "Time 1", rationale: "aderente" },
  ],
  model: "stub:stub",
};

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

describe("suggestSquads", () => {
  it("faz POST com o desafio e o limite, anexando o Bearer", async () => {
    const spy = mockFetch(OK);
    const out = await suggestSquads("reduzir churn", "tok-123");

    expect(out).toEqual(OK.suggestions);
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/v1/session/suggestions");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({
      challenge: "reduzir churn",
      limit: SUGGEST_LIMIT,
    });
    expect(init.headers.Authorization).toBe("Bearer tok-123");
    // sem cliente selecionado o header fica AUSENTE (nunca `x-customer-id: ""`)
    expect(init.headers).not.toHaveProperty("x-customer-id");
  });

  it("envia o cliente selecionado em x-customer-id (só os times dele são sugeridos)", async () => {
    const spy = mockFetch(OK);
    await suggestSquads("reduzir churn", "tok-123", SUGGEST_LIMIT, "cliente-9");

    const [, init] = spy.mock.calls[0];
    expect(init.headers["x-customer-id"]).toBe("cliente-9");
  });

  it("manda attachment_ids quando há anexos (ANX-12)", async () => {
    const spy = mockFetch(OK);
    await suggestSquads("reduzir churn", "tok-123", SUGGEST_LIMIT, null, ["id-1", "id-2"]);

    const [, init] = spy.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({
      challenge: "reduzir churn",
      limit: SUGGEST_LIMIT,
      attachment_ids: ["id-1", "id-2"],
    });
  });

  it("lista de anexos vazia não muda o corpo", async () => {
    const spy = mockFetch(OK);
    await suggestSquads("reduzir churn", "tok-123", SUGGEST_LIMIT, null, []);

    const [, init] = spy.mock.calls[0];
    expect(JSON.parse(init.body)).toEqual({ challenge: "reduzir churn", limit: SUGGEST_LIMIT });
  });

  it("propaga o status do erro para a tela decidir a mensagem", async () => {
    mockFetch({ detail: "catálogo indisponível" }, 503);
    await expect(suggestSquads("x", "tok")).rejects.toMatchObject({ status: 503 });
  });

  it("corpo sem sugestões vira lista vazia (a máquina trata como erro)", async () => {
    mockFetch({ suggestions: [], model: "stub:stub" });
    await expect(suggestSquads("x", "tok")).resolves.toEqual([]);
  });
});

describe("suggestErrorMessage", () => {
  it("distingue os modos de falha", () => {
    expect(suggestErrorMessage(new ApiError(503, ""))).toContain("catálogo");
    expect(suggestErrorMessage(new ApiError(502, ""))).toContain("orquestrador");
    expect(suggestErrorMessage(new ApiError(401, ""))).toContain("sessão expirou");
    expect(suggestErrorMessage(new ApiError(429, ""))).toContain("sem vagas");
  });

  it("cai numa frase genérica para erro desconhecido", () => {
    expect(suggestErrorMessage(new Error("boom"))).toBe(
      "Não foi possível concluir a triagem.",
    );
  });
});
