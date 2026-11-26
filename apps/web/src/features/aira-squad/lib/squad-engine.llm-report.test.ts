/**
 * Cliente do relatório de uso da LLM (spec `api-ai-squad-v4-exportar-relatorio-llm`, EX-08/09):
 * `GET /squad/v1/session/{id}/llm-report` no v4, com token e `x-customer-id`, devolvendo o
 * markdown e o nome do arquivo (do `Content-Disposition`, ou o fallback quando o navegador o
 * esconde — o gateway não o expõe por CORS).
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import {
  filenameFromContentDisposition,
  getSessionLlmReport,
  problemDetail,
} from "./squad-engine";

function respondendoTexto(body: string, status = 200, headers: Record<string, string> = {}) {
  return () => Promise.resolve(new Response(body, { status, headers }));
}

afterEach(() => vi.restoreAllMocks());

describe("getSessionLlmReport", () => {
  it("chama a rota do v4 com Bearer e x-customer-id e lê o nome do Content-Disposition", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      respondendoTexto("# relatório", 200, {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="relatorio-llm-2026-10-16-abcd1234.md"',
      }),
    );

    const r = await getSessionLlmReport("s1", "tok", "cli-1");

    expect(r).toEqual({ filename: "relatorio-llm-2026-10-16-abcd1234.md", markdown: "# relatório" });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.replace(/^https?:\/\/[^/]+/, "")).toBe("/squad/v1/session/s1/llm-report");
    expect(init.headers).toEqual({ Authorization: "Bearer tok", "x-customer-id": "cli-1" });
  });

  it("sem cliente nem token, não manda os cabeçalhos", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(respondendoTexto("#"));
    await getSessionLlmReport("s1", null, null);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({});
  });

  it("sem Content-Disposition legível, cai no relatorio-llm-<id>.md", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(respondendoTexto("#"));
    const r = await getSessionLlmReport("s1", "tok");
    expect(r.filename).toBe("relatorio-llm-s1.md");
  });

  it("404 problem+json vira ApiError com o detail legível por problemDetail", async () => {
    const detail = "Relatório indisponível: esta sessão não tem chamadas registradas.";
    vi.spyOn(globalThis, "fetch").mockImplementation(
      respondendoTexto(JSON.stringify({ status: 404, detail }), 404, {
        "Content-Type": "application/problem+json",
      }),
    );

    const erro = await getSessionLlmReport("s1", "tok").catch((e: unknown) => e);

    expect(erro).toBeInstanceOf(ApiError);
    expect((erro as ApiError).status).toBe(404);
    expect(problemDetail(erro, 404)).toBe(detail);
  });
});

describe("filenameFromContentDisposition", () => {
  it("aceita o nome com e sem aspas", () => {
    expect(filenameFromContentDisposition('attachment; filename="a b.md"')).toBe("a b.md");
    expect(filenameFromContentDisposition("attachment; filename=a.md")).toBe("a.md");
  });

  it("sem cabeçalho ou sem filename devolve null", () => {
    expect(filenameFromContentDisposition(null)).toBeNull();
    expect(filenameFromContentDisposition("attachment")).toBeNull();
  });
});

describe("problemDetail", () => {
  it("só lê o detail de ApiError com JSON e, com status, só daquele código", () => {
    const e = new ApiError(404, JSON.stringify({ detail: "motivo" }));
    expect(problemDetail(e)).toBe("motivo");
    expect(problemDetail(e, 404)).toBe("motivo");
    expect(problemDetail(e, 403)).toBeNull();
    expect(problemDetail(new ApiError(500, "texto cru"))).toBeNull();
    expect(problemDetail(new Error("x"))).toBeNull();
  });
});
