import { describe, expect, it } from "vitest";
import { composerStateFor, type ComposerInput } from "./chat-composer";

const base: ComposerInput = {
  stage: "working",
  gate: "none",
  resuming: false,
  answering: false,
  outcome: null,
};

describe("composerStateFor: o campo diz o que faz antes de a pessoa digitar", () => {
  it("sala vazia: aberto, pede o desafio", () => {
    expect(composerStateFor({ ...base, stage: "idle" })).toEqual({
      disabled: false,
      placeholder: "Qual desafio vamos trabalhar?",
    });
  });

  it("fase rodando sem gate: aberto, pergunta ou contexto para as próximas fases (CHT-05)", () => {
    expect(composerStateFor(base)).toEqual({
      disabled: false,
      placeholder: "Pergunte sobre as fases prontas ou acrescente contexto para as próximas…",
    });
  });

  it("gate com pergunta: aberto, responde no card ou aqui", () => {
    expect(composerStateFor({ ...base, gate: "question" })).toEqual({
      disabled: false,
      placeholder: "Escolha no card ou responda aqui…",
    });
  });

  it("gate sem pergunta: aberto, aprova no card ou descreve um ajuste", () => {
    expect(composerStateFor({ ...base, gate: "plain" })).toEqual({
      disabled: false,
      placeholder: "Aprove no card ou descreva um ajuste…",
    });
  });

  it("resposta do gate em voo: fechado, sem descartar o que está no campo", () => {
    expect(composerStateFor({ ...base, gate: "question", resuming: true })).toEqual({
      disabled: true,
      placeholder: "Retomando…",
    });
  });

  it("entregue: aberto, pergunta sobre o entregável", () => {
    expect(composerStateFor({ ...base, stage: "delivered", outcome: "done" })).toEqual({
      disabled: false,
      placeholder: "Pergunte sobre o entregável…",
    });
  });

  it("resposta do chat em voo: fechado, Flint está respondendo", () => {
    expect(
      composerStateFor({ ...base, stage: "delivered", outcome: "done", answering: true }),
    ).toEqual({ disabled: true, placeholder: "Flint está respondendo…" });
  });

  it("interrompida: fechado, aponta o Rodar de novo", () => {
    expect(composerStateFor({ ...base, stage: "delivered", outcome: "interrupted" })).toEqual({
      disabled: true,
      placeholder: "Sessão interrompida. Rode de novo para seguir.",
    });
  });

  it("falhou: fechado, aponta o Rodar de novo", () => {
    expect(composerStateFor({ ...base, stage: "delivered", outcome: "error" })).toEqual({
      disabled: true,
      placeholder: "A sessão falhou. Rode de novo para tentar outra vez.",
    });
  });

  it("conexão caída: fechado, aponta o Reconectar", () => {
    expect(composerStateFor({ ...base, outcome: "disconnected" })).toEqual({
      disabled: true,
      placeholder: "Sem conexão com o motor. Reconecte para seguir.",
    });
  });

  it("conexão caída vence o gate: sem stream não há como retomar", () => {
    expect(composerStateFor({ ...base, gate: "question", outcome: "disconnected" }).disabled).toBe(
      true,
    );
  });
});
