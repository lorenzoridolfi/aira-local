import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GroupObjective } from "@/providers/ReviewContext";
import type { QuestionnaireBlock } from "@/mocks";
import { useCriarQuestionario, type QuestionarioGerado } from "./use-criar-questionario";
import { questionarioApi } from "../services/questionario-api";
import { getPesquisaId } from "../services/setup-session";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "fake-token" }),
}));

// Cliente selecionado por um mjv-*: o header tem de chegar a TODA a cadeia.
// O `useTenantScope` real lança fora de um TenantProvider.
const CLIENTE = { "x-customer-id": "cliente-1" };
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ deferred: false, customerHeaders: CLIENTE, scopeKey: "cliente-1" }),
}));

vi.mock("../services/questionario-api", () => ({
  questionarioApi: { gerar: vi.fn() },
}));

vi.mock("../services/setup-session", () => ({
  getPesquisaId: vi.fn((grupoId: string) => Promise.resolve(`pid-${grupoId}`)),
}));

const gerarMock = vi.mocked(questionarioApi.gerar);
const getPesquisaIdMock = vi.mocked(getPesquisaId);

const objectives: GroupObjective[] = [
  { groupId: "grupo-a", nome: "Grupo A", objetivo: "Investigar hábitos" },
  { groupId: "grupo-b", nome: "Grupo B", objetivo: "Entender barreiras" },
];

beforeEach(() => {
  gerarMock.mockReset();
  getPesquisaIdMock.mockClear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useCriarQuestionario", () => {
  it("mapeia o roteiro da API para QuestionnaireBlock com scope = groupId", async () => {
    gerarMock.mockImplementation((_token, payload) =>
      Promise.resolve({
        blocos: [
          { titulo_bloco: `Bloco ${payload.grupo_id}`, perguntas: ["P1", "P2"] },
        ],
      }),
    );

    const { result } = renderHook(() => useCriarQuestionario());

    let blocks: QuestionnaireBlock[] | undefined;
    await act(async () => {
      blocks = (await result.current.mutate(objectives))?.blocks;
    });

    expect(gerarMock).toHaveBeenCalledTimes(2);
    expect(gerarMock).toHaveBeenCalledWith("fake-token", {
      objetivo: "Investigar hábitos",
      grupo_id: "grupo-a",
      grupo_nome: "Grupo A",
      contexto: undefined,
      pesquisa_id: "pid-grupo-a",
    }, CLIENTE);

    // Um id POR GRUPO: o custo do roteiro do grupo B fica na pesquisa de B, e
    // não somado ao de A. É o que o id único por sessão fazia errado.
    const [[, primeiro], [, segundo]] = gerarMock.mock.calls;
    expect(primeiro.pesquisa_id).toBe("pid-grupo-a");
    expect(segundo.pesquisa_id).toBe("pid-grupo-b");
    expect(primeiro.pesquisa_id).not.toBe(segundo.pesquisa_id);

    expect(blocks).toEqual([
      {
        id: "grupo-a-0-bloco-grupo-a",
        label: "Bloco grupo-a",
        questions: ["P1", "P2"],
        scope: "grupo-a",
      },
      {
        id: "grupo-b-0-bloco-grupo-b",
        label: "Bloco grupo-b",
        questions: ["P1", "P2"],
        scope: "grupo-b",
      },
    ]);
  });

  it("envia o foco da pesquisa na geração de TODOS os grupos", async () => {
    gerarMock.mockResolvedValue({ blocos: [] });

    const { result } = renderHook(() => useCriarQuestionario());
    await act(async () => {
      await result.current.mutate(objectives, "Percepção de marca");
    });

    expect(gerarMock.mock.calls.map(([, payload]) => payload.foco)).toEqual([
      "Percepção de marca",
      "Percepção de marca",
    ]);
  });

  it("pede um id por grupo, uma vez cada", async () => {
    gerarMock.mockResolvedValue({ blocos: [] });

    const { result } = renderHook(() => useCriarQuestionario());
    await act(async () => {
      await result.current.mutate(objectives);
    });

    expect(getPesquisaIdMock).toHaveBeenCalledTimes(2);
    expect(getPesquisaIdMock).toHaveBeenCalledWith("grupo-a", "fake-token", CLIENTE);
    expect(getPesquisaIdMock).toHaveBeenCalledWith("grupo-b", "fake-token", CLIENTE);
  });

  it("manda o foco do setup em cada grupo, e sem foco não manda a chave", async () => {
    gerarMock.mockResolvedValue({ blocos: [] });

    const { result } = renderHook(() => useCriarQuestionario());
    await act(async () => {
      await result.current.mutate(objectives, "comportamento_consumo");
    });
    expect(gerarMock.mock.calls.map(([, p]) => p.foco)).toEqual([
      "comportamento_consumo",
      "comportamento_consumo",
    ]);

    gerarMock.mockClear();
    await act(async () => {
      await result.current.mutate(objectives);
    });
    expect(gerarMock.mock.calls.every(([, p]) => !("foco" in p))).toBe(true);
  });

  it("gera o roteiro mesmo sem id (setup indisponível)", async () => {
    getPesquisaIdMock.mockResolvedValue(undefined);
    gerarMock.mockResolvedValue({ blocos: [] });

    const { result } = renderHook(() => useCriarQuestionario());
    let blocks: QuestionnaireBlock[] | undefined;
    await act(async () => {
      blocks = (await result.current.mutate(objectives))?.blocks;
    });

    // Degrada a agregação do custo, não a geração do roteiro.
    expect(blocks).toEqual([]);
    expect(gerarMock.mock.calls[0][1].pesquisa_id).toBeUndefined();
  });

  it("retorna undefined e mantém o estado quando a API falha", async () => {
    gerarMock.mockRejectedValue(new Error("502"));

    const { result } = renderHook(() => useCriarQuestionario());

    let blocks: unknown;
    await act(async () => {
      blocks = await result.current.mutate(objectives);
    });

    expect(blocks).toBeUndefined();
    expect(result.current.error).toBeInstanceOf(Error);
  });

  it("guarda foco, introducao e guia do roteiro de cada grupo", async () => {
    gerarMock.mockImplementation((_token, payload) =>
      Promise.resolve(
        payload.grupo_id === "grupo-a"
          ? {
              blocos: [],
              foco: "percepcao_marca",
              introducao: "Intro A",
              guia: { follow_ups: ["f1"] },
            }
          : { blocos: [], foco: null, introducao: null, guia: null },
      ),
    );

    const { result } = renderHook(() => useCriarQuestionario());
    let gerado: QuestionarioGerado | undefined;
    await act(async () => {
      gerado = await result.current.mutate(objectives, "percepcao_marca");
    });

    expect(gerado?.objectives).toEqual([
      {
        ...objectives[0],
        foco: "percepcao_marca",
        introducao: "Intro A",
        guia: { follow_ups: ["f1"] },
      },
      // Sem valor, sem chave — nada de null no review.
      objectives[1],
    ]);
  });

  it("regenerar substitui foco/introducao/guia da geração anterior", async () => {
    gerarMock.mockResolvedValue({ blocos: [], foco: "exploracao_livre", introducao: null, guia: { topicos: [] } });

    const anteriores: GroupObjective[] = objectives.map((o) => ({
      ...o,
      foco: "percepcao_marca",
      introducao: "Intro velha",
      guia: { velho: true },
    }));

    const { result } = renderHook(() => useCriarQuestionario());
    let gerado: QuestionarioGerado | undefined;
    await act(async () => {
      gerado = await result.current.mutate(anteriores, "exploracao_livre");
    });

    for (const o of gerado?.objectives ?? []) {
      expect(o.foco).toBe("exploracao_livre");
      expect(o.guia).toEqual({ topicos: [] });
      expect(o).not.toHaveProperty("introducao");
    }
  });
});
