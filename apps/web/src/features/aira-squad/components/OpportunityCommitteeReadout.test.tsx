import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { opportunityFixture } from "@/features/dev/readout-fixtures";
import type { OpportunityCommitteeData } from "../lib/squad-engine";
import { OpportunityCommitteeReadout } from "./OpportunityCommitteeReadout";
import { ReadoutPrintContext } from "./readout-print-context";

/* O fixture não traz primeira ação / critério (campos opcionais da receita);
   o alinhamento desses dois cards só se verifica com eles presentes. */
const data: OpportunityCommitteeData = {
  ...opportunityFixture,
  recomendacao: {
    ...opportunityFixture.recomendacao,
    primeira_acao: {
      acao: "Fechar a parceria BaaS antes de escrever qualquer linha de código.",
      responsavel: "Diretoria de Produtos PJ",
      recursos: "Time de parcerias e jurídico regulatório",
    },
    criterio_de_sucesso: {
      hipotese: "Recebíveis convertem melhor que conta garantida no mesmo público.",
      o_que_medir: "conversão sobre elegíveis acionados",
      comparado_a: "a régua de crédito atual",
      direcao: "conversão maior e inadimplência não pior",
    },
  },
};

/* Renderiza em modo impressão: as abas viram capítulos em sequência, então
   recomendação (primeira ação, riscos) e mapa (conceitos) coexistem no DOM. */
function renderAll() {
  render(
    <ReadoutPrintContext.Provider value={true}>
      <OpportunityCommitteeReadout data={data} />
    </ReadoutPrintContext.Provider>,
  );
}

/* Um número que abre um card é um MARCADOR, como o ícone: ele ocupa a coluna da
   esquerda e o texto — título e corpo — corre na coluna ao lado. O que estes
   testes travam é o corpo dentro da coluna do texto; sem isso ele encosta na
   borda do card e passa por baixo do número (o defeito reportado em 2026-08-07).
   Os valores de recuo em si são do INDENT (ExpandableCard.test.tsx). */
describe("OpportunityCommitteeReadout — número como marcador, corpo na coluna do texto", () => {
  it("risco por oportunidade: o corpo recua pela coluna do número, não pela borda", () => {
    renderAll();
    const regulatorio = screen.getAllByText(/Exige licença SCD/)[0];
    expect(regulatorio.closest(".pl-8")).not.toBeNull();
  });

  /* O card de conceito trocou o número pelo CatDot (o bullet da matriz), então
     o recuo dele é o do marcador DOT — a régua muda de valor, não de regra: o
     corpo continua alinhado pela esquerda do título. */
  it("conceito priorizado: o corpo recua pela coluna do bullet", () => {
    renderAll();
    const conceito = screen.getAllByText(/Antecipação com dados de fluxo/)[0];
    expect(conceito.closest(".pl-7")).not.toBeNull();
    expect(conceito.closest(".pl-8")).toBeNull();
  });

  it("o número vive numa coluna de largura fixa (w-6), como um ícone", () => {
    renderAll();
    // Sem largura fixa o recuo mudaria com a quantidade de dígitos e o card 10
    // sairia da régua do card 9.
    const marcadores = document.querySelectorAll(".tabular-nums.w-6.shrink-0");
    expect(marcadores.length).toBeGreaterThan(0);
  });

  it("primeira ação e critério: o corpo alinha pelo rótulo, não pelo ícone", () => {
    renderAll();
    expect(screen.getByText(/Fechar a parceria BaaS/).closest(".pl-5")).not.toBeNull();
    expect(screen.getByText(/Recebíveis convertem melhor/).closest(".pl-5")).not.toBeNull();
    // as metas do card seguem o corpo, não voltam para a borda (texto exclusivo
    // do card: o responsável também aparece na tabela do plano de ação)
    expect(
      screen.getByText(/Time de parcerias e jurídico regulatório/).closest(".pl-5"),
    ).not.toBeNull();
  });

  /* "Ideias descartadas" é lista numerada: o número ocupa a COLUNA DO ÍCONE do
     cabeçalho e o texto cai sob o TÍTULO. O contrato de alinhamento é o mesmo
     de sempre, mas o dono mudou de novo — saiu do recuo do card (`marker`) e
     passou para a coluna-espaçador dentro de cada item. A numeração é do CARD,
     não da página: começa em 1 mesmo com as listas de risco numeradas acima. */
  it("ideias descartadas: o número na coluna do ícone, o texto na do título", () => {
    renderAll();
    const detalhe = screen.getByText(/Motor de risco imaturo/);
    // o recuo do marcador saiu de cena: quem abre a coluna é o número
    expect(detalhe.closest(".pl-6")).toBeNull();
    const linha = detalhe.closest("li");
    expect(linha).toHaveClass("flex", "gap-2");
    // w-4 + gap-2 = a mesma medida do SectionHeader (ícone size-4 + gap-2)
    const numero = linha?.querySelector(".w-4.shrink-0");
    expect(numero?.textContent).toBe("1.");
  });

  /* Sem hover de propósito: a linha ainda não é clicável, e realce em algo
     inerte promete uma ação inexistente. A caixa do item permanece — é a área
     do alvo futuro, então quando virar botão o estado entra sem reflow. */
  it("o item não anuncia interação que ainda não existe", () => {
    renderAll();
    const linha = screen.getByText(/Motor de risco imaturo/).closest("li");
    expect(linha?.className).not.toMatch(/hover:/);
  });

  it("mas guarda a caixa do alvo futuro", () => {
    renderAll();
    const linha = screen.getByText(/Motor de risco imaturo/).closest("li");
    expect(linha).toHaveClass("-mx-2", "rounded-md", "px-2", "py-1");
  });

  /* O título é da SEÇÃO, não do card (decisão do Edu, 2026-08-12): sai como
     heading acima da caixa, na mesma forma dos riscos logo acima. E o card
     deixou de ser accordion — sem nada abaixo dele para proteger da dobra, a
     lista inteira fica à vista. */
  it("ideias descartadas: o título fica FORA do card, e a lista não colapsa", () => {
    renderAll();
    const titulo = screen.getByText("Ideias descartadas");
    expect(titulo.tagName).toBe("H3");
    expect(titulo.closest(".rounded-xl")).toBeNull();
    expect(titulo.closest("[aria-expanded]")).toBeNull();
    // o item vive na caixa, o título não
    expect(screen.getByText(/Motor de risco imaturo/).closest(".rounded-xl")).not.toBeNull();
  });

  /* O descarte fecha a aba (decisão do Edu, 2026-08-12): vem depois dos riscos,
     que até então eram o último bloco. Ordem é decisão de leitura, não acidente
     de JSX — sem teste, um reordenamento passa no diff sem ninguém notar. */
  it("as ideias descartadas são o ÚLTIMO bloco da aba, depois dos riscos", () => {
    renderAll();
    const descartadas = screen.getByText("Ideias descartadas");
    const riscos = screen.getByText("Riscos e restrições regulatórias por oportunidade");
    expect(
      riscos.compareDocumentPosition(descartadas) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  /* O card "Avançar" saiu em 2026-08-12: o que avança já é dito no veredito, na
     primeira ação e na tabela de próximos passos. O fixture TEM recomendados —
     é isso que faz o teste valer: o dado existe e mesmo assim não vira card. */
  it("não repete o que avança num card próprio", () => {
    renderAll();
    expect(data.recomendacao.recomendados.length).toBeGreaterThan(0);
    expect(screen.queryByText("Avançar")).toBeNull();
    expect(screen.queryByText(/Sob parceria BaaS/)).toBeNull();
  });

  /* O plano virou SEÇÃO ("Oportunidade de parceria"), não bloco rotulado: mesma
     forma dos riscos e do descarte, heading em H3 e corpo sem recuo. O rótulo
     antigo ("Próximos passos") repetia a primeira ação logo acima; o recuo
     `pl-5` que vinha do LabeledBlock desalinhava a tabela das outras seções. */
  it("o plano é seção com título próprio, e a tabela não corre recuada", () => {
    renderAll();
    const titulo = screen.getByText("Oportunidade de parceria");
    expect(titulo.tagName).toBe("H3");
    expect(screen.queryByText("Próximos passos")).toBeNull();
    expect(
      screen.getByText(/Fechar parceria BaaS e desenhar o piloto/).closest(".pl-5"),
    ).toBeNull();
  });

  /* "não aplicável" é o preenchimento do motor para plano sem terceiro (`_opcionais`
     da receita) — ausência declarada, não conteúdo. A célula tem de sair como "—",
     como qualquer campo vazio, nunca com o texto literal. */
  it("parceiro 'não aplicável' vira travessão na tabela, não texto literal", () => {
    render(
      <ReadoutPrintContext.Provider value={true}>
        <OpportunityCommitteeReadout
          data={{
            ...data,
            recomendacao: {
              ...data.recomendacao,
              plano_de_acao: [{ ...data.recomendacao.plano_de_acao[0], parceiro: "não aplicável" }],
            },
          }}
        />
      </ReadoutPrintContext.Provider>,
    );
    expect(screen.queryByText("não aplicável")).toBeNull();
  });
});

/* A aba do Mapa abre na matriz de priorização e fecha no scatter (decisão do
   Edu, 2026-08-12: a matriz veio do Processo, o ranking em barras saiu e o
   impacto × esforço foi para o fim da página). A ordem é decisão de leitura,
   não acidente de JSX — sem teste, um reordenamento passa no diff sem ninguém
   notar. Estes testes já prenderam a ordem inversa; se ela voltar, que seja
   com a mesma deliberação. */
describe("OpportunityCommitteeReadout — a matriz abre o Mapa, o scatter fecha", () => {
  it("o scatter impacto × esforço vem DEPOIS do ranking de conceito", () => {
    renderAll();
    const scatter = screen.getByText("Matriz de priorização impacto × esforço");
    const matriz = screen.getByText("Ranking de conceito");
    expect(
      matriz.compareDocumentPosition(scatter) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("o scatter é o ÚLTIMO bloco da aba — nem os eliminados vêm depois dele", () => {
    renderAll();
    const scatter = screen.getByText("Matriz de priorização impacto × esforço");
    const eliminados = screen.getByText(/Descartados por restrição regulatória/);
    expect(
      eliminados.compareDocumentPosition(scatter) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  /* O ranking em barras saiu de vez: a matriz dá a mesma ordem com a conta à
     vista, e o scatter dá os dois eixos. Sem esta trava, ele volta na primeira
     vez que alguém "restaurar" o bloco de um readout irmão (Ideation e
     ConceptIdeation ainda o usam, e de propósito). */
  it("o ranking em barras NÃO renderiza mais nesta receita", () => {
    renderAll();
    expect(screen.queryByText("Ranking dos conceitos")).toBeNull();
  });
});

/* O nível do risco chega do motor sem forma fixa: "medio", "Médio", "MÉDIO".
   A chave normaliza acento e caixa — e o range de combinantes da regex precisa
   estar ESCAPADO no fonte, senão uma normalização de arquivo o apaga e todo
   nível acentuado cai calado no cinza de desconhecido. */
describe("OpportunityCommitteeReadout — o nível do risco tolera acento e caixa", () => {
  function renderComNivel(nivel: string) {
    const comNivel: OpportunityCommitteeData = {
      ...data,
      riscos: {
        ...data.riscos,
        por_conceito: [
          {
            conceito: "Crédito por recebíveis com dados de fluxo",
            nivel,
            regulatorio: "Exige licença SCD",
            mercado: "",
            tecnico: "",
            mitigacao: "",
          },
        ],
      },
    };
    render(
      <ReadoutPrintContext.Provider value={true}>
        <OpportunityCommitteeReadout data={comNivel} />
      </ReadoutPrintContext.Provider>,
    );
  }

  it.each(["medio", "Médio", "MÉDIO", "  médio  "])("%s vira o badge médio", (nivel) => {
    renderComNivel(nivel);
    expect(screen.getByText("Risco médio")).toBeInTheDocument();
  });

  it("nível fora da escala não vira badge inventado", () => {
    renderComNivel("indefinido");
    expect(screen.queryByText(/^Risco (alto|médio|baixo)$/)).toBeNull();
  });
});

/* A lista de fases dos bastidores decide DUAS coisas: se a aba Contexto e
   método aparece e quais cards ela monta. Enquanto eram duas listas de chaves
   escritas à mão, nada impedia uma fase nova entrar só numa delas — a aba
   abriria vazia, ou o card ficaria inalcançável. */
describe("OpportunityCommitteeReadout — as fases dos bastidores vêm de uma lista só", () => {
  it("renderiza exatamente as fases que a sessão produziu, na ordem do percurso", () => {
    render(
      <ReadoutPrintContext.Provider value={true}>
        <OpportunityCommitteeReadout
          data={{
            ...data,
            bastidores: {
              ...data.bastidores,
              leitura_setorial: "",
              voz_cliente: "O PJ pequeno não tem histórico bancário.",
              inventario_conceitos: "",
              pressao: "",
              viabilidade: "Sizing de R$ 200M no primeiro ano.",
              parcerias: "",
            },
          }}
        />
      </ReadoutPrintContext.Provider>,
    );
    expect(screen.queryByText("Leitura setorial e contexto competitivo")).toBeNull();
    const voz = screen.getByText("Voz do cliente: grupos e dores");
    const viab = screen.getByText("Análise de viabilidade: sizing e modelos");
    expect(voz.compareDocumentPosition(viab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("sem nenhuma fase e sem premissas, a lista some inteira", () => {
    render(
      <ReadoutPrintContext.Provider value={true}>
        <OpportunityCommitteeReadout
          data={{
            ...data,
            riscos: { ...data.riscos, premissas_criticas: [] },
            bastidores: {
              leitura_setorial: "",
              voz_cliente: "",
              inventario_conceitos: "",
              pressao: "",
              viabilidade: "",
              parcerias: "",
            },
          }}
        />
      </ReadoutPrintContext.Provider>,
    );
    expect(screen.queryByText("Premissas críticas declaradas")).toBeNull();
    expect(screen.queryByText("Mapeamento de parcerias e ecossistema")).toBeNull();
  });
});

/* Os experts são SETUP da sessão, não produto de uma fase. Depois do percurso
   eles liam como se fossem saída do método; fechando o contexto, respondem
   "quem examinou isto" antes de o leitor ver o que a sessão produziu.
   A âncora era a matriz de priorização, que em 2026-08-12 foi para o Mapa —
   com ela na aba anterior, comparar posição no DOM mediria a ordem das ABAS,
   não esta decisão. O percurso é o vizinho que sobrou, e é o mesmo argumento. */
describe("OpportunityCommitteeReadout — os experts fecham o contexto", () => {
  it("o roster vem ANTES do percurso da sessão", () => {
    renderAll();
    const experts = screen.getByText("Experts na sessão");
    const percurso = screen.getByText("Leitura setorial e contexto competitivo");
    expect(
      experts.compareDocumentPosition(percurso) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("e depois do contexto de mercado, fechando o grupo do brief", () => {
    renderAll();
    const mercado = screen.getByText("Contexto de mercado");
    const experts = screen.getByText("Experts na sessão");
    expect(
      mercado.compareDocumentPosition(experts) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

/* As mesmas seis lentes aparecem duas vezes no documento: como chips no card de
   cada conceito (Mapa) e como colunas C1…Cn da matriz (Processo). Em ordens
   diferentes, o leitor tinha de reconferir nome por nome antes de comparar. A
   ordem única é COMMITTEE_LENS_ORDER; a receita continua pedindo a matriz na
   ordem canônica dela, e a permuta é de exibição. */
describe("OpportunityCommitteeReadout — a matriz lê na ordem das lentes", () => {
  function matriz() {
    const tabela = screen.getByText("Ranking de conceito").closest("section")
      ?.querySelector("table");
    if (!tabela) throw new Error("ranking de conceito não renderizou");
    return tabela;
  }

  it("a legenda reordena: Viabilidade vem antes de Setorial", () => {
    renderAll();
    // O fixture vem na ordem canônica da receita (setorial primeiro).
    const colunas = [...matriz().querySelectorAll("thead th[title]")].map((th) =>
      th.getAttribute("title"),
    );
    expect(colunas).toEqual(["Viabilidade técnica", "Ajuste setorial"]);
  });

  it("a nota acompanha o critério — a célula não fica na coluna do vizinho", () => {
    renderAll();
    // Fixture: "Crédito por recebíveis" pontua 5 em setorial e 4 em viabilidade;
    // com viabilidade na frente, a linha tem de ler 4 e depois 5.
    const linha = [...matriz().querySelectorAll("tbody tr")].find((tr) =>
      tr.textContent?.includes("Crédito por recebíveis"),
    );
    const celulas = [...(linha?.querySelectorAll("td") ?? [])].map((td) => td.textContent?.trim());
    expect(celulas.slice(1, 3)).toEqual(["4", "5"]);
  });

  it("a legenda usa a badge NEUTRA do DS, não a pílula acesa em primary", () => {
    renderAll();
    const secao = matriz().closest("section")!;
    const badges = [...secao.querySelectorAll('[data-slot="badge"]')].filter((b) =>
      b.textContent?.startsWith("C"),
    );
    expect(badges).toHaveLength(2);
    expect(badges[0].getAttribute("data-variant")).toBe("default");
    expect(badges[0].className).toContain("bg-muted");
    expect(badges[0].className).not.toContain("text-primary");
  });
});

/* O card de conceito é a mesma oportunidade que já aparece no scatter, no
   ranking e na matriz. Estes testes travam as três peças que fazem essa
   identidade se ler sem reconferência: o bullet categórico, o heat das notas na
   régua do conjunto e os eixos como barra na régua 0-100. */
describe("OpportunityCommitteeReadout — o card de conceito fala a língua da matriz", () => {
  /** O card inteiro a partir do título. O MESMO nome titula o card de risco na
      aba de recomendação, que no modo print vem antes — o desempate é o chip de
      maturidade, que só o card de conceito tem. */
  function card(nome: string) {
    const raiz = screen
      .getAllByText(nome)
      .map((el) => el.closest('[role="button"]'))
      .find((c) => c?.textContent?.includes("Maturidade:"));
    if (!raiz) throw new Error(`card do conceito «${nome}» não renderizou`);
    return raiz as HTMLElement;
  }

  it("o marcador é o bullet categórico da matriz, não o número solto", () => {
    renderAll();
    const dot = card("Crédito por recebíveis").querySelector("span.rounded-full");
    // rank 1 → o CatDot imprime 1 e pinta com --cat-1, a cor da linha 1 da grade
    expect(dot?.textContent).toBe("1");
    expect(dot?.getAttribute("style")).toContain("--cat-1");
    expect(card("Conta garantida dinâmica").querySelector("span.rounded-full")?.getAttribute("style"))
      .toContain("--cat-2");
  });

  it("as notas por lente carregam o heat, na cor do conceito e na régua do conjunto", () => {
    renderAll();
    const chip = (nome: string, lente: string) =>
      [...card(nome).querySelectorAll("span")].find(
        (s) => s.firstElementChild?.textContent === `${lente}:`,
      );
    // Régua global das lentes no fixture: min 2, max 5 → 5 pinta mais que 4.
    const cliente = chip("Crédito por recebíveis", "Cliente");
    const setorial = chip("Crédito por recebíveis", "Setorial");
    expect(setorial?.getAttribute("style")).toContain("--cat-1");
    const pct = (el?: Element) => Number(/(\d+)%/.exec(el?.getAttribute("style") ?? "")?.[1] ?? 0);
    expect(pct(setorial)).toBeGreaterThan(pct(cliente)); // 5 > 4
    // e a cor é a do conceito, não uma cor global
    expect(chip("Conta garantida dinâmica", "Cliente")?.getAttribute("style")).toContain("--cat-2");
  });

  it("maturidade e sizing são prosa com rótulo, não caixa cinza", () => {
    renderAll();
    const c = card("Crédito por recebíveis");
    const rotulo = [...c.querySelectorAll("span")].find((s) => s.textContent === "Maturidade:");
    expect(rotulo?.className).toContain("font-semibold");
    // o chip saiu: a linha é um parágrafo (TermPair), não um <span> em caixa —
    // o sizing é o texto mais longo do card e em cinza virava um bloco pesado
    expect(rotulo?.parentElement?.tagName).toBe("P");
    // e um filete separa a qualificação do argumento (síntese + por que)
    expect(rotulo?.closest("p")?.parentElement?.className).toContain("border-t");
  });

  it("impacto e esforço viram barra na régua 0-100, não chip de medida", () => {
    renderAll();
    const c = card("Crédito por recebíveis");
    // o chip antigo (medida sem régua, ao lado de maturidade/sizing) sai
    expect([...c.querySelectorAll("span")].some((s) => s.textContent === "Impacto:")).toBe(false);
    const linha = [...c.querySelectorAll("div")].find(
      (d) => d.firstElementChild?.textContent === "Impacto",
    );
    // dentro da linha: o trilho é o primeiro div, e o preenchimento é o filho dele
    const preenchimento = linha?.querySelector("div")?.firstElementChild as HTMLElement | null;
    // impacto 85 no fixture: a barra é o valor contra 100, não contra o maior
    expect(preenchimento?.style.width).toBe("85%");
    expect(linha?.textContent).toContain("85");
  });
});
