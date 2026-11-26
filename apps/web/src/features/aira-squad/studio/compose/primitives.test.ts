/**
 * As formas de interação — as FAMÍLIAS do PRD §4.1, que é o que a tela mostra.
 *
 * O motor já dizia isso (`v2/engine/models.py`, N2.9: "a UI fala a família; o
 * motor mapeia"): o PRD define seis primitivas e o corpus usa oito slugs, todos
 * especializações de três delas. O que estes testes protegem é o preço disso —
 * escolher uma família NÃO PODE achatar o slug que a fase já tem, porque o
 * motor lê o slug (tarefa padrão, unidade de registro, teto por unidade e o
 * mapa do entregável são todos chaveados por ele).
 */

import { describe, it, expect } from "vitest";

import {
  FAMILY_HINT,
  FAMILY_ICON,
  FAMILY_LABEL,
  formaIcon,
  formaLabel,
  formasOferecidas,
  primitiveFamily,
  slugParaFamilia,
} from "./primitives";

describe("as formas de interação", () => {
  it("hoje se escolhe entre as duas que o corpus roda; elicit não é uma delas", () => {
    expect(formasOferecidas("parallel-inquiry")).toEqual(["fanout", "converge"]);
    expect(formasOferecidas("parallel-inquiry")).not.toContain("elicit");
  });

  it("a fase que já usa uma forma de v2 continua podendo voltar a ela", () => {
    // As 2 fases `round-robin` do corpus: a lista mostra "Em turnos" porque é o
    // que elas SÃO — tirar da lista faria a troca ser um caminho só de ida.
    expect(formasOferecidas("round-robin")).toEqual(["fanout", "converge", "rounds"]);
  });

  it("escolher a família que a fase já tem não mexe no dado", () => {
    // O caso que mata: `anonymous-peer-review` é fanout, e reescrevê-lo como
    // `parallel-inquiry` trocaria "critique as ideias" por "analise o desafio".
    expect(slugParaFamilia("anonymous-peer-review", "fanout")).toBeNull();
    expect(slugParaFamilia("converge-cluster", "converge")).toBeNull();
  });

  it("trocar de família escreve um slug REAL do corpus, nunca o nome da família", () => {
    for (const familia of ["fanout", "converge", "rounds"] as const) {
      const slug = slugParaFamilia("synthesis", familia);
      if (familia === "converge") {
        expect(slug).toBeNull();
        continue;
      }
      expect(slug).not.toBeNull();
      expect(slug).not.toBe(familia);
      // …e o slug escrito é mesmo daquela família.
      expect(primitiveFamily(slug!)).toBe(familia);
    }
  });

  it("cada família tem nome e desenho próprios, e nenhum se repete", () => {
    const familias = formasOferecidas("round-robin");
    expect(new Set(familias.map((f) => FAMILY_LABEL[f])).size).toBe(familias.length);
    expect(new Set(familias.map((f) => FAMILY_ICON[f])).size).toBe(familias.length);
  });

  it("a fase fala pela família: as três fanout que abrem lentes dizem a mesma coisa", () => {
    const fanout = ["parallel-inquiry", "parallel-diverge", "anonymous-peer-review"];
    expect(new Set(fanout.map(formaLabel))).toEqual(new Set(["Em paralelo, sem se ver"]));
    expect(new Set(fanout.map(formaIcon)).size).toBe(1);
  });

  it("a triagem não se diz em paralelo: ela roda só com o orquestrador", () => {
    // `frame-challenge` continua `fanout` na família (o modo dele é abrir), mas
    // onde a tela mostra a forma ele diz "Triagem", com desenho próprio.
    expect(primitiveFamily("frame-challenge")).toBe("fanout");
    expect(formaLabel("frame-challenge")).toBe("Triagem");
    const icones = [...Object.values(FAMILY_ICON), formaIcon("delphi-round")];
    expect(icones).not.toContain(formaIcon("frame-challenge"));
  });

  it("toda forma tem tooltip, e ele não repete o nome visível", () => {
    for (const familia of Object.keys(FAMILY_LABEL) as (keyof typeof FAMILY_LABEL)[]) {
      const dica = FAMILY_HINT[familia];
      expect(dica.trim()).not.toBe("");
      expect(dica).not.toContain(FAMILY_LABEL[familia]);
      // Tooltip de uma frase, até 15 palavras (régua do aira-ux-writing).
      expect(dica.split(/\s+/).length).toBeLessThanOrEqual(15);
    }
  });

  it("primitiva de um corpus futuro mostra o próprio slug e um ícone neutro", () => {
    expect(formaLabel("delphi-round")).toBe("delphi-round");
    expect(formaIcon("delphi-round")).toBe(formaIcon("outra-que-nao-existe"));
    expect(formaIcon("delphi-round")).not.toBe(FAMILY_ICON.fanout);
  });
});
