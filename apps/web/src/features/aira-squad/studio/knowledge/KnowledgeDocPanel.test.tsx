/**
 * O painel do documento — o que ele deixa editar, e o que ele deixou de fingir.
 *
 * Duas regras, as duas do banco e não do gosto:
 *
 * - **Tags são leitura, sempre.** Derivam das `sources` da slice, e
 *   `dossier_slice_version` não tem coluna para elas. Editáveis, ofereciam uma
 *   gravação que nenhuma rota recebe — e a edição se perdia no reload. A
 *   Descrição tem coluna própria (v4_0018) e é editável por quem cura.
 * - **Sem `onSave`, o painel inteiro é leitura.** O contrato já estava no docstring
 *   dele; o que faltava era alguém usá-lo. Até aqui `onSave` ia SEMPRE, e editar uma
 *   slice do repositório perdia a edição em silêncio.
 *
 * O painel é compartilhado com o repertório do agente (`AgentsExplorer`), que já
 * passava sem `onSave` — o caso de leitura vale para os dois.
 */

import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { KnowledgeDoc } from "@/features/knowledge/knowledge-nav";
import { KnowledgeDocPanel } from "./KnowledgeDocPanel";

const DOC: KnowledgeDoc = {
  id: "corpus:open-finance/Pix",
  name: "Pix",
  type: "md",
  category: "corpus:open-finance",
  description: "Fontes: BCB Res. 1",
  tags: ["BCB Res. 1"],
  size: 120,
  updatedAt: "2026-09-20T10:00:00",
  content: "# Pix\n\nArranjo de pagamentos.",
};

const PASTAS = [
  { id: "corpus:open-finance", label: "Open Finance" },
  { id: "corpus:outro", label: "Outro" },
];

function monta(over: Partial<Parameters<typeof KnowledgeDocPanel>[0]> = {}) {
  return render(<KnowledgeDocPanel doc={DOC} folders={PASTAS} {...over} />);
}

describe("com onSave (quem cura, em dossiê do painel)", () => {
  it("Tags continuam travadas; a Descrição abre para edição", () => {
    monta({ onSave: vi.fn() });

    expect(screen.getByLabelText("Descrição")).not.toHaveAttribute("readonly");
    // O `TagInput` desabilitado não aceita entrada nova.
    expect(screen.getByLabelText("Tags")).toBeDisabled();
  });

  it("o Salvar acorda quando o TEMA muda", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    monta({ onSave });

    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();

    await user.click(screen.getByLabelText("Tema"));
    await user.click(screen.getByRole("option", { name: "Outro" }));

    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("editar a Descrição acorda Salvar e Reverter, e o Reverter a devolve", async () => {
    const user = userEvent.setup();
    monta({ onSave: vi.fn() });

    await user.type(screen.getByLabelText("Descrição"), " e mais");

    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Reverter" }));
    expect(screen.getByLabelText("Descrição")).toHaveValue("Fontes: BCB Res. 1");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("o que sai do Salvar leva Tema e Descrição, e as tags como estavam", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    monta({ onSave });

    const descricao = screen.getByLabelText("Descrição");
    await user.clear(descricao);
    await user.type(descricao, "Regras do arranjo");
    await user.click(screen.getByLabelText("Tema"));
    await user.click(screen.getByRole("option", { name: "Outro" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(onSave).toHaveBeenCalledWith({
      ...DOC,
      category: "corpus:outro",
      description: "Regras do arranjo",
    });
  });

  it("o nome persiste sozinho na edição inline", async () => {
    const onSave = vi.fn();
    const user = userEvent.setup();
    monta({ onSave });

    await user.click(screen.getByRole("button", { name: /Pix/ }));
    const campo = screen.getByDisplayValue("Pix");
    await user.clear(campo);
    await user.type(campo, "Pix instantâneo{Enter}");

    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Pix instantâneo" }),
    );
  });
});

describe("sem onSave (quem não cura, ou dossiê do repositório)", () => {
  it("não oferece Salvar nem Reverter", () => {
    monta();

    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reverter" })).not.toBeInTheDocument();
  });

  it("o nome vira texto — não um botão que abre um editor sem para onde gravar", () => {
    monta();

    expect(screen.queryByRole("button", { name: /^Pix/ })).not.toBeInTheDocument();
    expect(screen.getByTitle("Pix")).toBeInTheDocument();
  });

  it("o Tema e a Descrição travam junto", () => {
    monta();
    expect(screen.getByLabelText("Tema")).toBeDisabled();
    expect(screen.getByLabelText("Descrição")).toHaveAttribute("readonly");
  });
});
