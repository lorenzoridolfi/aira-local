/**
 * O chat em eventos (chat-da-sessao-v4, CHT-17): `askSquadSessionStream` lê os eventos
 * `classified`, `delta` e `done` do `POST /chat` com `Accept: text/event-stream`, conta o
 * texto acumulado a cada pedaço e resolve com a resposta inteira; sem stream, cai no JSON.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { askSquadSessionStream, separarEventosSse } from "./squad-engine";

function corpoSse(texto: string): ReadableStream<Uint8Array> {
  const bytes = new TextEncoder().encode(texto);
  // Dois pedaços, cortados no meio de um evento, para o parser juntar o resto.
  const corte = Math.floor(bytes.length / 2);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, corte));
      controller.enqueue(bytes.slice(corte));
      controller.close();
    },
  });
}

function respostaSse(texto: string): Response {
  return new Response(corpoSse(texto), {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
}

const EVENTOS =
  'event: classified\ndata: {"destino": "pergunta", "momento": "entregue"}\n\n' +
  'event: delta\ndata: {"text": "A fase enquadrou "}\n\n' +
  'event: delta\ndata: {"text": "o problema — em três critérios."}\n\n' +
  'event: done\ndata: {"answer": "A fase enquadrou o problema — em três critérios.", "destino": "pergunta", "momento": "entregue", "efeito": null}\n\n';

afterEach(() => {
  vi.restoreAllMocks();
});

describe("separarEventosSse", () => {
  it("separa os blocos fechados e devolve o resto aberto", () => {
    const { eventos, resto } = separarEventosSse(
      'event: delta\ndata: {"text": "a"}\n\nevent: done\r\ndata: {"x": 1}\r\n\r\nevent: delta\ndata: {"te',
    );

    expect(eventos).toEqual([
      { event: "delta", data: { text: "a" } },
      { event: "done", data: { x: 1 } },
    ]);
    expect(resto).toBe('event: delta\ndata: {"te');
  });
});

describe("askSquadSessionStream", () => {
  it("pede o stream, conta o texto a cada pedaço e resolve com a resposta limpa", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(respostaSse(EVENTOS));
    const onText = vi.fn();
    const onClassified = vi.fn();

    const reply = await askSquadSessionStream("s1", "O que foi enquadrado?", "tok", "c-9", {
      onText,
      onClassified,
    });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain("/squad/v1/session/s1/chat");
    expect(init.headers).toMatchObject({
      Accept: "text/event-stream",
      Authorization: "Bearer tok",
      "x-customer-id": "c-9",
    });
    expect(JSON.parse(String(init.body))).toEqual({ question: "O que foi enquadrado?" });
    expect(onClassified).toHaveBeenCalledWith({ destino: "pergunta", momento: "entregue" });
    expect(onText.mock.calls.map((c) => c[0])).toEqual([
      "A fase enquadrou ",
      "A fase enquadrou o problema, em três critérios.",
    ]);
    expect(reply).toEqual({
      answer: "A fase enquadrou o problema, em três critérios.",
      destino: "pergunta",
      momento: "entregue",
      efeito: null,
    });
  });

  it("o evento error vira a falha da resposta", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      respostaSse(
        'event: classified\ndata: {"destino": "pergunta", "momento": "entregue"}\n\n' +
          'event: error\ndata: {"message": "assistente indisponível agora"}\n\n',
      ),
    );

    await expect(askSquadSessionStream("s1", "oi", "tok", null)).rejects.toThrow(
      "assistente indisponível agora",
    );
  });

  it("o evento error solta o stream: o leitor é cancelado, sem esperar o servidor fechar", async () => {
    // Ajuste da revisão: no erro, a conexão ficava aberta até o servidor fechá-la.
    const cancel = vi.fn();
    const bytes = new TextEncoder().encode(
      'event: classified\ndata: {"destino": "pergunta", "momento": "entregue"}\n\n' +
        'event: error\ndata: {"message": "não foi possível responder agora"}\n\n',
    );
    const aberto = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
      },
      cancel,
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(aberto, { status: 200, headers: { "content-type": "text/event-stream" } }),
    );

    await expect(askSquadSessionStream("s1", "oi", "tok", null)).rejects.toThrow(
      "não foi possível responder agora",
    );
    expect(cancel).toHaveBeenCalled();
  });

  it("sem stream (motor que responde JSON): usa o corpo recebido, sem reenviar a mensagem", async () => {
    // O `POST /chat` do v4 é só JSON: reenviar pelo `askSquadSession` gravava a mensagem duas vezes.
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "Recebi um contexto novo. Até onde ele vale?",
          destino: "contexto_novo",
          momento: "pausada",
          efeito: { escolha_contexto: { id: "ctx-1" } },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const reply = await askSquadSessionStream("s1", "O cliente mudou o público.", "tok", null);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(reply).toEqual({
      answer: "Recebi um contexto novo. Até onde ele vale?",
      destino: "contexto_novo",
      momento: "pausada",
      efeito: { escolha_contexto: { id: "ctx-1" } },
    });
  });

  it("erro HTTP (ex.: 401 para renovar o token) cai no POST comum", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("expirado", { status: 401 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ answer: "a resposta", destino: "pergunta", momento: "entregue", efeito: null }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );

    const reply = await askSquadSessionStream("s1", "oi", null, null);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(reply.answer).toBe("a resposta");
  });
});
