import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { questionarioApi } from "./questionario-api";

/** Response com body SSE montado a partir de pedaços crus. */
function sseResponse(chunks: string[], init?: ResponseInit): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of chunks) controller.enqueue(encoder.encode(c));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, ...init });
}

const ROTEIRO = {
  foco: "exploracao_livre",
  blocos: [{ titulo_bloco: "Aquecimento", perguntas: ["Como é seu dia?"] }],
  introducao: null,
  guia: null,
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("questionarioApi.gerar", () => {
  it("chama a rota SSE com token, cliente e payload e devolve o roteiro do concluido", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      sseResponse([": ping\n\n", ": ping\n\n", "data: ", `${JSON.stringify({ tipo: "concluido", roteiro: ROTEIRO })}\n\n`]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const roteiro = await questionarioApi.gerar(
      "tkn",
      { objetivo: "obj", foco: "exploracao_livre" },
      { "x-customer-id": "c1" },
    );

    expect(roteiro).toEqual(ROTEIRO);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toMatch(/\/personas\/questionarios\/gerar\/stream$/);
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tkn", "x-customer-id": "c1" });
    expect(JSON.parse(init.body)).toEqual({ objetivo: "obj", foco: "exploracao_livre" });
  });

  it("aceita o concluido sem quebra de linha final", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(sseResponse([`data: ${JSON.stringify({ tipo: "concluido", roteiro: ROTEIRO })}`])),
    );

    await expect(questionarioApi.gerar("tkn", { objetivo: "obj" })).resolves.toEqual(ROTEIRO);
  });

  it("evento erro vira ApiError com a mensagem do backend", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        sseResponse([`data: ${JSON.stringify({ tipo: "erro", mensagem: "Falha ao gerar questionário." })}\n\n`]),
      ),
    );

    const err = await questionarioApi.gerar("tkn", { objetivo: "obj" }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.message).toBe("Falha ao gerar questionário.");
  });

  it("stream que fecha sem evento terminal é falha, não sucesso", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(sseResponse([": ping\n\n"])));

    await expect(questionarioApi.gerar("tkn", { objetivo: "obj" })).rejects.toThrow(/interrompida/);
  });

  it("status HTTP de erro vira ApiError com o status", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("upstream", { status: 504 })));

    const err = await questionarioApi.gerar("tkn", { objetivo: "obj" }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(504);
  });
});
