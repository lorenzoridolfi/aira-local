import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Target } from "lucide-react";
import { Tabs } from "@aira/ui/components/tabs";
import {
  ColumnBands,
  LabeledBlock,
  levelKey,
  MetricChip,
  Pill,
  ReadoutHeader,
  ReadoutSectionGroup,
  ReadoutTabPanel,
  ReadoutTabs,
  TermPair,
} from "./readout-blocks";
import { ReadoutPrintContext } from "./readout-print-context";

/* O ponto do LabeledBlock é ser DONO do recuo. Antes dele, o rótulo (Eyebrow)
   e o corpo eram peças soltas e cada call site tinha que lembrar de alinhar —
   seis blocos escritos à mão divergiram. Estes testes travam a propriedade que
   justifica o componente existir: não há como montar um LabeledBlock com o
   corpo fora da coluna do rótulo. */
describe("LabeledBlock — o recuo do corpo é do componente, não do call site", () => {
  it("recua o corpo em pl-5 (ícone size-3.5 + gap-1.5), alinhando pelo rótulo", () => {
    render(
      <LabeledBlock icon={Target} label="Critério de sucesso">
        <p>corpo</p>
      </LabeledBlock>,
    );
    expect(screen.getByText("corpo").parentElement).toHaveClass("pl-5");
  });

  it("mantém o recuo mesmo sem ícone — a coluna do texto não depende dele", () => {
    render(
      <LabeledBlock label="Sem ícone">
        <p>corpo</p>
      </LabeledBlock>,
    );
    expect(screen.getByText("corpo").parentElement).toHaveClass("pl-5");
  });

  it("`className` veste o card e `bodyClass` só soma ao corpo — nenhum apaga o recuo", () => {
    render(
      <LabeledBlock
        icon={Target}
        label="Primeira ação"
        className="rounded-lg border p-4"
        bodyClass="flex flex-col gap-2"
      >
        <p>corpo</p>
      </LabeledBlock>,
    );
    const body = screen.getByText("corpo").parentElement;
    expect(body).toHaveClass("pl-5");
    expect(body).toHaveClass("flex", "flex-col", "gap-2");
    expect(screen.getByText("Primeira ação").closest(".rounded-lg")).not.toBeNull();
  });
});

/* layout="side": o rótulo vira coluna estreita à esquerda com régua vertical.
   O contrato continua o mesmo — o corpo tem coluna própria e não corre por
   baixo do rótulo — só que resolvido por colunas em vez de recuo. */
describe("LabeledBlock layout=side — rótulo em coluna, corpo com régua", () => {
  function renderSide() {
    render(
      <LabeledBlock layout="side" label="Próximo passo">
        testar um único ativo com maior padronização
      </LabeledBlock>,
    );
    return screen.getByText(/testar um único ativo/);
  }

  it("põe o rótulo numa coluna de largura fixa que não encolhe", () => {
    renderSide();
    const rotulo = screen.getByText("Próximo passo");
    expect(rotulo).toHaveClass("w-14", "shrink-0");
  });

  it("separa o corpo do rótulo por uma régua vertical, não por recuo", () => {
    const corpo = renderSide();
    expect(corpo).toHaveClass("border-l");
    // o recuo do layout empilhado não vale aqui: quem separa é a régua
    expect(corpo).not.toHaveClass("pl-5");
  });

  it("casa a 1ª linha do rótulo com a 1ª do corpo (items-baseline)", () => {
    const corpo = renderSide();
    // corpos de texto diferentes (11px no rótulo, 14px no corpo): sem baseline
    // o rótulo flutua acima da linha do texto
    expect(corpo.parentElement).toHaveClass("items-baseline");
  });
});

/* O termo é a âncora de varredura da linha: quem lê a coluna passa os olhos
   pelos termos e só desce na definição que interessa. Sem contraste de peso e
   cor contra o corpo, essa leitura não acontece — foi o que motivou o
   componente. */
describe("TermPair — o termo abre a linha em destaque", () => {
  it("põe o termo em font-semibold e foreground cheio, contra o corpo secundário", () => {
    render(<TermPair term="Responsável">Produto de Seguros</TermPair>);
    const termo = screen.getByText(/Responsável/);
    expect(termo).toHaveClass("font-semibold", "text-foreground");
    // o contraste depende do corpo ficar secundário
    expect(termo.parentElement).toHaveClass("text-muted-foreground");
  });

  it("o dois-pontos é do componente, não do call site", () => {
    render(<TermPair term="Recursos">base própria</TermPair>);
    expect(screen.getByText("Recursos:")).toBeInTheDocument();
  });

  it("sem definição, o termo fecha a linha sem dois-pontos órfão", () => {
    render(<TermPair term="Só o termo" />);
    expect(screen.getByText("Só o termo")).toBeInTheDocument();
    expect(screen.queryByText("Só o termo:")).toBeNull();
  });

  it("sem termo, a linha é só a definição — nunca abre com ':'", () => {
    const { container } = render(<TermPair term="">a definição sozinha</TermPair>);
    expect(container.textContent).toBe("a definição sozinha");
  });

  it("separator='—' para complemento: o traço fica fora do termo", () => {
    render(
      <TermPair term="Conceito eliminado" separator="—">
        motivo do corte
      </TermPair>,
    );
    expect(screen.getByText("Conceito eliminado")).toBeInTheDocument();
    expect(screen.queryByText("Conceito eliminado:")).toBeNull();
  });

  it("renderiza como `li` quando o par é item de lista", () => {
    render(
      <ul>
        <TermPair as="li" term="Renovação assistida">
          avançar só com disparo
        </TermPair>
      </ul>,
    );
    expect(screen.getByRole("listitem")).toBeInTheDocument();
  });
});

/* O nome do squad é quem ASSINA o entregável. Como rótulo acima do título ele
   responde "quem produziu isto" antes do leitor chegar no tema; enfiado na
   linha de metadados, competia com a contagem de experts e se perdia. A troca
   é automática (sem kicker → o squad assume), então vale para toda receita,
   inclusive as que ainda não existem. */
describe("ReadoutHeader — o squad assina acima do título", () => {
  // `meta.squad` chega PRONTO: a tradução slug → nome do catálogo acontece uma vez
  // no CanvasView (`withSquadDisplayName`), não aqui. O header mostra o que recebe.
  const meta = {
    squad: "Ranking de oportunidades",
    question: "Como usar dados do Open Insurance?",
    orchestrator: "Orquestrador",
    date: "7 de agosto de 2026",
    members: [
      { name: "Analista de Mercado", lens: "p1" },
      { name: "Gestora de Risco", lens: "p2" },
    ],
  };

  /* Presença não basta: o nome do squad já aparecia antes, na linha de meta.
     O que estes testes provam é a POSIÇÃO — antes do título. Sem isso o teste
     passa mesmo com o rótulo desligado. Note que a prova NÃO pode se apoiar em
     cor: o rótulo é neutro, do mesmo tom da linha de meta. */
  function vemAntesDoTitulo(el: HTMLElement) {
    const heading = screen.getByRole("heading");
    return !!(el.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  it("sem kicker, o nome de exibição do squad vira o rótulo acima do título", () => {
    render(<ReadoutHeader title="Cross-sell bancário com Open Insurance" meta={meta} />);
    expect(vemAntesDoTitulo(screen.getByText("Ranking de oportunidades"))).toBe(true);
  });

  it("o rótulo é neutro e sem ícone — não disputa com o título", () => {
    render(<ReadoutHeader title="Cross-sell bancário" meta={meta} />);
    const label = screen.getByText("Ranking de oportunidades");
    expect(label).not.toHaveClass("text-primary");
    expect(label).toHaveClass("text-muted-foreground");
    expect(label.querySelector("svg")).toBeNull();
  });

  it("fica um nível acima do eyebrow padrão — sem cor nem ícone, o tamanho sustenta", () => {
    render(<ReadoutHeader title="Cross-sell bancário" meta={meta} />);
    const label = screen.getByText("Ranking de oportunidades");
    expect(label).toHaveClass("text-xs");
    // o 11px base do Eyebrow não pode sobreviver à sobreposição: se o merge de
    // classes falhar, o tamanho fica indefinido em vez de errado
    expect(label).not.toHaveClass("text-[11px]");
  });

  it("e não se repete embaixo: a linha de meta fica só com os experts", () => {
    render(<ReadoutHeader title="Cross-sell bancário" meta={meta} />);
    expect(screen.getAllByText("Ranking de oportunidades")).toHaveLength(1);
    expect(screen.getByText(/2 experts/)).toBeInTheDocument();
  });

  it("kicker explícito manda, e aí o squad permanece na linha de meta", () => {
    render(<ReadoutHeader kicker="Grupo focal sintético" title="Tema" meta={meta} />);
    expect(vemAntesDoTitulo(screen.getByText("Grupo focal sintético"))).toBe(true);
    // o squad não sumiu — só deixou de ser o rótulo
    expect(vemAntesDoTitulo(screen.getByText("Ranking de oportunidades"))).toBe(false);
  });
});

/* Tabela larga de texto: o olho perde a coluna ao atravessar uma linha
   comprida. A banda alternada devolve a coluna sem desenhar uma grade em cima
   do texto — e por ser `<col>`, cabeçalho e corpo alinham sozinhos. */
describe("ColumnBands — separação de coluna por opacidade", () => {
  function renderBands(count: number) {
    const { container } = render(
      <table>
        <ColumnBands count={count} />
        <tbody>
          <tr>
            <td>célula</td>
          </tr>
        </tbody>
      </table>,
    );
    return container.querySelectorAll("col");
  }

  it("emite um <col> por coluna dentro de um <colgroup>", () => {
    const cols = renderBands(4);
    expect(cols).toHaveLength(4);
    expect(cols[0].parentElement?.tagName).toBe("COLGROUP");
  });

  it("alterna DOIS tons — nenhuma coluna fica sem faixa", () => {
    const cols = renderBands(4);
    expect(cols[0]).toHaveClass("bg-muted/40");
    expect(cols[1]).toHaveClass("bg-muted/20");
    expect(cols[2]).toHaveClass("bg-muted/40");
    expect(cols[3]).toHaveClass("bg-muted/20");
  });

  it("acompanha qualquer número de colunas, sem deixar coluna nua", () => {
    const cols = renderBands(7);
    expect(cols).toHaveLength(7);
    cols.forEach((col, i) => {
      expect(col).toHaveClass(i % 2 === 0 ? "bg-muted/40" : "bg-muted/20");
    });
  });
});

/* O respiro do painel é do componente, não de cada aba. Antes eram 32 strings
   `mt-8 flex flex-col gap-12` espalhadas, e três já tinham divergido para
   gap-8/gap-10 sem intenção de design. */
describe("ReadoutTabPanel — respiro padrão da aba", () => {
  function renderPanel(className?: string) {
    const { container } = render(
      <Tabs value="x">
        <ReadoutTabPanel value="x" className={className}>
          <p>conteúdo</p>
        </ReadoutTabPanel>
      </Tabs>,
    );
    return container.querySelector('[data-slot="tabs-content"]') ?? container.firstElementChild?.firstElementChild;
  }

  it("solta da barra de abas e separa as subseções — o dobro do valor antigo", () => {
    const panel = renderPanel();
    // mt-8 → mt-16 (barra de abas) e gap-12 → gap-24 (entre subseções)
    expect(panel).toHaveClass("mt-16", "gap-24");
    expect(panel).not.toHaveClass("mt-8");
    expect(panel).not.toHaveClass("gap-12");
  });

  it("`className` só soma — não apaga o respiro", () => {
    const panel = renderPanel("md:flex-row");
    expect(panel).toHaveClass("mt-16", "gap-24", "md:flex-row");
  });
});

/* No papel a régua da tela vira desperdício: a aba deixa de ser aba e vira
   capítulo em A4, então 64px embaixo do título do capítulo é um buraco e 96px
   entre assuntos comem um décimo de página cada. O PDF é uma das formas de
   consumir o entregável — o respiro precisa saber em qual superfície está. */
describe("ReadoutTabPanel — o respiro encolhe no PDF", () => {
  function renderPrinted() {
    const { container } = render(
      <ReadoutPrintContext.Provider value={true}>
        <Tabs value="x">
          <ReadoutTabPanel value="x">
            <p>conteúdo</p>
          </ReadoutTabPanel>
        </Tabs>
      </ReadoutPrintContext.Provider>,
    );
    return container.querySelector('[data-slot="tabs-content"]');
  }

  it("no print, o painel não usa a régua de tela", () => {
    const panel = renderPrinted();
    expect(panel).not.toHaveClass("mt-16");
    expect(panel).not.toHaveClass("gap-24");
  });

  it("mas continua havendo respiro — encolher não é zerar", () => {
    const panel = renderPrinted();
    expect(panel?.className).toMatch(/\bmt-\d+\b/);
    expect(panel?.className).toMatch(/\bgap-\d+\b/);
  });

  it("e o grupo encolhe junto, senão a hierarquia inverte no papel", () => {
    const { container } = render(
      <ReadoutPrintContext.Provider value={true}>
        <ReadoutSectionGroup>
          <p>parte</p>
        </ReadoutSectionGroup>
      </ReadoutPrintContext.Provider>,
    );
    expect(container.firstElementChild).not.toHaveClass("gap-12");
  });
});

/* Duas formas para duas naturezas: o MetricChip carrega MEDIDA (rótulo: valor),
   a Pill carrega ENTIDADE (quem/o quê). Cada uma estava copiada à mão — o chip
   em dois paddings diferentes dentro do mesmo card, a pílula em seis arquivos. */
describe("MetricChip — a medida em caixa", () => {
  it("apaga o rótulo e deixa o valor cheio, com o ':' vindo do componente", () => {
    render(<MetricChip label="Impacto">4</MetricChip>);
    const rotulo = screen.getByText("Impacto:");
    expect(rotulo).toHaveClass("text-muted-foreground");
    expect(rotulo.parentElement?.textContent).toBe("Impacto: 4");
  });

  it("fixa a largura do dígito: a fileira não dança quando a nota muda", () => {
    render(<MetricChip label="Cliente">5</MetricChip>);
    expect(screen.getByText("Cliente:").parentElement).toHaveClass("tabular-nums");
  });

  it("é uma única medida — dois chips não podem sair com paddings diferentes", () => {
    render(
      <>
        <MetricChip label="Maturidade">média</MetricChip>
        <MetricChip label="Esforço">2</MetricChip>
      </>,
    );
    const [a, b] = [
      screen.getByText("Maturidade:").parentElement,
      screen.getByText("Esforço:").parentElement,
    ];
    expect(a?.className).toBe(b?.className);
  });
});

/* Duas receitas classificam na escala alto/médio/baixo — o comitê o NÍVEL DE
   RISCO, a simulação SEVERIDADE e PROBABILIDADE — e o motor manda o valor sem
   forma fixa. Estes casos são os que ele REALMENTE emitiu (levantados do
   crew.db), não variações imaginadas. */
describe("levelKey — a escala tolera o que o motor escreve", () => {
  it.each(["alta", "Alta", "ALTA", "  alta  ", "alto"])("%s → alto", (v) => {
    expect(levelKey(v)).toBe("alto");
  });

  it.each(["media", "média", "Média", "MÉDIA", "medio", "médio"])("%s → medio", (v) => {
    expect(levelKey(v)).toBe("medio");
  });

  it.each(["baixa", "Baixa", "baixo"])("%s → baixo", (v) => {
    expect(levelKey(v)).toBe("baixo");
  });

  /* Fora do enum devolve `null` de propósito, e o render mostra o item numa
     lista rotulada em vez de o encaixar num nível. O motor degrada a sessão
     quando isto acontece — se a UI "consertasse" o valor, o defeito ficaria
     invisível exatamente para quem precisa vê-lo. */
  it.each(["media-alta", "crítica", "não disponível", "", "Alta × Média", null, 3])(
    "%s não vira nível inventado",
    (v) => {
      expect(levelKey(v)).toBeNull();
    },
  );
});

describe("Pill — a entidade em pílula", () => {
  it("é redonda e sobre superfície de card — a outra forma do MetricChip", () => {
    render(<Pill>Analista de Mercado</Pill>);
    const pill = screen.getByText("Analista de Mercado");
    expect(pill).toHaveClass("rounded-full", "bg-card");
    expect(pill).not.toHaveClass("bg-muted/40");
  });

  it("`className` só soma", () => {
    render(<Pill className="w-fit">Síntese para</Pill>);
    expect(screen.getByText("Síntese para")).toHaveClass("w-fit", "rounded-full");
  });
});

/* Dois níveis de respiro. Se os dois forem iguais, ou tudo cola ou tudo se
   descola — e o leitor perde qual bloco pertence a qual assunto. */
describe("ReadoutSectionGroup — respiro de dentro do assunto", () => {
  it("usa o gap MENOR que o do painel: agrupa em vez de separar", () => {
    const { container } = render(
      <ReadoutSectionGroup>
        <p>parte</p>
      </ReadoutSectionGroup>,
    );
    const group = container.firstElementChild;
    expect(group).toHaveClass("gap-12");
    // o do painel (gap-24) separa assuntos; este não pode ser o mesmo
    expect(group).not.toHaveClass("gap-24");
  });
});

/* A barra de abas é grudada. Parada no topo ela está no fluxo; assim que o
   conteúdo passa por baixo, a sombra é o que informa que um elemento flutua
   sobre o outro. O detalhe que faz isto funcionar: o readout NÃO rola na
   janela — rola dentro do ScrollArea —, então ouvir `window` deixaria a sombra
   nunca aparecer. */
describe("ReadoutTabs — sombra da barra grudada", () => {
  const tabs = [
    { value: "a", label: "Recomendação", available: true },
    { value: "b", label: "Contexto", available: true },
  ];

  function renderInScroller() {
    const { container } = render(
      <div style={{ overflowY: "auto", height: "100px" }} data-testid="scroller">
        <ReadoutTabs tabs={tabs}>
          <div style={{ height: "500px" }}>conteúdo</div>
        </ReadoutTabs>
      </div>,
    );
    const scroller = screen.getByTestId("scroller");
    const bar = container.querySelector(".sticky") as HTMLElement;
    return { scroller, bar };
  }

  /* Asserção sobre a PRESENÇA de sombra, não sobre o valor: o desfoque e a
     opacidade são calibragem visual e vão mudar; o comportamento (só depois de
     rolar) é o que não pode regredir. */
  const temSombra = (bar: HTMLElement) => /shadow-/.test(bar.className);

  it("sem rolagem, nenhuma sombra — não há o que separar", () => {
    const { bar } = renderInScroller();
    expect(temSombra(bar)).toBe(false);
  });

  it("depois de rolar, a barra ganha sombra", () => {
    const { scroller, bar } = renderInScroller();
    scroller.scrollTop = 120;
    fireEvent.scroll(scroller);
    expect(temSombra(bar)).toBe(true);
  });

  it("e a perde ao voltar ao topo", () => {
    const { scroller, bar } = renderInScroller();
    scroller.scrollTop = 120;
    fireEvent.scroll(scroller);
    scroller.scrollTop = 0;
    fireEvent.scroll(scroller);
    expect(temSombra(bar)).toBe(false);
  });
});
