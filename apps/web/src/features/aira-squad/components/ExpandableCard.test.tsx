import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { ACCORDION_LIST_INSET, AccordionList, ExpandableCard } from "./ExpandableCard";
import { ReadoutPrintContext } from "./readout-print-context";

describe("ExpandableCard", () => {
  it("mostra a contagem, expande/colapsa no clique e entrega `open` ao corpo", () => {
    render(
      <ExpandableCard count={3} header={<span>Pesquisador</span>}>
        {(open) => <p>{open ? "ABERTO" : "FECHADO"}</p>}
      </ExpandableCard>,
    );

    const card = screen.getByRole("button");
    expect(card).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("FECHADO")).toBeInTheDocument();

    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("ABERTO")).toBeInTheDocument();

    fireEvent.click(card);
    expect(card).toHaveAttribute("aria-expanded", "false");
  });

  it("expande via teclado (Enter)", () => {
    render(
      <ExpandableCard count={1} header={<span>Lente</span>}>
        {(open) => <p>{open ? "ABERTO" : "FECHADO"}</p>}
      </ExpandableCard>,
    );
    const card = screen.getByRole("button");
    fireEvent.keyDown(card, { key: "Enter" });
    expect(card).toHaveAttribute("aria-expanded", "true");
  });

  // No PDF o card sai aberto e não há o que clicar: o botão (chevron + contador)
  // não pode aparecer no papel.
  it("no modo print sai aberto e sem o botão do chevron/contador", () => {
    const { container } = render(
      <ReadoutPrintContext.Provider value={true}>
        <ExpandableCard count={3} header={<span>Pesquisador</span>}>
          {(open) => <p>{open ? "ABERTO" : "FECHADO"}</p>}
        </ExpandableCard>
      </ReadoutPrintContext.Provider>,
    );
    expect(screen.getByText("ABERTO")).toBeInTheDocument();
    expect(screen.queryByText("3")).not.toBeInTheDocument();
    expect(container.querySelector("svg")).toBeNull();
  });

  it("sem `marker` o corpo encosta na esquerda do card", () => {
    render(
      <ExpandableCard header={<span>Sem marcador</span>}>{() => <p>corpo</p>}</ExpandableCard>,
    );
    const body = screen.getByText("corpo").parentElement;
    expect(body?.className).toBe("");
  });

  // O recuo é largura-do-marcador + gap-2 (8px), para o corpo alinhar pela
  // ESQUERDA DO TÍTULO e não do marcador. Um caso por marcador: errar a conta
  // aqui desalinha o card inteiro e passa despercebido no diff.
  it.each([
    ["icon", "pl-6"], // lucide size-4 (16) + 8 = 24
    ["dot", "pl-7"], // CatDot size-5 (20) + 8 = 28
    ["number", "pl-8"], // rank w-6 (24) + 8 = 32
  ] as const)("marker=%s recua o corpo em %s", (marker, expected) => {
    render(
      <ExpandableCard marker={marker} header={<span>Com marcador</span>}>
        {() => <p>corpo</p>}
      </ExpandableCard>,
    );
    expect(screen.getByText("corpo").parentElement).toHaveClass(expected);
  });
});

/* O tom carrega informação (o lado recomendado de um par de decisão), então
   precisa valer no repouso E no hover. Com a cor só no repouso, o hover cai no
   cinza do default e o card verde pisca ao passar o mouse. */
describe("ExpandableCard — tom", () => {
  function classesDo(tone?: "default" | "positive") {
    render(
      <ExpandableCard tone={tone} header={<span>Card</span>}>
        {() => <p>corpo</p>}
      </ExpandableCard>,
    );
    const cards = screen.getAllByRole("button");
    return cards[cards.length - 1].className;
  }

  it("neutro por padrão", () => {
    const c = classesDo();
    expect(c).toContain("border-border/60");
    expect(c).toContain("hover:bg-muted/30");
  });

  it("positive tinge o repouso e NÃO deixa o hover cair no cinza", () => {
    const c = classesDo("positive");
    expect(c).toContain("bg-emerald-500/5");
    expect(c).toContain("hover:bg-emerald-500/10");
    expect(c).not.toContain("hover:bg-muted/30");
  });
});

/* Pilha de accordions homogêneos: N caixas empilhadas viram UMA lista com
   filete. O acoplamento é por contexto — o container põe o filete e o item
   larga a borda — então card e lista não têm como se desencontrar. */
describe("AccordionList — a pilha vira lista", () => {
  function renderInList() {
    const { container } = render(
      <AccordionList>
        <ExpandableCard header={<span>Item</span>}>{() => <p>corpo</p>}</ExpandableCard>
      </AccordionList>,
    );
    return { container, card: screen.getByRole("button") };
  }

  it("o container separa os itens por filete", () => {
    const { container } = renderInList();
    expect(container.firstElementChild).toHaveClass("divide-y");
  });

  it("dentro da lista o item larga a forma de caixa", () => {
    const { card } = renderInList();
    expect(card).not.toHaveClass("rounded-xl");
    expect(card).not.toHaveClass("border");
    expect(card).toHaveClass("py-4");
  });

  it("fora da lista continua card — grid não tem o que o filete separe", () => {
    render(<ExpandableCard header={<span>Solto</span>}>{() => <p>corpo</p>}</ExpandableCard>);
    const card = screen.getAllByRole("button")[screen.getAllByRole("button").length - 1];
    expect(card).toHaveClass("rounded-xl", "border", "p-5");
  });

  it("a linha da lista recua nas laterais — texto não encosta na borda", () => {
    render(
      <AccordionList>
        <ExpandableCard header={<span>Recuo</span>}>{() => <p>corpo</p>}</ExpandableCard>
      </AccordionList>,
    );
    const cards = screen.getAllByRole("button");
    expect(cards[cards.length - 1]).toHaveClass(ACCORDION_LIST_INSET);
  });
});
