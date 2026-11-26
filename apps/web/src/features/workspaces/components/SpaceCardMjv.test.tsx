import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { SpaceCardMjv, MjvLogo } from "./SpaceCardMjv";

function montar(over: Partial<Parameters<typeof SpaceCardMjv>[0]> = {}) {
  const onClick = vi.fn();
  const onEdit = vi.fn();
  const onDelete = vi.fn();
  render(<SpaceCardMjv name="Espaço MJV" onClick={onClick} {...over} />);
  return { onClick, onEdit, onDelete };
}

const abrirMenu = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Mais opcoes" }));

describe("SpaceCardMjv — conteúdo", () => {
  it("mostra o nome do espaço", () => {
    montar();
    expect(screen.getByText("Espaço MJV")).toBeInTheDocument();
  });

  it("mostra a data quando informada", () => {
    montar({ timeAgo: "15/03/2026" });
    expect(screen.getByText("15/03/2026")).toBeInTheDocument();
  });

  it("mostra o rótulo de associação quando informado", () => {
    montar({ audience: "Geral" });
    expect(screen.getByText("Geral")).toBeInTheDocument();
  });

  it("sem associação, o selo não aparece", () => {
    montar();
    expect(screen.queryByText("Geral")).not.toBeInTheDocument();
  });

  it("sem ícone customizado, usa o logo MJV", () => {
    const { container } = render(<SpaceCardMjv name="X" />);
    expect(container.querySelector('svg[aria-label="MJV"]')).toBeTruthy();
  });

  it("ícone customizado substitui o logo", () => {
    render(<SpaceCardMjv name="X" icon={<span data-testid="icone-custom" />} />);

    expect(screen.getByTestId("icone-custom")).toBeInTheDocument();
    expect(document.querySelector('svg[aria-label="MJV"]')).toBeNull();
  });

  it("o logo aceita classe própria", () => {
    const { container } = render(<MjvLogo className="minha-classe" />);
    expect(container.querySelector(".minha-classe")).toBeTruthy();
  });
});

describe("SpaceCardMjv — abrir o espaço", () => {
  it("clicar no card abre", async () => {
    const user = userEvent.setup();
    const { onClick } = montar();

    await user.click(screen.getByText("Espaço MJV"));

    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe("SpaceCardMjv — menu de ações", () => {
  it("sem ações, o menu não existe", () => {
    montar();
    expect(screen.queryByRole("button", { name: "Mais opcoes" })).not.toBeInTheDocument();
  });

  it("só com edição, o menu aparece", () => {
    montar({ onEdit: vi.fn() });
    expect(screen.getByRole("button", { name: "Mais opcoes" })).toBeInTheDocument();
  });

  it("só com exclusão, o menu também aparece", () => {
    montar({ onDelete: vi.fn() });
    expect(screen.getByRole("button", { name: "Mais opcoes" })).toBeInTheDocument();
  });

  it("abrir o menu NÃO abre o espaço", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(<SpaceCardMjv name="Espaço MJV" onClick={onClick} onEdit={vi.fn()} />);

    await abrirMenu(user);

    // O card inteiro é clicável; `stopPropagation` no gatilho é o que separa.
    expect(onClick).not.toHaveBeenCalled();
  });

  it("editar chama o handler sem abrir o espaço", async () => {
    const user = userEvent.setup();
    const onEdit = vi.fn();
    const onClick = vi.fn();
    render(<SpaceCardMjv name="Espaço MJV" onClick={onClick} onEdit={onEdit} />);

    await abrirMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /Editar/ }));

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
  });

  it("sem edição, o item não aparece no menu", async () => {
    const user = userEvent.setup();
    montar({ onDelete: vi.fn() });

    await abrirMenu(user);

    expect(screen.queryByRole("menuitem", { name: /Editar/ })).not.toBeInTheDocument();
  });
});

describe("SpaceCardMjv — exclusão", () => {
  it("apagar pede confirmação antes de excluir", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<SpaceCardMjv name="Espaço MJV" onDelete={onDelete} />);

    await abrirMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /Apagar/ }));

    expect(screen.getByText("Apagar espaco?")).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("cancelar não exclui", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<SpaceCardMjv name="Espaço MJV" onDelete={onDelete} />);

    await abrirMenu(user);
    await user.click(screen.getByRole("menuitem", { name: /Apagar/ }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onDelete).not.toHaveBeenCalled();
  });
});

describe("SpaceCardMjv — submenu de clientes", () => {
  const comSubmenu = {
    onEdit: vi.fn(),
    tenants: [
      { id: "t-1", name: "Itaú" },
      { id: "t-2", name: "Bradesco" },
    ],
    onToggleClient: vi.fn(),
    onToggleAllClients: vi.fn(),
  };

  it("o submenu só aparece com o trio completo de props", async () => {
    const user = userEvent.setup();
    // Faltando `onToggleAllClients`, o submenu inteiro some.
    montar({ onEdit: vi.fn(), tenants: comSubmenu.tenants, onToggleClient: vi.fn() });

    await abrirMenu(user);

    expect(screen.queryByText(/Associar/)).not.toBeInTheDocument();
  });

  it("com o trio completo, o submenu é oferecido", async () => {
    const user = userEvent.setup();
    render(<SpaceCardMjv name="Espaço MJV" {...comSubmenu} />);

    await abrirMenu(user);

    expect(screen.getByText(/Associar/)).toBeInTheDocument();
  });
});
