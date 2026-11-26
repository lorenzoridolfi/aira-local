import { describe, expect, it } from "vitest";
import {
  PLAN_NAV,
  activePlanBlock,
  blocoDoCampo,
  campoDoBloco,
  faseAbertaDoPlano,
  planBlockElementId,
  type BlockOffset,
} from "./plan-nav";

/* O destino do "Ir para o campo" desde que o canva saiu (2026-09-11): o nó que
   o achado aponta vira o slide do plano, e a fase, quando é uma. */
describe("campoDoBloco", () => {
  it("é o inverso de blocoDoCampo: cada bloco tem um nó de entrada no Code", () => {
    for (const bloco of ["sobre", "mesa", "processo", "entregavel", "verificacao"]) {
      expect(blocoDoCampo(campoDoBloco(bloco)).bloco).toBe(bloco);
    }
  });

  it("bloco desconhecido cai na identidade, como o anchor faz", () => {
    expect(campoDoBloco("qualquer")).toBe("def:identity");
  });
});

describe("blocoDoCampo", () => {
  const em = (bloco: string, fase: string | null = null) => ({ bloco, fase });

  it("fase vai ao Processo, com a fase aberta", () => {
    expect(blocoDoCampo("phase:sintese")).toEqual(em("processo", "sintese"));
    expect(blocoDoCampo("group:process")).toEqual(em("processo"));
  });

  it("assento e regras da mesa vão à Mesa; o resto da definição, ao Sobre", () => {
    expect(blocoDoCampo("cast:validator")).toEqual(em("mesa"));
    expect(blocoDoCampo("group:cast")).toEqual(em("mesa"));
    // A postura é "Regras do squad" (era "Regras da mesa") desde 11/09, abaixo da lista de quem senta.
    expect(blocoDoCampo("def:posture")).toEqual(em("mesa"));
    expect(blocoDoCampo("def:context")).toEqual(em("sobre"));
    expect(blocoDoCampo("def:identity")).toEqual(em("sobre"));
    expect(blocoDoCampo("group:def")).toEqual(em("sobre"));
  });

  it("verificação e entregável vão aos blocos deles", () => {
    expect(blocoDoCampo("result:gate")).toEqual(em("verificacao"));
    expect(blocoDoCampo("group:result")).toEqual(em("verificacao"));
    expect(blocoDoCampo("result:deliverable")).toEqual(em("entregavel"));
  });
});

/* Os cinco slides numa faixa de 800px de largura cada — o que o `PlanContent`
   mede no DOM real. Slide tem largura FIXA (é a área de leitura inteira), ao
   contrário dos blocos da coluna antiga, que tinham alturas diferentes. */
const LARGURA = 800;
const BLOCOS: BlockOffset[] = PLAN_NAV.map((item, i) => ({
  id: item.id,
  left: i * LARGURA,
}));

/** A faixa com um slide inteiro à vista. */
const faixa = (left: number) => ({ left, viewport: LARGURA });

describe("activePlanBlock", () => {
  it("no começo da faixa, acende o primeiro slide", () => {
    expect(activePlanBlock(BLOCOS, faixa(0))).toBe("sobre");
  });

  it("parado num slide, acende aquele slide", () => {
    expect(activePlanBlock(BLOCOS, faixa(2 * LARGURA))).toBe("processo");
    expect(activePlanBlock(BLOCOS, faixa(4 * LARGURA))).toBe("verificacao");
  });

  /* A régua do meio: é ela que faz o índice trocar junto com o olho durante o
     arrasto, em vez de esperar o snap terminar. */
  it("no meio do gesto, o índice já é do slide que está entrando", () => {
    // Um pixel antes da metade entre `sobre` e `mesa`, ainda é `sobre`.
    expect(activePlanBlock(BLOCOS, faixa(LARGURA / 2 - 1))).toBe("sobre");
    // Na metade exata, o slide que ocupa o meio da tela já é `mesa`.
    expect(activePlanBlock(BLOCOS, faixa(LARGURA / 2))).toBe("mesa");
  });

  /* O último slide tem a MESMA largura dos outros, então o snap o entrega
     inteiro e não precisa do caso especial de "chegou ao fim" que a coluna
     exigia (lá o último bloco era curto demais para cruzar a linha). */
  it("no fim da faixa, acende o último slide pela mesma régua", () => {
    expect(activePlanBlock(BLOCOS, faixa(4 * LARGURA))).toBe("verificacao");
  });

  /* Antes do primeiro layout o viewport ainda é 0. Sem o cuidado, uma régua
     que dependesse da largura acenderia qualquer coisa. */
  it("viewport ainda sem medida acende o primeiro, nunca o último", () => {
    expect(activePlanBlock(BLOCOS, { left: 0, viewport: 0 })).toBe("sobre");
  });

  it("sem slides medidos, não acende nada", () => {
    expect(activePlanBlock([], faixa(0))).toBeNull();
  });

  /* A lista e as âncoras saem da mesma fonte — um item de índice que desliza
     para lugar nenhum é pior que nenhum índice. */
  it("cada item do índice tem um id de âncora derivado dele", () => {
    expect(PLAN_NAV).toHaveLength(5);
    for (const item of PLAN_NAV) {
      expect(planBlockElementId(item.id)).toBe(`plano-bloco-${item.id}`);
    }
    // Os números são a ordem de pensamento da §6.5, e são 1..5 sem buraco:
    // `Pausas` saiu em 2026-09-10, o Entregável entrou no mesmo dia, e o
    // Orquestrador saiu em 11/09 (a postura foi para a Mesa, o roteiro para
    // a linha do orquestrador em cada fase).
    expect(PLAN_NAV.map((i) => i.numero)).toEqual([1, 2, 3, 4, 5]);
    expect(PLAN_NAV.map((i) => i.id)).toEqual([
      "sobre",
      "mesa",
      "processo",
      "entregavel",
      "verificacao",
    ]);
  });
});


describe("faseAbertaDoPlano", () => {
  const FASES = [
    { phaseId: "enquadramento" },
    { phaseId: "deliberacao" },
    { phaseId: "sintese" },
  ];

  it("sem escolha, vale a primeira", () => {
    expect(faseAbertaDoPlano(FASES, null)).toBe("enquadramento");
  });

  it("com escolha que existe, vale a escolha", () => {
    expect(faseAbertaDoPlano(FASES, "deliberacao")).toBe("deliberacao");
  });

  /* O caso que separa esta função de um `??`: a fase escolhida foi apagada, ou
     uma proposta trocou o processo inteiro. A fila cai para a primeira, e o
     galho da trilha tem de cair para a mesma — enquanto eram duas contas, a
     árvore ficava sem marca nenhuma com o formulário mostrando a fase 1. */
  it("com escolha que não existe mais, cai para a primeira", () => {
    expect(faseAbertaDoPlano(FASES, "fase-apagada")).toBe("enquadramento");
  });

  it("processo em branco não abre fase nenhuma", () => {
    expect(faseAbertaDoPlano([], "deliberacao")).toBeNull();
  });
});
