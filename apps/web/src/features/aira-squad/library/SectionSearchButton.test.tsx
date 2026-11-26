import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SectionSearchButton } from "./SectionSearchButton";

/**
 * A busca da linha de abas: em repouso é só a lupa, e o campo cresce ao clicar.
 *
 * Substituiu (2026-09-08) o campo permanente que morava na célula de 260px à
 * esquerda do cabeçalho. Aquela célula deixou de existir quando a navegação
 * passou a ter altura total, e um campo de largura fixa no meio de uma linha de
 * abas competiria com elas por atenção sem estar sendo usado.
 */
const props = {
  label: "Buscar agente",
  placeholder: "Buscar por nome ou papel",
  value: "",
  onChange: vi.fn(),
};

describe("SectionSearchButton", () => {
  it("em repouso é só a lupa, sem campo na linha", () => {
    render(<SectionSearchButton {...props} />);
    expect(screen.getByRole("button", { name: "Buscar" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("clicar abre o campo já com o foco", async () => {
    const user = userEvent.setup();
    render(<SectionSearchButton {...props} />);
    await user.click(screen.getByRole("button", { name: "Buscar" }));

    const campo = screen.getByRole("searchbox", { name: "Buscar agente" });
    /* Foco no ato: abrir e ainda ter de clicar dentro seriam dois gestos para
       uma intenção só. */
    expect(campo).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Buscar" })).not.toBeInTheDocument();
  });

  it("digitar emite a busca", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SectionSearchButton {...props} onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.type(screen.getByRole("searchbox"), "a");
    expect(onChange).toHaveBeenCalledWith("a");
  });

  it("sair do campo VAZIO fecha de volta na lupa", async () => {
    const user = userEvent.setup();
    render(<SectionSearchButton {...props} />);
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.tab();
    expect(screen.getByRole("button", { name: "Buscar" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).not.toBeInTheDocument();
  });

  /* Com filtro ativo o campo NÃO pode fechar: a lista continua filtrada, e a
     lupa sozinha não diz por quê — some o termo, some a explicação da tela. */
  it("com texto, sair do campo NÃO fecha", async () => {
    const user = userEvent.setup();
    render(<SectionSearchButton {...props} value="analista" />);
    // com filtro ativo ela já nasce aberta (teste abaixo), então é só sair
    await user.click(screen.getByRole("searchbox"));
    await user.tab();
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });

  it("já nasce aberta quando chega com filtro ativo", () => {
    render(<SectionSearchButton {...props} value="analista" />);
    expect(screen.getByRole("searchbox")).toHaveValue("analista");
  });
});
