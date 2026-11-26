import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import {
  iniciarEntrevistaV2,
  type EntrevistaV2Event,
  type IniciarEntrevistaV2Request,
} from "./entrevistas-v2-sse";

const BODY: IniciarEntrevistaV2Request = {
  nome: "Pesquisa",
  questionario: { blocos: [{ titulo_bloco: "Rotina", perguntas: ["P1"] }] },
  persona_ids: ["p1", "p2"],
};

/** Monta um Response com body SSE a partir de pedaços de texto (chunks crus). */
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

async function collect(body: IniciarEntrevistaV2Request = BODY): Promise<EntrevistaV2Event[]> {
  const events: EntrevistaV2Event[] = [];
  for await (const ev of iniciarEntrevistaV2(body, { token: "tkn" })) {
    events.push(ev);
  }
  return events;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("iniciarEntrevistaV2", () => {
  it("emite iniciada → progress → progress → done na ordem", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          'data: {"type":"iniciada","entrevista_id":"e1","perguntas_encontradas":3,"blocos":["A"],"total_personas":2}\n\n',
          'data: {"type":"progress","current":1,"total":2,"pct":50}\n\n',
          'data: {"type":"progress","current":2,"total":2,"pct":100}\n\n',
          'data: {"type":"done","total":2,"processadas":2}\n\n',
        ]),
      ),
    );

    const events = await collect();
    expect(events.map((e) => e.type)).toEqual(["iniciada", "progress", "progress", "done"]);
    expect(events[0]).toMatchObject({ entrevista_id: "e1", total_personas: 2 });
  });

  it("parseia um evento fragmentado entre dois chunks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          'data: {"type":"inici',
          'ada","entrevista_id":"e9","perguntas_encontradas":1,"blocos":[],"total_personas":1}\n\n',
        ]),
      ),
    );

    const events = await collect();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "iniciada", entrevista_id: "e9" });
  });

  it("propaga HTTP 422 como ApiError com status 422", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("roteiro inválido", { status: 422 })),
    );

    await expect(collect()).rejects.toMatchObject({
      constructor: ApiError,
      status: 422,
    });
  });

  it("envia JSON (Content-Type application/json + Bearer + corpo serializado)", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse(['data: {"type":"done","total":0,"processadas":0}\n\n']),
    );
    vi.stubGlobal("fetch", fetchMock);

    await collect(BODY);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Authorization"]).toBe("Bearer tkn");
    expect(init?.body).toBe(JSON.stringify(BODY));
  });
});
