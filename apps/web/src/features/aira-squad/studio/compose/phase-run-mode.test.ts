/**
 * Se a fase para com você, e se para mesmo em Auto.
 *
 * O que se grava é `participation` (`gate` ou `none`), porque é a chave que o
 * motor lê para decidir a pausa (`v2/engine/runner.py::_pausa_da_fase`), e
 * `gateRequired`, a `pausa_obrigatoria` que vence o modo da sessão. Desde
 * 2026-09-23 os quatro graus saíram da tela: `observe`, `contribute` e
 * `collaborate` seguem no tipo e no motor, dormentes, e a fila do plano ainda
 * os nomeia numa fase antiga.
 */

import { describe, it, expect } from "vitest";

import {
  PARTICIPATION_LABEL,
  PARTICIPATION_ON_ENABLE,
  gateRequiredOf,
  paraComVoce,
  pausaDaFase,
  setPausa,
  participationOf,
  participationReason,
  setGateRequired,
  setParticipation,
  temInteracaoHumana,
} from "./phase-run-mode";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { PhaseSpec } from "../lib/studio-types";

const spec = (parcial: Partial<PhaseSpec>): PhaseSpec =>
  ({
    name: "",
    primitive: "parallel-inquiry",
    participants: ["researcher"],
    tasks: {},
    participation: null,
    hitl: false,
    gate: null,
    ...parcial,
  }) as PhaseSpec;

describe("a interação humana na fase", () => {
  it("o grau declarado é o grau, sem dobrar em modos", () => {
    for (const grau of ["none", "observe", "gate", "contribute", "collaborate"] as const) {
      expect(participationOf(spec({ participation: grau }))).toBe(grau);
    }
  });

  it("fase sem grau declarado lê o `hitl` legado, e o default é não", () => {
    expect(participationOf(spec({ participation: null, hitl: true }))).toBe("gate");
    expect(participationOf(spec({ participation: null, hitl: false }))).toBe("none");
    // O grau declarado VENCE o legado, como no motor.
    expect(participationOf(spec({ participation: "none", hitl: true }))).toBe("none");
  });

  it("o sim liga no `gate`, e ter gente é parar com você (a conta do motor)", () => {
    expect(PARTICIPATION_ON_ENABLE).toBe("gate");
    expect(temInteracaoHumana("none")).toBe(false);
    // Quem só acompanha está na fase, mas a fase não para: desde 23/09 lê como não.
    expect(temInteracaoHumana("observe")).toBe(false);
    expect(paraComVoce("observe")).toBe(false);
    for (const grau of ["gate", "contribute", "collaborate"] as const) {
      expect(temInteracaoHumana(grau)).toBe(true);
      expect(paraComVoce(grau)).toBe(true);
    }
  });

  it("mexer no grau declara o grau, e o `hitl` acompanha a pausa", () => {
    const antes = spec({ participation: null, hitl: true, gate: "framing" });
    const sem = setParticipation(antes, "none");
    expect(sem.participation).toBe("none");
    // O `hitl` acompanha para o arquivo não ficar dizendo duas coisas…
    expect(sem.hitl).toBe(false);
    // …e o NOME do checkpoint fica: ele diz qual pausa é, não se pausa.
    expect(sem.gate).toBe("framing");

    const para = setParticipation(sem, "gate");
    expect(para.participation).toBe("gate");
    expect(para.hitl).toBe(true);
  });

  it("escolher o grau que a fase já tem não reescreve nada", () => {
    // A fase legada `hitl: true` já é `gate`: não ganha `participation` à toa.
    const legada = spec({ participation: null, hitl: true });
    expect(setParticipation(legada, "gate")).toBe(legada);
  });

  it("a obrigatória só existe quando true, e desligar a pausa a leva junto", () => {
    const para = spec({ participation: "gate", hitl: true });
    expect(gateRequiredOf(para)).toBe(false);
    expect(setGateRequired(para, false)).toBe(para);

    const obrigatoria = setGateRequired(para, true);
    expect(obrigatoria.gateRequired).toBe(true);
    expect(setGateRequired(obrigatoria, true)).toBe(obrigatoria);

    // Desligada, a chave SAI: ausente é o default, e o YAML não a escreve.
    const solta = setGateRequired(obrigatoria, false);
    expect("gateRequired" in solta).toBe(false);

    // Sem pausa não há "mesmo em Auto".
    const sem = setParticipation(obrigatoria, "none");
    expect(sem.participation).toBe("none");
    expect("gateRequired" in sem).toBe(false);
  });

  it("o `gate` diz o que a pausa DESTA fase faz, e nunca fala em triagem", () => {
    const enquadra = participationReason("frame-challenge", false, "gate");
    const processa = participationReason("parallel-inquiry", true, "gate");
    const fecha = participationReason("converge-decision-matrix", true, "gate");

    // As pausas do corpus são o enquadramento e o vencedor, nunca a escolha do
    // squad: "Você confirma a triagem" (14/09 a 23/09) era a copy errada.
    for (const frase of [enquadra, processa, fecha]) {
      expect(frase).not.toMatch(/triagem/i);
      expect(frase).toMatch(/pergunta ao usuário/);
      expect(frase.split(" ").length).toBeLessThanOrEqual(12);
    }
    expect(enquadra).toMatch(/orquestrador/i);
    expect(processa).toMatch(/próxima fase/i);
    expect(fecha).toMatch(/entregável/i);
    expect(new Set([enquadra, processa, fecha]).size).toBe(3);
  });

  it("a pausa é uma decisão com três respostas, e cada uma grava o seu par", () => {
    const base = spec({ participation: null, hitl: false });
    expect(pausaDaFase(base)).toBe("nunca");

    const manual = setPausa(base, "manual");
    expect(manual.participation).toBe("gate");
    expect("gateRequired" in manual).toBe(false);
    expect(pausaDaFase(manual)).toBe("manual");

    const sempre = setPausa(manual, "sempre");
    expect(sempre.gateRequired).toBe(true);
    expect(pausaDaFase(sempre)).toBe("sempre");

    const nunca = setPausa(sempre, "nunca");
    expect(nunca.participation).toBe("none");
    expect("gateRequired" in nunca).toBe(false);

    // Grau dormente que pausa lê como pausa, e não é reescrito à toa.
    const conversa = spec({ participation: "collaborate", hitl: true });
    expect(pausaDaFase(conversa)).toBe("manual");
    expect(setPausa(conversa, "manual")).toBe(conversa);
    expect(pausaDaFase(spec({ participation: "observe" }))).toBe("nunca");
  });

  it("os graus dormentes ainda têm rótulo, para a fila do plano ler uma fase antiga", () => {
    expect(PARTICIPATION_LABEL).toEqual({
      none: "Sem interação humana",
      observe: "Acompanho",
      gate: "Decido",
      contribute: "Contribuo",
      collaborate: "Converso",
    });
  });

  it("toda fase do corpus tem frase no `gate`, e nenhuma vem vazia", () => {
    const corpus = loadStudioCorpus();
    for (const recipe of corpus.recipes) {
      for (const phase of recipe.phases) {
        const razao = participationReason(
          phase.spec.primitive,
          phase.spec.participants.length > 0,
          "gate",
        );
        expect(razao.length).toBeGreaterThan(10);
        expect(razao.endsWith(".")).toBe(true);
      }
    }
  });
});
