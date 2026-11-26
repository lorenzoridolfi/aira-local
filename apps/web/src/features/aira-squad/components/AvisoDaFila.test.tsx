import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AvisoDaFila } from "./AvisoDaFila";

/* O jsdom não calcula layout: a altura igual com a ação e com o feito se prova pela reserva que o
   conteúdo faz (a altura do botão `sm` do Banner), a mesma nas duas. A medida em pixel é
   conferida na tela. */
const RESERVA = "min-h-9";
const conteudo = (texto: string) => screen.getByText(texto).parentElement;

describe("AvisoDaFila: a faixa não muda de altura", () => {
  it("com a ação, mostra o botão e reserva a altura dele", () => {
    const onClick = vi.fn();
    render(<AvisoDaFila texto="Na fila: aguardando a vez." acao={{ label: "Avisar quando começar", onClick }} />);

    fireEvent.click(screen.getByRole("button", { name: "Avisar quando começar" }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(conteudo("Na fila: aguardando a vez.")).toHaveClass(RESERVA);
  });

  it("com o feito, o texto ocupa a caixa do botão e a reserva segue a mesma", () => {
    render(<AvisoDaFila texto="Na fila: aguardando a vez." feito="Aviso ativado" />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    const feito = screen.getByText("Aviso ativado");
    // A mesma caixa do botão `sm`: altura e respiro lateral, para o texto parar onde o
    // rótulo do botão parava.
    expect(feito).toHaveClass("h-9", "px-3");
    expect(conteudo("Na fila: aguardando a vez.")).toHaveClass(RESERVA);
    expect(conteudo("Na fila: aguardando a vez.")).toContainElement(feito);
  });

  it("sem nada à direita, a faixa fica na altura do texto: não há troca a compensar", () => {
    render(<AvisoDaFila texto="Agora: 1 em andamento" />);

    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(conteudo("Agora: 1 em andamento")).not.toHaveClass(RESERVA);
  });

  it("com a ação e o feito juntos, vale a ação: o feito só entra depois dela", () => {
    render(
      <AvisoDaFila texto="Na fila: aguardando a vez." acao={{ label: "Avisar quando começar", onClick: () => {} }} feito="Aviso ativado" />,
    );

    expect(screen.getByRole("button", { name: "Avisar quando começar" })).toBeInTheDocument();
    expect(screen.queryByText("Aviso ativado")).not.toBeInTheDocument();
  });

  it("é uma faixa de status, para o leitor de tela anunciar a espera", () => {
    render(<AvisoDaFila texto="Agora: 1 em andamento" />);
    expect(screen.getByRole("status")).toHaveTextContent("Agora: 1 em andamento");
  });
});

/* O ícone fica na primeira linha do texto quando o aviso quebra em duas. O jsdom não
   calcula layout: prova-se pela estrutura (a caixa do ícone ao lado do texto, alinhada pela
   linha de base, com a altura de uma linha); a posição em pixel é conferida na tela. */
describe("AvisoDaFila: o ícone fica na primeira linha do texto", () => {
  it("o ícone mora ao lado do texto, numa caixa de uma linha, e não no ícone do Banner", () => {
    const { container } = render(<AvisoDaFila texto="Seu time já tem uma sessão em andamento." />);

    const icone = container.querySelector('[data-slot="aviso-icone"]');
    expect(icone).toHaveClass("h-[1lh]");
    expect(icone).toHaveAttribute("aria-hidden");
    expect(icone?.querySelector("svg")).not.toBeNull();
    // A linha que segura ícone e texto alinha pela linha de base: o ícone acompanha a
    // primeira linha, com ou sem ação à direita.
    expect(icone?.parentElement).toHaveClass("items-baseline");
    expect(icone?.parentElement).toContainElement(screen.getByText("Seu time já tem uma sessão em andamento."));
    // Um ícone só na faixa: o do Banner não é usado.
    expect(screen.getByRole("status").querySelectorAll("svg")).toHaveLength(1);
  });
});
