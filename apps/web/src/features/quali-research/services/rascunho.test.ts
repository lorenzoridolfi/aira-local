import { beforeEach, describe, expect, it, vi } from "vitest";

const getPesquisaId = vi.fn();
vi.mock("./setup-session", () => ({
  getPesquisaId: (...a: unknown[]) => getPesquisaId(...a),
}));
const salvarQuestionario = vi.fn();
vi.mock("./pesquisas-api", () => ({
  pesquisasApi: { salvarQuestionario: (...a: unknown[]) => salvarQuestionario(...a) },
}));

import { gravarNoRascunho } from "./rascunho";

const BLOCOS = [{ titulo_bloco: "Hábitos", perguntas: ["O que você ouve?"] }];
const HEADERS = { "x-customer-id": "cli" };

beforeEach(() => {
  getPesquisaId.mockReset().mockResolvedValue("pesq-1");
  salvarQuestionario.mockReset().mockResolvedValue(undefined);
});

describe("gravarNoRascunho", () => {
  it("grava no rascunho do id do grupo", async () => {
    await gravarNoRascunho("g1", BLOCOS, "tkn", HEADERS);

    expect(getPesquisaId).toHaveBeenCalledWith("g1", "tkn", HEADERS);
    expect(salvarQuestionario).toHaveBeenCalledWith("tkn", "pesq-1", BLOCOS, HEADERS);
  });

  it("sem bloco ou sem id não chama o backend", async () => {
    await gravarNoRascunho("g1", [], "tkn", HEADERS);
    getPesquisaId.mockResolvedValue(undefined);
    await gravarNoRascunho("g1", BLOCOS, "tkn", HEADERS);

    expect(salvarQuestionario).not.toHaveBeenCalled();
  });

  it("falha do backend não rejeita", async () => {
    salvarQuestionario.mockRejectedValue(new Error("404"));

    await expect(gravarNoRascunho("g1", BLOCOS, "tkn", HEADERS)).resolves.toBeUndefined();
  });
});
