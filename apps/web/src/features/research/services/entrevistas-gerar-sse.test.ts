import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import { gerarPesquisa, type GerarPesquisaArgs, type GerarPesquisaEvent } from "./entrevistas-gerar-sse";

const BASE_ARGS: GerarPesquisaArgs = {
  nome: "Pesquisa Teste",
  questionario: { blocos: [{ titulo_bloco: "Rotina", perguntas: ["P1", "P2"] }] },
  personaIds: ["p1", "p2"],
  accessToken: "tkn",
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

async function collect(args: GerarPesquisaArgs = BASE_ARGS): Promise<GerarPesquisaEvent[]> {
  const events: GerarPesquisaEvent[] = [];
  for await (const ev of gerarPesquisa(args)) {
    events.push(ev);
  }
  return events;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("gerarPesquisa", () => {
  it("emite iniciada → progress → resultado na sequência completa", async () => {
    const resultado = {
      type: "resultado",
      nome: "Pesquisa Teste",
      stats: { personas: 2, blocos: 1, perguntas: 2, respostas: 4 },
      blocos: ["Rotina"],
      sintese: { Rotina: "Síntese do bloco" },
      sintese_perguntas: [{ bloco: "Rotina", pergunta: "P1", sintese: "Síntese P1" }],
      personas: [
        {
          persona_id: "p1",
          nome: "Ana",
          info: { genero: "F", idade: 30, ocupacao: "Designer", cidade: "SP" },
          respostas: [{ bloco: "Rotina", pergunta: "P1", resposta: "Resposta" }],
        },
      ],
    };

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          'data: {"type":"iniciada","entrevista_id":"e1","perguntas_encontradas":2,"blocos":["Rotina"],"total_personas":2}\n\n',
          'data: {"type":"progress","fase":"geracao","persona_id":"p1","persona_nome":"Ana","ok":true,"current":1,"total":2,"pct":50}\n\n',
          `data: ${JSON.stringify(resultado)}\n\n`,
        ]),
      ),
    );

    const events = await collect();
    expect(events.map((e) => e.type)).toEqual(["iniciada", "progress", "resultado"]);
    expect(events[0]).toMatchObject({ entrevista_id: "e1", total_personas: 2 });
    expect(events[1]).toMatchObject({ fase: "geracao", pct: 50 });
    expect(events[2]).toMatchObject({ nome: "Pesquisa Teste", stats: { personas: 2 } });
  });

  it("emite evento error corretamente", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sseResponse([
          'data: {"type":"iniciada","entrevista_id":"e2","perguntas_encontradas":1,"blocos":["A"],"total_personas":1}\n\n',
          'data: {"type":"error","fase":"geracao","detail":"Timeout na persona p1"}\n\n',
        ]),
      ),
    );

    const events = await collect();
    expect(events.map((e) => e.type)).toEqual(["iniciada", "error"]);
    expect(events[1]).toMatchObject({ type: "error", fase: "geracao", detail: "Timeout na persona p1" });
  });

  it("inclui objetivo no body quando fornecido", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"resultado","nome":"N","stats":{"personas":0,"blocos":0,"perguntas":0,"respostas":0},"blocos":[],"sintese":{},"sintese_perguntas":[],"personas":[]}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await collect({ ...BASE_ARGS, objetivo: "Entender hábitos de consumo" });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init?.body as string);
    expect(body.objetivo).toBe("Entender hábitos de consumo");
  });

  it("não inclui objetivo no body quando ausente", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"resultado","nome":"N","stats":{"personas":0,"blocos":0,"perguntas":0,"respostas":0},"blocos":[],"sintese":{},"sintese_perguntas":[],"personas":[]}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await collect(BASE_ARGS);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(init?.body as string);
    expect(body).not.toHaveProperty("objetivo");
  });

  it("propaga HTTP 422 como ApiError com status 422", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("body inválido", { status: 422 })),
    );

    await expect(collect()).rejects.toMatchObject({
      constructor: ApiError,
      status: 422,
    });
  });

  it("envia cabeçalhos corretos (Content-Type, Authorization) e persona_ids no body", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"resultado","nome":"N","stats":{"personas":0,"blocos":0,"perguntas":0,"respostas":0},"blocos":[],"sintese":{},"sintese_perguntas":[],"personas":[]}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await collect(BASE_ARGS);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(url).toContain("/personas/entrevistas/v2/gerar");
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["Authorization"]).toBe("Bearer tkn");

    const body = JSON.parse(init?.body as string);
    expect(body.persona_ids).toEqual(["p1", "p2"]);
    expect(body.nome).toBe("Pesquisa Teste");
  });

  it("envia x-customer-id quando há cliente selecionado, sem sobrescrever Authorization", async () => {
    const fetchMock = vi.fn(async () => sseResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await collect({ ...BASE_ARGS, customerHeaders: { "x-customer-id": "cliente-1" } });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const headers = (init?.headers ?? {}) as Record<string, string>;
    expect(headers["x-customer-id"]).toBe("cliente-1");
    expect(headers["Authorization"]).toBe("Bearer tkn");
  });

  it("sem cliente selecionado não envia x-customer-id (nem vazio)", async () => {
    const fetchMock = vi.fn(async () => sseResponse([]));
    vi.stubGlobal("fetch", fetchMock);

    await collect(BASE_ARGS);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init?.headers).not.toHaveProperty("x-customer-id");
  });

  it("envia pesquisa_id no body quando informado", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"resultado","nome":"N","stats":{"personas":0,"blocos":0,"perguntas":0,"respostas":0},"blocos":[],"sintese":{},"sintese_perguntas":[],"personas":[]}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await collect({ ...BASE_ARGS, pesquisaId: "pesquisa-123" });

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init?.body as string).pesquisa_id).toBe("pesquisa-123");
  });

  it("omite pesquisa_id quando não informado", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"resultado","nome":"N","stats":{"personas":0,"blocos":0,"perguntas":0,"respostas":0},"blocos":[],"sintese":{},"sintese_perguntas":[],"personas":[]}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    await collect(BASE_ARGS);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init?.body as string)).not.toHaveProperty("pesquisa_id");
  });

  it("envia foco, introducao e guia quando informados e omite quando vazios", async () => {
    const fetchMock = vi.fn(async () =>
      sseResponse([
        'data: {"type":"resultado","nome":"N","stats":{"personas":0,"blocos":0,"perguntas":0,"respostas":0},"blocos":[],"sintese":{},"sintese_perguntas":[],"personas":[]}\n\n',
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);

    const guia = { topicos: ["t1"] };
    await collect({ ...BASE_ARGS, foco: "percepcao_marca", introducao: "Conheça a marca X", guia });
    await collect({ ...BASE_ARGS, foco: "", introducao: "" });

    const corpo = (i: number) =>
      JSON.parse((fetchMock.mock.calls[i] as unknown as [string, RequestInit])[1].body as string);
    expect(corpo(0)).toMatchObject({ foco: "percepcao_marca", introducao: "Conheça a marca X", guia });
    for (const campo of ["foco", "introducao", "guia"]) {
      expect(corpo(1)).not.toHaveProperty(campo);
    }
  });
});
