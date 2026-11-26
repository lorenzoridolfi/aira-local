import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import {
  sintetizarEntrevista,
  type SintetizarEvent,
} from "./entrevistas-sintetizar-sse";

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

async function collect(): Promise<SintetizarEvent[]> {
  const events: SintetizarEvent[] = [];
  for await (const ev of sintetizarEntrevista("e1", { token: "tkn" })) {
    events.push(ev);
  }
  return events;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("sintetizarEntrevista", () => {
  it("emite progress (bloco/pergunta) → done na ordem", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          'data: {"type":"progress","step":"bloco","bloco":"Rotina","current":1,"total":3,"pct":33}\n\n',
          'data: {"type":"progress","step":"pergunta","bloco":"Rotina","pergunta":"P1","current":2,"total":3,"pct":66}\n\n',
          'data: {"type":"done","sinteses":{"Rotina":"texto"},"sinteses_perguntas":[{"bloco":"Rotina","pergunta":"P1","sintese":"s"}]}\n\n',
        ]),
      ),
    );

    const events = await collect();
    expect(events.map((e) => e.type)).toEqual(["progress", "progress", "done"]);
    const done = events[2] as Extract<SintetizarEvent, { type: "done" }>;
    expect(done.sinteses).toEqual({ Rotina: "texto" });
    expect(done.sinteses_perguntas[0].pergunta).toBe("P1");
  });

  it("propaga HTTP 404 como ApiError", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("não encontrada", { status: 404 })));
    await expect(collect()).rejects.toMatchObject({ constructor: ApiError, status: 404 });
  });

  it("faz POST sem corpo e com Bearer", async () => {
    const fetchMock = vi.fn(async () => sseResponse(['data: {"type":"done","sinteses":{},"sinteses_perguntas":[]}\n\n']));
    vi.stubGlobal("fetch", fetchMock);

    await collect();

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/personas/entrevistas/e1/sintetizar");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeUndefined();
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer tkn");
  });
});
