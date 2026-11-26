/**
 * `useArquivoDeSquads`: banco primeiro, loja quando o banco não conhece o squad (porte do
 * `a65fdb4` da flint-squads, sobre `/squad/v1`).
 *
 * `fetch` é stubado e o resto é real (`apiFetch`, o transporte, o reducer), no molde de
 * `use-studio-agents.test.ts`: o que se mede é a cadeia rota → store.
 */

import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import { loadStudioCorpus } from "./studio-fixture";
import { StudioProvider, semArquivados, useStudioStore } from "./studio-store";
import { useArquivoDeSquads } from "./use-arquivo-de-squads";

const toastes = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastes }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "tok-123" }),
}));

const ALVO = loadStudioCorpus().squads[0];
const ARQUIVADOS = "/squad/v1/squads/archived";

const ARQUIVADO_NO_BANCO = {
  slug: "antigo",
  name: "Antigo",
  description: null,
  version: 1,
  status: "draft",
  updated_at: "2026-10-01T10:00:00",
  archived_at: "2026-10-02T10:00:00",
  archived_by: "sub",
};

/** Uma resposta por (método, trecho da URL), em ordem; o que não casar vira 200 `[]`. */
function roteia(rotas: Array<[string, string, unknown, number?]>) {
  const chamadas: Array<{ metodo: string; url: string }> = [];
  const restantes = [...rotas];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown, init: { method?: string } = {}) => {
      const metodo = (init.method ?? "GET").toUpperCase();
      chamadas.push({ metodo, url: String(url) });
      const i = restantes.findIndex(([m, trecho]) => m === metodo && String(url).includes(trecho));
      const [, , corpo, status = 200] = i >= 0 ? restantes.splice(i, 1)[0] : [null, null, [], 200];
      return new Response(status === 204 ? null : JSON.stringify(corpo), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    }),
  );
  return chamadas;
}

function monta() {
  return renderHook(() => ({ arquivo: useArquivoDeSquads(), loja: useStudioStore() }), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(StudioProvider, null, children),
  });
}

const ativos = (r: ReturnType<typeof monta>["result"]) =>
  semArquivados(r.current.loja.state.squads, r.current.loja.state).map((s) => s.slug);

const ultimoSucesso = () => {
  const chamadas = toastes.success.mock.calls;
  return chamadas[chamadas.length - 1]?.[0];
};

afterEach(() => {
  vi.unstubAllGlobals();
  toastes.error.mockClear();
  toastes.success.mockClear();
});

describe("useArquivoDeSquads", () => {
  it("a lista dos arquivados vem de /squad/v1/squads/archived", async () => {
    roteia([["GET", ARQUIVADOS, [ARQUIVADO_NO_BANCO]]]);
    const { result } = monta();
    await waitFor(() => expect(result.current.arquivo.arquivados).toHaveLength(1));
    expect(result.current.arquivo.arquivados[0]).toMatchObject({ slug: "antigo", noBanco: true });
  });

  it("arquivar pede ao banco, relê a lista e o squad sai da lista ativa", async () => {
    const noBanco = { ...ARQUIVADO_NO_BANCO, slug: ALVO.slug };
    const chamadas = roteia([
      ["GET", ARQUIVADOS, []],
      ["DELETE", `/squad/v1/squads/${ALVO.slug}`, null, 204],
      ["GET", ARQUIVADOS, [noBanco]],
    ]);
    const { result } = monta();
    await waitFor(() => expect(chamadas).toHaveLength(1));
    await act(() => result.current.arquivo.arquivar(ALVO));
    await waitFor(() =>
      expect(chamadas.filter((c) => c.url.endsWith("/archived"))).toHaveLength(2),
    );
    expect(ativos(result)).not.toContain(ALVO.slug);
    expect(result.current.loja.state.arquivados[ALVO.slug].noBanco).toBe(true);
    expect(ultimoSucesso()).toBe("Squad arquivado");
  });

  it("o 404 quer dizer que só a loja tem o squad: arquiva na aba", async () => {
    roteia([["DELETE", `/squad/v1/squads/${ALVO.slug}`, { detail: "não encontrado" }, 404]]);
    const { result } = monta();
    await act(() => result.current.arquivo.arquivar(ALVO));
    expect(ativos(result)).not.toContain(ALVO.slug);
    expect(result.current.loja.state.arquivados[ALVO.slug].noBanco).toBe(false);
  });

  it("uma recusa do servidor não arquiva nada", async () => {
    roteia([["DELETE", `/squad/v1/squads/${ALVO.slug}`, { detail: "fora do ar" }, 503]]);
    const { result } = monta();
    await act(() => result.current.arquivo.arquivar(ALVO));
    expect(ativos(result)).toContain(ALVO.slug);
    expect(toastes.error).toHaveBeenCalled();
  });

  it("restaurar o arquivado da aba não chama a rota", async () => {
    roteia([["DELETE", `/squad/v1/squads/${ALVO.slug}`, {}, 404]]);
    const { result } = monta();
    await act(() => result.current.arquivo.arquivar(ALVO));
    const chamadas = roteia([]);
    await act(() => result.current.arquivo.restaurar(ALVO.slug));
    expect(chamadas.filter((c) => c.metodo !== "GET")).toEqual([]);
    expect(ativos(result)).toContain(ALVO.slug);
  });

  it("excluir o arquivado no banco chama o purge e tira da loja", async () => {
    roteia([["GET", ARQUIVADOS, [{ ...ARQUIVADO_NO_BANCO, slug: ALVO.slug }]]]);
    const { result } = monta();
    await waitFor(() => expect(result.current.arquivo.arquivados).toHaveLength(1));
    const chamadas = roteia([["DELETE", `/squad/v1/squads/${ALVO.slug}/purge`, null, 204]]);
    await act(async () => {
      expect(await result.current.arquivo.excluirArquivados([ALVO.slug])).toEqual([ALVO.slug]);
    });
    expect(chamadas.some((c) => c.metodo === "DELETE" && c.url.endsWith("/purge"))).toBe(true);
    expect(result.current.loja.state.squads.some((s) => s.slug === ALVO.slug)).toBe(false);
    expect(ultimoSucesso()).toBe("Squad excluído");
  });

  it("um erro no lote não derruba os outros: a contagem diz quantos saíram", async () => {
    const [a, b] = loadStudioCorpus().squads;
    roteia([
      [
        "GET",
        ARQUIVADOS,
        [
          { ...ARQUIVADO_NO_BANCO, slug: a.slug },
          { ...ARQUIVADO_NO_BANCO, slug: b.slug },
        ],
      ],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.arquivo.arquivados).toHaveLength(2));
    roteia([
      ["DELETE", `/squad/v1/squads/${a.slug}/purge`, { detail: "fora do ar" }, 503],
      ["DELETE", `/squad/v1/squads/${b.slug}/purge`, null, 204],
    ]);
    await act(async () => {
      expect(await result.current.arquivo.excluirArquivados([a.slug, b.slug])).toEqual([b.slug]);
    });
    expect(toastes.error).toHaveBeenCalledTimes(1);
    expect(result.current.loja.state.squads.some((s) => s.slug === a.slug)).toBe(true);
    expect(result.current.loja.state.squads.some((s) => s.slug === b.slug)).toBe(false);
  });

  it("excluir do acervo arquiva e exclui em seguida, num toast só", async () => {
    const [a, b] = loadStudioCorpus().squads;
    const chamadas = roteia([
      ["DELETE", `/squad/v1/squads/${a.slug}/purge`, null, 204],
      ["DELETE", `/squad/v1/squads/${b.slug}/purge`, null, 204],
      ["DELETE", `/squad/v1/squads/${a.slug}`, null, 204],
      ["DELETE", `/squad/v1/squads/${b.slug}`, null, 204],
    ]);
    const { result } = monta();
    await act(async () => {
      expect(await result.current.arquivo.excluirDoAcervo([a, b])).toEqual([a.slug, b.slug]);
    });
    expect(chamadas.filter((c) => c.url.endsWith("/purge"))).toHaveLength(2);
    expect(toastes.success).toHaveBeenCalledTimes(1);
    expect(ultimoSucesso()).toBe("2 squads excluídos");
    expect(ativos(result)).not.toContain(a.slug);
    expect(result.current.loja.state.squadsExcluidos).toMatchObject({
      [a.slug]: true,
      [b.slug]: true,
    });
  });
});
