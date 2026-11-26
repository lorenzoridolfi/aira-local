/**
 * As linhas de "quem participa" — uma PESSOA por linha, como no nó Agentes.
 *
 * O caso que manda aqui é o assento partilhado: em 4 dos 7 squads do corpus
 * todos os agentes sentam no MESMO assento (`panelist · 3`, `· 4`, `· 6`). Até
 * 10/09 a marca e o texto eram do assento, e por isso os três painelistas
 * entravam e saíam juntos e diziam a mesma coisa. Agora cada linha responde por
 * si, endereçada pelo SLUG de quem senta (`addr`), e a leitura ainda entende a
 * forma antiga para que nenhuma receita precise ser reescrita.
 */

import { describe, it, expect } from "vitest";

import { seatRows, toggleSeatRow, writeSeatTask } from "./phase-seats";
import type { ModuleFace } from "../page/phase-module";
import type { PhaseSpec, StudioRecipeRole } from "../../lib/studio-types";

const assento = (roleId: string, ordinal: number): StudioRecipeRole => ({
  roleId,
  archetype: "",
  hint: "",
  minCount: null,
  maxCount: null,
  ordinal,
});

const rosto = (slug: string): ModuleFace => ({ slug, name: slug });

/** Um spec mínimo: só o que estas funções leem e escrevem. */
const spec = (p: Partial<PhaseSpec>): PhaseSpec =>
  ({ participants: [], tasks: {}, ...p }) as PhaseSpec;

const PAINEL = { panelist: [rosto("ana"), rosto("bruno"), rosto("cida")] };
const UM_ASSENTO = [assento("panelist", 1)];

describe("seatRows", () => {
  it("um assento com três agentes vira três linhas, cada uma com o seu endereço", () => {
    const linhas = seatRows({ participants: ["panelist"] }, UM_ASSENTO, PAINEL);
    expect(linhas.map((l) => l.face?.slug)).toEqual(["ana", "bruno", "cida"]);
    expect(linhas.every((l) => l.roleId === "panelist")).toBe(true);
    expect(linhas.every((l) => l.shared === 3)).toBe(true);
    // O endereço é o SLUG: é por ele que a fase marca e escreve desde 10/09.
    expect(linhas.map((l) => l.addr)).toEqual(["ana", "bruno", "cida"]);
    // A chave distingue as pessoas; o assento sozinho não distinguiria nada.
    expect(new Set(linhas.map((l) => l.key)).size).toBe(3);
  });

  it("assento sem ninguém sentado é uma linha só, e ela endereça o assento", () => {
    const linhas = seatRows({ participants: [] }, [assento("validator", 1)], {});
    expect(linhas).toHaveLength(1);
    expect(linhas[0].face).toBeUndefined();
    expect(linhas[0].addr).toBe("validator");
    expect(linhas[0].shared).toBe(0);
    expect(linhas[0].participates).toBe(false);
  });

  it("`participants: [assento]` é a forma antiga, e abre todo mundo marcado", () => {
    const linhas = seatRows({ participants: ["panelist"] }, UM_ASSENTO, PAINEL);
    expect(linhas.every((l) => l.participates)).toBe(true);
  });

  it("`participants: [slug]` é a forma nova, e traz só quem está lá", () => {
    const linhas = seatRows({ participants: ["ana", "cida"] }, UM_ASSENTO, PAINEL);
    expect(linhas.filter((l) => l.participates).map((l) => l.addr)).toEqual(["ana", "cida"]);
  });

  it("`all` é todo o elenco, e nenhuma linha fica de fora", () => {
    const linhas = seatRows({ participants: ["all"] }, UM_ASSENTO, PAINEL);
    expect(linhas.every((l) => l.participates)).toBe(true);
  });

  it("a tarefa do assento é herdada por quem não tem a sua", () => {
    const linhas = seatRows(
      { participants: ["panelist"], tasks: { panelist: "fale pela lente", bruno: "provoque" } },
      UM_ASSENTO,
      PAINEL,
    );
    expect(linhas.map((l) => l.task)).toEqual([
      "fale pela lente",
      "provoque",
      "fale pela lente",
    ]);
  });

  it("a ordem é a do elenco, e dentro do assento a de quem senta", () => {
    const linhas = seatRows(
      { participants: [] },
      [assento("a", 1), assento("b", 2)],
      { a: [rosto("um"), rosto("dois")], b: [rosto("tres")] },
    );
    expect(linhas.map((l) => l.key)).toEqual(["a:um", "a:dois", "b:tres"]);
  });

  it("elenco vazio não inventa linha", () => {
    expect(seatRows({ participants: [] }, [], {})).toEqual([]);
  });
});

describe("toggleSeatRow", () => {
  it("tirar uma pessoa do assento antigo deixa as outras dentro", () => {
    const s = spec({ participants: ["panelist"] });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    const depois = toggleSeatRow(s, linhas, "bruno");
    expect(depois.participants).toEqual(["ana", "cida"]);
    // E a lista relida diz o mesmo: era este o bug de 10/09.
    const relidas = seatRows(depois, UM_ASSENTO, PAINEL);
    expect(relidas.map((l) => l.participates)).toEqual([true, false, true]);
  });

  it("marcar uma pessoa não marca quem divide o assento com ela", () => {
    const s = spec({ participants: [] });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    const depois = toggleSeatRow(s, linhas, "ana");
    expect(depois.participants).toEqual(["ana"]);
    expect(seatRows(depois, UM_ASSENTO, PAINEL).map((l) => l.participates)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("`all` sobrevive enquanto ninguém fica de fora, e cai quando alguém sai", () => {
    const s = spec({ participants: ["all"] });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    // Desmarcar e remarcar a mesma pessoa NÃO devolve o `all`: a lista
    // explícita é o que sobrou, e é o que o arquivo passa a dizer.
    const semAna = toggleSeatRow(s, linhas, "ana");
    expect(semAna.participants).toEqual(["bruno", "cida"]);
    // Já num spec que continua `all`, mexer no que já está dentro não o troca.
    const aindaTodos = toggleSeatRow(
      spec({ participants: ["all", "sintetizador"] }),
      seatRows({ participants: ["all", "sintetizador"] }, UM_ASSENTO, PAINEL).map((l) => ({
        ...l,
        participates: l.addr !== "ana",
      })),
      "ana",
    );
    expect(aindaTodos.participants).toEqual(["all", "sintetizador"]);
  });

  it("símbolo do motor não é gente da mesa, e fica onde está", () => {
    const s = spec({ participants: ["panelist", "sintetizador"] });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    expect(toggleSeatRow(s, linhas, "ana").participants).toEqual([
      "bruno",
      "cida",
      "sintetizador",
    ]);
  });

  it("sair leva a tarefa própria junto — tarefa órfã não executa", () => {
    const s = spec({ participants: ["ana", "bruno"], tasks: { ana: "provoque" } });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    const depois = toggleSeatRow(s, linhas, "ana");
    expect(depois.tasks).toEqual({});
    expect(depois.participants).toEqual(["bruno"]);
  });
});

describe("writeSeatTask", () => {
  it("escrever para uma desfaz a herança do assento, e não muda as outras", () => {
    const s = spec({ participants: ["panelist"], tasks: { panelist: "fale pela lente" } });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    const depois = writeSeatTask(s, linhas, "bruno", "provoque o grupo");
    expect(depois.tasks).toEqual({
      ana: "fale pela lente",
      bruno: "provoque o grupo",
      cida: "fale pela lente",
    });
    // A chave do assento sai: a partir daqui a fase fala com agentes.
    expect(depois.tasks.panelist).toBeUndefined();
  });

  it("salvar vazio APAGA a chave, e não grava string em branco", () => {
    const s = spec({ participants: ["ana"], tasks: { ana: "provoque" } });
    const linhas = seatRows(s, UM_ASSENTO, PAINEL);
    expect(writeSeatTask(s, linhas, "ana", "   ").tasks).toEqual({});
  });

  it("assento vago escreve em si mesmo, porque não há slug a que endereçar", () => {
    const roles = [assento("validator", 1)];
    const s = spec({ participants: ["validator"] });
    const linhas = seatRows(s, roles, {});
    expect(writeSeatTask(s, linhas, "validator", "questione tudo").tasks).toEqual({
      validator: "questione tudo",
    });
  });
});
