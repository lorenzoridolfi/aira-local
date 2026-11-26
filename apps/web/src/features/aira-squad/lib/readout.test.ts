import { describe, expect, it } from "vitest";
import {
  cleanRefs,
  conceptKey,
  deepCleanRefs,
  deliverableKind,
  isCrisisData,
  isOpportunityData,
  orderCommitteeMatrix,
  refsDoTexto,
  toParagraphs,
} from "./readout";
import type { DeliverableData, ReadoutCriterio, ReadoutMatrizRow } from "./squad-engine";

/* toParagraphs é a única lógica não-trivial do módulo: o motor devolve os
   resumos de fase num bloco corrido e a quebra em parágrafos é nossa. O que
   estes testes protegem é justamente onde uma regex ingênua erra — abreviação,
   citação de fonte com ".md", decimal e markdown estruturado. */

describe("toParagraphs", () => {
  const frase = (n: number) => `Esta é a frase número ${n} do bloco corrido.`;

  it("devolve lista vazia para texto ausente ou em branco", () => {
    expect(toParagraphs(undefined)).toEqual([]);
    expect(toParagraphs(null)).toEqual([]);
    expect(toParagraphs("   \n  ")).toEqual([]);
  });

  it("texto curto (≤ 3 frases) volta como um parágrafo só", () => {
    const curto = [frase(1), frase(2)].join(" ");
    expect(toParagraphs(curto)).toEqual([curto]);
  });

  it("agrupa de 3 em 3 frases quando o bloco é corrido", () => {
    const corrido = [1, 2, 3, 4, 5, 6, 7].map(frase).join(" ");
    const paras = toParagraphs(corrido);
    expect(paras).toHaveLength(3);
    expect(paras[0]).toBe([frase(1), frase(2), frase(3)].join(" "));
    expect(paras[2]).toBe(frase(7));
    // nada se perde na quebra
    expect(paras.join(" ")).toBe(corrido);
  });

  it("respeita o tamanho de parágrafo pedido", () => {
    const corrido = [1, 2, 3, 4].map(frase).join(" ");
    expect(toParagraphs(corrido, 2)).toHaveLength(2);
  });

  it("quebras que o motor já mandou vencem a heurística", () => {
    const comQuebra = `${frase(1)}\n\n${[2, 3, 4, 5].map(frase).join(" ")}`;
    const paras = toParagraphs(comQuebra);
    expect(paras).toHaveLength(2);
    expect(paras[0]).toBe(frase(1));
  });

  it("não quebra no ponto de uma citação de fonte", () => {
    // O padrão real do motor: "[fonte: setor-financeiro/arquivo.md]".
    const texto =
      "A SPOC é canal de dados [fonte: setor-financeiro/estrutura-e-regulacao.md]. " +
      "O gargalo não é tecnologia [fonte: setor-financeiro/white-spaces.md]. " +
      "A oportunidade é detectar lacunas [fonte: setor-financeiro/tensoes.md]. " +
      "Há registro de 0/20 instituições avaliadas.";
    const paras = toParagraphs(texto);
    expect(paras).toHaveLength(2);
    // o ".md" no meio do colchete nunca vira início de parágrafo
    expect(paras.some((p) => p.startsWith("md]"))).toBe(false);
    expect(paras[1]).toBe("Há registro de 0/20 instituições avaliadas.");
  });

  it("não quebra em abreviação nem em decimal", () => {
    const texto =
      "O sizing usou 1.5 milhão de contas como base. O modelo cobre PF e PJ, ex. " +
      "cartões e seguros. A margem ficou em 2.3 pontos. Falta validar o custo.";
    const paras = toParagraphs(texto);
    // 4 frases → 2 parágrafos; nenhum começa em "cartões" (a abreviação "ex.")
    expect(paras).toHaveLength(2);
    expect(paras.some((p) => p.startsWith("cartões"))).toBe(false);
    expect(paras.some((p) => p.startsWith("5 milhão"))).toBe(false);
  });

  it("markdown estruturado passa inteiro (a estrutura é o conteúdo)", () => {
    const lista = "Conceitos avaliados:\n- Crédito por recebíveis\n- BNPL B2B\n- Antecipação";
    expect(toParagraphs(lista)).toEqual([lista]);
  });
});

/* A matriz nasce na ordem canônica que a receita pede ao modelo (Setorial na
   frente) e é exibida na ordem de leitura das lentes — a mesma dos chips por
   conceito. O que estes testes travam é o par: reordenar o critério SEM levar a
   célula junto trocaria a nota de coluna, que é pior do que a ordem errada. */
describe("orderCommitteeMatrix", () => {
  const crit = (...nomes: string[]): ReadoutCriterio[] =>
    nomes.map((nome) => ({ nome, peso: 1 }));
  const linha = (...celulas: (number | string)[]): ReadoutMatrizRow[] => [
    { ideia: "conceito", vencedora: false, celulas, total: 10 },
  ];

  it("as 6 lentes canônicas saem na ordem de leitura, com Setorial no fim", () => {
    const { criterios } = orderCommitteeMatrix(
      crit("Setorial", "Cliente", "Crescimento", "Viabilidade", "Parceria", "Regulatória"),
      [],
    );
    expect(criterios.map((c) => c.nome)).toEqual([
      "Cliente",
      "Crescimento",
      "Viabilidade",
      "Parceria",
      "Regulatória",
      "Setorial",
    ]);
  });

  it("a célula acompanha o critério — a nota não troca de coluna", () => {
    const { criterios, matriz } = orderCommitteeMatrix(
      crit("Ajuste setorial", "Viabilidade técnica"),
      linha(5, 4),
    );
    expect(criterios.map((c) => c.nome)).toEqual(["Viabilidade técnica", "Ajuste setorial"]);
    expect(matriz[0].celulas).toEqual([4, 5]);
  });

  it("casa por radical: nome no masculino cai na mesma lente", () => {
    const { criterios } = orderCommitteeMatrix(crit("Setorial", "Impacto regulatório"), []);
    expect(criterios.map((c) => c.nome)).toEqual(["Impacto regulatório", "Setorial"]);
  });

  it("critério fora do catálogo vai para o fim, mantendo a ordem relativa", () => {
    const { criterios, matriz } = orderCommitteeMatrix(
      crit("Prazo", "Cliente", "Custo"),
      linha(1, 2, 3),
    );
    expect(criterios.map((c) => c.nome)).toEqual(["Cliente", "Prazo", "Custo"]);
    expect(matriz[0].celulas).toEqual([2, 1, 3]);
  });

  it("linha mais curta que a legenda vira '·', nunca 0 — nota inventada é pior", () => {
    const { matriz } = orderCommitteeMatrix(crit("Setorial", "Cliente"), linha(5));
    expect(matriz[0].celulas).toEqual(["não disponível", 5]);
  });

  it("já na ordem: devolve os mesmos arrays, sem cópia", () => {
    const criterios = crit("Cliente", "Setorial");
    const matriz = linha(3, 4);
    const out = orderCommitteeMatrix(criterios, matriz);
    expect(out.criterios).toBe(criterios);
    expect(out.matriz).toBe(matriz);
  });
});

/* A higiene de proveniência é o que separa o dado (que guarda a trilha de
   grounding do quality-gate) da tela (onde caminho interno lê como debug). Os
   testes abaixo travam os dois lados: o que some do texto, e o que sobrevive
   como referência navegável. */

describe("cleanRefs", () => {
  it("tira a tag de fonte sem deixar espaço órfão antes da pontuação", () => {
    expect(cleanRefs("O consignado cresceu [fonte: setor-financeiro/credito.md].")).toBe(
      "O consignado cresceu.",
    );
  });

  it("premissa vira texto entre parênteses — é declaração, não caminho", () => {
    expect(cleanRefs("Adoção de 30% [premissa: base 2025]")).toBe(
      "Adoção de 30% (premissa: base 2025)",
    );
  });

  it("texto sem tag nenhuma passa intacto", () => {
    expect(cleanRefs("Nada a limpar aqui")).toBe("Nada a limpar aqui");
  });
});

describe("refsDoTexto", () => {
  it("colhe o documento citado, na ordem, sem repetir", () => {
    const texto =
      "A [fonte: setor-financeiro/pix.md] e de novo [fonte: setor-financeiro/pix.md], " +
      "mais [fonte: setor-financeiro/bnpl.md].";
    expect(refsDoTexto(texto)).toEqual(["setor-financeiro/pix.md", "setor-financeiro/bnpl.md"]);
  });

  it("uma tag com várias fontes separa por ';' e descarta o prefixo repetido", () => {
    const texto = "[fonte: setor-financeiro/a.md; fonte: setor-financeiro/b.md]";
    expect(refsDoTexto(texto)).toEqual(["setor-financeiro/a.md", "setor-financeiro/b.md"]);
  });

  it("citação de registro da sessão NÃO vira chip — não há documento para abrir", () => {
    expect(refsDoTexto("[fonte: Priorização, Eliminados pela lente Regulatória]")).toEqual([]);
  });

  it("entrada que não é string devolve lista vazia", () => {
    expect(refsDoTexto(undefined)).toEqual([]);
    expect(refsDoTexto(42)).toEqual([]);
  });
});

describe("deepCleanRefs", () => {
  it("limpa toda folha string da árvore e preserva número e booleano", () => {
    const entrada = {
      titulo: "Consignado [fonte: setor-financeiro/credito.md]",
      score: 87,
      vencedora: true,
      itens: ["um [fonte: setor-financeiro/a.md]", "dois"],
    };
    expect(deepCleanRefs(entrada)).toEqual({
      titulo: "Consignado",
      score: 87,
      vencedora: true,
      itens: ["um", "dois"],
    });
  });
});

describe("conceptKey", () => {
  it("casa o mesmo conceito escrito com acento, caixa e prefixo de cluster", () => {
    expect(conceptKey("G1, Crédito Consignado")).toBe(conceptKey("credito consignado"));
  });

  it("entrada que não é string vira chave vazia", () => {
    expect(conceptKey(null)).toBe("");
  });
});

/* deliverableKind despacha pela receita declarada pelo motor (`meta.recipe`) e
   só cai na forma do JSON como legado. O caso que importa: `riscos` + `decisao`
   NÃO são exclusivos do comitê de oportunidades — sem a receita, qualquer
   entregável com essas duas chaves renderizava no componente errado, sem erro. */

describe("deliverableKind", () => {
  const meta = (recipe?: string) => ({
    squad: "t",
    question: "q",
    orchestrator: "o",
    date: "d",
    members: [],
    recipe,
  });
  const asData = (d: object) => d as unknown as DeliverableData;

  it("nulo é desconhecido", () => {
    expect(deliverableKind(null)).toBe("unknown");
    expect(deliverableKind(undefined)).toBe("unknown");
  });

  it("a receita declarada vence a forma", () => {
    // Forma de comitê (riscos + decisao) com receita de crise: é crise.
    const d = asData({ meta: meta("crisis-committee"), riscos: {}, decisao: {} });
    expect(deliverableKind(d)).toBe("crisis");
    expect(isCrisisData(d)).toBe(true);
    expect(isOpportunityData(d)).toBe(false);
  });

  it("mapeia cada receita do motor para o componente nativo", () => {
    expect(deliverableKind(asData({ meta: meta("opportunity-committee") }))).toBe("opportunity");
    expect(deliverableKind(asData({ meta: meta("ideation-workshop-v3") }))).toBe("ideation");
    expect(deliverableKind(asData({ meta: meta("concept-ideation-sprint") }))).toBe("concept-sprint");
  });

  it("sem receita (sessão antiga), discrimina pela forma como antes", () => {
    expect(deliverableKind(asData({ meta: meta(), riscos: {}, decisao: {} }))).toBe("opportunity");
    expect(deliverableKind(asData({ meta: meta(), sintese: {}, decisao: {}, plano: {} }))).toBe(
      "ideation",
    );
    expect(deliverableKind(asData({ meta: meta(), matriz_impacto: [], cenario: {} }))).toBe("crisis");
    expect(deliverableKind(asData({ meta: meta(), territorios: [], decisao: {} }))).toBe(
      "concept-sprint",
    );
    expect(deliverableKind(asData({ meta: meta() }))).toBe("unknown");
  });

  it("receita sem componente nativo cai na forma, não em desconhecido", () => {
    const d = asData({ meta: meta("decision-council"), sintese: {}, decisao: {}, plano: {} });
    expect(deliverableKind(d)).toBe("ideation");
  });
});
