import { describe, it, expect } from "vitest";
import {
  entrevistaToQualiCard,
  hydrateReviewFromEntrevista,
  hydrateReviewForResultados,
  type EntrevistaDetalheDTO,
  type EntrevistaDTO,
} from "./entrevistas-api";

const baseDto: EntrevistaDetalheDTO = {
  id: "ent-1",
  nome: "Pesquisa de hábitos",
  status: "concluido",
  criado_em: "2026-06-01T12:00:00",
  roteiro: null,
  objetivo: null,
  grupo: null,
  total_personas: 5,
  processadas: 5,
};

describe("hydrateReviewFromEntrevista", () => {
  it("mapeia roteiro estruturado em questionnaireBlocks e cria o grupo quando presente", () => {
    const roteiro = JSON.stringify({
      blocos: [
        { titulo_bloco: "Empatização", perguntas: ["P1", "P2"] },
        { titulo_bloco: "Hábitos de consumo", perguntas: ["P3"] },
      ],
    });
    const dto: EntrevistaDetalheDTO = {
      ...baseDto,
      grupo: "Ouvintes",
      roteiro,
    };

    const review = hydrateReviewFromEntrevista(dto);

    expect(review.name).toBe("Pesquisa de hábitos");
    expect(review.editingEntrevistaId).toBe("ent-1");
    expect(review.groups).toEqual([{ id: "Ouvintes", label: "Ouvintes" }]);
    expect(review.questionnaireBlocks).toHaveLength(2);
    expect(review.questionnaireBlocks?.[0]).toMatchObject({
      label: "Empatização",
      questions: ["P1", "P2"],
      scope: "Ouvintes",
    });
    expect(review.questionnaireBlocks?.[1]).toMatchObject({
      label: "Hábitos de consumo",
      questions: ["P3"],
      scope: "Ouvintes",
    });
    // ids únicos por bloco
    expect(review.questionnaireBlocks?.[0].id).not.toBe(
      review.questionnaireBlocks?.[1].id,
    );
  });

  it("degrada para questionnaireBlocks vazio e groups [] quando roteiro é nulo e sem grupo", () => {
    const review = hydrateReviewFromEntrevista(baseDto);

    expect(review.name).toBe("Pesquisa de hábitos");
    expect(review.editingEntrevistaId).toBe("ent-1");
    expect(review.groups).toEqual([]);
    expect(review.questionnaireBlocks).toEqual([]);
  });

  it("não quebra com roteiro inválido (JSON malformado) — blocks vazio", () => {
    const dto: EntrevistaDetalheDTO = {
      ...baseDto,
      roteiro: "{ nao e json valido",
    };

    const review = hydrateReviewFromEntrevista(dto);

    expect(review.questionnaireBlocks).toEqual([]);
    expect(review.editingEntrevistaId).toBe("ent-1");
  });
});

describe("hydrateReviewForResultados", () => {
  it("mapeia name, participantes e entrevistaId corretamente", () => {
    const review = hydrateReviewForResultados(baseDto);

    expect(review.name).toBe("Pesquisa de hábitos");
    expect(review.participantes).toBe(5);
    expect(review.entrevistaId).toBe("ent-1");
  });

  it("retorna phase === 'interviews'", () => {
    const review = hydrateReviewForResultados(baseDto);

    expect(review.phase).toBe("interviews");
  });

  it("retorna groups [] quando dto.grupo é null", () => {
    const review = hydrateReviewForResultados({ ...baseDto, grupo: null });

    expect(review.groups).toEqual([]);
  });

  it("retorna groups [] quando dto.grupo é string vazia", () => {
    const review = hydrateReviewForResultados({ ...baseDto, grupo: "" });

    expect(review.groups).toEqual([]);
  });

  it("retorna groups [] quando dto.grupo é só espaços", () => {
    const review = hydrateReviewForResultados({ ...baseDto, grupo: "   " });

    expect(review.groups).toEqual([]);
  });

  it("retorna groups com um item quando dto.grupo é preenchido", () => {
    const review = hydrateReviewForResultados({ ...baseDto, grupo: "Ouvintes" });

    expect(review.groups).toEqual([{ id: "Ouvintes", label: "Ouvintes" }]);
  });

  it("retorna questionnaireBlocks [] quando roteiro é null", () => {
    const review = hydrateReviewForResultados({ ...baseDto, roteiro: null });

    expect(review.questionnaireBlocks).toEqual([]);
  });

  it("retorna questionnaireBlocks [] quando roteiro é JSON inválido", () => {
    const review = hydrateReviewForResultados({ ...baseDto, roteiro: "{ inválido" });

    expect(review.questionnaireBlocks).toEqual([]);
  });

  it("mapeia roteiro estruturado em questionnaireBlocks corretamente", () => {
    const roteiro = JSON.stringify({
      blocos: [{ titulo_bloco: "Bloco A", perguntas: ["P1"] }],
    });
    const review = hydrateReviewForResultados({ ...baseDto, grupo: "Grupo X", roteiro });

    expect(review.questionnaireBlocks).toHaveLength(1);
    expect(review.questionnaireBlocks?.[0]).toMatchObject({
      label: "Bloco A",
      questions: ["P1"],
      scope: "Grupo X",
    });
  });

  it("não inclui editingEntrevistaId no resultado", () => {
    const review = hydrateReviewForResultados(baseDto);

    expect((review as unknown as Record<string, unknown>).editingEntrevistaId).toBeUndefined();
  });

  it("hidrata objetivos a partir de dto.objetivo quando presente", () => {
    const review = hydrateReviewForResultados({
      ...baseDto,
      objetivo: "Mapear hábitos de pagamento digital",
    });

    expect(review.objetivos).toBe("Mapear hábitos de pagamento digital");
  });

  it("objetivos vira string vazia quando dto.objetivo é null (pesquisa antiga)", () => {
    const review = hydrateReviewForResultados({ ...baseDto, objetivo: null });

    expect(review.objetivos).toBe("");
  });
});

describe("entrevistaToQualiCard", () => {
  const item: EntrevistaDTO = {
    id: "ent-1",
    nome: "Como o grupo recebe o Desenvolve?",
    status: "concluido",
    criado_em: "2026-06-01T12:00:00",
    total_personas: 12,
    processadas: 12,
  };

  it("leva o nome e o público do grupo para o card", () => {
    const card = entrevistaToQualiCard({
      ...item,
      grupo: { id: "g1", label: "Em dúvida sobre Alelo", tipo: "b2b" },
    });
    expect(card).toMatchObject({ groupName: "Em dúvida sobre Alelo", groupType: "b2b" });
  });

  it("sem grupo (null ou ausente), o card não ganha nome nem público", () => {
    for (const dto of [item, { ...item, grupo: null }]) {
      const card = entrevistaToQualiCard(dto);
      expect(card.groupName).toBeUndefined();
      expect(card.groupType).toBeUndefined();
    }
  });
});
