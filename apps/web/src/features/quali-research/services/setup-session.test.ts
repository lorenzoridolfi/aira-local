import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import { pesquisasApi } from "./pesquisas-api";
import { getPesquisaId, reservarLote, resetPesquisaId, resetTodos } from "./setup-session";

vi.mock("./pesquisas-api", () => ({
  pesquisasApi: { abrirSetup: vi.fn(), descartarSetup: vi.fn(), reservarLote: vi.fn() },
}));

const abrir = vi.mocked(pesquisasApi.abrirSetup);
const descartar = vi.mocked(pesquisasApi.descartarSetup);
const reservar = vi.mocked(pesquisasApi.reservarLote);

const TOKEN = "tkn";

beforeEach(async () => {
  // Limpa o mapa e deixa os DELETEs que ele dispara terminarem ANTES de zerar
  // os mocks — senão eles pingam no espião do teste seguinte.
  resetTodos();
  await new Promise((r) => setTimeout(r, 0));
  abrir.mockReset();
  descartar.mockReset();
  reservar.mockReset();
  descartar.mockResolvedValue(undefined);
  let n = 0;
  abrir.mockImplementation((_t, grupoId) =>
    Promise.resolve({ pesquisa_id: `id-${grupoId}-${++n}` }),
  );
});

describe("setup-session", () => {
  it("memoiza por grupo: regerações do roteiro reusam o mesmo id", async () => {
    const primeiro = await getPesquisaId("g1", TOKEN);

    expect(await getPesquisaId("g1", TOKEN)).toBe(primeiro);
    expect(await getPesquisaId("g1", TOKEN)).toBe(primeiro);
    expect(abrir).toHaveBeenCalledTimes(1);
  });

  it("dedupe chamadas concorrentes do mesmo grupo numa requisição só", async () => {
    const [a, b] = await Promise.all([
      getPesquisaId("g1", TOKEN),
      getPesquisaId("g1", TOKEN),
    ]);

    expect(a).toBe(b);
    expect(abrir).toHaveBeenCalledTimes(1);
  });

  it("grupos diferentes recebem ids diferentes", async () => {
    const a = await getPesquisaId("g1", TOKEN);
    const b = await getPesquisaId("g2", TOKEN);

    expect(a).not.toBe(b);
    expect(abrir).toHaveBeenCalledTimes(2);
  });

  it("reset de um grupo não afeta os outros", async () => {
    const a = await getPesquisaId("g1", TOKEN);
    const b = await getPesquisaId("g2", TOKEN);

    resetPesquisaId("g1");

    // É isso que mantém o roteiro do grupo B ligado à pesquisa de B.
    expect(await getPesquisaId("g2", TOKEN)).toBe(b);
    expect(await getPesquisaId("g1", TOKEN)).not.toBe(a);
  });

  it("reset de um grupo NÃO dispara o DELETE (o id já foi adotado)", async () => {
    await getPesquisaId("g1", TOKEN);

    resetPesquisaId("g1");

    expect(descartar).not.toHaveBeenCalled();
  });

  it("abre o setup e o descarta no tenant do cliente selecionado", async () => {
    const cliente = { "x-customer-id": "cliente-1" };
    const id = await getPesquisaId("g1", TOKEN, cliente);

    expect(abrir).toHaveBeenCalledWith(TOKEN, "g1", cliente, undefined);

    resetTodos();
    await vi.waitFor(() => expect(descartar).toHaveBeenCalledWith(TOKEN, id, cliente));
  });

  it("resetTodos limpa o mapa e descarta cada id abandonado", async () => {
    const a = await getPesquisaId("g1", TOKEN);
    const b = await getPesquisaId("g2", TOKEN);

    resetTodos();
    await vi.waitFor(() => expect(descartar).toHaveBeenCalledTimes(2));

    expect(descartar).toHaveBeenCalledWith(TOKEN, a, undefined);
    expect(descartar).toHaveBeenCalledWith(TOKEN, b, undefined);
    expect(await getPesquisaId("g1", TOKEN)).not.toBe(a);
  });

  it("falha no DELETE não propaga", async () => {
    await getPesquisaId("g1", TOKEN);
    descartar.mockRejectedValue(new Error("500"));

    expect(() => resetTodos()).not.toThrow();
    await vi.waitFor(() => expect(descartar).toHaveBeenCalledTimes(1));
  });

  it("servidor fora do ar devolve undefined e permite nova tentativa", async () => {
    abrir.mockRejectedValueOnce(new Error("500"));

    expect(await getPesquisaId("g1", TOKEN)).toBeUndefined();

    // Não memoriza a falha: a próxima regeração tenta de novo.
    expect(await getPesquisaId("g1", TOKEN)).toBe("id-g1-1");
    expect(abrir).toHaveBeenCalledTimes(2);
  });
});

describe("setup-session — lote do clique (teto Pesquisas quali)", () => {
  const limite = () => new ApiError(422, JSON.stringify({ detail: { code: "limite_capacidade", message: "Este cliente atingiu o limite de 2 pesquisas quali." } }));

  it("o lote reservado vai no setup de cada grupo aberto depois dele", async () => {
    reservar.mockResolvedValue({ lote_id: "L1" });

    await reservarLote(TOKEN);
    await getPesquisaId("g1", TOKEN);
    await getPesquisaId("g2", TOKEN);

    expect(abrir).toHaveBeenCalledWith(TOKEN, "g1", undefined, "L1");
    expect(abrir).toHaveBeenCalledWith(TOKEN, "g2", undefined, "L1");
  });

  it("um novo clique reapresenta o lote atual ao servidor", async () => {
    reservar.mockResolvedValue({ lote_id: "L1" });
    const cliente = { "x-customer-id": "cliente-1" };

    await reservarLote(TOKEN, cliente);
    await reservarLote(TOKEN, cliente);

    expect(reservar).toHaveBeenNthCalledWith(1, TOKEN, undefined, cliente);
    expect(reservar).toHaveBeenNthCalledWith(2, TOKEN, "L1", cliente);
  });

  it("resetTodos esquece o lote", async () => {
    reservar.mockResolvedValue({ lote_id: "L1" });
    await reservarLote(TOKEN);

    resetTodos();
    await reservarLote(TOKEN);

    expect(reservar).toHaveBeenLastCalledWith(TOKEN, undefined, undefined);
  });

  it("relança o 422 de limite de capacidade", async () => {
    reservar.mockRejectedValue(limite());

    await expect(reservarLote(TOKEN)).rejects.toBeInstanceOf(ApiError);
  });

  it("outra falha segue sem lote", async () => {
    reservar.mockRejectedValue(new ApiError(500, "boom"));

    await expect(reservarLote(TOKEN)).resolves.toBeUndefined();
    await getPesquisaId("g1", TOKEN);
    expect(abrir).toHaveBeenCalledWith(TOKEN, "g1", undefined, undefined);
  });
});
