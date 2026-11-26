/**
 * AttributeTable — a grade de atributos do briefing (rótulo à esquerda, chips de
 * valor à direita), incluindo a linha (`AttributeRow`) e o popover de nova
 * dimensão (`AttributeAddPopover`), que só existem montados por ela.
 *
 * O componente é controlado: nada muda sozinho na tela — toda edição sobe pelos
 * callbacks. Por isso as asserções são sobre O QUE FOI EMITIDO, e a re-renderização
 * com o valor novo é feita pelo teste (`rerender`), como o pai faria.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

import { AttributeTable } from "./AttributeTable";
import type { AttributeChip } from "../types";

const chip = (over: Partial<AttributeChip> & { id: string }): AttributeChip => ({
  label: "Idade",
  value: "25-35",
  type: "list",
  category: "demographic",
  source: "ai",
  ...over,
});

const handlers = () => ({
  onUpdate: vi.fn(),
  onUpdateLabel: vi.fn(),
  onRemove: vi.fn(),
  onRestore: vi.fn(),
  onAdd: vi.fn(),
});

function renderTable(attributes: AttributeChip[], props = handlers()) {
  const view = render(<AttributeTable attributes={attributes} {...props} />);
  return { ...view, props };
}

/** Linha do atributo, escopada pelo rótulo — as ações vivem nela. */
const row = (label: string) => screen.getByText(label).closest("div")!.parentElement as HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("AttributeTable — blocos por categoria", () => {
  it("mostra só as categorias que têm chip", () => {
    renderTable([chip({ id: "idade" }), chip({ id: "risco", label: "Risco", category: "behavioral" })]);

    expect(screen.getByText("Demográficos")).toBeInTheDocument();
    expect(screen.getByText("Comportamentais")).toBeInTheDocument();
    expect(screen.queryByText("Profissional")).not.toBeInTheDocument();
  });

  it("o bloco Profissional aparece com chip b2b", () => {
    renderTable([chip({ id: "cargo", label: "Cargo", category: "b2b", value: "Gerente" })]);

    expect(screen.getByText("Profissional")).toBeInTheDocument();
    expect(screen.queryByText("Demográficos")).not.toBeInTheDocument();
  });

  it('a categoria descontinuada "contextual" cai em Comportamentais', () => {
    renderTable([
      chip({ id: "canal", label: "Canal", category: "contextual" as AttributeChip["category"] }),
    ]);

    expect(screen.getByText("Comportamentais")).toBeInTheDocument();
    expect(screen.getByText("Canal")).toBeInTheDocument();
  });

  it("chip sem rótulo mostra o placeholder da dimensão", () => {
    renderTable([chip({ id: "x", label: "" })]);

    expect(screen.getByText("Nova dimensão")).toBeInTheDocument();
  });
});

describe("AttributeTable — valores do atributo", () => {
  it("cada valor da lista vira um chip removível", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35, 36-45" })]);

    expect(screen.getByText("25-35")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remover 36-45" }));

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35");
  });

  it("vírgula dentro do valor não parte o chip", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([
      chip({ id: "idade", value: "Investe online, mas prefere validar com assessor | App" }),
    ]);

    expect(screen.getByText("Investe online, mas prefere validar com assessor")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Remover App" }));

    expect(props.onUpdate).toHaveBeenCalledWith(
      "idade",
      "Investe online, mas prefere validar com assessor |",
    );
  });

  it("adicionar valor pelo + emite a lista atualizada", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(within(row("Idade")).getByRole("button", { name: "Adicionar valor" }));
    await user.type(screen.getByPlaceholderText("Valor..."), "46-55{Enter}");

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35 | 46-55");
  });

  it("valor em branco não emite nada", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getByRole("button", { name: "Adicionar valor" }));
    await user.type(screen.getByPlaceholderText("Valor..."), "   {Enter}");

    expect(props.onUpdate).not.toHaveBeenCalled();
  });

  it("Escape fecha o campo de valor", async () => {
    const user = userEvent.setup();
    renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getByRole("button", { name: "Adicionar valor" }));
    await user.type(screen.getByPlaceholderText("Valor..."), "46{Escape}");

    expect(screen.queryByPlaceholderText("Valor...")).not.toBeInTheDocument();
  });

  it("sair do campo vazio também o fecha", async () => {
    const user = userEvent.setup();
    renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getByRole("button", { name: "Adicionar valor" }));
    await user.tab();

    expect(screen.queryByPlaceholderText("Valor...")).not.toBeInTheDocument();
  });
});

describe("AttributeTable — campo de novo valor", () => {
  /** O pai de verdade: cada onUpdate volta como o valor do chip. */
  function Controlada({ inicial }: { inicial: string }) {
    const [value, setValue] = useState(inicial);
    return (
      <AttributeTable
        attributes={[chip({ id: "idade", value })]}
        {...handlers()}
        onUpdate={(_id, next) => setValue(next)}
      />
    );
  }

  const abrir = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(within(row("Idade")).getByRole("button", { name: "Adicionar valor" }));
    return screen.getByRole("textbox", { name: "Novo valor de Idade" });
  };

  it("a vírgula abre um chip novo e deixa o campo aberto para o próximo", async () => {
    const user = userEvent.setup();
    render(<Controlada inicial="25-35 | Tests" />);

    const campo = await abrir(user);
    await user.type(campo, "novo,");
    expect(campo).toHaveValue("");
    await user.type(campo, "1{Enter}");

    expect(screen.getByRole("button", { name: "Tests" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "novo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "1" })).toBeInTheDocument();
  });

  it("a vírgula decimal fica no valor", async () => {
    const user = userEvent.setup();
    render(<Controlada inicial="25-35" />);

    await user.type(await abrir(user), "R$ 3,5 mil{Enter}");

    expect(screen.getByRole("button", { name: "R$ 3,5 mil" })).toBeInTheDocument();
  });

  it("valor colado com vírgulas vira um chip por pedaço, sem repetir o que já existe", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(within(row("Idade")).getByRole("button", { name: "Adicionar valor" }));
    await user.click(screen.getByRole("textbox", { name: "Novo valor de Idade" }));
    await user.paste("25-35, outro, Mais um");
    await user.keyboard("{Enter}");

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35 | outro | Mais um");
  });

  it("o campo novo tem o check da edição, que salva", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.type(await abrir(user), "46-55");
    await user.click(screen.getByRole("button", { name: "Salvar valor" }));

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35 | 46-55");
    expect(screen.queryByRole("textbox", { name: "Novo valor de Idade" })).not.toBeInTheDocument();
  });

  it("sair do campo com texto salva", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.type(await abrir(user), "46-55");
    await user.tab();

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35 | 46-55");
  });
});

describe("AttributeTable — editar um valor", () => {
  it("o lápis abre o valor para edição e o Enter salva no mesmo lugar", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35, 36-45, 46-55" })]);

    await user.click(screen.getByRole("button", { name: "Editar 36-45" }));
    const campo = screen.getByRole("textbox", { name: "Editar valor de Idade" });
    expect(campo).toHaveValue("36-45");
    await user.clear(campo);
    await user.type(campo, "36-50{Enter}");

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35 | 36-50 | 46-55");
  });

  it("clicar no texto do valor também abre a edição", async () => {
    const user = userEvent.setup();
    renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(screen.getByRole("button", { name: "25-35" }));

    expect(screen.getByRole("textbox", { name: "Editar valor de Idade" })).toHaveValue("25-35");
  });

  it("editando, o X dá lugar ao check, que salva", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(screen.getByRole("button", { name: "Editar 25-35" }));
    expect(screen.queryByRole("button", { name: "Remover 25-35" })).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Editar valor de Idade" }), "+");
    await user.click(screen.getByRole("button", { name: "Salvar valor" }));

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35+");
  });

  it("sair do campo salva", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(screen.getByRole("button", { name: "Editar 25-35" }));
    await user.type(screen.getByRole("textbox", { name: "Editar valor de Idade" }), "+");
    await user.tab();

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35+");
  });

  it("Escape descarta a edição", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(screen.getByRole("button", { name: "Editar 25-35" }));
    await user.type(screen.getByRole("textbox", { name: "Editar valor de Idade" }), "+{Escape}");

    expect(props.onUpdate).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox", { name: "Editar valor de Idade" })).not.toBeInTheDocument();
  });

  it("apagar o texto cancela em vez de remover o valor", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35" })]);

    await user.click(screen.getByRole("button", { name: "Editar 25-35" }));
    await user.clear(screen.getByRole("textbox", { name: "Editar valor de Idade" }));
    await user.keyboard("{Enter}");

    expect(props.onUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("25-35")).toBeInTheDocument();
  });

  it("editar para um valor que já existe não duplica", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade", value: "25-35, 36-45" })]);

    await user.click(screen.getByRole("button", { name: "Editar 36-45" }));
    const campo = screen.getByRole("textbox", { name: "Editar valor de Idade" });
    await user.clear(campo);
    await user.type(campo, "25-35{Enter}");

    expect(props.onUpdate).toHaveBeenCalledWith("idade", "25-35");
  });
});

describe("AttributeTable — sugestões", () => {
  it("oferece só o que ainda não está na lista", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "genero", label: "Gênero", value: "Masculino (60%)" })]);

    await user.click(within(row("Gênero")).getByRole("button", { name: "Sugestões" }));

    expect(screen.queryByRole("menuitem", { name: "Masculino" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Feminino" }));

    expect(props.onUpdate).toHaveBeenCalledWith("genero", "Masculino (60%) | Feminino");
  });

  it("sem sugestão sobrando, o botão some", () => {
    renderTable([
      chip({ id: "genero", label: "Gênero", value: "Feminino (52%) | Masculino (46%) | Não binário (2%)" }),
    ]);

    expect(within(row("Gênero")).queryByRole("button", { name: "Sugestões" })).not.toBeInTheDocument();
  });

  it("atributo sem catálogo de sugestões não mostra o botão", () => {
    renderTable([chip({ id: "sem-catalogo", label: "Livre", value: "x" })]);

    expect(
      within(row("Livre")).queryByRole("button", { name: "Sugestões" }),
    ).not.toBeInTheDocument();
  });
});

describe("AttributeTable — rótulo da dimensão", () => {
  it("Enter salva o rótulo novo", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getAllByRole("button")[0]);
    const input = screen.getByPlaceholderText("Nova dimensão");
    await user.clear(input);
    await user.type(input, "Faixa etária{Enter}");

    expect(props.onUpdateLabel).toHaveBeenCalledWith("idade", "Faixa etária");
  });

  it("Escape descarta a edição", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getAllByRole("button")[0]);
    await user.type(screen.getByPlaceholderText("Nova dimensão"), " nova{Escape}");

    expect(props.onUpdateLabel).not.toHaveBeenCalled();
    expect(screen.getByText("Idade")).toBeInTheDocument();
  });

  it("rótulo inalterado não emite atualização", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getAllByRole("button")[0]);
    await user.type(screen.getByPlaceholderText("Nova dimensão"), "{Enter}");

    expect(props.onUpdateLabel).not.toHaveBeenCalled();
  });

  it("rótulo apagado volta ao anterior", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(within(row("Idade")).getAllByRole("button")[0]);
    await user.clear(screen.getByPlaceholderText("Nova dimensão"));
    await user.tab(); // blur salva

    expect(props.onUpdateLabel).not.toHaveBeenCalled();
    expect(screen.getByText("Idade")).toBeInTheDocument();
  });
});

describe("AttributeTable — remoção com desfazer", () => {
  it("remove o atributo e oferece desfazer no toast", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(screen.getByRole("button", { name: "Remover Idade" }));

    expect(props.onRemove).toHaveBeenCalledWith("idade");
    expect(toast).toHaveBeenCalledWith(
      "Atributo removido",
      expect.objectContaining({ description: '"Idade" foi removido.' }),
    );

    // O desfazer devolve o chip INTEIRO (cópia feita antes da remoção).
    const action = toast.mock.calls[0][1].action as { onClick: () => void };
    action.onClick();
    expect(props.onRestore).toHaveBeenCalledWith(expect.objectContaining({ id: "idade" }));
  });
});

describe("AttributeAddPopover — nova dimensão", () => {
  it("cria o chip na categoria do bloco, com id derivado do rótulo", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    // "Adicionar" (o gatilho) x "Adicionar valor" (o + da linha): nome exato.
    await user.click(screen.getByRole("button", { name: "Adicionar" }));
    const popover = screen.getByRole("dialog");
    await user.type(within(popover).getByPlaceholderText("Ex: Estado civil"), "Estado civil");
    await user.click(within(popover).getByRole("button", { name: "Adicionar" }));

    expect(props.onAdd).toHaveBeenCalledWith({
      id: "estado-civil",
      label: "Estado civil",
      value: "",
      type: "list",
      category: "demographic",
      source: "ai",
    });
  });

  it("id já existente no bloco não vira chip duplicado", async () => {
    const user = userEvent.setup();
    const { props } = renderTable([chip({ id: "idade" })]);

    await user.click(screen.getByRole("button", { name: "Adicionar" }));
    await user.type(screen.getByPlaceholderText("Ex: Estado civil"), "idade{Enter}");

    expect(props.onAdd).not.toHaveBeenCalled();
  });

  it("sem rótulo o botão fica desabilitado", async () => {
    const user = userEvent.setup();
    renderTable([chip({ id: "idade" })]);

    await user.click(screen.getByRole("button", { name: "Adicionar" }));

    expect(
      within(screen.getByRole("dialog")).getByRole("button", { name: "Adicionar" }),
    ).toBeDisabled();
  });
});
