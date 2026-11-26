/**
 * Contexto novo com a sessão em curso (pausar-sessao, Parte 2, C8): o parse tolerante do
 * card no efeito do chat e a rota da escolha (`POST …/context/{id}/choice`).
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { chooseSquadSessionContext, escolhaContextoDoEfeito } from "./squad-engine";

const CARD = {
  id: "ctx-1",
  resumo: "O público mudou para PMEs.",
  fase_atual: { n: 3, chave: "f3", nome: "Priorização" },
  sugerida: { n: 2, chave: "f2", nome: "Concorrentes", motivo: "olha o público antigo" },
  fases_anteriores: [
    { n: 1, chave: "f1", nome: "Enquadramento" },
    { n: 2, chave: "f2", nome: "Concorrentes" },
  ],
  total_fases: 5,
  estado: "pendente",
  escolha: null,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("escolhaContextoDoEfeito", () => {
  it("lê o card inteiro", () => {
    expect(escolhaContextoDoEfeito({ escolha_contexto: CARD })).toEqual(CARD);
  });

  it.each([
    ["sem efeito", null],
    ["sem card", { contexto: { id: "c", desde_fase: 1 } }],
    ["card que não é objeto", { escolha_contexto: "x" }],
    ["sem id", { escolha_contexto: { ...CARD, id: 7 } }],
    ["sem fase atual", { escolha_contexto: { ...CARD, fase_atual: null } }],
  ])("malformado (%s) → sem card", (_caso, efeito) => {
    expect(escolhaContextoDoEfeito(efeito as Record<string, unknown> | null)).toBeNull();
  });

  it("tolera o resto: estado desconhecido vira pendente, sugerida fora das anteriores cai, lista ruim vira vazia", () => {
    const c = escolhaContextoDoEfeito({
      escolha_contexto: {
        ...CARD,
        estado: "?",
        sugerida: { n: 3, chave: "f3", nome: "Priorização", motivo: "x" },
        fases_anteriores: "nada",
        escolha: { opcao: "outra" },
        total_fases: undefined,
      },
    });

    expect(c).toMatchObject({ estado: "pendente", sugerida: null, fases_anteriores: [], escolha: null, total_fases: 3 });
  });

  it("lê a escolha gravada", () => {
    const c = escolhaContextoDoEfeito({
      escolha_contexto: { ...CARD, estado: "escolhido", escolha: { opcao: "adiante", desde_fase: null } },
    });

    expect(c?.escolha).toEqual({ opcao: "adiante", desde_fase: null });
  });
});

describe("chooseSquadSessionContext", () => {
  function respondendo(body: unknown, status = 200) {
    return () =>
      Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
  }

  it("refazer: POST {opcao, desde_fase} em /context/{id}/choice, com o tenant", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      respondendo({
        session_id: "s1",
        status: "running",
        opcao: "refazer",
        desde_fase: 2,
        fase: "f2",
        mensagem: "Refazendo desde a fase 2 (Concorrentes) — com o contexto novo.",
      }),
    );

    const r = await chooseSquadSessionContext("s1", "ctx-1", { opcao: "refazer", desde_fase: 2 }, "tok", "c-9");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url.replace(/^https?:\/\/[^/]+/, "")).toMatch(/\/squad\/v1\/session\/s1\/context\/ctx-1\/choice$/);
    expect(init.method).toBe("POST");
    const headers = new Headers(init.headers ?? {});
    expect(headers.get("x-customer-id")).toBe("c-9");
    expect(headers.get("Authorization")).toBe("Bearer tok");
    expect(JSON.parse(String(init.body))).toEqual({ opcao: "refazer", desde_fase: 2 });
    expect(r.desde_fase).toBe(2);
    expect(r.mensagem).not.toContain("—");
  });

  it("adiante: manda só a opção (a rota recusa campo extra)", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(
      respondendo({ session_id: "s1", status: "paused", opcao: "adiante", desde_fase: 4, fase: "f4", mensagem: "Anotado." }),
    );

    await chooseSquadSessionContext("s1", "ctx-1", { opcao: "adiante", desde_fase: 9 }, "tok", null);

    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toEqual({ opcao: "adiante" });
  });

  it("409 levanta o ApiError com o status", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(respondendo({ detail: "sessão mudou" }, 409));

    await expect(chooseSquadSessionContext("s1", "ctx-1", { opcao: "adiante" }, "tok", null)).rejects.toMatchObject({
      status: 409,
    });
  });
});
