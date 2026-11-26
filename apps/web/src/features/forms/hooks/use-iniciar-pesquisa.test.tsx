import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";
import { ReviewProvider, useReview, type ReviewState } from "@/providers/ReviewContext";
import type { GerarPesquisaEvent } from "@/features/research/services/entrevistas-gerar-sse";
import { useIniciarPesquisa, type IniciarPesquisaArgs } from "./use-iniciar-pesquisa";

const navigateMock = vi.fn();
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return { ...actual, useAuth: () => ({ accessToken: "tkn" }) };
});

// Cliente selecionado por um mjv-*: o header tem de chegar a TODA a cadeia.
// O `useTenantScope` real lança fora de um TenantProvider.
const CLIENTE = { "x-customer-id": "cliente-1" };
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ deferred: false, customerHeaders: CLIENTE, scopeKey: "cliente-1" }),
}));

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: { error: (m: string) => toastError(m) } }));

// Controla o que o service SSE emite (ou lança) por teste.
let serviceImpl: () => AsyncGenerator<GerarPesquisaEvent>;
const serviceSpy = vi.fn((..._args: unknown[]) => serviceImpl());
vi.mock("@/features/research/services/entrevistas-gerar-sse", () => ({
  gerarPesquisa: (...args: unknown[]) => serviceSpy(...args),
}));

// Sessão de setup: o teste observa QUAL grupo é resetado e se o DELETE dispara.
const getPesquisaIdMock = vi.fn((grupoId: string, _token: string | null) =>
  Promise.resolve(`pid-${grupoId}`),
);
const resetPesquisaIdMock = vi.fn();
const resetTodosMock = vi.fn();
vi.mock("@/features/quali-research/services/setup-session", () => ({
  getPesquisaId: (...a: [string, string | null]) => getPesquisaIdMock(...a),
  resetPesquisaId: (g: string) => resetPesquisaIdMock(g),
  resetTodos: () => resetTodosMock(),
}));

// Mock de mapResultados retornando um resultado fixo.
const mappedResultado = { nome: "Pesquisa X", stats: { personas: 1, blocos: 1, perguntas: 1, respostas: 1 }, blocos: [], sintese: {}, sintese_perguntas: [], personas: [] };
vi.mock("@/features/research/services/entrevistas-api", () => ({
  mapResultados: vi.fn(() => mappedResultado),
}));

async function* fromEvents(events: GerarPesquisaEvent[]): AsyncGenerator<GerarPesquisaEvent> {
  for (const e of events) yield e;
}

// AsyncGenerator que rejeita já na primeira iteração, sem nunca emitir evento.
// Escrito como iterador explícito em vez de `async function* () { throw ... }`: um generator
// sem nenhum `yield` é justamente o que o SonarQube aponta (typescript:S3531), e a alternativa
// seria um `yield` inalcançável depois do `throw` — código morto para agradar o linter.
function failsWith(error: Error): AsyncGenerator<GerarPesquisaEvent> {
  const iterator: AsyncGenerator<GerarPesquisaEvent> = {
    next: () => Promise.reject(error),
    return: (value?: unknown) =>
      Promise.resolve({ value, done: true } as IteratorResult<GerarPesquisaEvent>),
    throw: () => Promise.reject(error),
    [Symbol.asyncIterator]: () => iterator,
  } as AsyncGenerator<GerarPesquisaEvent>;
  return iterator;
}

const baseReview: ReviewState = {
  descricao: "d",
  objetivos: "o",
  participantes: 0,
  groups: [{ id: "g1", label: "G1" }],
  phase: "interviews",
};

const args: IniciarPesquisaArgs = {
  blocks: [{ id: "b1", label: "Rotina", questions: ["P1"], scope: "g1" }],
  scope: "g1",
  nome: "Pesquisa X",
  personaIds: ["p1", "p2"],
};

function setup(initialReview: ReviewState = baseReview) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <ReviewProvider initialReview={initialReview}>{children}</ReviewProvider>
  );
  return renderHook(
    () => ({ start: useIniciarPesquisa(), review: useReview() }),
    { wrapper },
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("useIniciarPesquisa", () => {
  it("fluxo feliz: captura entrevista_id, salva resultado e navega", async () => {
    const resultadoEvento: GerarPesquisaEvent = {
      type: "resultado",
      nome: "Pesquisa X",
      stats: { personas: 2, blocos: 1, perguntas: 1, respostas: 2 },
      blocos: ["Rotina"],
      sintese: {},
      sintese_perguntas: [],
      personas: [],
    };

    serviceImpl = () =>
      fromEvents([
        { type: "iniciada", entrevista_id: "e1", perguntas_encontradas: 1, blocos: ["Rotina"], total_personas: 2 },
        { type: "progress", fase: "geracao", current: 1, total: 2, pct: 50 },
        { type: "progress", fase: "sintese", current: 2, total: 2, pct: 80 },
        resultadoEvento,
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(result.current.review.review?.entrevistaId).toBe("e1");
    expect(result.current.review.entrevistaResultado).toEqual(mappedResultado);
    expect(navigateMock).toHaveBeenCalledWith("/quali/e1/research");
    expect(toastError).not.toHaveBeenCalled();

    // verifica args passados ao service
    expect(serviceSpy.mock.calls[0][0]).toMatchObject({
      nome: "Pesquisa X",
      questionario: { blocos: [{ titulo_bloco: "Rotina", perguntas: ["P1"] }] },
      personaIds: ["p1", "p2"],
    });
  });

  it("envia o pesquisa_id do grupo ativo ao service", async () => {
    serviceImpl = () =>
      fromEvents([
        { type: "iniciada", entrevista_id: "e1", perguntas_encontradas: 1, blocos: [], total_personas: 1 },
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(getPesquisaIdMock).toHaveBeenCalledWith("g1", "tkn", CLIENTE);
    expect(serviceSpy.mock.calls[0][0]).toMatchObject({ pesquisaId: "pid-g1" });
  });

  it("envia o cliente selecionado no gerar — o mesmo do setup", async () => {
    serviceImpl = () =>
      fromEvents([
        { type: "iniciada", entrevista_id: "e1", perguntas_encontradas: 1, blocos: [], total_personas: 1 },
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    // Sem ele o backend resolve o tenant default do mjv-*: as personas do
    // cliente somem ("Nenhuma persona encontrada") e o pesquisa_id é rejeitado.
    expect(serviceSpy.mock.calls[0][0]).toMatchObject({ customerHeaders: CLIENTE });
  });

  it("reseta SÓ o grupo iniciado, e sem disparar o DELETE", async () => {
    serviceImpl = () =>
      fromEvents([
        { type: "iniciada", entrevista_id: "e1", perguntas_encontradas: 1, blocos: [], total_personas: 1 },
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    // Os ids dos outros grupos sobrevivem — é o que mantém o roteiro de B
    // ligado à pesquisa de B.
    expect(resetPesquisaIdMock).toHaveBeenCalledExactlyOnceWith("g1");
    // Este id já foi adotado: quem apaga a chave é o backend, no fim da síntese.
    expect(resetTodosMock).not.toHaveBeenCalled();
  });

  it("navega com o id conhecido mesmo sem o evento iniciada", async () => {
    serviceImpl = () =>
      fromEvents([
        {
          type: "resultado",
          nome: "Pesquisa X",
          stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
          blocos: [],
          sintese: {},
          sintese_perguntas: [],
          personas: [],
        },
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(navigateMock).toHaveBeenCalledWith("/quali/pid-g1/research");
  });

  it("o evento iniciada vence o id conhecido (id rejeitado pelo backend)", async () => {
    serviceImpl = () =>
      fromEvents([
        { type: "iniciada", entrevista_id: "outro-id", perguntas_encontradas: 1, blocos: [], total_personas: 1 },
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    // O backend recusa um `pesquisa_id` não registrado e cunha um uuid4 próprio;
    // só o evento sabe qual é.
    expect(navigateMock).toHaveBeenCalledWith("/quali/outro-id/research");
  });

  it("reseta o grupo mesmo quando a pesquisa falha", async () => {
    serviceImpl = () => failsWith(new ApiError(422, "roteiro inválido"));

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(resetPesquisaIdMock).toHaveBeenCalledExactlyOnceWith("g1");
  });

  it("evento error → toast tolerante, fluxo continua e navega", async () => {
    const resultadoEvento: GerarPesquisaEvent = {
      type: "resultado",
      nome: "Pesquisa X",
      stats: { personas: 1, blocos: 1, perguntas: 1, respostas: 1 },
      blocos: [],
      sintese: {},
      sintese_perguntas: [],
      personas: [],
    };

    serviceImpl = () =>
      fromEvents([
        { type: "iniciada", entrevista_id: "e2", perguntas_encontradas: 1, blocos: [], total_personas: 1 },
        { type: "error", detail: "falha parcial" },
        resultadoEvento,
      ]);

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(toastError).toHaveBeenCalledTimes(1);
    expect(navigateMock).toHaveBeenCalledWith("/quali/e2/research");
    expect(result.current.review.entrevistaResultado).toEqual(mappedResultado);
  });

  it("ApiError 422 → toast e sem navegação", async () => {
    serviceImpl = () => failsWith(new ApiError(422, "roteiro inválido"));

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(toastError).toHaveBeenCalledTimes(1);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("422 de limite de capacidade → toast com a mensagem do limite", async () => {
    const mensagem = "Este cliente atingiu o limite de 2 pesquisas quali.";
    serviceImpl = () =>
      failsWith(
        new ApiError(422, JSON.stringify({ detail: { code: "limite_capacidade", message: mensagem } })),
      );

    const { result } = setup();
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(toastError).toHaveBeenCalledExactlyOnceWith(mensagem);
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("disparo concorrente é ignorado (uma só chamada ao service)", async () => {
    let resolve!: () => void;
    const gate = new Promise<void>((r) => (resolve = r));
    serviceImpl = () =>
      (async function* () {
        await gate;
        yield {
          type: "resultado",
          nome: "P",
          stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
          blocos: [],
          sintese: {},
          sintese_perguntas: [],
          personas: [],
        } as GerarPesquisaEvent;
      })();

    const { result } = setup();
    await act(async () => {
      const p1 = result.current.start.iniciar(args);
      const p2 = result.current.start.iniciar(args); // deve ser no-op
      resolve();
      await Promise.all([p1, p2]);
    });

    expect(serviceSpy).toHaveBeenCalledTimes(1);
  });

  it("objetivo do grupo é passado ao service quando groupObjectives existe", async () => {
    const reviewComObjetivo: ReviewState = {
      ...baseReview,
      groupObjectives: [{ groupId: "g1", nome: "G1", objetivo: "Entender comportamento" }],
    };

    serviceImpl = () =>
      fromEvents([
        {
          type: "resultado",
          nome: "Pesquisa X",
          stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
          blocos: [],
          sintese: {},
          sintese_perguntas: [],
          personas: [],
        },
      ]);

    const { result } = setup(reviewComObjetivo);
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(serviceSpy.mock.calls[0][0]).toMatchObject({
      objetivo: "Entender comportamento",
    });
  });

  it("envia foco, introducao e guia do grupo ativo ao service", async () => {
    const guia = { perguntas_de_pesquisa: ["q1"] };
    serviceImpl = () => fromEvents([]);

    const { result } = setup({
      ...baseReview,
      template: "Percepção de marca",
      groupObjectives: [
        { groupId: "g0", nome: "G0", objetivo: "outro", foco: "exploracao_livre", introducao: "Intro G0" },
        { groupId: "g1", nome: "G1", objetivo: "obj", foco: "proposta_valor", introducao: "Intro G1", guia },
      ],
    });
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    expect(serviceSpy.mock.calls[0][0]).toMatchObject({
      foco: "proposta_valor",
      introducao: "Intro G1",
      guia,
    });
  });

  it("omite introducao e guia ausentes; sem foco do roteiro usa o do setup", async () => {
    serviceImpl = () => fromEvents([]);

    const { result } = setup({
      ...baseReview,
      template: "Comportamento de consumo",
      groupObjectives: [{ groupId: "g1", nome: "G1", objetivo: "obj" }],
    });
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    const enviado = serviceSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(enviado.foco).toBe("comportamento_consumo");
    expect(enviado).not.toHaveProperty("introducao");
    expect(enviado).not.toHaveProperty("guia");
  });

  it("review antigo, sem foco nenhum: não manda nenhum dos três", async () => {
    serviceImpl = () => fromEvents([]);

    const { result } = setup(baseReview);
    await act(async () => {
      await result.current.start.iniciar(args);
    });

    const enviado = serviceSpy.mock.calls[0][0] as Record<string, unknown>;
    for (const campo of ["foco", "introducao", "guia"]) {
      expect(enviado).not.toHaveProperty(campo);
    }
  });
});
