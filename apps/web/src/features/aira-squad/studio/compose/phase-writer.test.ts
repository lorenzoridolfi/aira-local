/** Quem escreve o documento da fase (spec `studio-salvar-fases-v3`, SF-10). */
import { describe, expect, it } from "vitest";

import type { ModuleFace } from "./page/phase-module";
import { ESCREVE_O_ORQUESTRADOR, participantesDaFase, quemEscreveDaFase } from "./phase-writer";

const ana: ModuleFace = { slug: "ana", name: "Ana", avatarSrc: "/ana.png" };
const beto: ModuleFace = { slug: "beto", name: "Beto" };
const MESA = { analista: [ana], critico: [beto] };

describe("quemEscreveDaFase", () => {
  it("um participante com `consolidate: none` escreve ele mesmo", () => {
    expect(quemEscreveDaFase({ participants: ["analista"], consolidate: "none" }, MESA, "Facilitador")).toEqual({
      slug: "ana",
      nome: "Ana",
      avatarSrc: "/ana.png",
    });
  });

  it("dois participantes, mesmo com `none`, é o orquestrador", () => {
    const r = quemEscreveDaFase({ participants: ["all"], consolidate: "none" }, MESA, "Facilitador");
    expect([r.slug, r.nome]).toEqual([ESCREVE_O_ORQUESTRADOR, "Facilitador"]);
  });

  it("consolidação que não é `none` é o orquestrador", () => {
    const r = quemEscreveDaFase({ participants: ["analista"], consolidate: "synthesize" }, MESA, "");
    expect([r.slug, r.nome]).toEqual([ESCREVE_O_ORQUESTRADOR, "Orquestrador"]);
  });

  it("sem participantes (fase do orquestrador) é o orquestrador", () => {
    expect(quemEscreveDaFase({ participants: [], consolidate: null }, MESA, "Facilitador").slug).toBe(
      ESCREVE_O_ORQUESTRADOR,
    );
  });

  it("participante endereçado pelo slug do agente também conta", () => {
    expect(quemEscreveDaFase({ participants: ["beto"], consolidate: "none" }, MESA, "").slug).toBe("beto");
  });
});

describe("participantesDaFase", () => {
  it("`all` traz a mesa inteira, com o assento de cada um", () => {
    expect(participantesDaFase(["all"], MESA)).toEqual([
      { roleId: "analista", face: ana },
      { roleId: "critico", face: beto },
    ]);
  });
});
