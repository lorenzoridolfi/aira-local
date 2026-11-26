/**
 * Os direitos do orquestrador (prancha 02, bloco 5). O que se pina aqui é o que
 * o desenho decidiu e o código pode desfazer sem ninguém ver:
 *  - ausente é NENHUM, e não "os dois de sempre";
 *  - o teto anda com os desvios (não é campo independente);
 *  - a ordem da lista é a da definição, para tela e canvas lerem igual.
 */

import { describe, it, expect } from "vitest";
import type { StudioSquad } from "../lib/studio-types";
import {
  ORCHESTRATOR_RIGHTS,
  TETO_PADRAO,
  deviationSummary,
  isAllowed,
  rightsOf,
  setCeiling,
  toggleRight,
} from "./orchestrator-rights";

const base = { slug: "s", name: "S" } as StudioSquad;

describe("orchestrator-rights", () => {
  it("squad sem o campo não tem desvio nenhum", () => {
    expect(rightsOf(base)).toEqual({ allowed: [], ceiling: 0 });
    for (const d of ORCHESTRATOR_RIGHTS) expect(isAllowed(base, d.id)).toBe(false);
    expect(deviationSummary(base)).toBe("O orquestrador segue o plano à risca.");
  });

  it("ligar o primeiro desvio traz o teto padrão junto", () => {
    const depois = toggleRight(base, "deepen", true);
    expect(depois.orchestratorRights).toEqual({ allowed: ["deepen"], ceiling: TETO_PADRAO });
    // O squad de entrada não foi tocado.
    expect(base.orchestratorRights).toBeUndefined();
  });

  it("desligar o último devolve o teto a zero", () => {
    const um = toggleRight(base, "redo", true);
    const nenhum = toggleRight(um, "redo", false);
    expect(nenhum.orchestratorRights).toEqual({ allowed: [], ceiling: 0 });
  });

  it("ligar o segundo não mexe no teto já escolhido", () => {
    const um = setCeiling(toggleRight(base, "deepen", true), 7);
    const dois = toggleRight(um, "redo", true);
    expect(dois.orchestratorRights?.ceiling).toBe(7);
  });

  it("a ordem é a da definição, não a de quem clicou", () => {
    const depois = toggleRight(toggleRight(base, "add-phase", true), "deepen", true);
    expect(depois.orchestratorRights?.allowed).toEqual(["deepen", "add-phase"]);
  });

  it("ligar o que já está ligado devolve o mesmo objeto", () => {
    const um = toggleRight(base, "deepen", true);
    expect(toggleRight(um, "deepen", true)).toBe(um);
    expect(toggleRight(base, "deepen", false)).toBe(base);
  });

  it("teto sem desvio ligado não existe, e com desvio nunca é zero", () => {
    expect(setCeiling(base, 5)).toBe(base);
    const um = toggleRight(base, "deepen", true);
    expect(setCeiling(um, 0).orchestratorRights?.ceiling).toBe(1);
    expect(setCeiling(um, -3).orchestratorRights?.ceiling).toBe(1);
  });

  it("a frase do canvas lista os verbos ligados e o teto", () => {
    const dois = toggleRight(toggleRight(base, "deepen", true), "redo", true);
    expect(deviationSummary(dois)).toBe(
      "Aprofundar um ponto · Refazer uma fase · teto de 3 por sessão",
    );
  });

  it("nenhuma frase da lista tem CAPSLOCK", () => {
    for (const d of ORCHESTRATOR_RIGHTS) {
      const letras = `${d.label}${d.hint}`.replace(/[^a-zA-ZÀ-ÿ]/g, "");
      expect(letras).not.toBe(letras.toUpperCase());
    }
  });
});
