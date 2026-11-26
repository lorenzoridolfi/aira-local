import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MethodDetailPanel } from "./MethodDetailPanel";
import { methodCard } from "./method-card";
import type { StudioMethod } from "../lib/studio-types";

const METODO: StudioMethod = {
  slug: "abstraction-laddering",
  name: "Escada de abstração",
  kind: "technique",
  modes: ["opening", "divergence"],
  description: "Subir e descer o nível de abstração para nomear clusters.",
};

function renderPanel(method: StudioMethod = METODO, usedBy?: string[]) {
  return render(
    <MethodDetailPanel
      method={method}
      usedBy={usedBy}
      onDownload={vi.fn()}
      onClose={vi.fn()}
    />,
  );
}

describe("methodCard", () => {
  it("remonta o `.md` com o frontmatter que a fixture tem — nada além dele", () => {
    expect(methodCard(METODO)).toBe(
      [
        "---",
        "name: abstraction-laddering",
        "kind: technique",
        "modes: [opening, divergence]",
        "---",
        "",
        "# Escada de abstração",
        "",
        "Subir e descer o nível de abstração para nomear clusters.",
        "",
      ].join("\n"),
    );
  });

  it("método sem modo declarado sai com a lista vazia, não com `undefined`", () => {
    expect(methodCard({ ...METODO, modes: [] })).toContain("modes: []");
  });
});

describe("MethodDetailPanel", () => {
  it("um bloco só para as duas vistas — o que troca é o miolo", async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();

    // O cabeçalho do bloco é a barra de ferramentas do card, e é lá que o
    // alternador mora — não flutuando acima dele.
    expect(screen.getByText("abstraction-laddering.md")).toBeInTheDocument();
    expect(
      container.querySelector(
        "[data-slot='code-block-header'] [aria-label='Modo de visualização']",
      ),
    ).not.toBeNull();
    // Preview: sem numeração de linha, porque não há código no miolo.
    expect(container.querySelector("[data-slot='code-gutter']")).toBeNull();

    await user.click(screen.getByLabelText("Código"));

    expect(container.querySelector("[data-slot='code-gutter']")).toHaveTextContent("1 2 3 4 5");
    expect(container.querySelector("[data-slot='code-text']")).toHaveTextContent(
      "kind: technique",
    );
  });

  it("baixar é um botão de ícone no cabeçalho do bloco", () => {
    const { container } = renderPanel();
    const header = container.querySelector("[data-slot='code-block-header']");
    expect(within(header as HTMLElement).getByRole("button", { name: "Baixar" })).toBeInTheDocument();
  });

  it("o card é só leitura — não há campo de edição", async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();
    await user.click(screen.getByLabelText("Código"));

    expect(container.querySelector("[data-slot='code-input']")).toBeNull();
  });

  it("diz que o corpo do card ainda não chega ao navegador", () => {
    renderPanel();
    expect(screen.getByText(/O corpo do card vem do repositório do motor/)).toBeInTheDocument();
  });

  it("os vínculos viram um botão com a contagem, e a lista abre ao passar o mouse", async () => {
    const user = userEvent.setup();
    renderPanel(METODO, ["Analisador de padrões", "Pesquisador de campo"]);

    const gatilho = screen.getByRole("button", { name: "Agentes que usam este método" });
    expect(gatilho).toHaveTextContent("2");
    // Em repouso a lista não ocupa a tela — é o ponto de ela ser um cartão.
    expect(screen.queryByText("Analisador de padrões")).not.toBeInTheDocument();

    await user.hover(gatilho);

    expect(await screen.findByText("Analisador de padrões")).toBeInTheDocument();
    expect(screen.getByText("2 agentes usam")).toBeInTheDocument();
    expect(screen.getByText("Pesquisador de campo")).toBeInTheDocument();
  });

  it("sem agente vinculado, o botão não existe", () => {
    renderPanel();
    expect(
      screen.queryByRole("button", { name: "Agentes que usam este método" }),
    ).not.toBeInTheDocument();
  });

  it("sem onSave não há campo de edição nem Salvar/Reverter — superfície só de leitura", () => {
    renderPanel();
    expect(screen.queryByLabelText("Tipo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reverter" })).not.toBeInTheDocument();
  });

  it("os metadados ficam sempre visíveis, dizem onde o Salvar grava, e Salvar/Reverter travam sem mudança", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <MethodDetailPanel
        method={METODO}
        onDownload={vi.fn()}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    // Sempre visível, sem accordion (18/09).
    expect(screen.getByLabelText("Tipo")).toHaveTextContent("technique");
    // A regra do campo fica visível, não escondida atrás do clique em Salvar.
    expect(
      screen.getByText(/Salvar grava o nome, o tipo, os modos e a descrição/),
    ).toBeInTheDocument();

    const salvar = screen.getByRole("button", { name: "Salvar" });
    const reverter = screen.getByRole("button", { name: "Reverter" });
    expect(salvar).toBeDisabled();
    expect(reverter).toBeDisabled();

    await user.click(screen.getByLabelText("Tipo"));
    await user.click(screen.getByRole("option", { name: "rubric" }));

    expect(salvar).toBeEnabled();
    expect(reverter).toBeEnabled();
    await user.click(salvar);

    expect(onSave).toHaveBeenCalledWith({ ...METODO, kind: "rubric" });
  });

  it("Reverter descarta a troca de tipo, sem chamar onSave, e trava de novo", async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(
      <MethodDetailPanel
        method={METODO}
        onDownload={vi.fn()}
        onSave={onSave}
        onClose={vi.fn()}
      />,
    );

    await user.click(screen.getByLabelText("Tipo"));
    await user.click(screen.getByRole("option", { name: "rubric" }));
    await user.click(screen.getByRole("button", { name: "Reverter" }));

    expect(screen.getByLabelText("Tipo")).toHaveTextContent("technique");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reverter" })).toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("sem onClose, o Fechar some — é o caso da estante, que já tem Trilha", () => {
    render(<MethodDetailPanel method={METODO} onDownload={vi.fn()} onSave={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
  });

  it("Tipo sem onCreateKind não oferece 'Criar novo tipo'", async () => {
    const user = userEvent.setup();
    render(<MethodDetailPanel method={METODO} onDownload={vi.fn()} onSave={vi.fn()} />);

    await user.click(screen.getByLabelText("Tipo"));

    expect(screen.queryByText("Criar novo tipo")).not.toBeInTheDocument();
  });

  it("'Criar novo tipo' chama onCreateKind e não vira o valor do campo", async () => {
    const user = userEvent.setup();
    const onCreateKind = vi.fn();
    render(
      <MethodDetailPanel
        method={METODO}
        onDownload={vi.fn()}
        onSave={vi.fn()}
        onCreateKind={onCreateKind}
      />,
    );

    await user.click(screen.getByLabelText("Tipo"));
    await user.click(screen.getByText("Criar novo tipo"));

    expect(onCreateKind).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("Tipo")).toHaveTextContent("technique");
  });
});

describe("aba Componentes (07/09)", () => {
  it("sem `generates` não há abas — o card é a única vista", () => {
    renderPanel();
    expect(screen.queryByRole("tab", { name: /Componentes/ })).not.toBeInTheDocument();
  });

  it("com `generates`, a aba lista os componentes com nome, descrição e o preview real", async () => {
    const user = userEvent.setup();
    renderPanel({
      slug: "guiding-criteria",
      name: "Critérios-guia",
      kind: "technique",
      modes: ["inquiry", "opening"],
      description: "Os critérios contra os quais as opções serão avaliadas.",
      generates: ["criterios-de-priorizacao", "criterios-de-avaliacao", "criterios-360"],
    });

    const aba = screen.getByRole("tab", { name: "Componentes · 3" });
    await user.click(aba);

    const lista = screen.getByRole("list", { name: "Componentes que este método preenche" });
    expect(within(lista).getAllByRole("listitem")).toHaveLength(3);
    // O nome e o modo em que o dado nasce vêm do corpus (`modulo.yaml`); o nome
    // aparece de novo dentro do preview, que é o bloco real com o título dele.
    expect(within(lista).getAllByText("Critérios de priorização").length).toBeGreaterThan(0);
    expect(within(lista).getAllByText("inquiry").length).toBeGreaterThan(0);
    // O preview é o bloco real sobre o exemplo do contrato — os chips de critério.
    expect(within(lista).getAllByLabelText(/Preview de/).length).toBe(3);
    // O card some enquanto a aba está em Componentes.
    expect(screen.queryByText("guiding-criteria.md")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Card" }));
    expect(screen.getByText("guiding-criteria.md")).toBeInTheDocument();
  });

  describe("código do card editável (18/09)", () => {
    const abrirNoCodigo = (onSave = vi.fn()) => {
      render(
        <MethodDetailPanel method={METODO} onDownload={vi.fn()} onSave={onSave} view="code" />,
      );
      return { onSave, campo: screen.getByRole("textbox", { name: "Código de abstraction-laddering.md" }) };
    };

    it("sem onSave o código só lê", () => {
      render(<MethodDetailPanel method={METODO} onDownload={vi.fn()} view="code" />);
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    });

    it("escrever no frontmatter muda Tipo e Modos, e Salvar grava o card lido", async () => {
      const user = userEvent.setup();
      const { onSave, campo } = abrirNoCodigo();
      const novo = methodCard({ ...METODO, kind: "rubric", modes: ["inquiry"], name: "Escada", description: "Nova descrição." });
      fireEvent.change(campo, { target: { value: novo } });

      expect(screen.getByLabelText("Tipo")).toHaveTextContent("rubric");
      await user.click(screen.getByRole("button", { name: "Salvar" }));
      expect(onSave).toHaveBeenCalledWith({
        ...METODO,
        kind: "rubric",
        modes: ["inquiry"],
        name: "Escada",
        description: "Nova descrição.",
      });
    });

    it("card ilegível trava o Salvar e diz o que falta; Reverter volta ao card salvo", async () => {
      const user = userEvent.setup();
      const { campo } = abrirNoCodigo();
      fireEvent.change(campo, { target: { value: "# sem frontmatter" } });

      expect(screen.getByRole("alert")).toHaveTextContent("O card começa pelo frontmatter, entre duas linhas ---.");
      expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();

      await user.click(screen.getByRole("button", { name: "Reverter" }));
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Código de abstraction-laddering.md" })).toHaveValue(methodCard(METODO));
    });

    it("o name do frontmatter é o slug e não muda", () => {
      const { campo } = abrirNoCodigo();
      fireEvent.change(campo, { target: { value: methodCard(METODO).replace("name: abstraction-laddering", "name: outro") } });
      expect(screen.getByRole("alert")).toHaveTextContent("O name do frontmatter é o slug do card e fica abstraction-laddering.");
    });
  });
});
