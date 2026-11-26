import { describe, expect, it } from "vitest";
import { avatarSrcByName } from "./expert-avatar";

/* Os nomes abaixo são os que o motor V1.8 emite no readout: o H1 de cada
   `library/agents/<slug>.md` para os membros, e o `orchestrator.title` do
   manifesto do time para quem conduz. Quem tem arte própria no manifesto não
   pode cair nas iniciais. Quem não tem cai, de propósito: desde 05/10 uma arte
   tem um agente só, e o apelido que emprestava a cara de outro saiu. */

const MESA_COMITE_DE_OPORTUNIDADES = [
  "Especialista de Setor Financeiro",
  "Pesquisador de Design",
  "Analista de Mercado",
  "Especialista em Parcerias & Ecossistema",
  "Avaliador Crítico",
  "Analisador de Padrões",
];

const MESA_SIMULACAO_DE_IMPACTOS = [
  "Estrategista de Negócio",
  "Gestora de Risco e Compliance",
  "Analista de Mercado",
  "Especialista de Setor Financeiro",
  "Pesquisador de Design",
];

const TITULOS_DE_ORQUESTRADOR = [
  "Orquestrador",
  "Facilitador",
  "Facilitador Estratégico",
  "Coordenador do Comitê",
  "Coordenador da Simulação",
];

describe("avatarSrcByName", () => {
  it.each(MESA_COMITE_DE_OPORTUNIDADES)(
    "resolve a ilustração de %s (mesa do Comitê de Oportunidades)",
    (name) => {
      expect(avatarSrcByName(name)).toMatch(
        /^\/assets\/experts-aira-squad\/webp\/avatars\/.+-avatar\.webp$/,
      );
    },
  );

  it.each(MESA_SIMULACAO_DE_IMPACTOS)(
    "resolve a ilustração de %s (mesa da Simulação de Impactos)",
    (name) => {
      expect(avatarSrcByName(name)).toMatch(
        /^\/assets\/experts-aira-squad\/webp\/avatars\/.+-avatar\.webp$/,
      );
    },
  );

  it.each(TITULOS_DE_ORQUESTRADOR)("resolve o título de orquestrador %s", (title) => {
    expect(avatarSrcByName(title)).toBe(
      "/assets/experts-aira-squad/webp/avatars/h-024-avatar.webp",
    );
  });

  it("não empresta a arte de um agente a outro: cada um tem a própria", () => {
    // Até 05/10 o Líder de Operações usava a cara do Líder de Operações de
    // Back-office, e o Regulador / Compliance a do Regulador do BCB.
    expect(avatarSrcByName("Regulador / Compliance")).toBe(
      "/assets/experts-aira-squad/webp/avatars/m-029-avatar.webp",
    );
    expect(avatarSrcByName("Líder de Operações")).toBe(
      "/assets/experts-aira-squad/webp/avatars/m-032-avatar.webp",
    );
    expect(avatarSrcByName("Regulador / Compliance")).not.toBe(avatarSrcByName("Regulador do BCB"));
    expect(avatarSrcByName("Líder de Operações")).not.toBe(
      avatarSrcByName("Líder de Operações de Back-office"),
    );
  });

  it("resolve os agentes do corpus pelo nome exato de library/agents", () => {
    // Com "Diretor Financeiro", sem o "(CFO)", a ficha do squad caía no DiceBear.
    expect(avatarSrcByName("Diretor Financeiro (CFO)")).toBe(
      "/assets/experts-aira-squad/webp/avatars/h-008-avatar.webp",
    );
    expect(avatarSrcByName("Especialista em Subscrição Auto")).toBe(
      "/assets/experts-aira-squad/webp/avatars/h-021-avatar.webp",
    );
    expect(avatarSrcByName("Diretor Financeiro")).toBeNull();
  });

  it("é insensível a caixa e espaço em volta", () => {
    expect(avatarSrcByName("  especialista em parcerias & ecossistema  ")).toBe(
      "/assets/experts-aira-squad/webp/avatars/h-020-avatar.webp",
    );
  });

  it("devolve null para nome fora do catálogo (cai nas iniciais)", () => {
    expect(avatarSrcByName("Agente Inventado")).toBeNull();
    expect(avatarSrcByName(undefined)).toBeNull();
    expect(avatarSrcByName("")).toBeNull();
  });
});

/* Acrescentado no porte para a plataforma (spec `biblioteca-ui-do-febraban`):
   o alias é uma indireção por ID, e ID some quando o catálogo muda. */
describe("avatarSrcByName — robustez dos títulos de orquestrador", () => {
  it("o módulo carrega e o caminho normal segue de pé", () => {
    // Os títulos apontam para a arte do `facilitador` no manifesto; sem ela,
    // voltam às iniciais em vez de lançar na avaliação do módulo.
    expect(avatarSrcByName("Facilitador")).not.toBeNull();
    expect(avatarSrcByName("Agente Que Nunca Existiu")).toBeNull();
  });

  it("não regride os nomes canônicos que já resolviam sem alias", () => {
    expect(avatarSrcByName("Regulador do BCB")).toBe(
      "/assets/experts-aira-squad/webp/avatars/h-028-avatar.webp",
    );
  });
});
