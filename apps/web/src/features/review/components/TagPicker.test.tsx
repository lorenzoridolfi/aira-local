import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { TagPicker } from "./TagPicker";

const store = vi.hoisted(() => ({
  getKnownTags: vi.fn(),
  addKnownTag: vi.fn(),
}));
vi.mock("@/lib/tags-store", () => store);

function montar(over: Partial<Parameters<typeof TagPicker>[0]> = {}) {
  const onChange = vi.fn();
  render(<TagPicker value={[]} onChange={onChange} {...over} />);
  return { onChange };
}

const gatilho = () => screen.getByRole("button", { name: /Adicionar tag|Trocar tag/ });
/** ⚠️ O botão que confirma a tag nova diz "Adicionar", não "Criar" — e convive
 *  com o gatilho "Adicionar tag" e o item "Adicionar nova". A correspondência
 *  exata é o que os separa. */
const botaoAdicionar = () => screen.getByRole("button", { name: "Adicionar" });

beforeEach(() => {
  store.getKnownTags.mockReset().mockReturnValue(["B2B", "Piloto", "Mundo Livre"]);
  // Por padrão o store devolve a tag normalizada.
  store.addKnownTag.mockReset().mockImplementation((t: string) => t.trim());
});

describe("TagPicker — tags atuais", () => {
  it("sem tag, o gatilho convida a adicionar", () => {
    montar();
    expect(screen.getByRole("button", { name: /Adicionar tag/ })).toBeInTheDocument();
  });

  it("com tag, o gatilho passa a oferecer a troca", () => {
    // O componente é single-select: a ação natural vira "trocar", não "somar".
    montar({ value: ["B2B"] });
    expect(screen.getByRole("button", { name: /Trocar tag/ })).toBeInTheDocument();
  });

  it("mostra a tag escolhida", () => {
    montar({ value: ["B2B"] });
    expect(screen.getByText("B2B")).toBeInTheDocument();
  });

  it("o X remove a tag", async () => {
    const user = userEvent.setup();
    const { onChange } = montar({ value: ["B2B"] });

    await user.click(screen.getByRole("button", { name: "Remover tag B2B" }));

    expect(onChange).toHaveBeenCalledWith([]);
  });

  it("remover preserva as demais", async () => {
    const user = userEvent.setup();
    const { onChange } = montar({ value: ["B2B", "Piloto"] });

    await user.click(screen.getByRole("button", { name: "Remover tag B2B" }));

    expect(onChange).toHaveBeenCalledWith(["Piloto"]);
  });

  it("aplica a classe recebida", () => {
    const { container } = render(
      <TagPicker value={[]} onChange={vi.fn()} className="minha-classe" />,
    );
    expect(container.querySelector(".minha-classe")).toBeTruthy();
  });
});

describe("TagPicker — sugestões", () => {
  it("lista as tags conhecidas ao abrir", async () => {
    const user = userEvent.setup();
    montar();

    await user.click(gatilho());

    expect(screen.getByRole("menuitem", { name: "B2B" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Piloto" })).toBeInTheDocument();
  });

  it("a tag já escolhida some das sugestões", async () => {
    const user = userEvent.setup();
    montar({ value: ["B2B"] });

    await user.click(gatilho());

    expect(screen.queryByRole("menuitem", { name: "B2B" })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Piloto" })).toBeInTheDocument();
  });

  it("o filtro de sugestões ignora maiúsculas", async () => {
    const user = userEvent.setup();
    montar({ value: ["b2b"] });

    await user.click(gatilho());

    expect(screen.queryByRole("menuitem", { name: "B2B" })).not.toBeInTheDocument();
  });

  it("sem tags conhecidas, só resta criar uma nova", async () => {
    const user = userEvent.setup();
    store.getKnownTags.mockReturnValue([]);
    montar();

    await user.click(gatilho());

    expect(screen.getByRole("menuitem", { name: /Adicionar nova/ })).toBeInTheDocument();
    expect(screen.getAllByRole("menuitem")).toHaveLength(1);
  });

  it("escolher uma sugestão SUBSTITUI a tag atual", async () => {
    const user = userEvent.setup();
    const { onChange } = montar({ value: ["Antiga"] });

    await user.click(gatilho());
    await user.click(screen.getByRole("menuitem", { name: "Piloto" }));

    // Single-select: a lista devolvida tem UM item, não dois.
    expect(onChange).toHaveBeenCalledWith(["Piloto"]);
  });
});

describe("TagPicker — criar tag nova", () => {
  async function abrirCampo(user: ReturnType<typeof userEvent.setup>) {
    await user.click(gatilho());
    await user.click(screen.getByRole("menuitem", { name: /Adicionar nova/ }));
  }

  it("o item abre o campo sem fechar o menu", async () => {
    const user = userEvent.setup();
    montar();

    await abrirCampo(user);

    expect(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto")).toBeInTheDocument();
  });

  it("criar sem texto fica desabilitado", async () => {
    const user = userEvent.setup();
    montar();
    await abrirCampo(user);

    expect(botaoAdicionar()).toBeDisabled();
  });

  it("só espaços não habilita criar", async () => {
    const user = userEvent.setup();
    montar();
    await abrirCampo(user);

    await user.type(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto"), "   ");

    expect(botaoAdicionar()).toBeDisabled();
  });

  it("criar registra a tag no store e a aplica", async () => {
    const user = userEvent.setup();
    const { onChange } = montar();
    await abrirCampo(user);

    await user.type(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto"), "Nova tag");
    await user.click(botaoAdicionar());

    expect(store.addKnownTag).toHaveBeenCalledWith("Nova tag");
    expect(onChange).toHaveBeenCalledWith(["Nova tag"]);
  });

  it("o store pode normalizar a tag, e é a versão dele que vale", async () => {
    const user = userEvent.setup();
    store.addKnownTag.mockReturnValue("B2B");
    const { onChange } = montar();
    await abrirCampo(user);

    await user.type(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto"), "  b2b  ");
    await user.click(botaoAdicionar());

    expect(onChange).toHaveBeenCalledWith(["B2B"]);
  });

  it("tag rejeitada pelo store não é aplicada", async () => {
    const user = userEvent.setup();
    // O store devolve vazio quando não aceita o valor.
    store.addKnownTag.mockReturnValue("");
    const { onChange } = montar();
    await abrirCampo(user);

    await user.type(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto"), "???");
    await user.click(botaoAdicionar());

    expect(onChange).not.toHaveBeenCalled();
  });

  it("criar a tag que já está escolhida não dispara mudança", async () => {
    const user = userEvent.setup();
    store.addKnownTag.mockReturnValue("B2B");
    const { onChange } = montar({ value: ["b2b"] });
    await abrirCampo(user);

    await user.type(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto"), "B2B");
    await user.click(botaoAdicionar());

    // A comparação ignora maiúsculas — trocar "b2b" por "B2B" não é mudança.
    expect(onChange).not.toHaveBeenCalled();
  });

  it("cancelar fecha o campo sem criar", async () => {
    const user = userEvent.setup();
    const { onChange } = montar();
    await abrirCampo(user);
    await user.type(screen.getByPlaceholderText("Ex.: B2B, Mundo Livre, Piloto"), "Descartada");

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onChange).not.toHaveBeenCalled();
    expect(store.addKnownTag).not.toHaveBeenCalled();
  });
});
