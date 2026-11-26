import { describe, it, expect, vi, beforeEach } from "vitest";
import { artifactService } from "./artifact-service";
import { workspaceService } from "./workspace-service";
import type { Artifact } from "../types";

/**
 * Segundo arquivo do serviço. O `artifact-service.test.ts` existente cobre a
 * serialização de persona e entrevista campo a campo; aqui fica a API pública —
 * catálogo, anexar/desanexar e o corte de contexto.
 */
vi.mock("@/mocks", () => ({
  MOCK_USERS: [
    { id: "u1", nome: "Ana", profissao: "Designer", idade: 30, cidade: "SP" },
    { id: "u2", nome: "Bruno", profissao: "Dev", idade: 40, cidade: "RJ" },
  ],
  MOCK_RESULTADOS: {
    nome: "Pesquisa Alfa",
    stats: { personas: 2, perguntas: 10, blocos: 3 },
    blocos: [],
    sintese_perguntas: [],
    personas: [],
  },
}));

const espaco = (artifact_ids: string[]) => ({ id: "w-1", artifact_ids }) as never;

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("artifactService — catálogo", () => {
  it("junta personas e entrevistas num catálogo só", () => {
    const artefatos = artifactService.getAvailableArtifacts();

    expect(artefatos.map((a) => a.id)).toEqual(["persona-u1", "persona-u2", "interview-1"]);
  });

  it("persona vira artefato com resumo de profissão, idade e cidade", () => {
    const [persona] = artifactService.getAvailableArtifacts();

    expect(persona).toMatchObject({
      type: "persona",
      name: "Ana",
      summary: "Designer, 30 anos — SP",
    });
  });

  it("entrevista vira artefato com resumo das contagens", () => {
    const entrevista = artifactService
      .getAvailableArtifacts()
      .find((a) => a.type === "interview")!;

    expect(entrevista).toMatchObject({
      name: "Pesquisa Alfa",
      summary: "2 personas, 10 perguntas, 3 blocos",
    });
  });
});

describe("artifactService — anexar", () => {
  it("acrescenta o artefato à lista do espaço", async () => {
    vi.spyOn(workspaceService, "getWorkspace").mockResolvedValue(espaco(["a-1"]));
    const update = vi.spyOn(workspaceService, "updateWorkspace").mockResolvedValue({} as never);

    await artifactService.attachArtifact("w-1", "a-2");

    expect(update).toHaveBeenCalledWith("w-1", { artifact_ids: ["a-1", "a-2"] });
  });

  it("anexar o que já está anexado NÃO persiste de novo", async () => {
    vi.spyOn(workspaceService, "getWorkspace").mockResolvedValue(espaco(["a-1"]));
    const update = vi.spyOn(workspaceService, "updateWorkspace").mockResolvedValue({} as never);

    await artifactService.attachArtifact("w-1", "a-1");

    // Sem a guarda, a lista ganharia duplicata e o RAG seria reprocessado à toa.
    expect(update).not.toHaveBeenCalled();
  });

  it("espaço inexistente propaga a rejeição", async () => {
    vi.spyOn(workspaceService, "getWorkspace").mockRejectedValue(new Error("não encontrado"));

    await expect(artifactService.attachArtifact("w-x", "a-1")).rejects.toThrow("não encontrado");
  });
});

describe("artifactService — desanexar", () => {
  it("remove o artefato da lista", async () => {
    vi.spyOn(workspaceService, "getWorkspace").mockResolvedValue(espaco(["a-1", "a-2"]));
    const update = vi.spyOn(workspaceService, "updateWorkspace").mockResolvedValue({} as never);

    await artifactService.detachArtifact("w-1", "a-1");

    expect(update).toHaveBeenCalledWith("w-1", { artifact_ids: ["a-2"] });
  });

  it("desanexar o que não está anexado persiste a lista inalterada", async () => {
    vi.spyOn(workspaceService, "getWorkspace").mockResolvedValue(espaco(["a-1"]));
    const update = vi.spyOn(workspaceService, "updateWorkspace").mockResolvedValue({} as never);

    await artifactService.detachArtifact("w-1", "nao-anexado");

    // Diferente do anexar, aqui não há guarda: a escrita acontece de qualquer jeito.
    expect(update).toHaveBeenCalledWith("w-1", { artifact_ids: ["a-1"] });
  });
});

describe("artifactService — contexto para a IA", () => {
  /**
   * ⚠️ O `serializePersona` usado por `serializeForContext` é a versão
   * COMPACTA: emite ~6 linhas de identidade e os blocos opcionais, e ignora a
   * narrativa/timeline. Inflar o texto por `timeline` não move o tamanho — o
   * campo que cresce de verdade é o `resumo`.
   */
  const personaDe = (nome: string, tamanhoResumo: number): Artifact =>
    ({
      id: `persona-${nome}`,
      type: "persona",
      name: nome,
      summary: "",
      data: {
        nome,
        idade: 30,
        profissao: "Designer",
        cidade: "SP",
        classe: "B",
        escolaridade: "Superior",
        estadoCivil: "Solteiro",
        resumo: "z".repeat(tamanhoResumo),
      },
    }) as never;

  /** Tamanho do texto que o serviço produz para uma persona daquele resumo. */
  const tamanhoDe = (a: Artifact) => artifactService.serializeForContext([a]).length;

  it("lista vazia rende contexto vazio", () => {
    expect(artifactService.serializeForContext([])).toBe("");
  });

  it("artefatos são separados por uma régua", () => {
    const texto = artifactService.serializeForContext([personaDe("Ana", 10), personaDe("Bruno", 10)]);

    expect(texto).toContain("\n\n---\n\n");
    expect(texto).toContain("Ana");
    expect(texto).toContain("Bruno");
  });

  it("dentro do teto, nada é cortado", () => {
    const texto = artifactService.serializeForContext([personaDe("Ana", 100)]);

    expect(texto).not.toContain("[...truncado]");
    expect(texto).toContain("Ana");
  });

  it("acima do teto, o texto é cortado e marcado", () => {
    const texto = artifactService.serializeForContext([personaDe("Ana", 5000)]);

    expect(texto).toContain("[...truncado]");
    expect(texto.length).toBeLessThan(4200);
  });

  it("o corte respeita a quebra de linha, para não partir uma frase ao meio", () => {
    const texto = artifactService.serializeForContext([personaDe("Ana", 5000)]);
    const antesDaMarca = texto.slice(0, texto.indexOf("[...truncado]"));

    expect(antesDaMarca.endsWith("\n")).toBe(true);
  });

  it("artefato que não cabe de jeito nenhum vira só a marca", () => {
    // O primeiro consome quase todo o orçamento de 4.000; ao segundo sobram
    // menos de 200 caracteres, e aí nem vale cortar — entra só o aviso.
    const quaseCheio = personaDe("Ana", 3900 - tamanhoDe(personaDe("Ana", 0)));
    const texto = artifactService.serializeForContext([quaseCheio, personaDe("Bruno", 500)]);

    expect(texto).toContain("[...truncado]");
    expect(texto).not.toContain("Bruno");
  });

  it("o que vem depois do corte é descartado", () => {
    const texto = artifactService.serializeForContext([
      personaDe("Ana", 5000),
      personaDe("Bruno", 10),
      personaDe("Carla", 10),
    ]);

    expect(texto).not.toContain("Carla");
  });
});

describe("artifactService — serialização compacta da persona", () => {
  const comBlocos = (data: Record<string, unknown>): Artifact =>
    ({
      id: "persona-x",
      type: "persona",
      name: "Ana",
      summary: "",
      data: {
        nome: "Ana",
        idade: 30,
        profissao: "Designer",
        cidade: "SP",
        classe: "B",
        escolaridade: "Superior",
        estadoCivil: "Solteiro",
        resumo: "Curta",
        ...data,
      },
    }) as never;

  it("sem blocos opcionais, sai só o cabeçalho", () => {
    const texto = artifactService.serializeForContext([comBlocos({})]);

    expect(texto).toContain("## Persona: Ana");
    expect(texto).not.toContain("Personalidade:");
    expect(texto).not.toContain("Visão:");
    expect(texto).not.toContain("Expert em:");
  });

  it("bloco de personalidade traz tom, decisão, risco e o OCEAN", () => {
    const texto = artifactService.serializeForContext([
      comBlocos({
        personalidade: {
          tomBase: "direto",
          estiloDecisao: "analítico",
          toleranciaRisco: "baixa",
          ocean: { openness: 1, conscientiousness: 2, extraversion: 3, agreeableness: 4, neuroticism: 5 },
        },
      }),
    ]);

    expect(texto).toContain("Personalidade: Tom direto, Decisão analítico, Risco baixa");
    expect(texto).toContain("OCEAN: O=1 C=2 E=3 A=4 N=5");
  });

  it("bloco de axiomas junta os valores numa linha", () => {
    const texto = artifactService.serializeForContext([
      comBlocos({ axiomas: { visaoMundo: "pragmática", valoresCentrais: ["ética", "autonomia"] } }),
    ]);

    expect(texto).toContain("Visão: pragmática");
    expect(texto).toContain("Valores: ética, autonomia");
  });

  it("axiomas incompletos não imprimem 'undefined'", () => {
    const texto = artifactService.serializeForContext([comBlocos({ axiomas: {} })]);

    expect(texto).toContain("Visão: ");
    expect(texto).toContain("Valores: ");
    expect(texto).not.toContain("undefined");
  });

  it("bloco de conhecimento separa o que a persona domina do que ignora", () => {
    const texto = artifactService.serializeForContext([
      comBlocos({ conhecimento: { expertTopics: ["UX"], ignorantTopics: ["fiscal"] } }),
    ]);

    expect(texto).toContain("Expert em: UX");
    expect(texto).toContain("Desconhece: fiscal");
  });

  it("conhecimento sem listas não imprime 'undefined'", () => {
    const texto = artifactService.serializeForContext([comBlocos({ conhecimento: {} })]);
    expect(texto).not.toContain("undefined");
  });
});

describe("artifactService — serialização compacta da entrevista", () => {
  const entrevista = (data: Record<string, unknown>): Artifact =>
    ({
      id: "interview-x",
      type: "interview",
      name: "Pesquisa",
      summary: "",
      data: {
        nome: "Pesquisa Alfa",
        stats: { personas: 5, perguntas: 12 },
        sintese: {},
        sintese_perguntas: [],
        ...data,
      },
    }) as never;

  it("cabeçalho traz nome e contagens", () => {
    const texto = artifactService.serializeForContext([entrevista({})]);

    expect(texto).toContain("## Entrevista: Pesquisa Alfa");
    expect(texto).toContain("Stats: 5 personas, 12 perguntas");
  });

  it("cada bloco da síntese vira uma linha em negrito", () => {
    const texto = artifactService.serializeForContext([
      entrevista({ sintese: { Motivações: "texto A", Barreiras: "texto B" } }),
    ]);

    expect(texto).toContain("**Motivações:** texto A");
    expect(texto).toContain("**Barreiras:** texto B");
  });

  it("as perguntas entram como lista", () => {
    const texto = artifactService.serializeForContext([
      entrevista({ sintese_perguntas: [{ pergunta: "P1", sintese: "S1" }] }),
    ]);

    expect(texto).toContain("- P1: S1");
  });

  it("a síntese por pergunta é limitada às seis primeiras", () => {
    const texto = artifactService.serializeForContext([
      entrevista({
        sintese_perguntas: Array.from({ length: 10 }, (_, i) => ({
          pergunta: `P${i}`,
          sintese: `S${i}`,
        })),
      }),
    ]);

    // O corte existe para o contexto não estourar já na primeira entrevista.
    expect(texto).toContain("- P5: S5");
    expect(texto).not.toContain("- P6: S6");
  });
});
