/**
 * field-anchor — o mapa fieldPath → nó da árvore que sustenta o "Ir para o
 * campo" de cada achado.
 *
 * O módulo promete que "um fieldPath novo sem regra cai no nó de GRUPO mais
 * próximo, nunca em lugar nenhum". O teste existe para cobrar essa promessa:
 * cada família de `fieldPath` que `studio-validate.ts` emite tem de chegar num
 * nó que a árvore desenha de fato (`compose-tree.ts`).
 */

import { describe, it, expect } from "vitest";

import { anchorForFieldPath } from "./field-anchor";

describe("elenco", () => {
  it("com assento vai para o nó do assento; sem assento, para o grupo", () => {
    expect(anchorForFieldPath("elenco.validator")).toBe("cast:validator");
    expect(anchorForFieldPath("elenco.validator.agente")).toBe("cast:validator");
    expect(anchorForFieldPath("elenco")).toBe("group:cast");
  });
});

describe("fases", () => {
  it("achado do squad inteiro vai para o grupo; achado de uma fase, para ela", () => {
    expect(anchorForFieldPath("fases.participacao")).toBe("group:process");
    expect(anchorForFieldPath("fases")).toBe("group:process");
    expect(anchorForFieldPath("fases.2.inject.prior")).toBe("phase:2");
  });
});

describe("processo", () => {
  /* O erro "O processo não tem fases" nasceu em 2026-09-08
     (`studio-validate.ts`) com `fieldPath: "processo"`, e caía no `return`
     final do módulo: "Ir para o campo" levava para a Definição. */
  it("vai para o grupo Processo, e não para a Definição", () => {
    expect(anchorForFieldPath("processo")).toBe("group:process");
  });
});

describe("resultado", () => {
  it("verificação e entregável têm nó próprio", () => {
    expect(anchorForFieldPath("verificacao.criterio")).toBe("result:gate");
    expect(anchorForFieldPath("quality_gate.rubric")).toBe("result:gate");
    expect(anchorForFieldPath("entregavel.componentes.matriz")).toBe("result:deliverable");
    expect(anchorForFieldPath("readout")).toBe("result:deliverable");
  });
});

describe("definição", () => {
  it("contexto e postura têm nó próprio; o resto do manifesto cai na identidade", () => {
    expect(anchorForFieldPath("contexto.comum")).toBe("def:context");
    expect(anchorForFieldPath("postura")).toBe("def:posture");
    expect(anchorForFieldPath("name")).toBe("def:identity");
    expect(anchorForFieldPath("chave_que_ainda_nao_existe")).toBe("def:identity");
  });
});
