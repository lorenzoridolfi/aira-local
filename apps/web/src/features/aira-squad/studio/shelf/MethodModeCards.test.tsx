/**
 * A estante de métodos em dois andares (04/09): a grade de MODOS e o modo
 * aberto como pilha de cards `.md`.
 *
 * O que se pina:
 *  - a grade é por MODO, e o card diz quantos métodos ele reúne;
 *  - um método com dois modos aparece nos dois cards — `modes` é faceta, não
 *    pasta de disco, e a soma dos cards passa do total de métodos;
 *  - abrir um card leva ao modo, não ao método;
 *  - na pilha, cada método é um bloco FECHADO — 34 métodos abertos de uma vez
 *    seria o oposto de procurar;
 *  - o NOME abre o detalhe; o chevron ao lado só mostra o corpo.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { StudioMethod } from "../lib/studio-types";
import { MethodModeCards, MethodModeStack, type MethodMode } from "./MethodModeCards";

const metodo = (slug: string, extra: Partial<StudioMethod> = {}): StudioMethod => ({
  slug,
  name: slug,
  kind: "technique",
  modes: ["inquiry"],
  description: `Descrição de ${slug}.`,
  ...extra,
});

const escada = metodo("abstraction-laddering", { modes: ["inquiry", "opening"] });
const atores = metodo("actors-map");
const rubrica = metodo("readout-workshop", { kind: "rubric", modes: ["opening"] });

const modos: MethodMode[] = [
  { id: "inquiry", label: "Investigação", methods: [escada, atores] },
  { id: "opening", label: "Abertura", methods: [escada, rubrica] },
];

describe("MethodModeCards — a grade de modos", () => {
  it("um card por modo, com a contagem e os primeiros nomes", () => {
    render(<MethodModeCards modes={modos} onOpen={() => {}} />);

    const investigacao = screen.getByRole("button", { name: /Investigação/ });
    expect(investigacao).toHaveTextContent("2 métodos");
    expect(investigacao).toHaveTextContent("abstraction-laddering");

    // A rubrica é contada à parte: ela não é técnica, e o card diz isso.
    expect(screen.getByRole("button", { name: /Abertura/ })).toHaveTextContent("1 rubrica");
  });

  it("método com dois modos aparece nos dois cards", () => {
    render(<MethodModeCards modes={modos} onOpen={() => {}} />);
    const citacoes = screen
      .getAllByRole("button")
      .filter((card) => card.textContent?.includes("abstraction-laddering"));
    expect(citacoes).toHaveLength(2);
  });

  it("abrir o card leva ao MODO", async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    render(<MethodModeCards modes={modos} onOpen={onOpen} />);
    await user.click(screen.getByRole("button", { name: /Investigação/ }));
    expect(onOpen).toHaveBeenCalledWith("inquiry");
  });

  it("sem modo nenhum, diz o que fazer em vez de ficar em branco", () => {
    render(<MethodModeCards modes={[]} onOpen={() => {}} />);
    expect(screen.getByText(/Ajuste a busca/)).toBeInTheDocument();
  });
});

describe("MethodModeStack — o modo aberto", () => {
  function abrir(handlers: Partial<{ onOpenMethod: (s: string) => void }> = {}) {
    const onOpenMethod = handlers.onOpenMethod ?? vi.fn();
    render(
      <MethodModeStack
        mode={modos[0]}
        onOpenMethod={onOpenMethod}
        onDownload={() => {}}
        methodActions={() => []}
        agentsUsing={(slug) => (slug === "actors-map" ? ["Analista de Mercado"] : undefined)}
      />,
    );
    return { onOpenMethod };
  }

  it("um bloco por método, cada um um item nomeado", () => {
    abrir();
    const blocos = screen.getAllByRole("article");
    expect(blocos.map((b) => b.getAttribute("aria-label"))).toEqual([
      "abstraction-laddering",
      "actors-map",
    ]);
  });

  it("os blocos nascem FECHADOS", () => {
    abrir();
    for (const bloco of screen.getAllByRole("article")) {
      expect(within(bloco).getByRole("button", { name: "Expandir" })).toBeInTheDocument();
      expect(within(bloco).queryByRole("button", { name: "Recolher" })).not.toBeInTheDocument();
    }
  });

  it("o chevron mostra o corpo; o nome abre o detalhe", async () => {
    const user = userEvent.setup();
    const { onOpenMethod } = abrir();
    const bloco = screen.getByRole("article", { name: "actors-map" });

    // O chevron: abre aqui dentro e NÃO chama o detalhe.
    await user.click(within(bloco).getByRole("button", { name: "Expandir" }));
    expect(within(bloco).getByRole("button", { name: "Recolher" })).toBeInTheDocument();
    expect(onOpenMethod).not.toHaveBeenCalled();

    // O nome: leva ao detalhe.
    await user.click(within(bloco).getByRole("button", { name: "actors-map.md" }));
    expect(onOpenMethod).toHaveBeenCalledWith("actors-map");
  });

  it("com onEditMethod, a linha tem Editar à direita do Copiar, que leva ao detalhe sem abrir o bloco", async () => {
    const user = userEvent.setup();
    const onEditMethod = vi.fn();
    render(
      <MethodModeStack
        mode={modos[0]}
        onOpenMethod={vi.fn()}
        onEditMethod={onEditMethod}
        onDownload={() => {}}
        methodActions={() => []}
      />,
    );
    const bloco = screen.getByRole("article", { name: "actors-map" });
    const botoes = within(bloco)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));
    expect(botoes.indexOf("Editar")).toBe(botoes.indexOf("Copiar") + 1);

    await user.click(within(bloco).getByRole("button", { name: "Editar" }));
    expect(onEditMethod).toHaveBeenCalledWith("actors-map");
    expect(within(bloco).getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  it("o cabeçalho do bloco diz o tamanho e quem usa", () => {
    abrir();
    const bloco = screen.getByRole("article", { name: "actors-map" });
    expect(bloco).toHaveTextContent(/\d+ linhas/);
    expect(bloco).toHaveTextContent("1 agente");
    // Sem agente declarado, a contagem não vira "0 agentes" — ela some.
    expect(screen.getByRole("article", { name: "abstraction-laddering" })).not.toHaveTextContent(
      "agente",
    );
  });

  it("não tem CAPSLOCK em nenhuma string da tela", () => {
    const { container } = render(
      <MethodModeCards modes={modos} onOpen={() => {}} />,
    );
    for (const el of within(container).getAllByText(/\S/, { selector: "*" })) {
      const proprio = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? "")
        .join("");
      const letras = proprio.replace(/[^a-zA-ZÀ-ÿ]/g, "");
      if (letras.length < 4) continue;
      expect(letras).not.toBe(letras.toUpperCase());
    }
  });
});
